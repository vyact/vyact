"""Local settings endpoints; saved tokens are never returned to the renderer."""
from typing import Literal

from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel, SecretStr

from routers import stock_accounts
from services import backtest, investor_trends, manual_trade, vyvow_stock
from services.vyvow_credentials import read_token, save_token
from services.vyvow_ledger import LedgerEntry, LedgerQuery, request_api, save_entry, search_ledger

router = APIRouter(prefix="/vyvow")


class TokenRequest(BaseModel):
    token: SecretStr


@router.get("/token")
async def token_status():
    return {"has_token": bool(await read_token())}


@router.put("/token")
async def update_token(request: TokenRequest):
    token = request.token.get_secret_value().strip()
    await save_token(token)
    return {"has_token": bool(token)}


@router.post("/ledger/search")
async def search_household_ledger(query: LedgerQuery):
    return await search_ledger(query)


@router.put("/ledger")
async def save_household_entry(entry: LedgerEntry):
    return await save_entry(entry)


@router.delete("/ledger/{entry_id}")
async def delete_household_entry(entry_id: int = Path(gt=0)):
    await request_api("DELETE", "deleteHLedger", params={"hLedgerId": entry_id})
    return {"deleted": True}


@router.post("/investor-trends")
async def investor_flows(query: investor_trends.TrendQuery):
    return await investor_trends.search(query)


class IndexForecastQuery(BaseModel):
    indexType: Literal["MSCI", "MARKET_CAP"]
    rebalancingPeriod: Literal["02", "03", "05", "08", "09", "11"]


@router.post("/stock/index-forecast")
async def index_forecast(query: IndexForecastQuery):
    msci = query.indexType == "MSCI"
    if msci != (query.rebalancingPeriod in ("02", "05", "08", "11")):
        raise HTTPException(422)
    payload = await vyvow_stock.request_stock(vyvow_stock.FORECAST_PATH, query.model_dump(), timeout=120)
    result = payload.get("result") or {}
    group = result.get("msci" if msci else "mc") or {}
    keys = ("msciOutItems", "msciInItems") if msci else ("totalItems", "bigMcItems", "middleMcItems")
    if not all(isinstance(group.get(key), list) for key in keys):
        raise HTTPException(502)
    return result


@router.get("/stock/futures-expiry")
async def futures_expiry():
    payload = await vyvow_stock.request_stock("/api/s/nothing", {}, "GET")
    return ((payload.get("result") or {}).get("futureDate") or {}).get("expirationDate")


@router.post("/stock/backtest/conditions")
async def save_backtest_condition(query: backtest.ConditionRequest):
    return await backtest.save_condition(query)


@router.get("/stock/backtest/conditions")
async def backtest_conditions():
    return await backtest.saved_conditions()


@router.post("/stock/backtest")
async def stock_backtest(query: backtest.BacktestQuery, defaults: bool = False,
                         refresh: str | None = Query(None, pattern=r"^(all|[0-9]{4}Q[1-4])$")):
    return await backtest.simulate(query, defaults, refresh)


@router.get("/stock/sector-ranks")
async def sector_ranks(weight: Literal["MARKET_CAP", "EQUAL"]):
    return await investor_trends.sector_ranks(weight)


@router.post("/stock/rank")
async def stock_rank(query: investor_trends.RankQuery):
    return await investor_trends.rankings(query)


@router.get("/stock/quarterly")
async def quarterly_strategies(showFinished: bool = False, brokerageApiId: int = Query(0, ge=0)):
    return await manual_trade.accounts("BACK_TEST", show_finished=showFinished, brokerage_id=brokerageApiId)


@router.post("/stock/quarterly/timeseries")
async def quarterly_timeseries(request: manual_trade.QuarterlyTimeseries):
    return await manual_trade.quarterly_timeseries(request)


@router.post("/stock/quarterly/stop/{ps_id}")
async def stop_quarterly_strategy(ps_id: int = Path(gt=0)):
    return await manual_trade.stop_session(ps_id, quarterly=True)


router.include_router(stock_accounts.router)


@router.get("/stock/manual")
async def manual_accounts():
    return await manual_trade.accounts()


@router.post("/stock/manual/transactions")
async def manual_transactions(query: manual_trade.Transactions):
    return await manual_trade.transactions(query)


@router.post("/stock/manual/strategy")
async def manual_strategy(strategy: manual_trade.Strategy):
    return await manual_trade.apply(strategy)


@router.post("/stock/manual/assets/{brokerage_id}")
async def refresh_assets(brokerage_id: int = Path(gt=0)):
    await vyvow_stock.request_stock("/api/s/account/updateAsset", {"brokerageId": brokerage_id}, "GET")
    return {"updated": True}


@router.get("/stock/monthly/{symbol}")
async def monthly_trend(symbol: str):
    stocks_id = {"KS11": 3429, "KQ11": 3430}.get(symbol)
    is_index = stocks_id is not None
    if stocks_id is None:
        stocks_id = next((item.get("id") for item in await manual_trade.stocks()
                          if item.get("stocksNo") == symbol), None)
        if not stocks_id:
            return []
    payload = await vyvow_stock.request_stock("/api/s/searchMarketTrend", {"stocksId": stocks_id}, "GET")
    rows = payload.get("result")
    if not isinstance(rows, list) or any(
        not isinstance(row, dict) or not isinstance(row.get("createdAt"), str)
        or not isinstance(row.get("cp"), (int, float)) for row in rows
    ):
        raise HTTPException(502)
    prices = []
    for row in rows:
        price = {"day": row["createdAt"], "close": row["cp"]}
        if is_index:
            price.update({key: row[key] for key in ("pbr", "minPbr", "maxPbr", "avgPbr")
                          if isinstance(row.get(key), (int, float)) and row[key] > 0})
        prices.append(price)
    return prices


@router.get("/stock/manual/stocks")
async def manual_stocks():
    return await manual_trade.stocks()


@router.post("/stock/manual/sell")
async def change_sell_strategy(request: manual_trade.SellStrategy):
    await vyvow_stock.request_stock(manual_trade.TRADE + "changeSbses", request.model_dump(mode="json"))
    return {"updated": True}


@router.post("/stock/manual/memo")
async def change_memo(request: manual_trade.Memo):
    await vyvow_stock.request_stock(manual_trade.TRADE + "saveMemo", request.model_dump())
    return {"updated": True}


@router.post("/stock/manual/stop/{ps_id}")
async def stop_manual_session(ps_id: int = Path(gt=0)):
    return await manual_trade.stop_session(ps_id)


@router.post("/stock/manual/sync-purchase")
async def sync_manual_purchase(request: manual_trade.PurchaseSync):
    return await manual_trade.sync_purchase(request)


@router.put("/stock/quarterly/additional-buy")
async def quarterly_additional_buy(request: manual_trade.AdditionalBuy):
    return await manual_trade.additional_buy(request)


@router.post("/stock/quarterly/conditions")
async def quarterly_conditions(request: manual_trade.QuarterlyConditions):
    return await manual_trade.update_quarterly(request)


@router.post("/stock/quarterly/create")
async def create_quarterly_strategy(request: manual_trade.NewQuarterlyStrategy):
    return await manual_trade.create_quarterly(request)


@router.delete("/stock/quarterly/transactions")
async def clear_transactions(confirmation: manual_trade.ClearTransactions):
    return await manual_trade.clear_transactions()


@router.post("/stock/quarterly/adjust-prices")
async def adjust_quarterly_prices(target: manual_trade.QuarterlyTarget):
    return await manual_trade.adjust_quarterly_prices(target)


@router.post("/stock/quarterly/sell")
async def change_quarterly_sales(request: manual_trade.QuarterlySellChanges):
    return await manual_trade.change_quarterly_sales(request)


@router.post("/stock/quarterly/re-register")
async def register_quarterly_stocks(target: manual_trade.QuarterlyTarget):
    return await manual_trade.register_quarterly_stocks(target)


@router.get("/stock/market-flows")
async def market_flows():
    payload = await vyvow_stock.request_stock("/api/s/marketFlows", {}, "GET")
    data = payload["result"]
    return {key: data.get(key) for key in (
        "netTrendYearly", "netTrendMonthly", "netTrendDaily", "investorBaseDate", "investorNetTrends"
    )}


@router.get("/stock/market-deciles")
async def market_deciles():
    payload = await vyvow_stock.request_stock("/api/s/searchDecile", {}, "GET")
    return payload["result"]["decileRows"]
