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
        ticker.fast_info = {'lastPrice': 7075.5, 'regularMarketPreviousClose': 6899}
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
    def test_japanese_futures_change_uses_fast_info_regular_previous_close(self, data, yfinance):
        timestamp = int(datetime(2026, 12, 11, 5, tzinfo=timezone.utc).timestamp())
        data.return_value.get_raw_json.return_value = {'chart': {'result': [{
            'meta': {'regularMarketPrice': 7029.5, 'previousClose': 7264.25, 'regularMarketTime': timestamp},
            'timestamp': [timestamp - 86400, timestamp],
            'indicators': {'quote': [{'close': [7264.25, 7029.5]}]},
        }]}}
        yfinance.Ticker.return_value.fast_info = {
            'lastPrice': 7029.5,
            'regularMarketPreviousClose': 7053.0,
        }

        quote = market_indices._fetch_index('NIY=F')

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
        market_indices._load_indices.cache_clear()

    def tearDown(self):
        market_indices._load_indices.cache_clear()

    def load(self, cash_open, futures_open, futures_age=60, missing=False):
        now = 1794259000

        def session(calendar, timestamp):
            active = cash_open if calendar == market_indices.CASH_CALENDAR else futures_open
            return (now - 3600, now + 3600) if active else None

        def quote(symbol):
            future = symbol in market_indices.US_INDEX_FUTURES.values()
            return {'symbol': symbol, 'price': None if future and missing else 100,
                    'changePercent': 1 if future else -0.45,
                    'quoteTime': now - (futures_age if future else 60), 'closes': [99, 100]}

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

    def test_stale_or_failed_futures_keeps_cash_close(self):
        for kwargs in [{'futures_age': 1900}, {'futures_age': 7200}, {'missing': True}]:
            market_indices._load_indices.cache_clear()
            self.assertEqual([q['symbol'] for q in self.load(False, True, **kwargs)], ['^GSPC', '^IXIC', '^RUT'])


class JapaneseFuturesSelectionTests(unittest.TestCase):
    def setUp(self):
        market_indices._load_indices.cache_clear()

    def tearDown(self):
        market_indices._load_indices.cache_clear()

    def load(self, instant, fresh=True):
        now = datetime.fromisoformat(instant).timestamp()

        def quote(symbol):
            return {'symbol': symbol, 'price': 59000, 'quoteTime': now - (60 if fresh else 7200), 'closes': [58000, 59000]}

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

    def test_closed_or_stale_cme_quotes_keep_japanese_cash(self):
        self.assertEqual(self.load('2026-11-09T20:00:00+09:00', fresh=False)['symbol'], '^N225')
        market_indices._load_indices.cache_clear()
        self.assertEqual(self.load('2026-11-10T07:30:00+09:00')['symbol'], '^N225')
