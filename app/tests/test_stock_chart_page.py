from datetime import date
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import httpx
from fastapi import FastAPI, HTTPException, Response

from routers.stock_analysis import chart_prices, router
from services.stock_analysis.api_settings import ApiValidationFailure, MarketApiSettings, execute_api_request


class ChartPageTests(IsolatedAsyncioTestCase):
    settings = MarketApiSettings(endpoints={'chart': {'url': 'https://example.org/chart'}})
    bar = dict(day='2026-02-02', open=10, high=11, low=9, close=10)

    async def test_chart_compacts_legacy_and_short_bars(self):
        app = FastAPI()
        app.include_router(router, prefix='/api')
        compact = dict(d=self.bar['day'], o=10, h=11, l=9, c=10, v=None, uc=0)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            for bar in (compact, dict(self.bar, volume=None, upCnt=0)):
                upstream = httpx.Response(200, json=dict(items=[bar], hasMore=True),
                                          request=httpx.Request('GET', 'https://example.org/chart'))
                with patch('routers.stock_analysis.load_api_settings', return_value=self.settings), \
                        patch('services.stock_analysis.api_settings.httpx.AsyncClient.request', return_value=upstream):
                    response = await client.send(client.build_request('GET',
                        '/api/stock-analysis/chart/402340?interval=1d&limit=500'))
                self.assertEqual(response.json(), dict(items=[compact], hasMore=True, paged=True))

    @patch('routers.stock_analysis.load_api_settings')
    @patch('services.vyvow_stock.read_token', return_value='')
    async def test_sector_chart_requires_general_token(self, token, load):
        with self.assertRaises(HTTPException) as caught:
            await chart_prices('KRSEC-M-79', Response())
        self.assertEqual(caught.exception.status_code, 401)
        load.assert_not_awaited()

    @patch('services.stock_analysis.api_settings.httpx.AsyncClient.request')
    @patch('services.vyvow_stock.read_token', return_value='configured')
    async def test_sector_chart_uses_korean_chart_endpoint(self, token, request):
        request.return_value = httpx.Response(200, json=dict(items=[self.bar], hasMore=False),
                                              request=httpx.Request('GET', 'https://example.org/chart'))
        with patch('routers.stock_analysis.load_api_settings', return_value=self.settings) as load:
            await chart_prices('KRSEC-E-79', Response(), interval='1wk')
        load.assert_awaited_once_with('KR')
        self.assertIn('symbol=KRSEC-E-79&interval=1wk', request.call_args.args[1])

    @patch('services.stock_analysis.api_settings.httpx.AsyncClient.request')
    async def test_large_initial_page_and_legacy_limit(self, request):
        req = httpx.Request('GET', 'https://example.org/chart')
        ok = httpx.Response(200, json=dict(items=[self.bar], hasMore=True), request=req)
        request.side_effect = [ok, httpx.Response(400, request=req), ok]
        with patch('routers.stock_analysis.load_api_settings', return_value=self.settings):
            await chart_prices('005930', Response(), limit=1930)
            self.assertEqual(request.await_count, 1)
            await chart_prices('005930', Response(), limit=1930)
        self.assertEqual([call.args[1].split('limit=')[-1] for call in request.await_args_list], ['1930', '1930', '1000'])

    @patch('services.stock_analysis.api_settings.httpx.AsyncClient.request')
    async def test_cursor_and_order(self, request):
        def reply(items):
            request.return_value = httpx.Response(200, json=dict(items=items, hasMore=True),
                                                  request=httpx.Request('GET', 'https://example.org'))
        reply([self.bar])
        with patch('routers.stock_analysis.load_api_settings', return_value=self.settings):
            result = await chart_prices('005930', Response())
        self.assertTrue(result['paged'])
        self.assertEqual(request.call_args.args[1], 'https://example.org/chart?symbol=005930&interval=1d&limit=500')
        for items in ([], [self.bar, self.bar], [dict(self.bar, day='2026-02-10')]):
            reply(items)
            with self.assertRaises(ApiValidationFailure):
                await execute_api_request(self.settings, 'KR', 'chart', symbol='005930', interval='1wk',
                                          before=date(2026, 2, 10))
        self.assertIn('interval=1wk&before=2026-02-10', request.call_args.args[1])

    @patch('routers.stock_analysis.load_api_settings', return_value=MarketApiSettings())
    @patch('routers.stock_analysis.fetch_prices')
    async def test_unconfigured_uses_daily_history(self, fetch, load):
        fetch.return_value = [self.bar]
        result = await chart_prices('MSFT', Response())
        self.assertEqual(result, dict(items=[self.bar], paged=False, hasMore=False))
        fetch.assert_called_once_with('MSFT')
        load.assert_awaited_once()

    @patch('services.stock_analysis.api_settings.httpx.AsyncClient.request')
    async def test_prices_only_settings_keep_full_history(self, request):
        settings = MarketApiSettings(endpoints={'prices': {'url': 'https://example.org/prices'}})
        request.return_value = httpx.Response(200, json=[self.bar], request=httpx.Request('GET', 'https://example.org'))
        with patch('routers.stock_analysis.load_api_settings', return_value=settings):
            result = await chart_prices('KQ11', Response())
        self.assertFalse(result['paged'])
        self.assertEqual(request.call_count, 1)
        self.assertEqual(request.call_args.args[1], 'https://example.org/prices?symbol=KQ11&period=max&interval=1d')

    @patch('routers.stock_analysis.fetch_prices')
    async def test_chart_returns_price_only_futures_quote(self, fetch):
        app = FastAPI()
        app.include_router(router, prefix='/api')
        quote = dict(day='2026-12-31', close=80.94, volume=None, quoteOnly=True)
        fetch.return_value = [self.bar, quote]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            response = await client.get('/api/stock-analysis/chart/CL%3DF')
        self.assertEqual(response.json()['items'][-1], quote)
