"""Vyvow manual and quarterly strategies. Only expose fields used by the stock workspace."""
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, PositiveInt, StrictFloat, StrictInt, model_validator

from services.vyvow_stock import TRADE, request_stock


class Transactions(BaseModel):
    size: PositiveInt | None = None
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


class MovingAverageRule(BaseModel):
    type: Literal["BELOW_MA"]
    subValue1: Literal["5", "10", "20", "30", "60"]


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
    sellConditions: list[SellRule | StopLossRule | MovingAverageRule] = Field(max_length=4)

    @model_validator(mode="after")
    def validate_rules(self):
        if not self.sellDate and not self.sellConditions:
            raise ValueError("Missing exit")
        validate_conditions(self)
        return self


BROKERAGE_FIELDS = "id accountName type feeRate isTest ordAbleAmt allowedAmt balEvalAmt outAbleAmt fixedDepositAmt fixedWithdrawalAmt"


def fields(item: dict, names: str) -> dict:
    return {key: item[key] for key in names.split() if key in item}


async def accounts(strategy_type: Literal["MANUAL", "BACK_TEST"] = "MANUAL", *,
                   show_finished: bool = False, brokerage_id: int = 0) -> dict:
    payload = await request_stock(TRADE + "searchTradeQuarterly", {
        "strategy": strategy_type, "needBrokerage": True, "brokerageApiId": brokerage_id,
        **({"showFinished": show_finished} if strategy_type == "BACK_TEST" else {}),
    })
    try:
        result = payload["result"]
        strategies = []
        strategy_fields = "psId brokerageApiId status memo"
        if strategy_type == "BACK_TEST":
            strategy_fields += (" detailStrategy turnoverLimitRate quarter buyDate sellDate elapsedDays maxBudget maxStockBudget spiOp spiEndOp "
                                "daqOp daqEndOp spiOpPbr spiCpPbr daqOpPbr daqCpPbr")
        for strategy in result.get("tradeQuarterlyItems") or []:
            positions = [fields(row, "id stocksId stocksName stocksNameEn stocksNo status buyDate sellDate "
                                     "byProgram stocksType sectorName ranking usingTtP buyProvisionalTtP sellProvisionalTtVol "
                                     "assignedTtP buyTtP sellTtP buyTtVol sellTtVol lastP op avg5P avg10P avg20P avg30P avg60P detailStrategy "
                                     "startBuyDate endBuyDate startSellDate endSellDate sellLevel")
                         for row in strategy.get("sbses") or []]
            strategies.append({**fields(strategy, strategy_fields), "positions": positions})
        return {
            "accounts": [fields(row, BROKERAGE_FIELDS)
                         for row in result["brokerageApis"]],
            "strategies": strategies,
            **({"schedules": [fields(row, "quarter buyDate sellDate")
                              for row in result.get("tradeQuarterlySchedules") or []]}
               if strategy_type == "BACK_TEST" else {}),
        }
    except (AttributeError, KeyError, TypeError):
        raise HTTPException(502) from None


class QuarterlyTimeseries(BaseModel):
    stockIds: list[PositiveInt] = Field(min_length=1)
    startDate: date
    endDate: date

    @model_validator(mode="after")
    def validate_dates(self):
        if self.startDate > self.endDate:
            raise ValueError("Invalid trading period")
        return self


async def quarterly_timeseries(query: QuarterlyTimeseries) -> dict:
    payload = await request_stock("/api/s/backtest/searchTimeseries", query.model_dump(mode="json"))
    try:
        series = payload["result"]["timeseriesMap"]
        return {day: [fields(row, "stocksId adjCp adjHp") for row in rows]
                for day, rows in series.items()}
    except (AttributeError, KeyError, TypeError):
        raise HTTPException(502) from None


async def transactions(query: Transactions) -> list:
    payload = await request_stock(TRADE + "searchTx", query.model_dump(exclude_none=True))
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
    sellLevel: Literal["DEPEND_ON_DATE", "SAFE_SELL", "STOP_LOSS_SELL", "BELOW_MA_SELL", "MODERATE_SELL", "IMMEDIATELY_SELL"]


class SellStrategy(BaseModel):
    psId: PositiveInt
    sbses: list[SellUpdate] = Field(min_length=1)


class Memo(BaseModel):
    psId: PositiveInt
    memo: str = Field(max_length=10000)


async def stop_session(ps_id: int, *, quarterly: bool = False) -> dict:
    portfolio = await accounts("BACK_TEST" if quarterly else "MANUAL")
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


class QuarterlyTarget(BaseModel):
    psId: PositiveInt
    brokerageApiId: PositiveInt

    async def current(self, statuses: tuple[str, ...]) -> dict:
        portfolio = await accounts("BACK_TEST")
        for item in portfolio["strategies"]:
            if (item.get("psId") == self.psId and item.get("brokerageApiId") == self.brokerageApiId
                    and item.get("status") in statuses):
                return item
        raise HTTPException(409)


class AdditionalBuy(QuarterlyTarget):
    amount: StrictInt = Field(gt=0, le=9007199254740991)
    positionIds: list[PositiveInt] = Field(min_length=1)


async def additional_buy(request: AdditionalBuy) -> dict:
    strategy = await request.current(("RUNNING", "STOP"))
    eligible = [row["id"] for row in strategy["positions"] if row.get("status") == "RUNNING"
                and row.get("endBuyDate") and not row.get("startSellDate")]
    if sorted(eligible) != sorted(request.positionIds):
        raise HTTPException(409)
    result = await request_stock(TRADE + "additionalBuy", request.model_dump(exclude={"positionIds"}), "PUT")
    if result.get("code") != 200:
        raise HTTPException(502)
    return {"updated": True}


class QuarterlySellRule(SellRule):
    type: Literal["UP_RATE_OP_ON_BUY_DATE"]


class QuarterlyConditions(QuarterlyTarget):
    quarter: int = Field(ge=1, le=4)
    buyDate: date
    sellDate: date
    itemCnt: PositiveInt = Field(le=2147483647)
    minTradingValue: int = Field(ge=100000000, le=2147483647)
    maxBudget: PositiveInt = Field(le=9007199254740991)
    maxStockBudget: PositiveInt = Field(le=9007199254740991)
    buyConditions: list[BuyRule] = Field(min_length=1, max_length=4)
    sellConditions: list[QuarterlySellRule | StopLossRule | MovingAverageRule] = Field(max_length=3)

    @model_validator(mode="after")
    def validate_rules(self):
        validate_conditions(self)
        return self


def validate_conditions(form: Strategy | QuarterlyConditions) -> None:
    if form.sellDate and form.sellDate < form.buyDate:
        raise ValueError("Invalid dates")
    for rules in (form.buyConditions, form.sellConditions):
        if len({rule.type for rule in rules}) != len(rules):
            raise ValueError("Duplicate conditions")


async def update_quarterly(request: QuarterlyConditions) -> dict:
    strategy = await request.current(("REGISTER",))
    data = {**request.model_dump(mode="json"), **fields(strategy, "turnoverLimitRate")}
    result = await request_stock(TRADE + "applyStrategyCondition", data)
    if not any(item.get("psId") == request.psId and item.get("status") == "REGISTER"
               for item in (result.get("result") or {}).get("tradeQuarterlyItems", [])):
        raise HTTPException(502)
    return {"updated": True}


class NewQuarterlyStrategy(QuarterlyConditions):
    psId: Literal[0] = 0
    turnoverLimitRate: Literal[5, 10, 15, 20, 25, 30, 100]


async def create_quarterly(request: NewQuarterlyStrategy) -> dict:
    portfolio = await accounts("BACK_TEST")
    if not any(account["id"] == request.brokerageApiId for account in portfolio["accounts"]):
        raise HTTPException(409)
    if not any(item["quarter"] == request.quarter for item in portfolio["schedules"]):
        raise HTTPException(409)
    result = await request_stock(TRADE + "applyStrategyCondition", request.model_dump(mode="json"))
    for item in (result.get("result") or {}).get("tradeQuarterlyItems") or []:
        if (item.get("psId", 0) > 0 and item.get("status") == "REGISTER"
                and item.get("brokerageApiId") == request.brokerageApiId and item.get("quarter") == request.quarter):
            return {"psId": item["psId"], "updated": True}
    raise HTTPException(502)


class ClearTransactions(BaseModel):
    scope: Literal["ALL_USERS_ALL_STRATEGIES"]


async def clear_transactions() -> dict:
    result = await request_stock(TRADE + "truncateTx", {}, "DELETE")
    if result.get("code") != 200:
        raise HTTPException(502)
    # Vyvow returns the same response when the caller lacks permission.
    return {"acknowledged": True}


async def register_quarterly_stocks(target: QuarterlyTarget) -> dict:
    await target.current(("REGISTER",))
    result = await request_stock(TRADE + "registerSbses", {"psId": target.psId})
    return verify_quarterly_result(result, target.psId)


async def adjust_quarterly_prices(target: QuarterlyTarget) -> dict:
    await target.current(("RUNNING", "STOP", "FINISH"))
    result = await request_stock(TRADE + "adjustCp", {"psId": target.psId}, "GET")
    return verify_quarterly_result(result, target.psId)


def verify_quarterly_result(result: dict, ps_id: int) -> dict:
    if not any(item.get("psId") == ps_id for item in (result.get("result") or {}).get("tradeQuarterlyItems") or []):
        raise HTTPException(502)
    return {"updated": True}


class QuarterlySellChanges(QuarterlyTarget):
    sbses: list[SellUpdate] = Field(min_length=1)


async def change_quarterly_sales(request: QuarterlySellChanges) -> dict:
    strategy = await request.current(("REGISTER", "RUNNING", "STOP"))
    active = {row["id"]: row for row in strategy["positions"] if row.get("status") != "FINISH"}
    changes = []
    for edit in request.sbses:
        row = active.pop(edit.id, None)
        if not row or not edit.sellDate or edit.sellDate.isoformat() < (row.get("buyDate") or ""):
            raise HTTPException(409)
        change = edit.model_dump(mode="json")
        if row.get("sellDate") != change["sellDate"] or row.get("sellLevel") != edit.sellLevel:
            changes.append(change)
    if changes:
        await request_stock(TRADE + "changeSbses", {"psId": request.psId, "sbses": changes})
    return {"updated": True}
