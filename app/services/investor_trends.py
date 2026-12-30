from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, TypeAdapter, model_validator

from services.vyvow_stock import QUERY_PATH, request_stock


class MarketQuery(BaseModel):
    market: Literal["ALL", "KOSPI", "KOSDAQ"] = "ALL"
    marketCap: Literal["ALL", "MEGA_CAP", "LARGE_CAP", "MID_CAP", "SMALL_CAP", "MICRO_CAP"] = "ALL"
    sectors: list[int] = Field(default_factory=list, max_length=500)


class RankQuery(MarketQuery):
    groupDay: Literal[1, 3, 5, 10, 20, 60] = 1
    rank: Literal["MCAP", "UP_RATE", "DOWN_RATE", "GO_PUB"] = "MCAP"


class TrendQuery(MarketQuery):
    groupDay: Literal[1, 3, 5, 10, 20] = 1
    investor: Literal["FOR", "IND", "INS", "ITC", "PEN"] = "FOR"
    order: Literal["DESC", "ASC"] = "DESC"
    onlyImproved: bool = False
    maPeriod: Literal[5, 10, 20, 30, 60] | None = None
    maMinPct: float | None = Field(default=None, ge=-100, allow_inf_nan=False)
    maMaxPct: float | None = Field(default=None, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_ma_range(self):
        if self.maPeriod is None and self.maMinPct is None and self.maMaxPct is None:
            return self
        if self.maPeriod is None or self.maMinPct is None or self.maMaxPct is None or self.maMinPct > self.maMaxPct:
            raise ValueError("Invalid moving average range")
        return self


class TrendRow(BaseModel):
    stocksNo: str = Field(pattern=r"^[0-9][A-Z0-9]{5}$")
    name: str
    nameEn: str | None = None
    sectorName: str | None = None
    sectorNameEn: str | None = None
    type: str
    rs200: float | None = None
    ttVol: int | None = None
    avg5V: int | None = None
    avg10V: int | None = None
    avg20V: int | None = None
    avg60V: int | None = None
    lastCp: float
    beforeCp: float
    marketCap: int
    forInvWon: int | None
    indInvWon: int | None
    insInvWon: int | None
    itcInvWon: int | None = None
    penInvWon: int | None
    forBuyCnt: int = 0
    forSellCnt: int = 0
    indBuyCnt: int = 0
    indSellCnt: int = 0
    insBuyCnt: int = 0
    insSellCnt: int = 0
    itcBuyCnt: int = 0
    itcSellCnt: int = 0
    penBuyCnt: int = 0
    penSellCnt: int = 0


class Sector(BaseModel):
    id: int
    name: str
    nameEn: str | None = None


class RankRow(TrendRow):
    pubDate: date | None = None
    days: int = 0


class MarketResult(BaseModel):
    startDate: date
    endDate: date
    sectors: list[Sector]


class TrendResult(MarketResult):
    trendItems: list[TrendRow]


class RankResult(MarketResult):
    rankItems: list[RankRow]


async def _search(path: str, query: MarketQuery, model: type[MarketResult]):
    payload = await request_stock(path, {
        **query.model_dump(exclude_none=True), "lastSector": "1970-01-01T00:00:00",
    })
    try:
        return model.model_validate({**payload["result"], "sectors": payload.get("sectors") or []})
    except (KeyError, ValueError, TypeError):
        raise HTTPException(502) from None


async def search(query: TrendQuery) -> TrendResult:
    return await _search(QUERY_PATH, query, TrendResult)


async def rankings(query: RankQuery) -> RankResult:
    return await _search("/api/s/searchRank", query, RankResult)


class SectorRankRow(BaseModel):
    sectorId: int = Field(gt=0)
    name: str
    nameEn: str | None = None
    day: date
    cp: float = Field(gt=0)
    rate1: float
    rate5: float | None = None
    rate20: float | None = None
    rate60: float | None = None
    tradingValue: int | None = None
    rs200: float | None = None
    upCnt: int
    downCnt: int
    flatCnt: int


async def sector_ranks(weight: Literal["MARKET_CAP", "EQUAL"]) -> list[SectorRankRow]:
    payload = await request_stock("/api/s/sectorRanks", {"weight": weight}, "GET")
    try:
        return TypeAdapter(list[SectorRankRow]).validate_python(payload["result"])
    except (KeyError, ValueError, TypeError):
        raise HTTPException(502) from None
