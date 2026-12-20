from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from services.stock_analysis.api_settings import MarketApiSettings
from services import manual_trade, vyvow_stock


@pytest.mark.asyncio
async def test_manual_reads_and_writes_require_korean_domain(monkeypatch):
    token = AsyncMock(return_value="")
    monkeypatch.setattr(vyvow_stock, "read_token", token)
    monkeypatch.setattr(vyvow_stock, "load_api_settings", AsyncMock(return_value=MarketApiSettings()))
    with pytest.raises(HTTPException) as missing:
        await manual_trade.accounts()
    assert missing.value.status_code == 401
    token.return_value = "new-key"
    with pytest.raises(HTTPException) as unconfirmed:
        await manual_trade.apply(manual_trade.Strategy(**STRATEGY))
    assert unconfirmed.value.status_code == 409


@pytest.mark.asyncio
async def test_manual_accounts_filter_credentials(monkeypatch):
    request = AsyncMock(return_value={"result": {
        "brokerageApis": [{"id": 3, "accountName": "Test", "appSecret": "hidden"}],
        "tradeQuarterlyItems": [{"psId": 9, "brokerageApiId": 3, "sbses": [{"id": 1, "other": "hidden"}]}],
    }})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    result = await manual_trade.accounts()
    request.assert_awaited_once_with("/api/s/trade/searchTradeQuarterly", {
        "strategy": "MANUAL", "brokerageApiId": 0, "needBrokerage": True,
    })
    assert result == {"accounts": [{"id": 3, "accountName": "Test"}], "strategies": [
        {"psId": 9, "brokerageApiId": 3, "positions": [{"id": 1}]},
    ]}


STRATEGY = {
    "brokerageApiId": 3, "stocksId": 12, "modify": "N", "buyDate": "2026-12-15", "sellDate": None,
    "budget": 1000000, "buyConditions": [{"type": "BUY_OP", "subValue1": "", "subValue2": ""}],
    "sellConditions": [{"type": "SELL_PRICE", "subValue1": "12345"}],
}


@pytest.mark.asyncio
async def test_strategy_wire_format(monkeypatch):
    request = AsyncMock(return_value={"result": 12})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    assert await manual_trade.apply(manual_trade.Strategy(**STRATEGY)) == {"psId": 12}
    request.assert_awaited_once_with("/api/s/trade/applyManualCondition", STRATEGY)


@pytest.mark.parametrize("changes", [
    {"budget": 0}, {"sellConditions": []}, {"sellDate": "2026-10-02"},
    {"buyConditions": [{"type": "BUY_MORNING"}]}, {"buyConditions": [{"type": "BUY_OP"}] * 2},
    {"sellConditions": [{"type": "SELL_PRICE", "subValue1": "123.1"}]},
])
def test_invalid_strategy(changes):
    with pytest.raises(ValidationError):
        manual_trade.Strategy(**{**STRATEGY, **changes})


@pytest.mark.asyncio
async def test_order_number_preserves_leading_zeros_and_excludes_other_accounts(monkeypatch):
    request = AsyncMock(return_value={"result": [
        {"id": 7, "stocksByStrategyId": 13, "txId": "00045", "updatedAt": "2026-11-30T10:10:00",
         "txCP": None, "txCVol": 0, "originResJson": "private"},
        {"id": 8, "stocksByStrategyId": 66, "txId": "00045"},
    ]})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    query = manual_trade.Transactions(sbsIds=[13], txId="00045", txOrderBy="UPDATED_AT_ASC")
    result = await manual_trade.transactions(query)
    request.assert_awaited_once_with("/api/s/trade/searchTx", {
        "sbsIds": [13], "txId": "00045", "txStatus": "ALL", "txOrderBy": "UPDATED_AT_ASC",
    })
    assert result == [{"id": 7, "stocksByStrategyId": 13, "txId": "00045",
                       "updatedAt": "2026-11-30T10:10:00", "txCP": None, "txCVol": 0}]


@pytest.mark.parametrize("invalid", [{"sbsIds": []}, {"txStatus": "unknown"}, {"txOrderBy": "unknown"}])
def test_reject_invalid_transaction_filters(invalid):
    with pytest.raises(ValidationError):
        manual_trade.Transactions.model_validate({"sbsIds": [1], **invalid})


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["STOP", "FINISH", None])
async def test_stop_requires_running_manual_strategy(monkeypatch, status):
    strategies = [{"psId": 41, "status": status}] if status else []
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": strategies}))
    request = AsyncMock()
    monkeypatch.setattr(manual_trade, "request_stock", request)
    with pytest.raises(HTTPException) as error:
        await manual_trade.stop_session(41)
    assert error.value.status_code == 409
    request.assert_not_awaited()


@pytest.mark.asyncio
async def test_stop_only_reports_confirmed_change(monkeypatch):
    portfolio = {"strategies": [{"psId": 41, "status": "RUNNING"}]}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value=portfolio))
    request = AsyncMock(return_value={"code": 200})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    change = {"psId": 41, "status": "STOP"}
    assert await manual_trade.stop_session(41) == change
    request.assert_awaited_once_with("/api/s/trade/changePsStatus", change)
    request.return_value = {}
    with pytest.raises(HTTPException) as error:
        await manual_trade.stop_session(41)
    assert error.value.status_code == 502


@pytest.mark.asyncio
async def test_sync_purchase_only_for_excess(monkeypatch):
    snapshot = dict(psId=41, sbsId=921, buyTtP=25674420, assignedTtP=13192238,
                    usingTtP=13182380, buyProvisionalTtP=13182380)
    request = AsyncMock(return_value={"code": 200})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    for bought in (13192238, 13192237):
        with pytest.raises(ValidationError):
            manual_trade.PurchaseSync(**{**snapshot, "buyTtP": bought})
    result = await manual_trade.sync_purchase(manual_trade.PurchaseSync(**snapshot))
    assert result == {"updated": True}
    request.assert_awaited_once_with("/api/s/trade/syncManualPurchase", snapshot)
    request.return_value = {}
    with pytest.raises(HTTPException):
        await manual_trade.sync_purchase(manual_trade.PurchaseSync(**snapshot))


@pytest.mark.parametrize("kind,value", [("RATE", 0.5), ("PRICE", 10500)])
def test_stop_loss_with_other_exits(kind, value):
    rules = [*STRATEGY["sellConditions"], {"type": "UP_RATE_ON_BUY_PRICE", "subValue1": "50"},
             {"type": "STOP_LOSS", "subValue1": kind, "subValue2": value}]
    strategy = manual_trade.Strategy(**{**STRATEGY, "sellConditions": rules})
    assert strategy.model_dump(mode="json")["sellConditions"] == rules
    update = manual_trade.SellUpdate(id=1, sellDate=None, sellLevel="STOP_LOSS_SELL")
    assert update.sellLevel == "STOP_LOSS_SELL"


@pytest.mark.parametrize("kind,value", [("PRICE", 0), ("PRICE", 1.5), ("PRICE", 2147483648),
                                        ("RATE", -10), ("RATE", 101), ("RATE", True), ("RATE", "10")])
def test_invalid_stop_loss(kind, value):
    with pytest.raises(ValidationError):
        manual_trade.StopLossRule(type="STOP_LOSS", subValue1=kind, subValue2=value)
