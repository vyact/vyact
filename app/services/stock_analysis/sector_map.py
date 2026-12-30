import json
import logging
import math
import os
import tempfile
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from threading import Lock
from time import time
from zoneinfo import ZoneInfo

import httpx
from yfinance.data import YfData

from config import INSTALL_DIR
from services.stock_analysis.symbols import public_symbol, yahoo_symbol, symbol_market
from services.stock_analysis.catalog import Market
from services.stock_analysis.market_group_cache import get_us_market_groups
from services.stock_analysis.market_sessions import us_premarket_window
from services.stock_analysis.regional_yahoo import get_korea_sector_members, korea_symbols, korea_display_names, japan_display_names, get_japan_sector_members, regional_display_names, regional_sector_members

YAHOO_QUOTE_URL = "https://query1.finance.yahoo.com/v7/finance/quote"
QUOTE_BATCH_SIZE = 100
CACHE_SECONDS = 10
LAYOUT_RESET_HOUR_KST = 7
LAYOUT_TIMEZONE = ZoneInfo("Asia/Seoul")
US_LAYOUT_WEIGHT_VERSION = 'ivv-v1'
_layout_lock = Lock()
_logger = logging.getLogger(__name__)
SECTOR_STOCK_LIMIT = 15
CHART_WORKERS = 8
YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/"


def _sectors(groups: dict[str, list[dict]], *, limit: int | None = SECTOR_STOCK_LIMIT) -> list[dict]:
    sectors = []
    for name, stocks in groups.items():
        stocks = sorted(stocks, key=lambda stock: stock["weight"], reverse=True)[:limit]
        quoted = [stock for stock in stocks if stock["change"] is not None]
        total = sum(stock["weight"] for stock in quoted)
        sectors.append({
            "name": name, "weight": sum(stock["weight"] for stock in stocks),
            "change": sum(stock["weight"] * stock["change"] for stock in quoted) / total if total else None,
            "stocks": stocks,
        })
    return sectors


def _regional_map(market: Market, language: str = "en") -> dict:
    members = (regional_sector_members(market) if market in ("TW", "HK", "CN") else
               get_japan_sector_members() if market == "JP" else get_korea_sector_members())
    names = (regional_display_names(market, language) if market in ("TW", "HK", "CN") else japan_display_names(language) if market == "JP" else
             korea_display_names(language) if language == "ko" else korea_symbols(int(time() // 3600)))
    quotes = _us_quotes(list(dict.fromkeys(symbol for symbols in members.values() for symbol in symbols)))
    date = max((quote[0] for quote in quotes.values()), default=None)
    if date is None:
        raise ValueError(f"Yahoo returned no dated {market} quotes")
    groups = {}
    for sector, symbols in members.items():
        stocks = []
        for symbol in symbols:
            quote = quotes.get(symbol)
            if quote and quote[0] == date:
                _, price, change, market_cap = quote
                stocks.append({"symbol": symbol, "name": names.get(symbol, symbol),
                               "weight": market_cap, "price": price, "change": change})
        if stocks:
            groups[sector] = stocks
    return {"date": date, "quoteDate": date, "sectors": _sectors(groups)}


def _us_map(client: httpx.Client) -> dict:
    membership = get_us_market_groups(client)
    date = membership['date']
    groups = {name: [{**stock, 'price': None, 'change': None} for stock in entries]
              for name, entries in membership['groups'].items()}

    stocks = [stock for group in groups.values() for stock in group]
    symbols = list(dict.fromkeys(stock["symbol"] for stock in stocks))
    quote_details = {}
    quotes = _us_quotes(symbols, details=quote_details)
    # Verify the latest session independently; use charts only for stale quotes.
    _, benchmark = _us_daily_quote("^GSPC")
    quote_date = max([quote[0] for quote in quotes.values()] + ([benchmark[0]] if benchmark else []), default=None)
    daily_quotes = {stock["symbol"]: quotes[stock["symbol"]][:3] for stock in stocks if stock["symbol"] in quotes}
    stale_symbols = [symbol for symbol, quote in daily_quotes.items() if quote[0] != quote_date]
    if stale_symbols:
        with ThreadPoolExecutor(max_workers=CHART_WORKERS) as executor:
            daily_quotes.update(executor.map(_us_daily_quote, stale_symbols))
    if quote_date is None:
        raise ValueError("Yahoo returned no dated quotes for IVV holdings")
    for stock in stocks:
        quote = daily_quotes.get(stock["symbol"])
        if quote and quote[0] == quote_date:
            _, stock["price"], stock["change"] = quote
    now = time()
    window = us_premarket_window(now)
    if window:
        for stock in stocks:
            _apply_premarket_quote(stock, quote_details.get(stock['symbol'], {}), window, now)
    quote_time = max((stock.get('quoteTime', '') for stock in stocks), default='') or None
    sectors = _sectors(groups, limit=None)
    for sector in sectors:
        sector['stockCount'] = len(membership['groups'][sector['name']])
    return {"date": date, "quoteDate": quote_date, "sectors": sectors,
            'session': 'premarket' if window else 'regular', 'quoteTime': quote_time}


def _quote_change_percent(change, price, previous_close) -> float | None:
    if not isinstance(change, (int, float)) or isinstance(change, bool) or not math.isfinite(change):
        return None
    # Yahoo can report zero even when both prices describe a nonzero move.
    if change == 0 and all(
        isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0
        for value in (price, previous_close)
    ) and price != previous_close:
        return (price - previous_close) / previous_close * 100
    return change


def _premarket_quote(quote: dict, window: tuple[float, float], now: float, regular_price: float | None) -> dict | None:
    stamp, price = quote.get('preMarketTime'), quote.get('preMarketPrice')
    if not all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
               for value in (stamp, price, regular_price)):
        return None
    if not (window[0] <= stamp < window[1] and stamp <= now + 60) or price <= 0 or regular_price <= 0:
        return None
    # Keep the premarket quote paired with the displayed regular close.
    regular_stamp = quote.get('regularMarketTime')
    if not isinstance(regular_stamp, (int, float)) or not math.isfinite(regular_stamp) or regular_stamp >= window[0]:
        return None
    if quote.get('regularMarketPrice') != regular_price:
        return None
    change = _quote_change_percent(quote.get('preMarketChangePercent'), price, regular_price)
    return {'price': price, 'change': change,
            'quoteTime': datetime.fromtimestamp(stamp, timezone.utc).isoformat()}


_premarket_lock = Lock()


@lru_cache(maxsize=1)
def _session_quotes(window: tuple[float, float]) -> dict[str, tuple[float, float, dict]]:
    return {}


def _apply_premarket_quote(stock: dict, details: dict, window: tuple[float, float], now: float) -> None:
    stock['regularPrice'], stock['regularChange'] = stock['price'], stock['change']
    stock['price'], stock['change'] = None, None
    premarket = _premarket_quote(details, window, now, stock['regularPrice'])
    if not premarket:
        return
    symbol, stamp = stock['symbol'], details['preMarketTime']
    with _premarket_lock:
        quotes = _session_quotes(window)
        previous = quotes.get(symbol)
        # Never pair a cached percentage with a different regular close.
        if previous and previous[1] == stock['regularPrice'] and stamp < previous[0]:
            premarket = previous[2]
        else:
            quotes[symbol] = (stamp, stock['regularPrice'], premarket)
    stock.update(premarket)


def _us_quotes(symbols: list[str], *, details: dict | None = None) -> dict[str, tuple[str, float, float, float]]:
    client = YfData()
    quotes = {}
    for start in range(0, len(symbols), QUOTE_BATCH_SIZE):
        result = client.get_raw_json(YAHOO_QUOTE_URL, params={
            "symbols": ",".join(symbols[start:start + QUOTE_BATCH_SIZE]), "formatted": "false", "_": int(time()),
        }, timeout=12)
        for quote in result["quoteResponse"]["result"]:
            if details is not None:
                details[quote['symbol']] = quote
            timestamp = quote.get("regularMarketTime")
            price = quote.get("regularMarketPrice")
            change = _quote_change_percent(quote.get("regularMarketChangePercent"), price,
                                           quote.get("regularMarketPreviousClose"))
            if not timestamp or not isinstance(price, (int, float)) or change is None:
                continue
            if not math.isfinite(price) or price <= 0:
                continue
            exchange_zone = timezone(timedelta(milliseconds=quote.get("gmtOffSetMilliseconds") or 0))
            day = datetime.fromtimestamp(timestamp, tz=exchange_zone).date().isoformat()
            market_cap = quote.get("marketCap")
            if isinstance(market_cap, (int, float)) and math.isfinite(market_cap) and market_cap > 0:
                quotes[quote["symbol"]] = (day, price, change, market_cap)
    return quotes


def _us_daily_quote(symbol: str) -> tuple[str, tuple[str, float, float] | None]:
    result = YfData().get_raw_json(f"{YAHOO_CHART_URL}{symbol}", params={
        "range": "5d", "interval": "1d", "_": int(time()),
    }, timeout=12)["chart"]["result"][0]
    closes = result["indicators"]["quote"][0]["close"]
    bars = [(stamp, close) for stamp, close in zip(result.get("timestamp", []), closes)
            if isinstance(close, (int, float)) and math.isfinite(close) and close > 0]
    if len(bars) < 2:
        return symbol, None
    timestamp, price = bars[-1]
    exchange_zone = timezone(timedelta(seconds=result["meta"].get("gmtoffset", 0)))
    day = datetime.fromtimestamp(timestamp, tz=exchange_zone).date().isoformat()
    return symbol, (day, price, (price / bars[-2][1] - 1) * 100)


@lru_cache(maxsize=8)
def _load_map(market: Market, cache_window: int, language: str = "en") -> dict:
    with httpx.Client(timeout=15, follow_redirects=True) as client:
        snapshot = _regional_map(market, language) if market != "US" else _us_map(client)
    if not snapshot["sectors"]:
        raise ValueError("Empty sector map")
    return snapshot


def get_sector_map(market: Market, language: str = "en") -> dict:
    return _load_map(market, int(time() // CACHE_SECONDS), language.lower().split("-")[0] if language.lower().split("-")[0] in ("ko", "ja", "zh") else "en")


@lru_cache(maxsize=128)
def _load_stock_quotes(symbols: tuple[str, ...], cache_window: int) -> list[dict]:
    providers = {}
    for symbol in symbols:
        try:
            providers[symbol] = yahoo_symbol(symbol)
        except ValueError:
            continue
    details = {}
    quotes = _us_quotes(list(providers.values()), details=details) if providers else {}
    now = time()
    window = us_premarket_window(now)
    result = []
    for symbol, provider in providers.items():
        quote = quotes.get(provider)
        if quote is None:
            continue
        stock = {"symbol": symbol, "date": quote[0], "price": quote[1], "change": quote[2], "marketCap": quote[3]}
        if window and symbol_market(symbol) == 'US':
            stock['session'] = 'premarket'
            _apply_premarket_quote(stock, details.get(provider, {}), window, now)
        result.append(stock)
    return result


def get_stock_quotes(symbols: list[str]) -> list[dict]:
    return _load_stock_quotes(tuple(sorted(set(symbols))), int(time() // CACHE_SECONDS))


@lru_cache(maxsize=12)
def _daily_layout(market: Market, day: str) -> dict:
    path = INSTALL_DIR / 'cache' / f'stock-analysis-layout-{market}.json'
    layout_version = f'{day}:{US_LAYOUT_WEIGHT_VERSION}' if market == 'US' else day
    try:
        saved = json.loads(path.read_text(encoding='utf-8'))
        if saved.get('layoutVersion') == layout_version and saved.get('sectors'):
            return saved
    except (OSError, ValueError, AttributeError):
        pass
    snapshot = _load_map(market, int(time() // CACHE_SECONDS), 'en')
    layout = {
        'layoutVersion': layout_version, 'date': snapshot['date'], 'quoteDate': snapshot['quoteDate'],
        'sectors': [
            {**sector, 'change': None, 'stocks': [
                {key: value for key, value in stock.items() if key in ('symbol', 'name', 'industry', 'weight')}
                for stock in sector['stocks']
            ]} for sector in snapshot['sectors']
        ],
    }
    temporary_path = None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as temporary:
            temporary_path = temporary.name
            json.dump(layout, temporary, ensure_ascii=False)
        os.replace(temporary_path, path)
    except OSError:
        _logger.warning('Unable to persist daily sector map layout for %s', market)
    finally:
        if temporary_path and os.path.exists(temporary_path):
            os.unlink(temporary_path)
    return layout


@lru_cache(maxsize=128)
def _visible_sector_map(market: Market, language: str, symbols: tuple[str, ...], day: str, cache_window: int) -> dict:
    with _layout_lock:
        layout = _daily_layout(market, day)
    names = (
        korea_display_names(language) if market == 'KR' and language == 'ko' else
        japan_display_names(language) if market == 'JP' and language == 'ja' else
        regional_display_names(market, language) if market in ('TW', 'HK', 'CN') and language == 'zh' else {}
    )
    requested = set(symbols)
    groups = {sector['name']: sector['stocks'] for sector in layout['sectors']}
    providers = {
        stock['symbol'] for stocks in groups.values() for stock in stocks
        if public_symbol(stock['symbol']) in requested
    }
    quotes = {quote['symbol']: quote for quote in get_stock_quotes(list(providers))} if providers else {}
    quote_date = max((quote['date'] for quote in quotes.values()), default=layout['quoteDate'])
    now = time()
    premarket = market == 'US' and bool(us_premarket_window(now))
    live_groups = {}
    for name, stocks in groups.items():
        entries = []
        for stock in stocks:
            quote = quotes.get(stock['symbol'])
            entry = {**stock, 'name': names.get(stock['symbol'], stock['name']), 'price': None, 'change': None}
            if quote and quote['date'] == quote_date and (quote.get('session') == 'premarket') == premarket:
                entry.update({field: quote[field] for field in ('price', 'change', 'regularPrice', 'regularChange', 'quoteTime') if field in quote})
            entries.append(entry)
        live_groups[name] = entries
    sectors = _sectors(live_groups, limit=None)
    counts = {sector['name']: sector.get('stockCount') for sector in layout['sectors']}
    for sector in sectors:
        if counts[sector['name']] is not None:
            sector['stockCount'] = counts[sector['name']]
    quote_time = max((stock.get('quoteTime') or '' for stocks in live_groups.values() for stock in stocks), default='')
    return {**layout, 'sectors': sectors, 'quoteDate': quote_date, 'quoteTime': quote_time or None,
            'session': 'premarket' if premarket else 'regular'}


def get_visible_sector_map(market: Market, language: str, symbols: list[str]) -> dict:
    now = time()
    day = (datetime.fromtimestamp(now, LAYOUT_TIMEZONE) - timedelta(hours=LAYOUT_RESET_HOUR_KST)).date().isoformat()
    language = language.lower().split('-')[0]
    return _visible_sector_map(market, language if language in ('ko', 'ja', 'zh') else 'en',
                               tuple(sorted(set(symbols))), day, int(now // CACHE_SECONDS))
