"""Local settings endpoints; saved tokens are never returned to the renderer."""
from fastapi import APIRouter, Path
from pydantic import BaseModel, SecretStr

from services import investor_trends, manual_trade, vyvow_stock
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


@router.get("/stock/quarterly")
async def quarterly_strategies():
    return await manual_trade.accounts("BACK_TEST")


@router.post("/stock/quarterly/stop/{ps_id}")
async def stop_quarterly_strategy(ps_id: int = Path(gt=0)):
    return await manual_trade.stop_session(ps_id, quarterly=True)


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
