import asyncio
import logging
from datetime import date, datetime, timedelta, timezone

from elasticsearch import NotFoundError

from services.db import MARKET_INDEX_PRICES_INDEX, ensure_market_index_prices_index, get_es
from services.stock_analysis.api_settings import CHART_LIMIT, custom_data, load_api_settings
from services.stock_analysis.market_indices import MARKET_INDEX_SYMBOLS, index_timezone
from services.stock_analysis.market_sessions import MARKET_CASH_CALENDARS, active_session, market_close_on
from services.stock_analysis.prices import fetch_prices
from services.stock_analysis.symbols import is_market_index, public_symbol, symbol_market, yahoo_symbol

BREADTH_FIELDS = ("upCnt", "downCnt", "flatCnt")
PAGE_SIZE = 2000
BULK_SIZE = 1000
CORRECTION_TRADING_DAYS = 5
SYNC_INTERVAL_SECONDS = 60
logger = logging.getLogger(__name__)
_sync_tasks: dict[str, asyncio.Task] = {}


def _bar_query(symbol: str) -> dict:
    return {"bool": {"filter": [{"term": {"symbol": symbol}}, {"term": {"kind": "bar"}}]}}


async def _read_rows(es, symbol: str, *, closes_from: date | None = None, breadth: bool = False, incremental: bool = False) -> list[dict]:
    query = _bar_query(symbol)
    fields = ["day", "close"] if closes_from else ["day", "open", "high", "low", "close", "volume"]
    if breadth and symbol in MARKET_INDEX_SYMBOLS["KR"]:
        fields.extend(BREADTH_FIELDS)
    if closes_from and (not breadth or incremental):
        query["bool"]["filter"].append({"range": {"day": {"gte": closes_from.isoformat()}}})
    rows = []
    after = None
    while True:
        result = await es.search(
            index=MARKET_INDEX_PRICES_INDEX,
            query=query, source_includes=fields,
            sort=[{"day": "asc"}], size=PAGE_SIZE, search_after=after,
        )
        hits = result["hits"]["hits"]
        rows.extend({key: hit["_source"][key] for key in fields if key in hit["_source"]} for hit in hits)
        if len(hits) < PAGE_SIZE:
            return rows
        after = hits[-1]["sort"]


async def _read_state(es, symbol: str) -> dict:
    try:
        result = await es.get(index=MARKET_INDEX_PRICES_INDEX, id=f"{symbol}:state")
        return result["_source"]
    except NotFoundError:
        return {}


def _needs_sync(state: dict, now: datetime, symbol: str = "^GSPC") -> bool:
    if not state.get("initialized") or not state.get("synced_at"):
        return True
    synced = datetime.fromisoformat(state["synced_at"])
    local = now.astimezone(index_timezone(symbol))
    weekend = local.weekday() >= 5
    if not weekend and (now - synced).total_seconds() >= SYNC_INTERVAL_SECONDS:
        return True
    day = local.date() - timedelta(days=local.weekday() - 4) if weekend else local.date()
    close = market_close_on(MARKET_CASH_CALENDARS[symbol_market(symbol)], day.isoformat())
    if close is None:
        return synced.astimezone(local.tzinfo).date() < day
    return synced.timestamp() < close <= now.timestamp()


async def _market_history(symbol: str, start: str | None) -> list[dict]:
    market = symbol_market(symbol)
    settings = await load_api_settings(market)
    pages = []
    before = None
    while True:
        limit = CORRECTION_TRADING_DAYS + 1 if start and before is None else CHART_LIMIT
        page = await custom_data(market, "chart", symbol=public_symbol(symbol), interval="1d",
                                 before=before, limit=limit, settings=settings)
        if page is None:
            rows = await custom_data(market, "prices", symbol=public_symbol(symbol), settings=settings)
            if rows is None:
                return await asyncio.to_thread(fetch_prices, symbol, start=start)
            pages.append(rows)
            break
        items = page["items"]
        pages.append(items)
        if not page["hasMore"] or (start and items[0]["day"] <= start):
            break
        before = date.fromisoformat(items[0]["day"])
    # Custom responses may include investor data unsupported by the strict ES mapping.
    bars = []
    for page_rows in reversed(pages):
        for row in page_rows:
            if start and row["day"] < start:
                continue
            bar = {key: row.get(key) for key in ("day", "open", "high", "low", "close", "volume")}
            if market == "KR" and row.get("upCnt") is not None and row.get("downCnt") is not None:
                bar.update({key: row[key] for key in BREADTH_FIELDS if row.get(key) is not None})
            bars.append(bar)
    return bars


def _intraday_update(symbol: str, row: dict, quote: dict, local: datetime) -> dict:
    price = quote.get("price")
    if (quote.get("date") == row["day"] == local.date().isoformat()
            and price and price > 0 and price != row["close"]
            and active_session(MARKET_CASH_CALENDARS[symbol_market(symbol)], local.timestamp())):
        return {"close": price, "high": max(price, row["high"]), "low": min(price, row["low"])}
    return {}


async def _refresh_market_index(symbol: str, quote: dict) -> None:
    try:
        es = get_es()
        await ensure_market_index_prices_index(es)
        state = await _read_state(es, symbol)
        result = await es.search(
            index=MARKET_INDEX_PRICES_INDEX,
            query=_bar_query(symbol),
            sort=[{"day": "desc"}], size=CORRECTION_TRADING_DAYS,
        )
        rows = [hit["_source"] for hit in reversed(result["hits"]["hits"])]
        now = datetime.now(timezone.utc)
        day = quote.get("date")
        if not rows or _needs_sync(state, now, symbol) or (day and day > rows[-1]["day"]):
            await _sync(symbol, es, rows, state, quote=quote)
            return
        # A quote is provisional. Never advance the daily history sync timestamp.
        update = _intraday_update(symbol, rows[-1], quote, now.astimezone(index_timezone(symbol)))
        if update:
            await es.update(index=MARKET_INDEX_PRICES_INDEX, id=f"{symbol}:{day}", doc=update)
    except Exception:
        logger.exception("Market index refresh failed for %s", symbol)
        raise


def schedule_index_refresh(market: str, indices: list[dict]) -> None:
    # Futures cards carry indexSymbol for navigation only. Never use their prices as cash closes.
    quotes = {item["symbol"]: item for item in indices if not item.get("indexSymbol")}
    for symbol in MARKET_INDEX_SYMBOLS[market]:
        _schedule_refresh(symbol, quotes.get(public_symbol(symbol), {}))


def _schedule_refresh(symbol: str, quote: dict) -> asyncio.Task:
    task = _sync_tasks.get(symbol)
    if task is None or task.done():
        task = asyncio.create_task(_refresh_market_index(symbol, quote))
        _sync_tasks[symbol] = task
        task.add_done_callback(_consume_result)
    return task


async def get_index_closes(symbol: str, start: date, *, breadth: bool = False, incremental: bool = False) -> list[dict]:
    if not is_market_index(symbol):
        raise ValueError("Only market indices may use the history store")
    symbol = yahoo_symbol(symbol)
    breadth = breadth and symbol in MARKET_INDEX_SYMBOLS["KR"]
    try:
        await asyncio.shield(_schedule_refresh(symbol, {}))
    except Exception:
        # Keep historical RS available when the provider is temporarily offline.
        rows = await _read_rows(get_es(), symbol, closes_from=start, breadth=breadth, incremental=incremental)
        if not rows:
            raise
        return rows
    return await _read_rows(get_es(), symbol, closes_from=start, breadth=breadth, incremental=incremental)


async def _sync(symbol: str, es, rows: list[dict], state: dict, *, quote: dict | None = None) -> None:
    try:
        # Retry the entire bootstrap after any partial/failed initial import.
        start = rows[-CORRECTION_TRADING_DAYS:][0]["day"] if rows and state.get("initialized") else None
        fresh = (await _market_history(symbol, start) if quote is not None or symbol in MARKET_INDEX_SYMBOLS["KR"] else
                 await asyncio.to_thread(fetch_prices, symbol, start=start))
        # Existing price-only stores normally refresh just the last five sessions.
        breadth_loaded = state.get("breadth_loaded", False)
        if not breadth_loaded and any("upCnt" in row for row in fresh):
            if start:
                fresh = await _market_history(symbol, None)
            await es.indices.put_mapping(index=MARKET_INDEX_PRICES_INDEX, properties={
                **{field: {"type": "integer", "index": False} for field in BREADTH_FIELDS},
                "breadth_loaded": {"type": "boolean"},
            })
            breadth_loaded = any("upCnt" in row for row in fresh)
        if not fresh:
            raise ValueError(f"No index history returned: {symbol}")
        if quote:
            fresh[-1].update(_intraday_update(symbol, fresh[-1], quote, datetime.now(index_timezone(symbol))))
        for offset in range(0, len(fresh), BULK_SIZE):
            operations = []
            for row in fresh[offset:offset + BULK_SIZE]:
                operations.extend([
                    {"index": {"_index": MARKET_INDEX_PRICES_INDEX, "_id": f"{symbol}:{row['day']}"}},
                    {"symbol": symbol, "kind": "bar", **row},
                ])
            result = await es.bulk(operations=operations, refresh=False)
            if result.get("errors"):
                raise RuntimeError(f"Index history bulk write failed: {symbol}")
        await es.indices.refresh(index=MARKET_INDEX_PRICES_INDEX)
        await es.index(index=MARKET_INDEX_PRICES_INDEX, id=f"{symbol}:state", document={
            "symbol": symbol, "kind": "state", "initialized": True,
            **({"breadth_loaded": True} if breadth_loaded else {}),
            "synced_at": datetime.now(timezone.utc).isoformat(),
        }, refresh="wait_for")
    except Exception:
        logger.exception("Index history synchronization failed for %s", symbol)
        raise


def _consume_result(task: asyncio.Task) -> None:
    if not task.cancelled():
        task.exception()


async def get_index_prices(symbol: str) -> list[dict]:
    if not is_market_index(symbol):
        raise ValueError("Only market indices may use the history store")
    symbol = yahoo_symbol(symbol)
    es = get_es()
    await ensure_market_index_prices_index(es)
    rows = await _read_rows(es, symbol)
    state = await _read_state(es, symbol)
    task = _sync_tasks.get(symbol)
    if (not rows or _needs_sync(state, datetime.now(timezone.utc), symbol)) and (task is None or task.done()):
        task = asyncio.create_task(_sync(symbol, es, rows, state))
        _sync_tasks[symbol] = task
        task.add_done_callback(_consume_result)
    if task is not None and (not task.done() or not rows):
        # Return refreshed bars on this request, rather than leaving the chart
        # on the previous trading day until another manual reload.
        # Request cancellation must not interrupt a shared synchronization.
        try:
            await asyncio.shield(task)
        except Exception:
            if rows:
                return rows
            raise
        return await _read_rows(es, symbol)
    return rows
