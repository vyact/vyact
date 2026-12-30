from datetime import date
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import FastAPI

from routers.stock_analysis import router
from services.stock_analysis import api_settings as api, index_price_store


class TransferTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        app = FastAPI()
        app.include_router(router, prefix='/api')
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test/api/stock-analysis/')
        self.addAsyncCleanup(self.client.aclose)
        self.settings = api.MarketApiSettings(baseUrl='https://api.vyvow.com', endpoints={
            kind: {'url': '/api/vyact/stock-analysis/' + path}
            for kind, path in [('prices', 'prices'), ('chart', 'chart'), ('sectorMap', 'sector-map')]
        })
        self.row = dict(day='2026-12-10', open=10, high=11, low=9, close=10, volume=0)
        self.upstream = httpx.Request('GET', 'https://api.vyvow.com')
        for name in ('routers.stock_analysis', 'services.stock_analysis.api_settings'):
            mock = patch(name + '.load_api_settings', return_value=self.settings)
            mock.start()
            self.addCleanup(mock.stop)

    async def fetch(self, path, data):
        with patch('services.stock_analysis.api_settings.httpx.AsyncClient.request',
                   return_value=httpx.Response(200, json=data, request=self.upstream)) as upstream:
            result = await self.client.send(self.client.build_request('GET', path))
        return result, upstream.call_args

    async def test_legacy_provider_preserves_request_and_field_precedence(self):
        self.settings.baseUrl = 'https://another.example'
        row = dict(self.row, d='invalid', c=42, v=55, investors={'ind': {'netAmount': 0, 'na': 20}})
        response, call = await self.fetch('prices/402340?recent=true', [row])
        self.assertEqual(call.kwargs['headers'], {})
        self.assertIn('period=10y', call.args[1])
        self.assertNotIn('X-Vyact-Window', response.headers)
        self.assertEqual(response.json()[0], dict(d=self.row['day'], o=10, h=11, l=9, c=10, v=0, i={'ind': {'na': 0}}))
        _, call = await self.fetch('chart/402340?refresh=true', {'items': [row], 'hasMore': True})
        self.assertIn('limit=500', call.args[1])

    async def test_vyvow_uses_small_windows_only_on_refresh(self):
        for refresh, size in [('false', 500), ('true', 5)]:
            result, call = await self.fetch('chart/402340?refresh=' + refresh, {'items': [self.row], 'hasMore': True})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(httpx.URL(call.args[1]).params['limit'], str(size))
            self.assertEqual(call.kwargs['headers'], {})
        result, call = await self.fetch('prices/402340?recent=true', [self.row])
        self.assertEqual(result.headers['X-Vyact-Window'], '1mo')
        self.assertIn('period=1mo', call.args[1])
        result, call = await self.fetch('market-dates/KS11', [self.row])
        self.assertEqual(result.json(), [self.row['day']])
        self.assertIn('period=max', call.args[1])

    async def test_map_revalidates_and_skips_unchanged_body(self):
        tag = 'W/"vyact-' + 'a' * 64 + '"'
        data = dict(date=self.row['day'], quoteDate=self.row['day'], sectors=[])
        with patch('services.stock_analysis.api_settings.httpx.AsyncClient.request') as upstream:
            upstream.side_effect = [httpx.Response(status, json=data, headers={'ETag': tag}, request=self.upstream)
                                    for status in (200, 304)]
            first = await self.client.send(self.client.build_request('GET', 'sector-map/KR'))
            self.assertEqual(first.headers['etag'], tag)
            options = {'If-None-Match': tag}
            next_page = await self.client.send(self.client.build_request('GET', 'sector-map/KR', headers=options))
            self.assertEqual(upstream.call_args.kwargs['headers']['If-None-Match'], tag)
            self.assertEqual(next_page.status_code, 304)
            self.assertEqual(next_page.content, b'')

    async def test_breadth_only_limits_incremental_reads(self):
        es = AsyncMock()
        es.search.return_value = {'hits': {'hits': []}}
        for incremental in (False, True):
            await index_price_store._read_rows(es, '^KS11', closes_from=date(2026, 12, 1),
                                               breadth=True, incremental=incremental)
            filters = es.search.call_args.kwargs['query']['bool']['filter']
            self.assertEqual(any('range' in clause for clause in filters), incremental)

    async def test_compact_and_legacy_market_rows_without_headers(self):
        self.settings.endpoints['symbols'] = api.ApiEndpoint(url='/api/vyact/stock-analysis/symbols')
        legacy = dict(symbol='402340', name='Test', id='external', s='other', n='foreign')
        result, call = await self.fetch('symbols/KR', [legacy])
        self.assertEqual(call.kwargs['headers'], {})
        self.assertEqual(result.json()[0]['symbol'], '402340')
        self.assertNotIn('sectorId', result.json()[0])
        result, _ = await self.fetch('symbols/KR', [dict(s='402340', n='Test', id=3, sn='IT', pf=False)])
        self.assertEqual(result.json()[0]['sectorId'], 3)
        stock = dict(s='402340', n='Test', w=1, c=0, p=10)
        sector = dict(id=3, n='IT', w=1, c=0, st=[stock])
        data = dict(d=self.row['day'], qd=self.row['day'], sc=[sector], si=[dict(id=3, n='IT')])
        result, _ = await self.fetch('sector-map/KR', data)
        self.assertEqual(result.json()['sectors'][0]['stocks'][0]['symbol'], '402340')
        self.settings.endpoints['quotes'] = api.ApiEndpoint(url='/api/vyact/stock-analysis/quotes')
        with patch('services.stock_analysis.api_settings.httpx.AsyncClient.request',
                   return_value=httpx.Response(200, json=[dict(s='402340', d=self.row['day'], p=10, c=0, mc=100)],
                                               request=self.upstream)):
            request = self.client.build_request('POST', 'group-quotes', json={'symbols': ['402340']})
            result = await self.client.send(request)
        self.assertEqual(result.json(), [dict(symbol='402340', date=self.row['day'], price=10, change=0, marketCap=100)])
