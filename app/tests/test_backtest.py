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
    request.assert_awaited_once_with("/api/s/backtest/" + action, QUERY, timeout=90)


@pytest.mark.parametrize("patch", [{"pickQuarter": 4}, {"filter1": []}, {"finalInvestedStockCount": 101}])
def test_invalid_backtest(patch):
    with pytest.raises(ValidationError):
        backtest.BacktestQuery(**(QUERY | patch))
