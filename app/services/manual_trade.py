"""Vyvow manual strategies. Only expose fields used by the stock workspace."""
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, PositiveInt, StrictFloat, StrictInt, model_validator

from services.vyvow_stock import request_stock

TRADE = "/api/s/trade/"


class Transactions(BaseModel):
    sbsIds: list[PositiveInt] = Field(min_length=1)
    txStatus: Literal["ALL", "REQ_BUY", "REQ_SELL", "REQ_CANCEL", "DONE_BUY", "DONE_BUY_PARTLY",
                      "DONE_SELL", "DONE_SELL_PARTLY", "DONE_CANCEL"] = "ALL"
    txOrderBy: Literal["CREATED_AT_DESC", "CREATED_AT_ASC", "UPDATED_AT_DESC", "UPDATED_AT_ASC",
                       "PRICE_ASC", "PRICE_DESC"] = "CREATED_AT_DESC"
    txId: str = Field(default="", max_length=100)


class BuyRule(BaseModel):
    type: Literal["BUY_OP", "BUY_CP", "BUY_MORNING", "BUY_AFTERNOON"]
    subValue1: Literal["BUY_DEFENSIVE", "BUY_AGGRESSIVE", ""] = ""
    subValue2: str = Field(default="", pattern=r"^[0-9]{0,9}$")

    @model_validator(mode="after")
    def validate_order(self):
        if self.type in ("BUY_MORNING", "BUY_AFTERNOON") and not (
            self.subValue1 and self.subValue2 and 0 < int(self.subValue2) <= 2147483647 // 60
        ):
            raise ValueError("Missing order parameters")
        return self


class SellRule(BaseModel):
    type: Literal["UP_RATE_ON_BUY_PRICE", "SELL_PRICE"]
    subValue1: str = Field(pattern=r"^[0-9]{1,12}(\.[0-9]+)?$", max_length=20)

    @model_validator(mode="after")
    def validate_price(self):
        if float(self.subValue1) <= 0 or (self.type == "SELL_PRICE" and (
            not self.subValue1.isdigit() or int(self.subValue1) > 2147483647
        )):
            raise ValueError("Invalid target")
        return self


class StopLossRule(BaseModel):
    type: Literal["STOP_LOSS"]
    subValue1: Literal["PRICE", "RATE"]
    subValue2: StrictInt | StrictFloat = Field(gt=0, le=2147483647, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_threshold(self):
        if self.subValue1 == "PRICE" and not isinstance(self.subValue2, int):
            raise ValueError("Expected a whole price")
        if self.subValue1 == "RATE" and self.subValue2 > 100:
            raise ValueError("Invalid loss percentage")
        return self


class Strategy(BaseModel):
    brokerageApiId: PositiveInt
    stocksId: PositiveInt
    modify: Literal["Y", "N"]
    buyDate: date
    sellDate: date | None = None
    budget: PositiveInt = Field(le=9007199254740991)
    buyConditions: list[BuyRule] = Field(min_length=1, max_length=4)
    sellConditions: list[SellRule | StopLossRule] = Field(max_length=3)

    @model_validator(mode="after")
    def validate_rules(self):
        if not self.sellDate and not self.sellConditions:
            raise ValueError("Missing exit")
        if self.sellDate and self.sellDate < self.buyDate:
            raise ValueError("Invalid dates")
        for rules in (self.buyConditions, self.sellConditions):
            if len({rule.type for rule in rules}) != len(rules):
                raise ValueError("Duplicate conditions")
        return self


def fields(item: dict, names: str) -> dict:
    return {key: item[key] for key in names.split() if key in item}


async def accounts() -> dict:
    payload = await request_stock(TRADE + "searchTradeQuarterly", {
        "strategy": "MANUAL", "needBrokerage": True, "brokerageApiId": 0,
    })
    try:
        result = payload["result"]
        strategies = []
        for strategy in result.get("tradeQuarterlyItems") or []:
            positions = [fields(row, "id stocksId stocksName stocksNameEn stocksNo status buyDate sellDate "
                                     "stocksType ranking usingTtP buyProvisionalTtP sellProvisionalTtVol "
                                     "assignedTtP buyTtP sellTtP buyTtVol sellTtVol lastP op detailStrategy "
                                     "startBuyDate endBuyDate startSellDate endSellDate sellLevel")
                         for row in strategy.get("sbses") or []]
            strategies.append({**fields(strategy, "psId brokerageApiId status memo"), "positions": positions})
        return {
            "accounts": [fields(row, "id accountName type feeRate isTest ordAbleAmt allowedAmt balEvalAmt outAbleAmt fixedDepositAmt fixedWithdrawalAmt")
                         for row in result["brokerageApis"]],
            "strategies": strategies,
        }
    except (AttributeError, KeyError, TypeError):
        raise HTTPException(502) from None


async def transactions(query: Transactions) -> list:
    payload = await request_stock(TRADE + "searchTx", query.model_dump())
    if not isinstance(payload.get("result"), list):
        raise HTTPException(502)
    # Vyvow ignores sbsIds when looking up an order number.
    allowed = set(query.sbsIds)
    return [fields(row, "id stocksByStrategyId txId txSubId txType txStatus txP txVol txCP txCVol createdAt updatedAt")
            for row in payload["result"] if row.get("stocksByStrategyId") in allowed]


async def apply(strategy: Strategy) -> dict:
    payload = await request_stock(TRADE + "applyManualCondition", strategy.model_dump(mode="json"))
    if not isinstance(payload.get("result"), int):
        raise HTTPException(502)
    return {"psId": payload["result"]}


async def stocks() -> list:
    payload = await request_stock("/api/vyact/stocks/latest", {"lastUpdatedAt": "1970-01-01T00:00:00"})
    if not isinstance(payload.get("result"), list):
        raise HTTPException(502)
    return [fields(row, "id stocksNo name nameEn") for row in payload["result"]]


class SellUpdate(BaseModel):
    id: PositiveInt
    sellDate: date | None
    sellLevel: Literal["DEPEND_ON_DATE", "SAFE_SELL", "STOP_LOSS_SELL", "MODERATE_SELL", "IMMEDIATELY_SELL"]


class SellStrategy(BaseModel):
    psId: PositiveInt
    sbses: list[SellUpdate] = Field(min_length=1)


class Memo(BaseModel):
    psId: PositiveInt
    memo: str = Field(max_length=10000)


async def stop_session(ps_id: int) -> dict:
    portfolio = await accounts()
    if not any(item.get("psId") == ps_id and item.get("status") == "RUNNING"
               for item in portfolio["strategies"]):
        raise HTTPException(409)
    change = {"psId": ps_id, "status": "STOP"}
    payload = await request_stock(TRADE + "changePsStatus", change)
    if payload.get("code") != 200:
        raise HTTPException(502)
    return change


class PurchaseSync(BaseModel):
    psId: PositiveInt
    sbsId: PositiveInt
    buyTtP: PositiveInt
    assignedTtP: int = Field(ge=0)
    usingTtP: int | None
    buyProvisionalTtP: int | None

    @model_validator(mode="after")
    def validate_excess(self):
        if self.buyTtP <= self.assignedTtP:
            raise ValueError("Purchase must exceed allocation")
        return self


async def sync_purchase(request: PurchaseSync) -> dict:
    payload = await request_stock(TRADE + "syncManualPurchase", request.model_dump())
    if payload.get("code") != 200:
        raise HTTPException(502)
    return {"updated": True}
