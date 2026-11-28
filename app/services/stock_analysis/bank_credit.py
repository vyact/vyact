"""US bank lending observations from FRED's public graph download."""
import asyncio
import csv
from datetime import date, timedelta
from io import BytesIO
from math import isfinite
from time import monotonic, time
from zipfile import BadZipFile, ZipFile

import httpx
from elastic_transport import TransportError
from elasticsearch import ApiError, ConflictError

from logger import get_logger
from services.db import RUNTIME_STATE_INDEX, get_es

FRED_CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv'
SERIES = {'balance': 'TOTCI', 'standards': 'DRTSCILM', 'demand': 'DRSDCILM'}
SERIES_BY_CODE = {code: key for key, code in SERIES.items()}
DOCUMENT_ID = 'fred_bank_credit'
REVISION_LOOKBACK = timedelta(days=365)
CACHE_SECONDS = 12 * 60 * 60
RETRY_SECONDS = 15 * 60

logger = get_logger(__name__)
_lock = asyncio.Lock()
_state = None
_stale = True
_refresh_at = 0


def _parse_download(content: bytes) -> dict[str, dict[str, float]]:
    observations: dict[str, dict[str, float]] = {series: {} for series in SERIES.values()}
    found_columns = set()
    with ZipFile(BytesIO(content)) as archive:
        for entry in archive.infolist():
            if not entry.filename.endswith('.csv'):
                continue
            rows = csv.DictReader(archive.read(entry).decode('utf-8-sig').splitlines())
            columns = observations.keys() & set(rows.fieldnames or [])
            found_columns.update(columns)
            for row in rows:
                for series in columns:
                    raw = row[series]
                    if raw not in (None, '', '.'):
                        value = float(raw)
                        if isfinite(value):
                            observations[series][date.fromisoformat(row['observation_date']).isoformat()] = value

    if found_columns != set(observations):
        raise ValueError('FRED download is missing bank credit series')
    return {key: observations[series] for key, series in SERIES.items()}


def _survey_summary(points: dict[str, float], latest: str) -> dict:
    return {'date': latest, 'value': points[latest], 'closes': [points[day] for day in sorted(points)[-12:]]}


def _summary(history: dict) -> dict:
    balances, standards, demand = (history[key] for key in SERIES)
    latest_week = max(balances)
    prior_week = (date.fromisoformat(latest_week) - timedelta(weeks=4)).isoformat()
    prior_balance = balances.get(prior_week)
    standards_date, demand_date = max(standards), max(demand)
    return {
        'date': latest_week,
        'balance': balances[latest_week],
        'changePercent': (balances[latest_week] / prior_balance - 1) * 100 if prior_balance else None,
        'closes': [balances[week] for week in sorted(balances)[-13:]],
        'standards': _survey_summary(standards, standards_date),
        'demand': _survey_summary(demand, demand_date),
    }


async def _download_history(history: dict) -> dict:
    params = {'id': ','.join(SERIES.values())}
    if history:
        # Overlap recent dates so revised values replace the earlier observations.
        earliest_latest = min(max(points) for points in history.values())
        params['cosd'] = (date.fromisoformat(earliest_latest) - REVISION_LOOKBACK).isoformat()

    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
        response = await client.get(FRED_CSV_URL, params=params)
        response.raise_for_status()
    downloaded = _parse_download(response.content)
    merged = {key: {**history.get(key, {}), **points} for key, points in downloaded.items()}
    if not all(merged.values()):
        raise ValueError('FRED download is missing bank credit observations')
    return merged


async def _load_state(es) -> dict | None:
    result = await es.options(ignore_status=404).get(index=RUNTIME_STATE_INDEX, id=DOCUMENT_ID)
    return result if result.get('found') else None


async def _refresh_state() -> float:
    global _state
    es = get_es()
    stored = await _load_state(es)
    if stored:
        _state = stored['_source']['value']
        remaining = _state['refreshedAt'] + CACHE_SECONDS - time()
        if remaining > 0:
            return min(remaining, CACHE_SECONDS)

    history = await _download_history(_state['history'] if _state else {})
    updated = {'history': history, 'refreshedAt': time()}
    version = (
        {'if_seq_no': stored['_seq_no'], 'if_primary_term': stored['_primary_term']}
        if stored else {'op_type': 'create'}
    )
    try:
        await es.index(index=RUNTIME_STATE_INDEX, id=DOCUMENT_ID,
                       document={'key': DOCUMENT_ID, 'value': updated}, **version)
    except ConflictError:
        # Another worker committed the refresh. Read its version for both responses.
        winner = await _load_state(es)
        if winner is None:
            raise
        updated = winner['_source']['value']
    _state = updated
    return CACHE_SECONDS


async def _get_state() -> tuple[dict | None, bool]:
    global _stale, _refresh_at
    async with _lock:
        if monotonic() >= _refresh_at:
            try:
                delay = await _refresh_state()
                _stale = False
            except (ApiError, TransportError, httpx.HTTPError, BadZipFile, ValueError, KeyError, csv.Error) as exc:
                logger.warning('FRED bank credit refresh failed: %s', exc)
                delay = RETRY_SECONDS
                _stale = True
            _refresh_at = monotonic() + delay
        return _state, _stale


async def get_bank_credit() -> dict:
    state, stale = await _get_state()
    return {'data': _summary(state['history']) if state else None, 'stale': stale}


async def get_bank_credit_history() -> dict:
    state, stale = await _get_state()
    return {
        'data': {
            key: [{'date': day, 'value': value} for day, value in sorted(points.items())]
            for key, points in state['history'].items()
        } if state else None,
        'stale': stale,
    }


async def get_bank_credit_chat_observations(symbol: str) -> list[dict]:
    state, _ = await _get_state()
    if not state:
        return []
    points = state['history'][SERIES_BY_CODE[symbol]]
    return [{'day': day, 'value': value} for day, value in sorted(points.items())]
