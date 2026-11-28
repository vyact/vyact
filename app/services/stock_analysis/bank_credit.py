"""US bank lending observations from FRED's public graph download."""
import asyncio
import csv
from datetime import date, datetime, time as clock_time, timedelta
from io import BytesIO
from math import isfinite
from time import monotonic, time
from zipfile import BadZipFile, ZipFile, is_zipfile
from zoneinfo import ZoneInfo

import httpx
from elastic_transport import TransportError
from elasticsearch import ApiError, ConflictError

from logger import get_logger
from services.db import RUNTIME_STATE_INDEX, SETTINGS_INDEX, get_es

FRED_CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv'
SERIES = {'balance': 'TOTCI', 'standards': 'DRTSCILM', 'demand': 'DRSDCILM'}
SERIES_BY_CODE = {code: key for key, code in SERIES.items()}
DOCUMENT_ID = 'fred_bank_credit'
REVISION_LOOKBACK = timedelta(days=365)
RELEASE_GROUPS = {'weekly': ('balance',), 'quarterly': ('standards', 'demand')}
EASTERN = ZoneInfo('America/New_York')
WEEKLY_RELEASE_TIME = clock_time(16, 15)
CHECK_INTERVAL = timedelta(hours=12)
DELAY_WINDOW = timedelta(days=2)
DELAYED_CHECK_INTERVAL = timedelta(days=1)
SURVEY_CHECK_START_DAY = 15
RETRY_SECONDS = 15 * 60

logger = get_logger(__name__)
_lock = asyncio.Lock()
_state = None
_stale = True
_refresh_at = 0


def _parse_download(content: bytes, keys: tuple[str, ...]) -> dict[str, dict[str, float]]:
    observations: dict[str, dict[str, float]] = {SERIES[key]: {} for key in keys}
    found_columns = set()

    def read_csv(data: bytes):
        rows = csv.DictReader(data.decode('utf-8-sig').splitlines())
        columns = observations.keys() & set(rows.fieldnames or [])
        found_columns.update(columns)
        for row in rows:
            for series in columns:
                raw = row[series]
                if raw not in (None, '', '.'):
                    value = float(raw)
                    if isfinite(value):
                        observations[series][date.fromisoformat(row['observation_date']).isoformat()] = value

    if is_zipfile(BytesIO(content)):
        with ZipFile(BytesIO(content)) as archive:
            for entry in archive.infolist():
                if entry.filename.endswith('.csv'):
                    read_csv(archive.read(entry))
    else:
        read_csv(content)

    if found_columns != set(observations):
        raise ValueError('FRED download is missing bank credit series')
    return {key: observations[SERIES[key]] for key in keys}


def _next_check(group: str, history: dict, checked_at: float) -> float:
    keys = RELEASE_GROUPS[group]
    if any(not history.get(key) for key in keys):
        return 0
    latest = min(date.fromisoformat(max(history[key])) for key in keys)
    checked = datetime.fromtimestamp(checked_at, EASTERN)
    if group == 'weekly':
        # H.8 normally publishes a Wednesday observation on Friday of the following week.
        next_release = datetime.combine(latest + timedelta(days=16), WEEKLY_RELEASE_TIME, EASTERN)
        early_release = next_release - timedelta(days=1)
        if checked < early_release:
            return early_release.timestamp()
        if checked < next_release:
            return next_release.timestamp()
        interval = CHECK_INTERVAL if checked < next_release + DELAY_WINDOW else DELAYED_CHECK_INTERVAL
        return (checked + interval).timestamp()

    next_month = latest.month + 3
    start = datetime(latest.year + (next_month - 1) // 12, (next_month - 1) % 12 + 1,
                     SURVEY_CHECK_START_DAY, tzinfo=EASTERN)
    return max(start, checked + DELAYED_CHECK_INTERVAL).timestamp()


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


async def _download_history(history: dict, keys: tuple[str, ...]) -> dict:
    params = {'id': ','.join(SERIES[key] for key in keys)}
    if all(history.get(key) for key in keys):
        # Overlap recent dates so revised values replace the earlier observations.
        earliest_latest = min(max(history[key]) for key in keys)
        params['cosd'] = (date.fromisoformat(earliest_latest) - REVISION_LOOKBACK).isoformat()

    async with httpx.AsyncClient(timeout=8, follow_redirects=True) as client:
        response = await client.get(FRED_CSV_URL, params=params)
        response.raise_for_status()
    downloaded = _parse_download(response.content, keys)
    merged = {key: {**history.get(key, {}), **points} for key, points in downloaded.items()}
    if not all(merged.values()):
        raise ValueError('FRED download is missing bank credit observations')
    return merged


async def _load_state(es, index=SETTINGS_INDEX) -> dict | None:
    result = await es.options(ignore_status=404).get(index=index, id=DOCUMENT_ID)
    return result if result.get('found') else None


async def include_legacy_bank_credit_in_backup(es) -> None:
    if await _load_state(es):
        return
    legacy = await _load_state(es, RUNTIME_STATE_INDEX)
    if not legacy:
        return
    try:
        await es.index(index=SETTINGS_INDEX, id=DOCUMENT_ID, document=legacy['_source'],
                       op_type='create', refresh='wait_for')
    except ConflictError:
        # A concurrent chart request already copied or updated the history.
        return


async def _refresh_state() -> tuple[float, bool]:
    global _state
    es = get_es()
    stored = await _load_state(es)
    legacy = await _load_state(es, RUNTIME_STATE_INDEX) if stored is None else None
    source = stored or legacy
    if source:
        _state = source['_source']['value']

    history = dict(_state['history']) if _state else {}
    checked_at = dict(_state.get('checkedAt', {})) if _state else {}
    due = [group for group in RELEASE_GROUPS if _next_check(group, history, checked_at.get(group, 0)) <= time()]
    failed = False
    updated_groups = []
    # Keep the initial full import in one request; later checks follow each release.
    batches = [due] if not history and due else [[group] for group in due]
    for groups in batches:
        keys = tuple(key for group in groups for key in RELEASE_GROUPS[group])
        try:
            history.update(await _download_history(history, keys))
        except (httpx.HTTPError, BadZipFile, ValueError, KeyError, csv.Error) as exc:
            logger.warning('FRED bank credit download failed for %s: %s', ', '.join(groups), exc)
            failed = True
            continue
        checked_at.update(dict.fromkeys(groups, time()))
        updated_groups.extend(groups)

    if updated_groups or legacy:
        updated = {'history': history, 'checkedAt': checked_at}
        version = (
            {'if_seq_no': stored['_seq_no'], 'if_primary_term': stored['_primary_term']}
            if stored else {'op_type': 'create'}
        )
        try:
            await es.index(index=SETTINGS_INDEX, id=DOCUMENT_ID,
                           document={'key': DOCUMENT_ID, 'value': updated}, **version)
        except ConflictError:
            # Recompute schedules from the version committed by the other worker.
            winner = await _load_state(es)
            if winner is None:
                raise
            updated = winner['_source']['value']
        _state = updated
        history, checked_at = updated['history'], updated.get('checkedAt', {})

    if failed:
        return RETRY_SECONDS, True
    next_check = min(_next_check(group, history, checked_at.get(group, 0)) for group in RELEASE_GROUPS)
    return max(RETRY_SECONDS, next_check - time()), False


async def _get_state() -> tuple[dict | None, bool]:
    global _stale, _refresh_at
    async with _lock:
        if monotonic() >= _refresh_at:
            try:
                delay, _stale = await _refresh_state()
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


async def invalidate_bank_credit_cache() -> None:
    global _state, _refresh_at, _stale
    async with _lock:
        _state = None
        _refresh_at = 0
        _stale = True
