import logging
import math

import yfinance as yf

from services.stock_analysis.market_sessions import COMMODITY_CALENDARS, commodity_trade_day

NO_VOLUME_SYMBOLS = frozenset(('^VIX', '^TNX', 'DX-Y.NYB'))
MAX_OVERNIGHT_PRICE_RATIO = 4


def _volume(symbol, value):
    if symbol in NO_VOLUME_SYMBOLS or value is None or not math.isfinite(value) or value < 0:
        return None
    return int(value)


def fetch_daily_history(symbol: str, *, period: str | None = None, start: str | None = None) -> list[dict]:
    history_range = {"start": start} if start else {"period": period}
    ticker = yf.Ticker(symbol)
    history = ticker.history(
        **history_range, interval="1d", auto_adjust=False, actions=False,
        raise_errors=True, timeout=15,
    )
    rows = []
    for timestamp, bar in history.sort_index().iterrows():
        prices = {key.lower(): float(bar[key]) for key in ("Open", "High", "Low", "Close")}
        if not all(math.isfinite(price) and price > 0 for price in prices.values()):
            continue
        rows.append({
            "day": timestamp.date().isoformat(),
            **prices,
            "volume": _volume(symbol, bar["Volume"]),
        })
    for previous, current in zip(rows, rows[1:]):
        ratio = current["open"] / previous["close"]
        if not 1 / MAX_OVERNIGHT_PRICE_RATIO < ratio < MAX_OVERNIGHT_PRICE_RATIO:
            raise ValueError(f"Unverified price discontinuity between {previous['day']} and {current['day']}")
    if rows and symbol in COMMODITY_CALENDARS:
        try:
            _append_live_session(symbol, ticker, rows)
        except Exception:
            logging.getLogger(__name__).warning("Live futures bar unavailable for %s", symbol, exc_info=True)
    return rows


def _append_live_session(symbol, ticker, rows):
    # Yahoo can publish an overnight quote before adding its daily candle.
    stamp = ticker.history_metadata.get("regularMarketTime")
    if not stamp:
        return
    timestamp = stamp.timestamp() if hasattr(stamp, "timestamp") else stamp
    day = commodity_trade_day(symbol, timestamp)
    if not day or day <= rows[-1]["day"]:
        return

    # Keep a price-only observation even if the secondary quote request fails.
    close = ticker.history_metadata.get("regularMarketPrice")
    if close and math.isfinite(close) and close > 0:
        rows.append({"day": day, "close": close, "volume": None, "quoteOnly": True})

    info = ticker.info
    quote_time = info.get("regularMarketTime")
    if not quote_time or commodity_trade_day(symbol, quote_time) != day:
        return
    prices = {key: info.get("regularMarket" + field) for key, field in (
        ("open", "Open"), ("high", "DayHigh"), ("low", "DayLow"), ("close", "Price"),
    )}
    if not all(value and math.isfinite(value) and value > 0 for value in prices.values()):
        return
    if not all(prices["low"] <= prices[key] <= prices["high"] for key in ("open", "close")):
        return
    if rows[-1]["day"] == day:
        rows.pop()
    rows.append({"day": day, **prices, "volume": _volume(symbol, info.get("regularMarketVolume"))})
