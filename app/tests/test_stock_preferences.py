from unittest.mock import AsyncMock, patch

import httpx
import pytest
from elasticsearch import NotFoundError
from fastapi import FastAPI, Response

from routers import stock_preferences as preferences
from services.db import SETTINGS_INDEX, STOCK_GROUPS_INDEX, STOCK_TRADE_JOURNAL_INDEX, STOCK_WATCHLIST_INDEX, STOCK_QUESTIONS_INDEX


TRADE = dict(id='a', key='KR:005930', source='direct', date='2026-01-02', side='BUY', price=70000, quantity=2)


@pytest.mark.asyncio
@pytest.mark.parametrize('endpoint,items,key', [
    ('groups', [{'id': 'kr-theme', 'market': 'KR', 'name': '반도체', 'symbols': ['005930', '000660']}], 'stock_analysis_groups'),
    ('trade-journal', [dict(TRADE, sales=[dict(date='2026-01-03', price=71000, quantity=1),
                                        dict(date='2026-01-04', price=72000, quantity=1)])], 'stock_analysis_trade_journal'),
    ('trade-journal', [dict(TRADE, purchases=[dict(date='2026-01-04', price=73000, quantity=2)],
                            sales=[dict(date='2026-01-03', price=71000, quantity=1),
                                   dict(date='2026-01-04', price=72000, quantity=2)])], 'stock_analysis_trade_journal'),
    ('trade-journal', [TRADE], 'stock_analysis_trade_journal'),
    ('watchlist', ['KR:005930', 'US:NVDA', 'JP:7203.T'], 'stock_analysis_watchlist'),
    ('saved-questions/stock', [{'id': 'one', 'title': 'Review', 'question': 'Review this stock'}], 'stock_analysis_questions_stock'),
    ('saved-questions/groups', [{'id': 'one', 'title': 'Compare', 'question': 'Compare these groups'}], 'stock_analysis_questions_groups'),
])
async def test_preferences_roundtrip_and_empty_list(endpoint, items, key):
    es = AsyncMock()
    es.get.return_value = {'_source': {'value': {'items': items}}}
    app = FastAPI()
    app.include_router(preferences.router)
    with patch.object(preferences, 'get_es', return_value=es):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            response = await client.get('/' + endpoint)
            assert response.json() == {'items': items}
            assert response.headers['cache-control'] == 'no-store'
            assert (await client.put('/' + endpoint, json={'items': items})).status_code == 200
            target = {'trade-journal': STOCK_TRADE_JOURNAL_INDEX, 'groups': STOCK_GROUPS_INDEX, 'watchlist': STOCK_WATCHLIST_INDEX}.get(endpoint, STOCK_QUESTIONS_INDEX)
            es.get.assert_awaited_with(index=target, id=key)
            es.index.assert_awaited_with(index=target, id=key,
                                        document={'key': key, 'value': {'items': items}}, refresh='wait_for')
            assert (await client.put('/' + endpoint, json={'items': []})).status_code == 200
            es.get.return_value = {'_source': {'value': {'items': []}}}
            assert (await client.get('/' + endpoint)).json() == {'items': []}
    assert es.close.await_count == 4


@pytest.mark.asyncio
async def test_only_a_missing_document_allows_cache_migration():
    es = AsyncMock()
    es.get.side_effect = NotFoundError('missing', {}, {})
    with patch.object(preferences, 'get_es', return_value=es):
        assert await preferences.get_watchlist(Response()) == {'items': None}
        es.get.side_effect = RuntimeError('offline')
        with pytest.raises(RuntimeError):
            await preferences.get_watchlist(Response())
    es.index.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('endpoint,items', [
    ('groups', [{'id': 'a', 'market': 'INVALID', 'name': 'Theme', 'symbols': []}]),
    ('groups', [{'id': 'a', 'market': 'KR', 'name': ' ', 'symbols': []}]),
    ('groups', [{'id': 'a', 'market': 'KR', 'name': 'Theme', 'symbols': ['../../bad']}]),
    ('watchlist', ['invalid']),
    ('trade-journal', [dict(TRADE, purchases=[dict(date='2026-01-04', price=73000, quantity=2)],
                            sales=[dict(date='2026-01-03', price=71000, quantity=3)])]),
    ('trade-journal', [dict(TRADE, sales=[dict(date='2026-01-01', price=71000, quantity=1)])]),
    ('trade-journal', [dict(TRADE, sales=[dict(date='2026-01-02', price=71000, quantity=1.1)] * 2)]),
    ('trade-journal', [TRADE, TRADE]),
    ('trade-journal', [dict(TRADE, date='2026-02-30')]),
    ('trade-journal', [dict(TRADE, quantity=0)]),
    ('trade-journal', [dict(TRADE, source='manual')]),
    ('saved-questions/stock', [{'id': 'one', 'title': ' ', 'question': 'Review'}]),
    ('saved-questions/groups', [{'id': 'one', 'title': 'Review', 'question': 'x' * 4001}]),
])
async def test_invalid_preferences_do_not_reach_es(endpoint, items):
    app = FastAPI()
    app.include_router(preferences.router)
    with patch.object(preferences, 'get_es') as es:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            assert (await client.put('/' + endpoint, json={'items': items})).status_code == 422
    es.assert_not_called()


@pytest.mark.asyncio
async def test_chart_preferences_roundtrip_and_validation():
    es = AsyncMock()
    es.get.side_effect = NotFoundError('missing', {}, {})
    profile = {'enabled': False, 'averages': []}
    settings = {'quoteMode': 'header', 'stock': {'enabled': True, 'averages': [{'period': 20, 'color': '#45a65a'}]}}
    app = FastAPI()
    app.include_router(preferences.router)
    with patch.object(preferences, 'get_es', return_value=es):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            assert (await client.get('/chart-settings')).json() == {'items': None}
            body = {'items': settings}
            assert (await client.put('/chart-settings', json=body)).status_code == 200
            key = 'stock_analysis_chart_settings'
            es.index.assert_awaited_once_with(index=SETTINGS_INDEX, id=key, document={'key': key, 'value': body},
                                              refresh='wait_for')
            es.get.side_effect = None
            es.get.return_value = {'_source': es.index.await_args.kwargs['document']}
            assert (await client.get('/chart-settings')).json() == body
            for invalid in [{'quoteMode': 'other'}, {'stock': {**profile, 'averages': [{'period': 251, 'color': '#ffffff'}]}},
                            {'stock': {**profile, 'averages': [{'period': 5, 'color': 'red'}]}}]:
                assert (await client.put('/chart-settings', json={'items': {**settings, **invalid}})).status_code == 422
            es.index.assert_awaited_once()


@pytest.mark.asyncio
async def test_layout_keeps_order_and_visibility_when_cards_are_retired():
    es = AsyncMock()
    retained = [{'id': '^TNX', 'hidden': True}, {'id': 'ACWI', 'hidden': False}]
    es.get.return_value = {'_source': {'value': {'items': [retained[0], {'id': 'balance'}, retained[1]]}}}
    with patch.object(preferences, 'get_es', return_value=es):
        assert await preferences.get_global_indicator_layout(Response()) == {'items': retained}


@pytest.mark.asyncio
async def test_common_prompt_settings():
    es = AsyncMock()
    app = FastAPI()
    app.include_router(preferences.router)
    key = 'stock_analysis_common_prompt'
    with patch.object(preferences, 'get_es', return_value=es):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            es.get.side_effect = NotFoundError('missing', {}, {})
            assert await preferences.load_common_prompt() == ''
            es.get.side_effect = None
            first = dict(id='a', title='Title a', text='위험 요인', enabled=True)
            second = dict(id='b', title='Title b', text='요약', enabled=True)
            off = dict(id='c', title='Title c', text='비활성', enabled=False)
            for items, expected in [([second, off, first], '요약\n\n위험 요인'),
                                    ([first, second], '위험 요인\n\n요약'), ([off], ''), ([], '')]:
                result = await client.put('/common-prompt', json={'items': items})
                assert result.status_code == 200
                document = {'key': key, 'value': {'items': items}}
                es.index.assert_awaited_with(index=SETTINGS_INDEX, id=key, document=document, refresh='wait_for')
                es.get.return_value = {'_source': document}
                response = await client.get('/common-prompt')
                assert response.json() == document['value']
                assert response.headers['cache-control'] == 'no-store'
                assert await preferences.load_common_prompt() == expected
                es.get.assert_awaited_with(index=SETTINGS_INDEX, id=key)
            scoped = [dict(first, enabledByMenu={'rank': False}), dict(off, enabledByMenu={'rank': True})]
            assert (await client.put('/common-prompt', json={'items': scoped})).status_code == 200
            es.get.return_value = {'_source': es.index.await_args.kwargs['document']}
            assert (await client.get('/common-prompt')).json()['items'] == scoped
            assert await preferences.load_common_prompt('rank') == '비활성'
            assert await preferences.load_common_prompt('watchlist') == '위험 요인'
            assert await preferences.load_common_prompt() == '위험 요인'
            for invalid in [[dict(first, enabledByMenu={'rank': 1})], [first, first], [dict(first, text=' ')], [dict(first, text='x' * 4001)]]:
                assert (await client.put('/common-prompt', json={'items': invalid})).status_code == 422


@pytest.mark.asyncio
async def test_journal_fees_are_stored_per_market():
    es = AsyncMock()
    app = FastAPI()
    app.include_router(preferences.router)
    with patch.object(preferences, 'get_es', return_value=es):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            for market, tax in [('KR', 0.2), ('US', 0)]:
                path = '/trade-journal/fees/' + market
                body = {'items': {'buy': 0.015, 'sell': 0.01, 'tax': tax}}
                assert (await client.put(path, json=body)).status_code == 200
                key = 'fees:' + market
                es.index.assert_awaited_with(index=STOCK_TRADE_JOURNAL_INDEX, id=key,
                                            document={'key': key, 'value': body}, refresh='wait_for')
                es.get.return_value = {'_source': {'value': body}}
                assert (await client.get(path)).json() == body
                es.get.assert_awaited_with(index=STOCK_TRADE_JOURNAL_INDEX, id=key)
            for invalid in [{'buy': -1}, {'sell': 80, 'tax': 20}]:
                assert (await client.put(path, json={'items': {**body['items'], **invalid}})).status_code == 422
            assert es.index.await_count == 2
