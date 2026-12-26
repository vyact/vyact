from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from routers import chart_drawings
from routers.stock_analysis import router

app = FastAPI()
app.include_router(router, prefix="/api")
client = TestClient(app)
path = "/api/stock-analysis/drawings/005930"
segment = {"start": {"day": "2026-10-02", "value": 120}, "end": {"day": "2026-12-04", "value": 145.5}}
draft = {
    "name": "December", "interval": "week", "first": "2026-10-01", "last": "2026-12-18",
    "drawings": [{"kind": "horizontal", "value": 150}] +
                [dict(segment, kind=kind) for kind in ("trend", "swing", "fibonacci")],
    "measurements": [segment],
}


def test_drawing_round_trip():
    es = AsyncMock()
    es.indices.exists.return_value = False
    with patch.object(chart_drawings, "get_es", return_value=es):
        response = client.post(path + ".KS", json=draft)
        assert response.status_code == 201, response.text
        key = response.json()["id"]
        es.indices.create.assert_awaited_once()
        saved = es.index.await_args.kwargs
        assert saved["id"] == f"005930:{key}"
        assert saved["document"]["data"] == draft
        es.search.return_value = {"hits": {"hits": [{"_source": {"id": key, "data": {"name": "December"}}}]}}
        assert client.get(path).json() == [{"id": key, "name": "December"}]
        assert es.search.await_args.kwargs["query"] == {"term": {"symbol": "005930"}}
        es.get.return_value = {"_source": saved["document"]}
        assert client.get(f"{path}/{key}").json() == draft
        assert es.get.await_args.kwargs["id"] == saved["id"]
        changed = {**draft, "name": "Revised", "measurements": []}
        assert client.put(f"{path}/{key}", json=changed).json() == {"id": key}
        es.update.assert_awaited_once_with(index=chart_drawings.INDEX, id=saved["id"], doc={"data": changed}, refresh="wait_for")
        es.index.assert_awaited_once()
        assert client.delete(f"{path}/{key}").json() == {"deleted": True}
        assert es.delete.await_args.kwargs["id"] == saved["id"]


def test_reject_invalid_drawings():
    for overrides in ({"name": " "}, {"interval": "hour"}, {"first": "2027-01-01"},
                      {"drawings": [], "measurements": []}, {"drawings": [{"kind": "unknown"}]}):
        assert client.post(path, json={**draft, **overrides}).status_code == 422
