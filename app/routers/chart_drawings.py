"""Named drawing sets for a stock chart."""
from datetime import date, datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4

from elasticsearch import BadRequestError, NotFoundError
from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, Field, FiniteFloat, StringConstraints, model_validator

from services.db import get_es
from services.stock_analysis.api_settings import STOCK_SYMBOL_PATTERN
from services.stock_analysis.symbols import public_symbol

router = APIRouter(prefix="/drawings")
INDEX = "stock_chart_drawings"
Symbol = Annotated[str, Path(pattern=STOCK_SYMBOL_PATTERN)]


class Point(BaseModel):
    day: date
    value: FiniteFloat


class Horizontal(BaseModel):
    kind: Literal["horizontal"]
    value: FiniteFloat


class Segment(BaseModel):
    kind: Literal["trend", "swing", "fibonacci"]
    start: Point
    end: Point


class Measurement(BaseModel):
    start: Point
    end: Point


class DrawingSet(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    interval: Literal["day", "week", "month", "year"]
    first: date
    last: date
    drawings: list[Horizontal | Segment] = Field(max_length=100)
    measurements: list[Measurement] = Field(max_length=500)

    @model_validator(mode="after")
    def check_range(self):
        if self.first > self.last or not (self.drawings or self.measurements):
            raise ValueError("Expected a valid date range and at least one drawing")
        return self


async def ensure_index(es):
    if await es.indices.exists(index=INDEX):
        return
    try:
        await es.indices.create(index=INDEX, settings={"number_of_shards": 1, "number_of_replicas": 0},
                                mappings={"dynamic": "strict", "properties": {
                                    "symbol": {"type": "keyword"}, "id": {"type": "keyword"},
                                    "created": {"type": "date"}, "data": {"type": "object", "enabled": False},
                                }})
    except BadRequestError as error:
        if error.error != "resource_already_exists_exception":
            raise


@router.get("/{symbol}")
async def list_drawings(symbol: Symbol):
    es = get_es()
    items = []
    after = None
    while True:
        try:
            result = await es.search(index=INDEX, query={"term": {"symbol": public_symbol(symbol)}},
                                     sort=[{"created": "desc"}, {"id": "asc"}], size=100, search_after=after,
                                     source_excludes=["data.drawings", "data.measurements"])
        except NotFoundError:
            return []
        hits = result["hits"]["hits"]
        items.extend({"id": hit["_source"]["id"], **hit["_source"]["data"]} for hit in hits)
        if len(hits) < 100:
            return items
        after = hits[-1]["sort"]


@router.post("/{symbol}", status_code=201)
async def save_drawings(symbol: Symbol, draft: DrawingSet):
    es = get_es()
    await ensure_index(es)
    code = public_symbol(symbol)
    key = str(uuid4())
    await es.index(index=INDEX, id=f"{code}:{key}", refresh="wait_for", document={
        "id": key, "symbol": code, "created": datetime.now(timezone.utc).isoformat(),
        "data": draft.model_dump(mode="json"),
    })
    return {"id": key}


@router.put("/{symbol}/{key}")
async def overwrite_drawings(symbol: Symbol, key: UUID, draft: DrawingSet):
    # Update only an existing document. A stale selection must not recreate a deleted set.
    try:
        await get_es().update(index=INDEX, id=f"{public_symbol(symbol)}:{key}",
                              doc={"data": draft.model_dump(mode="json")}, refresh="wait_for")
    except NotFoundError:
        raise HTTPException(404, "Drawing set not found") from None
    return {"id": str(key)}


@router.get("/{symbol}/{key}")
async def get_drawings(symbol: Symbol, key: UUID):
    try:
        result = await get_es().get(index=INDEX, id=f"{public_symbol(symbol)}:{key}")
    except NotFoundError:
        raise HTTPException(404, "Drawing set not found") from None
    return DrawingSet.model_validate(result["_source"]["data"])


@router.delete("/{symbol}/{key}")
async def delete_drawings(symbol: Symbol, key: UUID):
    try:
        await get_es().delete(index=INDEX, id=f"{public_symbol(symbol)}:{key}", refresh="wait_for")
    except NotFoundError:
        return {"deleted": False}
    return {"deleted": True}
