import unittest
from unittest.mock import patch

import pandas as pd

from services.stock_analysis.prices import fetch_prices


class StockPriceHistoryRangeTests(unittest.TestCase):
    @patch('services.stock_analysis.prices.yf.Ticker')
    def test_market_indices_request_full_history(self, ticker):
        ticker.return_value.history.return_value = pd.DataFrame()
        for symbol in ('^GSPC', '^IXIC', '^RUT', '^KS11', '^KQ11'):
            with self.subTest(symbol=symbol):
                fetch_prices(symbol)
                self.assertEqual(ticker.return_value.history.call_args.kwargs['period'], 'max')
                self.assertEqual(ticker.return_value.history.call_args.kwargs['interval'], '1d')

    @patch('services.stock_analysis.prices.yf.Ticker')
    def test_stocks_keep_ten_year_history(self, ticker):
        ticker.return_value.history.return_value = pd.DataFrame()
        for symbol in ('MSFT', '005930.KS'):
            with self.subTest(symbol=symbol):
                fetch_prices(symbol)
                self.assertEqual(ticker.return_value.history.call_args.kwargs['period'], '10y')

    @patch('services.stock_analysis.prices.yf.Ticker')
    def test_wti_overnight_quote_uses_next_cme_trading_day(self, ticker):
        source = ticker.return_value
        source.history.return_value = pd.DataFrame(
            [dict(Open=78.77, High=78.85, Low=76.18, Close=76.36, Volume=146450)],
            index=pd.to_datetime(['2026-12-30']),
        )
        stamp = pd.Timestamp('2026-12-30T23:30:00Z')
        source.history_metadata = {'regularMarketTime': stamp}
        source.info = dict(regularMarketTime=int(stamp.timestamp()), regularMarketOpen=77,
                           regularMarketDayLow=76.9, regularMarketDayHigh=81, regularMarketPrice=80.94)
        rows = fetch_prices('CL=F')
        self.assertEqual([(row['day'], row['close']) for row in rows],
                         [('2026-12-30', 76.36), ('2026-12-31', 80.94)])
        source.info['regularMarketTime'] -= 86400
        self.assertEqual(fetch_prices('CL=F'), rows[:1])
        source.info['regularMarketTime'] += 86400
        source.info['regularMarketOpen'] = None
        self.assertEqual(fetch_prices('CL=F'), rows[:1])
        source.info['regularMarketOpen'] = 77
        source.history.return_value.index = pd.to_datetime(['2026-12-31'])
        self.assertEqual(len(fetch_prices('CL=F')), 1)

    @patch('services.stock_analysis.prices.yf.Ticker')
    def test_commodity_zero_ohl_keeps_only_verified_price(self, ticker):
        source = ticker.return_value
        source.history.return_value = pd.DataFrame(
            [dict(Open=78.77, High=78.85, Low=76.18, Close=76.36, Volume=146445),
             dict(Open=0, High=0, Low=0, Close=80.94, Volume=0)],
            index=pd.to_datetime(['2026-12-30', '2026-12-31']),
        )
        stamp = pd.Timestamp('2026-12-31T17:04:56Z')
        source.history_metadata = dict(regularMarketTime=stamp, regularMarketPrice=80.94)
        source.info = dict(regularMarketTime=int(stamp.timestamp()), regularMarketPrice=80.94)
        for symbol in ('CL=F', 'GC=F', 'HG=F'):
            rows = fetch_prices(symbol)
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[-1], dict(day='2026-12-31', close=80.94, volume=None, quoteOnly=True))
