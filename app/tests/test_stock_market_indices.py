import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import pandas as pd

from services.stock_analysis import market_indices, prices


class MarketIndexTests(unittest.TestCase):
    @patch.object(market_indices, 'YfData')
    @patch('services.stock_analysis.daily_history.yf.Ticker')
    def test_cash_index_matches_chart_across_holiday(self, ticker, data):
        ticker.return_value.history.return_value = pd.DataFrame(
            {key: [110, 100, 105] for key in ('Open', 'High', 'Low', 'Close', 'Volume')},
            index=pd.to_datetime(['2026-12-23', '2026-12-24', '2026-12-28']))
        chart = prices.fetch_prices('^GSPC')
        quote = market_indices._fetch_index('^GSPC')
        self.assertEqual(quote['date'], '2026-12-28')
        self.assertEqual(quote['price'], chart[-1]['close'])
        self.assertEqual(quote['change'], 5)
        self.assertAlmostEqual(quote['changePercent'], 5)
        self.assertEqual(quote['closes'], [row['close'] for row in chart])
        ticker.return_value.history.assert_called_with(
            period='6mo', interval='1d', auto_adjust=False, actions=False, raise_errors=True, timeout=15)
        data.assert_not_called()

    @patch.object(market_indices, 'yf')
    @patch.object(market_indices, 'YfData')
    def test_us_futures_use_yahoo_quote_during_overnight_session(self, data, yfinance):
        timestamp = int(datetime(2026, 12, 17, 2, 45, tzinfo=timezone.utc).timestamp())
        data.return_value.get_raw_json.return_value = {'chart': {'result': [{
            'meta': {'regularMarketPrice': 7075.5, 'regularMarketTime': timestamp - 60},
            'timestamp': [timestamp - 86400, timestamp],
            'indicators': {'quote': [{'close': [6899, 7075.5]}]},
        }]}}
        ticker = yfinance.Ticker.return_value
        ticker.info = {'regularMarketPrice': 7076.5, 'regularMarketTime': timestamp,
                       'regularMarketPreviousClose': 7032.75}
        for symbol in ('ES=F', 'NQ=F', 'RTY=F'):
            with self.subTest(symbol=symbol):
                quote = market_indices._fetch_index(symbol)
                self.assertEqual(quote['quoteTime'], timestamp)
                self.assertEqual(quote['price'], 7076.5)
                self.assertEqual(quote['change'], 43.75)
                self.assertEqual(round(quote['changePercent'], 2), 0.62)

        del ticker.info['regularMarketPreviousClose']
        with self.assertRaisesRegex(ValueError, 'Missing futures previous close'):
            market_indices._fetch_index('ES=F')

    @patch.object(market_indices, 'yf')
    @patch.object(market_indices, 'YfData')
    def test_japanese_futures_change_uses_info_regular_previous_close(self, data, yfinance):
        timestamp = int(datetime(2026, 12, 11, 5, tzinfo=timezone.utc).timestamp())
        data.return_value.get_raw_json.return_value = {'chart': {'result': [{
            'meta': {'regularMarketPrice': 7029.5, 'previousClose': 7264.25, 'regularMarketTime': timestamp},
            'timestamp': [timestamp - 86400, timestamp],
            'indicators': {'quote': [{'close': [7264.25, 7029.5]}]},
        }]}}
        yfinance.Ticker.return_value.info = {
            'regularMarketPrice': 7000.0, 'regularMarketTime': timestamp - 60,
            'regularMarketPreviousClose': 7053.0,
        }

        quote = market_indices._fetch_index('NIY=F')

        self.assertEqual(quote['quoteTime'], timestamp)
        self.assertEqual(quote['price'], 7029.5)
        self.assertEqual(quote['change'], -23.5)
        self.assertAlmostEqual(quote['changePercent'], (7029.5 / 7053.0 - 1) * 100)
        self.assertEqual(quote['closes'], [7264.25, 7029.5])

    @patch.object(market_indices, 'fetch_daily_history')
    def test_cash_quote_keeps_sixty_daily_points(self, history):
        history.return_value = [{'day': day.date().isoformat(), 'close': value}
                                for day, value in zip(pd.bdate_range('2026-01-01', periods=65), range(100, 165))]
        for symbol in market_indices.INDEX_SYMBOLS:
            with self.subTest(symbol=symbol):
                quote = market_indices._fetch_index(symbol)
                history.assert_called_with(symbol, period='6mo')
                self.assertEqual(quote['closes'], list(range(105, 165)))
                self.assertEqual(quote['change'], 1)

    @patch.object(market_indices, 'fetch_daily_history')
    def test_single_bar_has_no_change_and_empty_history_retries(self, history):
        history.side_effect = [[], [{'day': '2026-12-24', 'close': 2800}]]
        with self.assertLogs(market_indices.logger, level='WARNING'):
            quote = market_indices._safe_fetch_index('^RUT')
        self.assertEqual(quote['price'], 2800)
        self.assertIsNone(quote['change'])
        self.assertIsNone(quote['changePercent'])
        self.assertEqual(quote['closes'], [2800])

    @patch.object(market_indices, '_fetch_index')
    def test_transient_russell_failure_retries(self, fetch):
        fetch.side_effect = [ValueError('temporary failure'), {'symbol': '^RUT', 'price': 2800}]
        with self.assertLogs(market_indices.logger, level='WARNING'):
            self.assertEqual(market_indices._safe_fetch_index('^RUT')['price'], 2800)
        self.assertEqual(fetch.call_count, 2)

    @patch.object(market_indices, '_fetch_index', side_effect=ValueError('missing data'))
    def test_unavailable_index_returns_placeholder(self, fetch):
        with self.assertLogs(market_indices.logger, level='WARNING'):
            quote = market_indices._safe_fetch_index('^RUT')
        self.assertIsNone(quote['price'])
        self.assertEqual(quote['closes'], [])


class FuturesSelectionTests(unittest.TestCase):
    def setUp(self):
        cache = patch.object(market_indices, '_last_futures', {})
        cache.start()
        self.addCleanup(cache.stop)
        market_indices._load_indices.cache_clear()

    def tearDown(self):
        market_indices._load_indices.cache_clear()

    def load(self, cash_open, futures_open, futures_age=60, missing=False, stale_symbol=None):
        now = 1794259000

        def session(calendar, timestamp):
            active = cash_open if calendar == market_indices.CASH_CALENDAR else futures_open
            return (now - 3600, now + 3600) if active else None

        def quote(symbol):
            future = symbol in market_indices.US_INDEX_FUTURES.values()
            return {'symbol': symbol, 'price': None if future and (missing is True or symbol == missing) else 100,
                    'changePercent': 1 if future else -0.45,
                    'quoteTime': now - (2811 if symbol == stale_symbol else futures_age if future else 60), 'closes': [99, 100]}

        with patch.object(market_indices, 'time', return_value=now), \
                patch.object(market_indices, 'active_session', side_effect=session), \
                patch.object(market_indices, '_safe_fetch_index', side_effect=quote):
            return market_indices._load_indices(1, 'US')

    def test_regular_session_keeps_cash(self):
        self.assertEqual([q['symbol'] for q in self.load(True, True)], ['^GSPC', '^IXIC', '^RUT'])

    def test_closed_futures_keeps_cash_close(self):
        self.assertEqual([q['symbol'] for q in self.load(False, False)], ['^GSPC', '^IXIC', '^RUT'])

    def test_open_futures_switches_symbols_and_keeps_card_slots(self):
        quotes = self.load(False, True)
        self.assertEqual([q['symbol'] for q in quotes], ['ES=F', 'NQ=F', 'RTY=F'])
        self.assertEqual([q['indexChangePercent'] for q in quotes], [-0.45] * 3)
        self.assertEqual([q['indexSymbol'] for q in quotes], ['GSPC', 'IXIC', 'RUT'])

    def test_refresh_loss_and_recovery(self):
        initial = self.load(False, True)
        market_indices._load_indices.cache_clear()
        with self.assertLogs(market_indices.logger, 'WARNING') as logs:
            cached = self.load(False, True, missing=True)
        self.assertIn('Rejected ES=F', logs.output[0])
        self.assertEqual(cached, [{**item, 'stale': True} for item in initial])
        market_indices._load_indices.cache_clear()
        self.assertEqual(self.load(False, True), initial)
        market_indices._load_indices.cache_clear()
        self.assertEqual(self.load(True, True)[0]['symbol'], '^GSPC')

    def test_cached_and_incoming_quotes_cannot_cross_session(self):
        quote = {'symbol': 'ES=F', 'price': 100, 'quoteTime': 2000}
        failed = {'symbol': 'ES=F'}
        select = market_indices._select_future
        self.assertEqual(select(quote, 1000, 2500), quote)
        self.assertIsNone(select(failed, 2100, 2500))
        self.assertIsNone(select(quote, 2100, 2500))

    def test_delayed_quotes_accept_corrections_and_advancing_timestamps(self):
        select = market_indices._select_future
        quote = {'symbol': 'ES=F', 'price': 100, 'quoteTime': 2000}
        corrected = {**quote, 'price': 101}
        newer = {**quote, 'quoteTime': 2100}
        for item in (quote, corrected, newer):
            self.assertEqual(select(item, 1000, 5000), item)
        self.assertEqual(select(quote, 1000, 5100), {**newer, 'stale': True})

    def test_one_missing_future_preserves_other_cards_and_opening(self):
        with patch.object(market_indices, 'next_regular_open', return_value=1794260000):
            quotes = self.load(False, True, missing='NQ=F')
        self.assertEqual([q['symbol'] for q in quotes], ['ES=F', '^IXIC', 'RTY=F'])
        self.assertEqual([q['nextRegularOpen'] for q in quotes], [1794260000] * 3)

    def test_regressed_russell_quote_does_not_replace_other_futures(self):
        previous = self.load(False, True)
        market_indices._load_indices.cache_clear()
        quotes = self.load(False, True, futures_age=30, stale_symbol='RTY=F')
        self.assertEqual(quotes[2], {**previous[2], 'stale': True})
        for current, old in zip(quotes[:2], previous[:2]):
            self.assertGreater(current['quoteTime'], old['quoteTime'])

    def test_out_of_session_or_failed_futures_keep_cash_close(self):
        for kwargs in [{'futures_age': -1}, {'futures_age': 7200}, {'missing': True}]:
            market_indices._load_indices.cache_clear()
            self.assertEqual([q['symbol'] for q in self.load(False, True, **kwargs)], ['^GSPC', '^IXIC', '^RUT'])


class JapaneseFuturesSelectionTests(unittest.TestCase):
    def setUp(self):
        cache = patch.object(market_indices, '_last_futures', {})
        cache.start()
        self.addCleanup(cache.stop)
        market_indices._load_indices.cache_clear()

    def tearDown(self):
        market_indices._load_indices.cache_clear()

    def load(self, instant, age=60):
        now = datetime.fromisoformat(instant).timestamp()

        def quote(symbol):
            return {'symbol': symbol, 'price': 59000, 'quoteTime': now - age, 'closes': [58000, 59000]}

        with patch.object(market_indices, 'time', return_value=now), patch.object(market_indices, '_safe_fetch_index', side_effect=quote):
            return market_indices._load_indices(1, 'JP')[0]

    def test_japanese_regular_session_and_lunch_keep_cash(self):
        for instant in ['2026-11-09T10:00:00+09:00', '2026-11-09T11:45:00+09:00', '2026-11-09T12:30:00+09:00']:
            market_indices._load_indices.cache_clear()
            self.assertEqual(self.load(instant)['symbol'], '^N225')

    def test_japanese_overnight_uses_yen_cme_futures(self):
        quote = self.load('2026-11-09T20:00:00+09:00')
        self.assertEqual(quote['symbol'], 'NIY=F')
        self.assertEqual(quote['indexSymbol'], 'N225')
        self.assertEqual(quote['nextRegularOpen'], datetime.fromisoformat('2026-11-10T09:00:00+09:00').timestamp())

    def test_delayed_nikkei_quote_survives_regression_and_recovers(self):
        initial = self.load('2026-11-09T20:00:00+09:00', age=7200)
        self.assertEqual(initial['symbol'], 'NIY=F')
        market_indices._load_indices.cache_clear()
        cached = self.load('2026-11-09T20:01:00+09:00', age=7500)
        self.assertEqual(cached, {**initial, 'stale': True})
        market_indices._load_indices.cache_clear()
        latest = self.load('2026-11-09T20:02:00+09:00')
        self.assertGreater(latest['quoteTime'], initial['quoteTime'])
        self.assertNotIn('stale', latest)

    def test_previous_session_and_closed_cme_keep_cash_and_countdown(self):
        for instant in ['2026-11-09T20:00:00+09:00', '2026-11-10T07:30:00+09:00']:
            market_indices._load_indices.cache_clear()
            quote = self.load(instant, age=86400)
            self.assertEqual(quote['symbol'], '^N225')
            self.assertEqual(quote['nextRegularOpen'], datetime.fromisoformat('2026-11-10T09:00:00+09:00').timestamp())
