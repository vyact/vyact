from unittest.mock import AsyncMock

import pytest

from routers import vyvow


@pytest.mark.asyncio
@pytest.mark.parametrize("symbol,stocks_id", [("KS11", 3429), ("KQ11", 3430), ("170790", 123)])
async def test_monthly_trend_preserves_api_period(monkeypatch, symbol, stocks_id):
    stocks = AsyncMock(return_value=[{"id": 123, "stocksNo": "170790"}])
    monkeypatch.setattr(vyvow.manual_trade, "stocks", stocks)
    pbr = dict(pbr=1.1, minPbr=0.9, maxPbr=1.2, avgPbr=1.05)
    request = AsyncMock(return_value={"result": [
        {"createdAt": "2015-12-30", "cp": 100},
        {"createdAt": "2026-12-29", "cp": 120.5, **pbr},
    ]})
    monkeypatch.setattr(vyvow.vyvow_stock, "request_stock", request)
    assert await vyvow.monthly_trend(symbol) == [
        {"day": "2015-12-30", "close": 100},
        {"day": "2026-12-29", "close": 120.5, **(pbr if symbol != "170790" else {})},
    ]
    request.assert_awaited_once_with("/api/s/searchMarketTrend", {"stocksId": stocks_id}, "GET")
    assert stocks.await_count == int(symbol == "170790")
