"""User-authorized destination for Vyvow stock features."""
import re
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator

from error_responses import TradeApiError
from services.stock_analysis.api_settings import load_api_settings
from services.vyvow_credentials import read_token

FORECAST_PATH = "/api/s/forecastIndex"
TRADE = "/api/s/trade/"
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


async def require_token() -> str:
    token = await read_token()
    if not token:
        raise HTTPException(401)
    return token


async def request_stock(path: str, data: dict, method: str = "POST", *, timeout: float = 30) -> dict:
    report_timeout = path == FORECAST_PATH or path.startswith("/api/s/backtest/")
    token = await require_token()
    settings = await load_api_settings("KR")
    try:
        destination = Destination(origin=settings.baseUrl or "")
    except ValueError:
        raise HTTPException(409) from None
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            kwargs = {"json": data} if method in ("POST", "PUT") else {"params": data}
            response = await client.request(method, destination.origin + path,
                                            headers={"X-Api-Key": token}, **kwargs)
        if response.status_code in (408, 504) and report_timeout:
            raise HTTPException(504)
        if response.status_code in (401, 403):
            raise HTTPException(401)
        payload = response.json()
        if payload.get("code") in (401, 403):
            raise HTTPException(401)
        if not response.is_success or payload.get("code", 200) != 200:
            message = payload.get("message")
            if (path.startswith(TRADE) and response.status_code in (200, 400, 409, 422, 500)
                    and isinstance(payload.get("code"), int) and payload["code"] >= 400
                    and isinstance(message, str) and 0 < len(message.strip()) <= 500
                    and message.strip() != "SUCCESS" and not any(c in message for c in "\r\n<>")):
                raise TradeApiError(message.strip())
            raise HTTPException(502)
        return payload
    except httpx.TimeoutException:
        raise HTTPException(504 if report_timeout else 502) from None
    except (httpx.HTTPError, ValueError, AttributeError):
        raise HTTPException(502) from None
