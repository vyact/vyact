"""Vyvow brokerage management. Only return display fields to the renderer."""
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, NonNegativeInt, PositiveInt, SecretStr, StrictBool

from services import manual_trade, vyvow_stock

router = APIRouter(prefix="/stock/accounts")
ACCOUNT = "/api/s/account/"


class AccountSearch(BaseModel):
    includeTest: bool = False
    searchVal: str = Field(default="", max_length=200)


class AccountSwitch(BaseModel):
    brokerageId: PositiveInt
    test: StrictBool
    enabled: StrictBool


@router.post("")
async def stock_accounts(query: AccountSearch):
    result = await vyvow_stock.request_stock(ACCOUNT + "searchBrokerages", query.model_dump())
    names = manual_trade.BROKERAGE_FIELDS + " account isActive expireDate memo"
    return [{**manual_trade.fields(row, names),
             "adminUser": manual_trade.fields(row.get("adminUser") or {}, "loginId name")}
            for row in result["result"]]


@router.put("/switch")
async def switch_account(change: AccountSwitch):
    await vyvow_stock.request_stock(ACCOUNT + "modifyBrokerageSwitch", {
        "brokerageId": change.brokerageId, "test": change.test, "yn": "Y" if change.enabled else "N",
    }, "PUT")
    return {"updated": True}


@router.post("/assets")
async def refresh_all_assets():
    await vyvow_stock.request_stock(ACCOUNT + "updateAsset", {}, "GET")
    return {"updated": True}


class BrokerageForm(BaseModel):
    id: PositiveInt | None = None
    type: Literal["LS", "KIS", "KIWOOM", "TOSS"]
    account: str = Field(min_length=1)
    accountName: str = Field(min_length=1)
    feeRate: float = Field(ge=0, allow_inf_nan=False)
    expireDate: date
    isTest: Literal["Y", "N"]
    isActive: Literal["Y", "N"]
    appKey: SecretStr
    appSecret: SecretStr


@router.post("/save")
async def save_brokerage(form: BrokerageForm):
    # Vyvow upserts by broker and number even when an unrelated id is supplied.
    result = await vyvow_stock.request_stock(ACCOUNT + "searchBrokerages", {"includeTest": True, "searchVal": ""})
    current = None
    for row in result["result"]:
        if form.id and row["id"] == form.id:
            current = row
        elif row["type"] == form.type and row["account"] == form.account:
            raise HTTPException(412)
    if form.id and not current:
        raise HTTPException(404)
    data = form.model_dump(mode="json", exclude_none=True)
    for key in ("appKey", "appSecret"):
        data[key] = getattr(form, key).get_secret_value().strip() or (current or {}).get(key)
        if not data[key]:
            raise HTTPException(422)
    for key in ("fixedDepositAmt", "fixedWithdrawalAmt"):
        data[key] = (current or {}).get(key, 0)
    if not current:
        for key in ("saveAmt", "withdrawalAmt", "depositReceived", "depositTtAmt", "profitRate",
                    "ordAbleAmt", "outAbleAmt", "invstOrgAmt", "balEvalAmt"):
            data[key] = 0
    await vyvow_stock.request_stock(ACCOUNT + "applyBrokerage", data)
    return {"updated": True}


class AccountMemo(BaseModel):
    id: PositiveInt
    memo: str


@router.post("/memo")
async def save_memo(change: AccountMemo):
    await vyvow_stock.request_stock(ACCOUNT + "saveMemo", change.model_dump())
    return {"updated": True}


class HistoryQuery(BaseModel):
    brokerageApiId: PositiveInt
    detailType: Literal["ALL", "DEPOSIT", "WITHDRAW"]
    startDate: date | None = None
    endDate: date | None = None


@router.post("/history")
async def history(query: HistoryQuery):
    result = await vyvow_stock.request_stock(ACCOUNT + "searchBrokerageDetail", query.model_dump(mode="json"))
    return [manual_trade.fields(row, "id createdAt depositAmount withdrawalAmount memo") for row in result["result"]]


class NewEntry(BaseModel):
    brokerageApiId: PositiveInt
    createdAt: date
    depositAmount: NonNegativeInt
    withdrawalAmount: NonNegativeInt
    memo: str


class EditEntry(AccountMemo):
    depositAmount: NonNegativeInt | None = None
    withdrawalAmount: NonNegativeInt | None = None


@router.post("/entry")
async def save_entry(entry: NewEntry | EditEntry):
    await vyvow_stock.request_stock(ACCOUNT + "saveDailyDetailMemo", entry.model_dump(mode="json", exclude_none=True))
    return {"updated": True}
