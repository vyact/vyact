"""Read-only Vyvow backtest requests."""
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator

from services.vyvow_stock import request_stock


class BacktestQuery(BaseModel):
    startYear: int = Field(ge=2019, le=date.today().year)
    startQuarter: int = Field(ge=1, le=4)
    pickQuarter: int = Field(ge=1, le=4)
    market: Literal["ALL", "KOSPI", "KOSDAQ"]
    mc: Literal["TOP", "BOTTOM"]
    mcValue: float = Field(gt=0, le=100)
    adjustedBuyDays: int = Field(ge=0, le=15)
    adjustedSellDays: int = Field(ge=-15, le=90)
    filter1: list[Literal["GPA", "ROE", "OOE", "OPR", "GPR", "OGR", "PBR", "PER"]] = Field(min_length=1, max_length=8)
    finalInvestedStockCount: int = Field(ge=1, le=100)
    minTradingValue: int = Field(ge=0, le=2147483647)
    tradeTimingPoint: Literal["OP", "CP", "HP", "LP", "AVG", "BEST", "WORST"]
    investAmt: int = Field(ge=10000000, le=9007199254740991)
    maxAmtPerStock: int = Field(ge=10000000, le=9007199254740991)
    sameInvestAmt: bool
    turnoverLimitRate: int = Field(ge=0, le=100)
    maxProfitRate: float = Field(gt=0, allow_inf_nan=False)
    slippage: float = Field(ge=0, lt=100)

    @model_validator(mode="after")
    def check_days(self):
        if self.adjustedSellDays > (45, 45, 90, 15)[self.pickQuarter - 1]:
            raise ValueError("Invalid sell day for quarter")
        return self


async def simulate(query: BacktestQuery, defaults: bool):
    action = "simulateAll" if defaults else "simulate"
    payload = await request_stock("/api/s/backtest/" + action, query.model_dump(), timeout=90)
    rows = payload.get("result")
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise HTTPException(502)
    return [row for row in rows if row.get("finalItems") is not None]
