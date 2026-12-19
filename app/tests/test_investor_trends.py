import json
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from services import investor_trends as trends, vyvow_stock as connection


@pytest.fixture
def credentials(monkeypatch):
    stored = {}

    async def save(document_id, value):
        assert document_id == connection.DOCUMENT_ID
        stored.update(value)

    monkeypatch.setattr(connection, "save_credentials", save)
    monkeypatch.setattr(connection, "read_credentials", AsyncMock(return_value=stored))
    monkeypatch.setattr(connection, "read_token", AsyncMock(return_value="private-token"))
    return stored


@pytest.fixture
def destination():
    return connection.Destination(origin="https://feed.invalid/")


@pytest.mark.parametrize("origin", [
    "http://feed.invalid", "https://feed.invalid@other.invalid", "https://feed.invalid/page",
    "http://localhost.other.invalid", "http://localhost:65536", "http://127.0.0.1:0",
    "https://feed.invalid?key=test", "http://localhost:9090#fragment",
])
def test_reject_invalid_destinations(origin):
    with pytest.raises(ValidationError):
        connection.Destination(origin=origin)


@pytest.mark.parametrize("origin", ["http://localhost:9090", "http://127.0.0.1:9090", "http://[::1]:9090"])
def test_local_development_origins(origin):
    assert connection.Destination(origin=origin + "/").origin == origin


@pytest.mark.asyncio
async def test_requires_token_and_matching_saved_origin(credentials, destination):
    with pytest.raises(HTTPException) as error:
        await trends.search(trends.TrendQuery())
    assert error.value.status_code == 409
    await connection.configure(destination)
    assert (await connection.settings("private-token"))["confirmed"]
    assert not (await connection.settings("another-token"))["confirmed"]
    credentials["origin"] = "https://other.invalid"
    assert not (await connection.settings("private-token"))["confirmed"]
    connection.read_token.return_value = ""
    with pytest.raises(HTTPException) as error:
        await trends.search(trends.TrendQuery())
    assert error.value.status_code == 401


@pytest.mark.asyncio
async def test_authenticated_query_and_response_fields(monkeypatch, credentials, destination):
    saved = await connection.configure(destination)
    assert saved == {"origin": "https://feed.invalid", "confirmed": True}
    assert "private-token" not in str(credentials)
    query = trends.TrendQuery(groupDay=3, market="KOSPI", investor="ITC", maPeriod=60, maMinPct=-3, maMaxPct=3, marketCap="MID_CAP",
                              order="ASC", onlyImproved=True)

    def handle(request):
        assert str(request.url) == saved["origin"] + "/api/s/searchTrend"
        assert request.headers["X-Api-Key"] == "private-token"
        assert json.loads(request.content) == query.model_dump()
        return httpx.Response(200, json={"code": 200, "result": {
            "startDate": "2026-12-01", "endDate": "2026-12-03", "trendItems": [{
                "stocksNo": "000001", "name": "Example", "type": "KOSPI", "marketCap": 123,
                "sectorName": "전기제품", "sectorNameEn": "Electrical Products",
                "beforeCp": 10, "lastCp": 11, "rs200": -6.97, "itcInvWon": 120, "itcBuyCnt": 2, "penInvWon": -900, "penSellCnt": 3,
                "forInvWon": 500, "indInvWon": None, "insInvWon": 400, "extra": "ignored",
            }]}})

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw))
    result = await trends.search(query)
    assert result.trendItems[0].sectorName == "전기제품"
    assert result.trendItems[0].sectorNameEn == "Electrical Products"
    assert result.trendItems[0].rs200 == -6.97
    assert result.trendItems[0].itcInvWon == 120
    assert result.trendItems[0].itcBuyCnt == 2
    assert result.trendItems[0].penSellCnt == 3
    assert result.trendItems[0].penInvWon == -900
    assert "ignored" not in result.model_dump_json()


@pytest.mark.asyncio
@pytest.mark.parametrize("status,body,expected", [(307, {}, 502), (200, {"code": 401}, 401),
                                                   (403, {}, 401), (200, {"result": {}}, 502)])
async def test_reject_redirect_auth_and_format_errors(monkeypatch, credentials, destination, status, body, expected):
    await connection.configure(destination)
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(status, headers={"Location": "https://other.invalid"}, json=body)

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw))
    with pytest.raises(HTTPException) as error:
        await trends.search(trends.TrendQuery())
    assert error.value.status_code == expected
    assert len(requests) == 1


@pytest.mark.parametrize("period,low,high", [(7, -3, 3), (None, 0, 1), (60, 4, 3), (5, -101, 3), (30, 0, None)])
def test_invalid_ma_range(period, low, high):
    with pytest.raises(ValueError):
        trends.TrendQuery(maPeriod=period, maMinPct=low, maMaxPct=high)
