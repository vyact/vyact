import json
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException, Request
from error_responses import http_exception_handler
from pydantic import ValidationError

from services.stock_analysis.api_settings import MarketApiSettings
from routers import stock_accounts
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
        "tradeQuarterlyItems": [{"psId": 9, "brokerageApiId": 3, "sbses": [{"id": 1, "sectorName": "증권", "avg30P": 56212, "other": "hidden"}]}],
    }})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    result = await manual_trade.accounts()
    request.assert_awaited_once_with("/api/s/trade/searchTradeQuarterly", {
        "strategy": "MANUAL", "brokerageApiId": 0, "needBrokerage": True,
    })
    assert result == {"accounts": [{"id": 3, "accountName": "Test"}], "strategies": [
        {"psId": 9, "brokerageApiId": 3, "positions": [{"id": 1, "sectorName": "증권", "avg30P": 56212}]},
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


@pytest.mark.asyncio
async def test_quarterly_portfolio_and_stop(monkeypatch):
    request = AsyncMock(return_value={"code": 200, "result": {
        "brokerageApis": [{"id": 2, "appSecret": "hidden"}],
        "tradeQuarterlyItems": [{"psId": 3, "brokerageApiId": 2, "quarter": 4, "status": "RUNNING",
                                 "sbses": [{"byProgram": "Y", "sectorName": "통신"}]}],
    }})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    await manual_trade.accounts("BACK_TEST")
    assert request.await_args.args[1]["showFinished"] is False
    portfolio = await manual_trade.accounts("BACK_TEST", show_finished=True, brokerage_id=2)
    assert request.await_args.args[1] == {
        "strategy": "BACK_TEST", "brokerageApiId": 2, "needBrokerage": True, "showFinished": True,
    }
    assert portfolio["accounts"] == [{"id": 2}]
    assert portfolio["strategies"][0]["quarter"] == 4
    assert portfolio["strategies"][0]["positions"] == [{"byProgram": "Y", "sectorName": "통신"}]
    await manual_trade.stop_session(3, quarterly=True)
    assert request.await_args_list[-2].args[1]["strategy"] == "BACK_TEST"
    assert request.await_args.args[1] == {"psId": 3, "status": "STOP"}


@pytest.mark.asyncio
async def test_quarterly_buy_checks_account_and_eligible_positions(monkeypatch):
    row = {"id": 12, "status": "RUNNING", "endBuyDate": "2026-01-02"}
    strategy = {"psId": 9, "brokerageApiId": 2, "status": "STOP",
                "positions": [row, {**row, "id": 15, "startSellDate": "2026-02-02"}]}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": [strategy]}))
    request = AsyncMock(return_value={"code": 200})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    payload = {"psId": 9, "brokerageApiId": 2, "amount": 100000}
    for invalid in ({"positionIds": [15]}, {"positionIds": [12], "brokerageApiId": 3}):
        with pytest.raises(HTTPException):
            await manual_trade.additional_buy(manual_trade.AdditionalBuy(**{**payload, **invalid}))
    request.assert_not_called()
    await manual_trade.additional_buy(manual_trade.AdditionalBuy(**payload, positionIds=[12]))
    request.assert_awaited_once_with("/api/s/trade/additionalBuy", payload, "PUT")
    strategy["status"] = "FINISH"
    with pytest.raises(HTTPException):
        await manual_trade.additional_buy(manual_trade.AdditionalBuy(**payload, positionIds=[12]))


@pytest.mark.asyncio
async def test_quarterly_conditions_only_for_registered_strategy(monkeypatch):
    item = {"psId": 3, "brokerageApiId": 1, "status": "RUNNING", "quarter": 4, "turnoverLimitRate": 20}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": [item]}))
    request = AsyncMock(return_value={"result": {"tradeQuarterlyItems": [item]}})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    form = manual_trade.QuarterlyConditions(
        psId=3, brokerageApiId=1, quarter=4, buyDate="2026-03-30", sellDate="2026-05-15", itemCnt=15,
        minTradingValue=100000000, maxBudget=20000000, maxStockBudget=2000000,
        buyConditions=[{"type": "BUY_OP"}], sellConditions=[{"type": "UP_RATE_OP_ON_BUY_DATE", "subValue1": "90"}])
    with pytest.raises(HTTPException):
        await manual_trade.update_quarterly(form)
    request.assert_not_called()
    item["status"] = "REGISTER"
    await manual_trade.update_quarterly(form)
    request.assert_awaited_once_with("/api/s/trade/applyStrategyCondition",
                                     {**form.model_dump(mode="json"), "quarter": 4, "turnoverLimitRate": 20})


@pytest.mark.asyncio
async def test_additional_buy_put_uses_json(monkeypatch):
    payload = {"psId": 2, "brokerageApiId": 3, "amount": 1000000}
    monkeypatch.setattr(vyvow_stock, "load_api_settings", AsyncMock(return_value=MarketApiSettings(baseUrl="https://feed.invalid")))
    monkeypatch.setattr(vyvow_stock, "read_token", AsyncMock(return_value="mock-token"))

    async def handle(request):
        assert request.method == "PUT"
        assert str(request.url) == "https://feed.invalid/api/s/trade/additionalBuy"
        assert json.loads(request.content) == payload
        return httpx.Response(200, json={"code": 200})

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw))
    await vyvow_stock.request_stock("/api/s/trade/additionalBuy", payload, "PUT")


@pytest.mark.asyncio
async def test_create_quarterly_checks_account_and_schedule(monkeypatch):
    portfolio = {"accounts": [{"id": 2}], "schedules": [{"quarter": 3}]}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value=portfolio))
    registered = {"psId": 17, "brokerageApiId": 2, "quarter": 3, "status": "REGISTER"}
    request = AsyncMock(return_value={"result": {"tradeQuarterlyItems": [registered]}})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    form = manual_trade.NewQuarterlyStrategy(
        brokerageApiId=2, quarter=3, buyDate="2026-11-17", sellDate="2027-03-30", itemCnt=15,
        minTradingValue=100000000, maxBudget=76130000, maxStockBudget=50000000, turnoverLimitRate=20,
        buyConditions=[{"type": "BUY_OP"}], sellConditions=[])
    for change in ({"quarter": 4}, {"brokerageApiId": 3}):
        with pytest.raises(HTTPException):
            await manual_trade.create_quarterly(form.model_copy(update=change))
    request.assert_not_called()
    assert await manual_trade.create_quarterly(form) == {"psId": 17, "updated": True}
    request.assert_awaited_once_with("/api/s/trade/applyStrategyCondition", form.model_dump(mode="json"))
    assert request.await_args.args[1]["psId"] == 0


@pytest.mark.asyncio
async def test_clear_transactions_requires_explicit_global_scope(monkeypatch):
    with pytest.raises(ValidationError):
        manual_trade.ClearTransactions(scope="account")
    request = AsyncMock(return_value={"code": 200})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    assert await manual_trade.clear_transactions() == {"acknowledged": True}
    request.assert_awaited_once_with("/api/s/trade/truncateTx", {}, "DELETE")


@pytest.mark.asyncio
async def test_quarterly_sales_send_only_changed_active_positions(monkeypatch):
    original = {"id": 4, "sellDate": "2027-03-30", "sellLevel": "DEPEND_ON_DATE"}
    changed = {**original, "id": 5, "sellDate": "2027-03-29", "sellLevel": "SAFE_SELL"}
    item = {"psId": 9, "brokerageApiId": 2, "status": "STOP", "positions": [
        original, {**original, "id": 5}, {**original, "id": 6, "status": "FINISH"}]}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": [item]}))
    request = AsyncMock(return_value={"code": 200})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    for invalid in (6, 7):
        with pytest.raises(HTTPException):
            await manual_trade.change_quarterly_sales(manual_trade.QuarterlySellChanges(
                psId=9, brokerageApiId=2, sbses=[changed, {**changed, "id": invalid}]))
    request.assert_not_called()
    await manual_trade.change_quarterly_sales(manual_trade.QuarterlySellChanges(
        psId=9, brokerageApiId=2, sbses=[original, changed]))
    request.assert_awaited_once_with("/api/s/trade/changeSbses", {"psId": 9, "sbses": [changed]})


@pytest.mark.asyncio
async def test_adjust_prices_checks_strategy(monkeypatch):
    item = {"psId": 9, "brokerageApiId": 2, "status": "REGISTER"}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": [item]}))
    request = AsyncMock(return_value={"result": {"tradeQuarterlyItems": [item]}})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    target = manual_trade.QuarterlyTarget(psId=9, brokerageApiId=2)
    with pytest.raises(HTTPException):
        await manual_trade.adjust_quarterly_prices(target)
    request.assert_not_called()
    item["status"] = "STOP"
    await manual_trade.adjust_quarterly_prices(target)
    request.assert_awaited_once_with("/api/s/trade/adjustCp", {"psId": 9}, "GET")


@pytest.mark.asyncio
async def test_register_stocks_only_for_registered_quarterly_strategy(monkeypatch):
    item = {"psId": 9, "brokerageApiId": 2, "status": "RUNNING"}
    monkeypatch.setattr(manual_trade, "accounts", AsyncMock(return_value={"strategies": [item]}))
    request = AsyncMock(return_value={"result": {"tradeQuarterlyItems": [item]}})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    target = manual_trade.QuarterlyTarget(psId=9, brokerageApiId=2)
    with pytest.raises(HTTPException):
        await manual_trade.register_quarterly_stocks(target)
    request.assert_not_called()
    item["status"] = "REGISTER"
    assert await manual_trade.register_quarterly_stocks(target) == {"updated": True}
    request.assert_awaited_once_with("/api/s/trade/registerSbses", {"psId": 9})


@pytest.mark.asyncio
async def test_brokerage_search_and_switch(monkeypatch):
    request = AsyncMock(return_value={"result": [{"id": 1, "account": "123", "appSecret": "private", "authKey": "private"}]})
    monkeypatch.setattr(vyvow_stock, "request_stock", request)
    query = stock_accounts.AccountSearch(searchVal="123")
    assert await stock_accounts.stock_accounts(query) == [{"id": 1, "account": "123", "adminUser": {}}]
    request.assert_awaited_once_with("/api/s/account/searchBrokerages", {"includeTest": False, "searchVal": "123"})
    await stock_accounts.switch_account(stock_accounts.AccountSwitch(brokerageId=1, test=False, enabled=False))
    request.assert_awaited_with("/api/s/account/modifyBrokerageSwitch", {"brokerageId": 1, "test": False, "yn": "N"}, "PUT")


@pytest.mark.asyncio
async def test_brokerage_edit_preserves_secrets_and_rejects_duplicate(monkeypatch):
    existing = {"id": 1, "account": "123", "type": "LS", "appKey": "key", "appSecret": "secret",
                "fixedDepositAmt": 600, "fixedWithdrawalAmt": 30}
    request = AsyncMock(return_value={"result": [existing]})
    monkeypatch.setattr(vyvow_stock, "request_stock", request)
    form = stock_accounts.BrokerageForm(id=1, account="123", accountName="alias", type="LS", isTest="N",
                                        isActive="Y", appKey="", appSecret="", expireDate="2027-01-01", feeRate=0.015)
    assert await stock_accounts.save_brokerage(form) == {"updated": True}
    path, payload = request.await_args.args
    assert path == "/api/s/account/applyBrokerage"
    assert existing.items() <= payload.items()
    request.reset_mock()
    with pytest.raises(HTTPException) as duplicate:
        await stock_accounts.save_brokerage(form.model_copy(update={"id": None}))
    assert duplicate.value.status_code == 412
    assert request.await_count == 1


@pytest.mark.asyncio
async def test_daily_memo_does_not_clear_amounts(monkeypatch):
    request = AsyncMock(return_value={})
    monkeypatch.setattr(vyvow_stock, "request_stock", request)
    await stock_accounts.save_entry(stock_accounts.EditEntry(id=5, memo="updated"))
    request.assert_awaited_once_with("/api/s/account/saveDailyDetailMemo", {"id": 5, "memo": "updated"})
    with pytest.raises(ValidationError):
        stock_accounts.EditEntry(id=5, memo="", depositAmount=-1)


@pytest.mark.asyncio
async def test_quarterly_timeseries(monkeypatch):
    query = {"stockIds": [5], "startDate": "2026-11-17", "endDate": "2027-03-30"}
    row = {"stocksId": 5, "adjCp": 1020, "adjHp": 1040}
    request = AsyncMock(return_value={"result": {"timeseriesMap": {"2026-11-17": [{**row, "extra": 2}]}}})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    parsed = manual_trade.QuarterlyTimeseries(**query)
    assert await manual_trade.quarterly_timeseries(parsed) == {"2026-11-17": [row]}
    request.assert_awaited_once_with("/api/s/backtest/searchTimeseries", query)
    request.return_value = {"result": {}}
    with pytest.raises(HTTPException) as error:
        await manual_trade.quarterly_timeseries(parsed)
    assert error.value.status_code == 502
    for override in ({"stockIds": []}, {"endDate": "2025-01-01"}):
        with pytest.raises(ValidationError):
            manual_trade.QuarterlyTimeseries(**{**query, **override})


@pytest.mark.parametrize("period", ["5", "10", "20", "30", "60"])
def test_moving_average_sell_conditions(period):
    rule = {"type": "BELOW_MA", "subValue1": period}
    manual = manual_trade.Strategy(**{**STRATEGY, "sellConditions": [rule]})
    quarterly = manual_trade.QuarterlyConditions(
        psId=3, brokerageApiId=1, quarter=4, buyDate="2026-03-30", sellDate="2026-05-15", itemCnt=15,
        minTradingValue=100000000, maxBudget=20000000, maxStockBudget=2000000,
        buyConditions=[{"type": "BUY_OP"}], sellConditions=[rule])
    for form in (manual, quarterly):
        assert form.model_dump(mode="json")["sellConditions"] == [rule]
    with pytest.raises(ValidationError):
        manual_trade.MovingAverageRule(type="BELOW_MA", subValue1="15")


def test_below_ma_sell_level():
    update = manual_trade.SellUpdate(id=1, sellDate=None, sellLevel="BELOW_MA_SELL")
    assert update.model_dump(mode="json")["sellLevel"] == "BELOW_MA_SELL"


@pytest.mark.asyncio
@pytest.mark.parametrize("message, expected_code", [
    ("이미 진행 중입니다.", "trade_api_error"),
    ("<html>Bad Gateway</html>", "upstream_error"),
    (None, "upstream_error"),
])
async def test_manual_trade_error_message(monkeypatch, message, expected_code):
    monkeypatch.setattr(vyvow_stock, "read_token", AsyncMock(return_value="mock-token"))
    monkeypatch.setattr(vyvow_stock, "load_api_settings", AsyncMock(return_value=MarketApiSettings(baseUrl="https://feed.invalid")))
    client = httpx.AsyncClient
    transport = httpx.MockTransport(lambda _: httpx.Response(500, json={"code": 500, "message": message, "debug": "private"}))
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=transport, **kw))
    with pytest.raises(HTTPException) as error:
        await manual_trade.apply(manual_trade.Strategy(**STRATEGY))
    response = await http_exception_handler(Request({"type": "http"}), error.value)
    payload = json.loads(response.body)
    assert response.status_code == 502
    assert payload["code"] == expected_code
    assert payload["params"] == ({"message": message} if expected_code == "trade_api_error" else {})


@pytest.mark.asyncio
async def test_transaction_history_size_is_forwarded(monkeypatch):
    request = AsyncMock(return_value={"result": []})
    monkeypatch.setattr(manual_trade, "request_stock", request)
    await manual_trade.transactions(manual_trade.Transactions(sbsIds=[13], size=600))
    assert request.await_args.args[1]["size"] == 600
    with pytest.raises(ValidationError):
        manual_trade.Transactions(sbsIds=[13], size=0)
