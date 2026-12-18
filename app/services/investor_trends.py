"""User-authorized destination for Korean investor flows."""
import hmac
import re
from datetime import date
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator

from services.vyvow_credentials import read_credentials, read_token, save_credentials

DOCUMENT_ID = "investor_trends"
QUERY_PATH = "/api/s/searchTrend"


class Destination(BaseModel):
    origin: str = Field(max_length=260)

    @model_validator(mode="after")
    def validate_address(self):
        self.origin = self.origin.strip().removesuffix("/").lower()
        local = re.fullmatch(r"https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?", self.origin)
        secure = re.fullmatch(r"https://(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}(?::[0-9]{1,5})?", self.origin)
        if not (local or secure) or urlsplit(self.origin).port == 0:
            raise ValueError("Invalid origin")
        return self

    def signature(self, token: str) -> str:
        return hmac.digest(token.encode(), (self.origin + QUERY_PATH).encode(), "sha256").hex()


class TrendQuery(BaseModel):
    market: Literal["ALL", "KOSPI", "KOSDAQ"] = "ALL"
    investor: Literal["FOR", "IND", "INS", "ITC", "PEN"] = "FOR"
    marketCap: Literal["ALL", "MEGA_CAP", "LARGE_CAP", "MID_CAP", "SMALL_CAP", "MICRO_CAP"] = "ALL"
    groupDay: Literal[1, 3, 5, 10, 20] = 1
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


class TrendResult(BaseModel):
    startDate: date
    endDate: date
    trendItems: list[TrendRow]


async def require_token() -> str:
    token = await read_token()
    if not token:
        raise HTTPException(401)
    return token


async def settings(token: str) -> dict:
    stored = await read_credentials(DOCUMENT_ID)
    if not stored:
        return {"origin": "", "confirmed": False}
    destination = Destination.model_validate(stored)
    confirmed = hmac.compare_digest(destination.signature(token), stored.get("signature", ""))
    return {**destination.model_dump(), "confirmed": confirmed}


async def configure(request: Destination) -> dict:
    token = await require_token()
    await save_credentials(DOCUMENT_ID, {**request.model_dump(), "signature": request.signature(token)})
    return {**request.model_dump(), "confirmed": True}


async def search(query: TrendQuery) -> TrendResult:
    token = await require_token()
    destination = await settings(token)
    if not destination["confirmed"]:
        raise HTTPException(409)
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=False, trust_env=False) as client:
            response = await client.post(destination["origin"] + QUERY_PATH,
                                         headers={"X-Api-Key": token}, json=query.model_dump(exclude_none=True))
        if response.status_code in (401, 403):
            raise HTTPException(401)
        response.raise_for_status()
        payload = response.json()
        if payload.get("code") in (401, 403):
            raise HTTPException(401)
        if payload.get("code", 200) != 200:
            raise HTTPException(502)
        return TrendResult.model_validate(payload.get("result"))
    except (httpx.HTTPError, ValueError, AttributeError):
        raise HTTPException(502) from None
