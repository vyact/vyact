import math

import yfinance as yf

NO_VOLUME_SYMBOLS = frozenset(('^VIX', '^TNX', 'DX-Y.NYB'))
MAX_OVERNIGHT_PRICE_RATIO = 4


def fetch_daily_history(symbol: str, *, period: str | None = None, start: str | None = None) -> list[dict]:
    history_range = {"start": start} if start else {"period": period}
    history = yf.Ticker(symbol).history(
        **history_range, interval="1d", auto_adjust=False, actions=False,
        raise_errors=True, timeout=15,
    )
    rows = []
    for timestamp, bar in history.sort_index().iterrows():
        prices = {key.lower(): float(bar[key]) for key in ("Open", "High", "Low", "Close")}
        if not all(math.isfinite(price) and price > 0 for price in prices.values()):
            continue
        volume = float(bar["Volume"])
        rows.append({
            "day": timestamp.date().isoformat(),
            **prices,
            "volume": int(volume) if symbol not in NO_VOLUME_SYMBOLS and math.isfinite(volume) and volume >= 0 else None,
        })
    for previous, current in zip(rows, rows[1:]):
        ratio = current["open"] / previous["close"]
        if not 1 / MAX_OVERNIGHT_PRICE_RATIO < ratio < MAX_OVERNIGHT_PRICE_RATIO:
            raise ValueError(f"Unverified price discontinuity between {previous['day']} and {current['day']}")
    return rows
