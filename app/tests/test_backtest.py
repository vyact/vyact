from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from services import backtest

QUERY = dict(startYear=2019, startQuarter=2, pickQuarter=3, market="ALL", mc="BOTTOM",
             mcValue=10, adjustedBuyDays=0, adjustedSellDays=90, filter1=["ROE", "OPR", "OGR"],
             finalInvestedStockCount=15, minTradingValue=100000000, tradeTimingPoint="OP",
             investAmt=100000000, maxAmtPerStock=30000000, sameInvestAmt=True,
             turnoverLimitRate=20, maxProfitRate=90, slippage=0.5)


@pytest.mark.asyncio
@pytest.mark.parametrize("defaults,action", [(False, "simulate"), (True, "simulateAll")])
async def test_backtest_requests(monkeypatch, defaults, action):
    request = AsyncMock(return_value={"result": [{"finalItems": None}, {"finalItems": []}]})
    monkeypatch.setattr(backtest, "request_stock", request)
    assert await backtest.simulate(backtest.BacktestQuery(**QUERY), defaults) == [{"finalItems": []}]
    request.assert_awaited_once_with("/api/s/backtest/" + action, QUERY, timeout=1800)


@pytest.mark.parametrize("patch", [{"pickQuarter": 4}, {"filter1": []}, {"finalInvestedStockCount": 101}])
def test_invalid_backtest(patch):
    with pytest.raises(ValidationError):
        backtest.BacktestQuery(**(QUERY | patch))


@pytest.mark.asyncio
async def test_saved_conditions_only_returns_editor_fields(monkeypatch):
    row = dict(id=7, name="3Q", quarter=3, useStrategy="Y", memo="private", filters=["ROE"], conditions="{}")
    request = AsyncMock(return_value={"result": [{**row, "memberId": 9, "memo": "private"}]})
    monkeypatch.setattr(backtest, "request_stock", request)
    assert await backtest.saved_conditions() == [row]
    request.assert_awaited_once_with("/api/s/backtest/searchConditions", {}, "GET")


@pytest.mark.asyncio
@pytest.mark.parametrize("existing", [None, 7])
async def test_save_or_update_condition(monkeypatch, existing):
    row = dict(id=7, name="3분기", quarter=3, useStrategy="Y", memo="test", conditions="{}")
    request = AsyncMock(return_value={"result": [row]})
    monkeypatch.setattr(backtest, "request_stock", request)
    params = dict(**QUERY, bcName="3분기", bcMemo="test", useStrategy="Y")
    if existing:
        params["bcId"] = existing
    assert await backtest.save_condition(backtest.ConditionRequest(**params)) == [row]
    request.assert_awaited_once_with("/api/s/backtest/saveCondition", params)


@pytest.mark.asyncio
@pytest.mark.parametrize("defaults,scope", [(False, "2019Q3"), (True, "2019Q3"), (False, "all"), (True, "all")])
async def test_refresh_archive(monkeypatch, defaults, scope):
    request = AsyncMock(return_value={"result": [{"finalItems": []}]})
    monkeypatch.setattr(backtest, "request_stock", request)
    assert await backtest.simulate(backtest.BacktestQuery(**QUERY), defaults, scope) == [{"finalItems": []}]
    request.assert_awaited_once_with("/api/s/backtest/refreshArchive",
                                     dict(QUERY, defaults=defaults, refreshArchive=scope), timeout=1800)
