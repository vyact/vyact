import json
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from services.stock_analysis.api_settings import MarketApiSettings
from services import investor_trends as trends, vyvow_stock as connection


@pytest.fixture
def credentials(monkeypatch):
    settings = MarketApiSettings(baseUrl="https://feed.invalid/")
    monkeypatch.setattr(connection, "load_api_settings", AsyncMock(return_value=settings))
    monkeypatch.setattr(connection, "read_token", AsyncMock(return_value="private-token"))
    return settings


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
@pytest.mark.parametrize("origin", [None, "", "http://feed.invalid"])
async def test_requires_token_and_safe_korean_domain(credentials, origin):
    credentials.baseUrl = origin
    with pytest.raises(HTTPException) as error:
        await trends.search(trends.TrendQuery())
    assert error.value.status_code == 409
    connection.load_api_settings.assert_awaited_once_with("KR")
    connection.read_token.return_value = ""
    with pytest.raises(HTTPException) as error:
        await trends.search(trends.TrendQuery())
    assert error.value.status_code == 401


@pytest.mark.asyncio
async def test_authenticated_query_and_response_fields(monkeypatch, credentials):
    query = trends.TrendQuery(groupDay=3, sectors=[5, 8], market="KOSPI", investor="ITC", maPeriod=60, maMinPct=-3, maMaxPct=3, marketCap="MID_CAP",
                              order="ASC", onlyImproved=True)

    def handle(request):
        assert str(request.url) == credentials.baseUrl + "/api/s/searchTrend"
        assert request.headers["X-Api-Key"] == "private-token"
        assert json.loads(request.content) == {**query.model_dump(), "lastSector": "1970-01-01T00:00:00", "sectors": [5, 8]}
        return httpx.Response(200, json={"code": 200, "sectors": [{"id": 5, "name": "전기제품"}], "result": {
            "startDate": "2026-12-01", "endDate": "2026-12-03", "trendItems": [{
                "stocksNo": "000001", "name": "Example", "type": "KOSPI", "marketCap": 123,
                "sectorName": "전기제품", "sectorNameEn": "Electrical Products",
                "beforeCp": 10, "lastCp": 11, "ttVol": 2450, "avg20V": 1000,
                "rs200": -6.97, "itcInvWon": 120, "itcBuyCnt": 2, "penInvWon": -900, "penSellCnt": 3,
                "forInvWon": 500, "indInvWon": None, "insInvWon": 400, "extra": "ignored",
            }]}})

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw))
    result = await trends.search(query)
    assert result.sectors[0].id == 5
    assert result.trendItems[0].sectorName == "전기제품"
    assert result.trendItems[0].sectorNameEn == "Electrical Products"
    assert result.trendItems[0].ttVol == 2450
    assert result.trendItems[0].avg20V == 1000
    assert result.trendItems[0].rs200 == -6.97
    assert result.trendItems[0].itcInvWon == 120
    assert result.trendItems[0].itcBuyCnt == 2
    assert result.trendItems[0].penSellCnt == 3
    assert result.trendItems[0].penInvWon == -900
    assert "ignored" not in result.model_dump_json()


@pytest.mark.asyncio
@pytest.mark.parametrize("status,body,expected", [(307, {}, 502), (200, {"code": 401}, 401),
                                                   (403, {}, 401), (200, {"result": {}}, 502)])
async def test_reject_redirect_auth_and_format_errors(monkeypatch, credentials, status, body, expected):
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


@pytest.mark.asyncio
async def test_rank_filters_and_sector_directory(monkeypatch):
    row = dict(stocksNo="005930", name="Samsung", type="KOSPI", marketCap=123456,
               lastCp=101, beforeCp=100, forInvWon=-20, indInvWon=0, insInvWon=20, penInvWon=None,
               pubDate="2026-01-02", days=4)
    request = AsyncMock(return_value={
        "result": {"startDate": "2026-01-08", "endDate": "2026-01-08", "rankItems": [row]},
        "sectors": [{"id": 5, "name": "반도체"}],
    })
    monkeypatch.setattr(trends, "request_stock", request)
    query = trends.RankQuery(rank="GO_PUB", sectors=[5, 8], market="KOSPI")
    result = await trends.rankings(query)
    request.assert_awaited_once_with("/api/s/searchRank", {
        "market": "KOSPI", "marketCap": "ALL", "groupDay": 1, "rank": "GO_PUB",
        "sectors": [5, 8], "lastSector": "1970-01-01T00:00:00",
    })
    assert result.rankItems[0].days == 4
    assert result.sectors[0].id == 5


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [None, 408, 504, 502])
async def test_backtest_timeout_response(credentials, monkeypatch, status):
    request = AsyncMock(return_value=httpx.Response(status)) if status else AsyncMock(side_effect=httpx.ReadTimeout("timeout"))
    monkeypatch.setattr(httpx.AsyncClient, "request", request)
    with pytest.raises(HTTPException) as error:
        await connection.request_stock("/api/s/backtest/refreshArchive", {})
    assert error.value.status_code == (502 if status == 502 else 504)


@pytest.mark.asyncio
async def test_market_summary_details_use_saved_korean_key(monkeypatch, credentials):
    from routers.vyvow import market_flows, market_deciles

    def handle(request):
        assert request.method == "GET"
        assert request.headers["X-Api-Key"] == "private-token"
        assert request.url.host == "feed.invalid"
        if request.url.path == "/api/s/marketFlows":
            assert not request.url.query
            result = {"investorBaseDate": "2026-12-23", "netTrendYearly": [{"createdAt": "2026-12-24"}], "investorNetTrends": {"FOR": {}}, "heatmap": []}
        else:
            assert request.url.path == "/api/s/searchDecile"
            result = {"decileRows": [{"baseDate": "2026-12-24"}]}
        return httpx.Response(200, json={"code": 200, "result": result})

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(handle), **kw))
    flows = await market_flows()
    assert flows["netTrendYearly"] == [{"createdAt": "2026-12-24"}]
    assert flows["investorBaseDate"] == "2026-12-23"
    assert flows["investorNetTrends"] == {"FOR": {}}
    assert "heatmap" not in flows
    assert await market_deciles() == [{"baseDate": "2026-12-24"}]
    connection.load_api_settings.assert_awaited_with("KR")


@pytest.mark.asyncio
@pytest.mark.parametrize('weight', ['MARKET_CAP', 'EQUAL'])
async def test_sector_ranks_preserve_missing_history(monkeypatch, weight):
    request = AsyncMock(return_value={'result': [dict(sectorId=17, name='은행', day='2026-12-29',
        cp=1080, rate1=0, upCnt=0, downCnt=0, flatCnt=2, tradingValue=0)]})
    monkeypatch.setattr(trends, 'request_stock', request)
    row, = await trends.sector_ranks(weight)
    request.assert_awaited_once_with('/api/s/sectorRanks', {'weight': weight}, 'GET')
    assert row.rs200 is None and row.rate60 is None
    assert row.tradingValue == 0 and row.rate1 == 0


@pytest.mark.asyncio
async def test_sector_rank_requires_token(credentials):
    connection.read_token.return_value = ''
    with pytest.raises(HTTPException) as error:
        await trends.sector_ranks('MARKET_CAP')
    assert error.value.status_code == 401


@pytest.mark.asyncio
async def test_sector_rank_forwards_sixty_trading_days(monkeypatch):
    request = AsyncMock(return_value={
        "result": {"startDate": "2026-01-02", "endDate": "2026-04-01", "rankItems": []},
    })
    monkeypatch.setattr(trends, "request_stock", request)
    await trends.rankings(trends.RankQuery(groupDay=60, sectors=[7]))
    assert request.await_args.args[1]["groupDay"] == 60
