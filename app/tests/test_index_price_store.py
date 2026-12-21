import asyncio
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import AsyncMock, Mock, patch

from services.stock_analysis import index_price_store as store


def bar(day):
    return dict(day=day, open=100, high=110, low=95, close=105, volume=1000)


class IndexStoreTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        store._sync_tasks.clear()
        self.es = Mock()
        self.es.bulk = AsyncMock(return_value={'errors': False})
        self.es.index = AsyncMock()
        self.es.indices.refresh = AsyncMock()

    async def test_bootstrap_and_incremental_upsert(self):
        rows = [bar(f'2026-11-{day:02d}') for day in range(1, 7)]
        with patch.object(store, 'fetch_prices', return_value=rows) as fetch:
            await store._sync('^GSPC', self.es, [], {})
            self.assertEqual(fetch.call_args.kwargs, {'start': None})
            self.assertEqual(self.es.bulk.call_args.kwargs['operations'][0]['index']['_id'], '^GSPC:2026-11-01')
            self.assertTrue(self.es.index.call_args.kwargs['document']['initialized'])
            await store._sync('^GSPC', self.es, rows, {'initialized': True})
            self.assertEqual(fetch.call_args.kwargs, {'start': '2026-11-02'})

    async def test_failed_bulk_never_marks_bootstrap_complete(self):
        self.es.bulk.return_value = {'errors': True}
        with patch.object(store, 'fetch_prices', return_value=[bar('2026-11-06')]):
            with self.assertLogs(store.logger, level='ERROR'), self.assertRaises(RuntimeError):
                await store._sync('^GSPC', self.es, [], {})
        self.es.index.assert_not_awaited()

    async def test_partial_bootstrap_retries_entire_history(self):
        with patch.object(store, 'fetch_prices', return_value=[bar('2026-11-06')]) as fetch:
            await store._sync('^GSPC', self.es, [bar('2026-11-05')], {})
        self.assertIsNone(fetch.call_args.kwargs['start'])

    async def test_stale_response_waits_for_shared_sync_and_returns_latest_day(self):
        gate = asyncio.Event()
        async def blocked_sync(*args):
            await gate.wait()
        with patch.object(store, 'get_es', return_value=self.es), \
             patch.object(store, 'ensure_market_index_prices_index', new=AsyncMock()), \
             patch.object(store, '_read_rows', new=AsyncMock(side_effect=[
                 [bar('2026-11-06')], [bar('2026-11-06')],
                 [bar('2026-11-06'), bar('2026-11-09')],
                 [bar('2026-11-06'), bar('2026-11-09')],
             ])), \
             patch.object(store, '_read_state', new=AsyncMock(return_value={})), \
             patch.object(store, '_sync', side_effect=blocked_sync) as sync:
            first = asyncio.create_task(store.get_index_prices('^GSPC'))
            second = asyncio.create_task(store.get_index_prices('^GSPC'))
            await asyncio.sleep(0)
            await asyncio.sleep(0)
            self.assertFalse(first.done())
            self.assertFalse(second.done())
            self.assertEqual(sync.call_count, 1)
            gate.set()
            responses = await asyncio.gather(first, second)
            self.assertTrue(all(rows[-1]['day'] == '2026-11-09' for rows in responses))

    async def test_failed_refresh_preserves_existing_history(self):
        rows = [bar('2026-11-06')]
        with patch.object(store, 'get_es', return_value=self.es), \
             patch.object(store, 'ensure_market_index_prices_index', new=AsyncMock()), \
             patch.object(store, '_read_rows', new=AsyncMock(return_value=rows)), \
             patch.object(store, '_read_state', new=AsyncMock(return_value={})), \
             patch.object(store, '_sync', new=AsyncMock(side_effect=ValueError('unavailable'))):
            self.assertEqual(await store.get_index_prices('^IXIC'), rows)

    async def test_pagination_reads_more_than_es_result_window(self):
        hits = [{'_source': bar(f'2026-11-0{day}'), 'sort': [day]} for day in (1, 2, 3)]
        self.es.search = AsyncMock(side_effect=[{'hits': {'hits': hits[:2]}}, {'hits': {'hits': hits[2:]}}])
        with patch.object(store, 'PAGE_SIZE', 2):
            rows = await store._read_rows(self.es, '^GSPC')
        self.assertEqual(len(rows), 3)
        self.assertEqual(self.es.search.call_args.kwargs['search_after'], [2])

    async def test_stocks_cannot_enter_store(self):
        with self.assertRaises(ValueError):
            await store.get_index_prices('MSFT')

    def test_weekend_is_skipped_only_after_friday_close_sync(self):
        now = datetime(2026, 11, 7, 12, tzinfo=timezone.utc)
        self.assertFalse(store._needs_sync({'initialized': True, 'synced_at': '2026-11-06T21:01:00+00:00'}, now))
        self.assertTrue(store._needs_sync({'initialized': True, 'synced_at': '2026-11-06T20:00:00+00:00'}, now))

    def test_friday_close_tracks_daylight_saving_time(self):
        cases = [
            # Summer: 16:00 New York is 20:00 UTC.
            ('2026-07-11T12:00:00+00:00', '2026-07-10T19:59:00+00:00', '2026-07-10T20:01:00+00:00'),
            # Winter: 16:00 New York is 21:00 UTC.
            ('2026-11-07T12:00:00+00:00', '2026-11-06T20:59:00+00:00', '2026-11-06T21:01:00+00:00'),
            # DST starts on Sunday; the preceding Friday is still standard time.
            ('2026-03-08T12:00:00+00:00', '2026-03-06T20:59:00+00:00', '2026-03-06T21:01:00+00:00'),
            # DST ends on Sunday; the preceding Friday is still daylight time.
            ('2026-11-01T12:00:00+00:00', '2026-10-30T19:59:00+00:00', '2026-10-30T20:01:00+00:00'),
        ]
        for current, before, after in cases:
            with self.subTest(current=current):
                now = datetime.fromisoformat(current)
                self.assertTrue(store._needs_sync({'initialized': True, 'synced_at': before}, now))
                self.assertFalse(store._needs_sync({'initialized': True, 'synced_at': after}, now))

    def test_korean_weekend_uses_seoul_friday_close(self):
        now = datetime(2026, 11, 7, 1, tzinfo=timezone.utc)
        self.assertTrue(store._needs_sync({'initialized': True, 'synced_at': '2026-11-06T06:29:00+00:00'}, now, '^KS11'))
        self.assertFalse(store._needs_sync({'initialized': True, 'synced_at': '2026-11-06T06:31:00+00:00'}, now, '^KS11'))


class MarketIndexRefreshTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        store._sync_tasks.clear()
        self.es = Mock()
        self.es.bulk = AsyncMock(return_value={"errors": False})
        self.es.index = AsyncMock()
        self.es.indices.refresh = AsyncMock()
        self.es.update = AsyncMock()

    async def test_friday_intraday_is_corrected_after_long_weekend_and_paging(self):
        days = ["2026-05-18", "2026-05-19", "2026-05-20", "2026-05-21", "2026-05-22"]
        self.es.search = AsyncMock(return_value={"hits": {"hits": [
            {"_source": {**bar(day), "close": 101}} for day in reversed(days)
        ]}})
        pages = [{"items": [bar("2026-05-26")], "hasMore": True},
                 {"items": [{**bar(day), "tradingValue": 123} for day in days], "hasMore": True}]
        state = {"initialized": True, "synced_at": "2026-05-22T04:00:00+00:00"}
        with patch.object(store, "get_es", return_value=self.es), \
             patch.object(store, "ensure_market_index_prices_index", new=AsyncMock()), \
             patch.object(store, "_read_state", return_value=state), \
             patch.object(store, "load_api_settings", new=AsyncMock()), \
             patch.object(store, "custom_data", side_effect=pages) as api:
            await store._refresh_market_index("^KS11", {"date": "2026-05-26", "price": 108})
        self.assertEqual(api.call_args.kwargs["before"].isoformat(), "2026-05-26")
        ops = self.es.bulk.call_args.kwargs["operations"]
        self.assertEqual([row["day"] for row in ops[1::2]], days + ["2026-05-26"])
        self.assertEqual(ops[-4]["index"]["_id"], "^KS11:2026-05-22")
        self.assertEqual(ops[-3]["close"], 105)
        self.assertNotIn("tradingValue", ops[-3])

    async def test_first_breadth_update_loads_full_history_then_resumes_incremental_sync(self):
        old = bar("2026-05-20")
        first = dict(bar("2026-05-21"), upCnt=0, downCnt=23, flatCnt=0)
        last = dict(bar("2026-05-22"), upCnt=15, downCnt=0, flatCnt=1)
        self.es.indices.put_mapping = AsyncMock()
        pages = [{"items": items, "hasMore": False} for items in ([last], [old, first, last], [last])]
        with patch.object(store, "load_api_settings", new=AsyncMock()), patch.object(store, "custom_data", side_effect=pages) as api:
            await store._sync("^KS11", self.es, [last], {"initialized": True}, quote={})
            ops = self.es.bulk.call_args.kwargs["operations"]
            self.assertEqual(ops[3]["upCnt"], 0)
            self.assertEqual(ops[5]["flatCnt"], 1)
            state = self.es.index.call_args.kwargs["document"]
            await store._sync("^KS11", self.es, [last], state, quote={})
            self.assertEqual(api.await_count, 3)
            self.es.indices.put_mapping.assert_awaited_once()
        self.es.search = AsyncMock(return_value={"hits": {"hits": [{"_source": row} for row in (old, first)]}})
        rows = await store._read_rows(self.es, "^KS11", closes_from=date(2026, 5, 20), breadth=True)
        self.assertNotIn("upCnt", rows[0])
        self.assertEqual(rows[1]["downCnt"], 23)

    async def test_prices_only_bootstrap_and_duplicate_refresh(self):
        with patch.object(store, "load_api_settings", new=AsyncMock()), \
             patch.object(store, "custom_data", side_effect=[None, [bar("2026-05-22")]]) as api:
            await store._sync("^KQ11", self.es, [], {}, quote={})
            self.assertEqual(api.call_args.args, ("KR", "prices"))
            self.assertEqual(api.call_args.kwargs["symbol"], "KQ11")
        with patch.object(store, "_refresh_market_index", new=AsyncMock()) as refresh:
            store.schedule_index_refresh("KR", [])
            store.schedule_index_refresh("KR", [])
            await asyncio.gather(*store._sync_tasks.values())
            self.assertEqual(refresh.await_count, 2)

    def test_intraday_quote_cannot_replace_previous_close_or_final_bar(self):
        now = datetime(2026, 5, 26, 15, 29, tzinfo=store.index_timezone("^KS11"))
        quote = {"date": "2026-05-26", "price": 113}
        self.assertEqual(store._intraday_update("^KS11", bar("2026-05-22"), quote, now), {})
        self.assertEqual(store._intraday_update("^KS11", bar(quote["date"]), quote, now)["high"], 113)
        close = now.replace(minute=30)
        self.assertEqual(store._intraday_update("^KS11", bar(quote["date"]), quote, close), {})
        state = {"initialized": True, "synced_at": now.replace(second=55).isoformat()}
        self.assertTrue(store._needs_sync(state, close, "^KS11"))

    async def test_year_away_pages_back_to_stored_trading_days(self):
        first = date(2025, 12, 12)
        dates = [first + timedelta(days=i) for i in range(372)]
        history = [bar(day.isoformat()) for day in dates if day.weekday() < 5]

        async def chart(*args, before, limit, **kwargs):
            available = [row for row in history if not before or row["day"] < before.isoformat()]
            size = min(limit, 100)
            return {"items": available[-size:], "hasMore": len(available) > size}

        with patch.object(store, "load_api_settings", new=AsyncMock()), \
             patch.object(store, "custom_data", side_effect=chart) as api:
            await store._sync("^KS11", self.es, history[:5], {"initialized": True}, quote={})
        self.assertGreater(api.await_count, 2)
        ops = self.es.bulk.call_args.kwargs["operations"]
        self.assertEqual([row["day"] for row in ops[1::2]], [row["day"] for row in history])

    async def test_all_markets_schedule_only_cash_indices(self):
        with patch.object(store, "_refresh_market_index", new=AsyncMock()) as refresh:
            for market, symbols in store.MARKET_INDEX_SYMBOLS.items():
                cards = [{"symbol": store.public_symbol(symbol), "price": 105} for symbol in symbols]
                if market in ("US", "JP"):
                    cards[0] = {"symbol": "ES=F" if market == "US" else "NIY=F",
                                "indexSymbol": cards[0]["symbol"], "price": 999}
                store.schedule_index_refresh(market, cards)
                await asyncio.gather(*store._sync_tasks.values())
                for symbol, card in zip(symbols, cards):
                    refresh.assert_any_await(symbol, {} if "indexSymbol" in card else card)
        self.assertEqual(refresh.await_count, 10)

    async def test_market_history_uses_correct_market_and_public_symbol(self):
        for market, symbols in store.MARKET_INDEX_SYMBOLS.items():
            for symbol in symbols:
                with self.subTest(symbol=symbol), patch.object(store, "load_api_settings", new=AsyncMock()) as load, \
                     patch.object(store, "custom_data", return_value={"items": [bar("2026-12-18")], "hasMore": False}) as api:
                    await store._market_history(symbol, None)
                    load.assert_awaited_once_with(market)
                    self.assertEqual(api.call_args.args, (market, "chart"))
                    self.assertEqual(api.call_args.kwargs["symbol"], store.public_symbol(symbol))

    def test_exchange_close_and_early_close_trigger_final_sync(self):
        for symbol, day, hour, minute in [
            ("^GSPC", "2026-11-27", 13, 0), ("^N225", "2026-12-18", 15, 30),
            ("^TWII", "2026-12-18", 13, 30), ("^HSI", "2026-12-18", 16, 0),
            ("000001.SS", "2026-12-18", 15, 0),
        ]:
            with self.subTest(symbol=symbol):
                close = datetime.fromisoformat(day).replace(hour=hour, minute=minute, tzinfo=store.index_timezone(symbol))
                before = close - timedelta(seconds=5)
                quote = {"date": day, "price": 112}
                state = {"initialized": True, "synced_at": before.isoformat()}
                self.assertTrue(store._intraday_update(symbol, bar(day), quote, before))
                self.assertFalse(store._intraday_update(symbol, bar(day), quote, close))
                self.assertTrue(store._needs_sync(state, close, symbol))

    async def test_rs_reads_only_requested_closes_and_reuses_cached_bars_on_failure(self):
        self.es.search = AsyncMock(return_value={"hits": {"hits": [{"_source": bar("2026-12-18")}]}})
        with patch.object(store, "get_es", return_value=self.es), \
             patch.object(store, "_refresh_market_index", side_effect=RuntimeError("offline")) as refresh:
            rows = await store.get_index_closes("KS11", date(2026, 12, 17))
        refresh.assert_awaited_once_with("^KS11", {})
        self.assertEqual(rows, [{"day": "2026-12-18", "close": 105}])
        query = self.es.search.call_args.kwargs
        self.assertEqual(query["source_includes"], ["day", "close"])
        self.assertIn({"range": {"day": {"gte": "2026-12-17"}}}, query["query"]["bool"]["filter"])
        with self.assertRaises(ValueError):
            await store.get_index_closes("AAPL", date.today())
