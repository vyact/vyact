"""Daily US 10-year TIPS yield, fetched on demand from FRED."""
import asyncio
from csv import Error as CsvError
from datetime import date, timedelta
from time import monotonic, time
from zipfile import BadZipFile

import httpx
from elastic_transport import TransportError
from elasticsearch import ApiError, ConflictError

from logger import get_logger
from services.db import RUNTIME_STATE_INDEX, get_es
from services.stock_analysis.fred import download_fred_csv, parse_fred_csv
from services.stock_analysis.market_indices import GLOBAL_CHART_TRADING_DAYS

REAL_YIELD_SYMBOL = 'DFII10'
DOCUMENT_ID = 'fred_us_10y_real_yield'
REFRESH_SECONDS = 6 * 60 * 60
RETRY_SECONDS = 15 * 60
REVISION_LOOKBACK = timedelta(days=365)

logger = get_logger(__name__)
_lock = asyncio.Lock()
_state = {}
_refresh_at = 0
_stale = False


async def _get_observations() -> tuple[list[tuple[str, float]], bool]:
    global _state, _refresh_at, _stale
    async with _lock:
        if monotonic() >= _refresh_at:
            delay = RETRY_SECONDS
            try:
                es = get_es()
                stored = await es.options(ignore_status=404).get(index=RUNTIME_STATE_INDEX, id=DOCUMENT_ID)
                if stored.get('found'):
                    _state = stored['_source']['value']
                remaining = _state.get('checkedAt', 0) + REFRESH_SECONDS - time()
                if remaining > 0:
                    delay = remaining
                else:
                    history = _state.get('history', {})
                    params = {'id': REAL_YIELD_SYMBOL}
                    if history:
                        params['cosd'] = (date.fromisoformat(max(history)) - REVISION_LOOKBACK).isoformat()
                    downloaded = parse_fred_csv(await download_fred_csv(params), (REAL_YIELD_SYMBOL,))[REAL_YIELD_SYMBOL]
                    if not downloaded:
                        raise ValueError('FRED returned no real yield observations')
                    updated = {'history': {**history, **downloaded}, 'checkedAt': time()}
                    version = ({'if_seq_no': stored['_seq_no'], 'if_primary_term': stored['_primary_term']}
                               if stored.get('found') else {'op_type': 'create'})
                    try:
                        await es.index(index=RUNTIME_STATE_INDEX, id=DOCUMENT_ID, document={'key': DOCUMENT_ID, 'value': updated}, **version)
                    except ConflictError:
                        updated = (await es.get(index=RUNTIME_STATE_INDEX, id=DOCUMENT_ID))['_source']['value']
                    _state = updated
                    delay = REFRESH_SECONDS
                _stale = False
            except (ApiError, TransportError, httpx.HTTPError, BadZipFile, ValueError, KeyError, CsvError) as exc:
                logger.warning('FRED 10-year real yield refresh failed: %s', exc)
                _stale = True
            _refresh_at = monotonic() + delay
        return sorted(_state.get('history', {}).items()), _stale


async def get_real_yield_quote() -> dict:
    observations, stale = await _get_observations()
    recent = observations[-GLOBAL_CHART_TRADING_DAYS:]
    day, value = recent[-1] if recent else (None, None)
    change = value - recent[-2][1] if len(recent) >= 2 else None
    return {'symbol': REAL_YIELD_SYMBOL, 'date': day, 'price': value, 'change': change,
            'changePercent': None, 'closes': [point for _, point in recent], 'stale': stale}


async def get_real_yield_prices() -> list[dict]:
    observations, stale = await _get_observations()
    if stale and not observations:
        raise ValueError('10-year real yield unavailable')
    return [{'day': day, 'open': value, 'high': value, 'low': value, 'close': value, 'volume': None}
            for day, value in observations]
