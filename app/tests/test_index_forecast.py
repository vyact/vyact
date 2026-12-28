from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from routers import vyvow


@pytest.mark.asyncio
async def test_index_forecast(monkeypatch):
    result = {"msci": {"msciOutItems": [], "msciInItems": []}}
    request = AsyncMock(return_value={"result": result})
    monkeypatch.setattr(vyvow.vyvow_stock, "request_stock", request)
    query = vyvow.IndexForecastQuery(indexType="MSCI", rebalancingPeriod="02")
    assert await vyvow.index_forecast(query) == result
    request.assert_awaited_once_with("/api/s/forecastIndex", {
        "indexType": "MSCI", "rebalancingPeriod": "02", "includedCount": 6,
    }, timeout=120)
    with pytest.raises(HTTPException) as invalid:
        await vyvow.index_forecast(vyvow.IndexForecastQuery(indexType="MARKET_CAP", rebalancingPeriod="02"))
    assert invalid.value.status_code == 422
    with pytest.raises(HTTPException) as missing:
        await vyvow.index_forecast(vyvow.IndexForecastQuery(indexType="MARKET_CAP", rebalancingPeriod="09"))
    assert missing.value.status_code == 502


@pytest.mark.asyncio
@pytest.mark.parametrize("future, expected", [
    ({"expirationDate": "2027-03-11", "isOption": "N"}, "2027-03-11"),
    (None, None),
])
async def test_futures_expiry(monkeypatch, future, expected):
    request = AsyncMock(return_value={"result": {"futureDate": future}})
    monkeypatch.setattr(vyvow.vyvow_stock, "request_stock", request)
    assert await vyvow.futures_expiry() == expected
    request.assert_awaited_once_with("/api/s/nothing", {}, "GET")
