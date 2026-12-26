import math
from functools import lru_cache
from time import time

import yfinance as yf

from services.stock_analysis.daily_history import fetch_daily_history
from services.stock_analysis.market_indices import INDEX_SYMBOLS
from services.stock_analysis.symbols import yahoo_symbol

PRICE_HISTORY_PERIOD = "10y"
INDEX_HISTORY_PERIOD = "max"


def fetch_prices(symbol: str, *, start: str | None = None) -> list[dict]:
    symbol = yahoo_symbol(symbol)
    period = INDEX_HISTORY_PERIOD if symbol in INDEX_SYMBOLS else PRICE_HISTORY_PERIOD
    return fetch_daily_history(symbol, period=period, start=start)


SPARKLINE_TRADING_DAYS = 20
SPARKLINE_CACHE_SECONDS = 3600


@lru_cache(maxsize=1024)
def _fetch_sparkline(symbol: str, cache_window: int) -> tuple[float, ...]:
    history = yf.Ticker(yahoo_symbol(symbol)).history(
        period="3mo", interval="1d", auto_adjust=True, actions=False,
        raise_errors=True, timeout=15,
    )
    return tuple(float(close) for close in history["Close"].dropna().tail(SPARKLINE_TRADING_DAYS)
                 if math.isfinite(float(close)) and float(close) > 0)


def fetch_sparkline(symbol: str) -> list[float]:
    return list(_fetch_sparkline(symbol, int(time() // SPARKLINE_CACHE_SECONDS)))
