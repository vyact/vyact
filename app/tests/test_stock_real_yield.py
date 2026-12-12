import asyncio
from unittest.mock import AsyncMock, Mock

from services.stock_analysis import real_yield


def test_fred_real_yield_skips_missing_days_and_reuses_persisted_history(monkeypatch):
    download = AsyncMock(return_value=(
        b'observation_date,DFII10\n2026-12-09,2.81\n2026-12-10,.\n2026-12-11,2.80\n'
    ))
    stored = AsyncMock(return_value={'found': False})
    es = Mock(index=AsyncMock())
    es.options.return_value.get = stored
    monkeypatch.setattr(real_yield, 'get_es', lambda: es)
    monkeypatch.setattr(real_yield, 'download_fred_csv', download)
    monkeypatch.setattr(real_yield, '_state', {})
    monkeypatch.setattr(real_yield, '_refresh_at', 0)
    monkeypatch.setattr(real_yield, '_stale', False)

    async def verify():
        quote = await real_yield.get_real_yield_quote()
        assert quote['date'] == '2026-12-11'
        assert quote['price'] == 2.80
        assert round(quote['change'] * 100) == -1
        assert quote['closes'] == [2.81, 2.80]

        document = es.index.await_args.kwargs['document']
        assert document['key'] == real_yield.DOCUMENT_ID
        assert document['value']['history'] == {'2026-12-09': 2.81, '2026-12-11': 2.80}
        assert es.index.await_args.kwargs['index'] == real_yield.RUNTIME_STATE_INDEX

        monkeypatch.setattr(real_yield, '_state', {})
        monkeypatch.setattr(real_yield, '_refresh_at', 0)
        stored.return_value = {'found': True, '_source': document}
        prices = await real_yield.get_real_yield_prices()
        assert prices[-1] == {'day': '2026-12-11', 'open': 2.80, 'high': 2.80, 'low': 2.80, 'close': 2.80, 'volume': None}
        download.assert_awaited_once_with({'id': real_yield.REAL_YIELD_SYMBOL})
        es.index.assert_awaited_once()

    asyncio.run(verify())
