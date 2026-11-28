import asyncio
from datetime import datetime
from unittest.mock import AsyncMock, Mock

from services.stock_analysis import bank_credit


def eastern(year, month, day, hour=16, minute=15):
    return datetime(year, month, day, hour, minute, tzinfo=bank_credit.EASTERN).timestamp()


def test_weekly_check_covers_early_release_and_delays():
    history = {'balance': {'2026-11-18': 3007.45}}
    assert bank_credit._next_check('weekly', history, 0) == eastern(2026, 12, 3)
    assert bank_credit._next_check('weekly', history, eastern(2026, 12, 3)) == eastern(2026, 12, 4)
    assert bank_credit._next_check('weekly', history, eastern(2026, 12, 4)) == eastern(2026, 12, 5, 4)
    assert bank_credit._next_check('weekly', history, eastern(2026, 12, 6)) == eastern(2026, 12, 7)
    history['balance']['2026-11-25'] = 3010
    assert bank_credit._next_check('weekly', history, eastern(2026, 12, 4)) == eastern(2026, 12, 10)


def test_quarterly_check_waits_for_both_surveys():
    history = {'standards': {'2026-10-01': 1.7}, 'demand': {'2026-10-01': -11.7}}
    assert bank_credit._next_check('quarterly', history, 0) == eastern(2027, 1, 15, 0, 0)
    history['standards']['2027-01-01'] = 2
    assert bank_credit._next_check('quarterly', history, eastern(2027, 2, 1)) == eastern(2027, 2, 2)
    history['demand']['2027-01-01'] = -3
    assert bank_credit._next_check('quarterly', history, eastern(2027, 2, 2)) == eastern(2027, 4, 15, 0, 0)


def test_weekly_refresh_reuses_legacy_quarterly_history(monkeypatch):
    stored = {
        '_source': {'value': {'history': {
            'balance': {'2026-11-18': 3007.45},
            'standards': {'2026-10-01': 1.7},
            'demand': {'2026-10-01': -11.7},
        }, 'refreshedAt': eastern(2026, 11, 27)}},
        '_seq_no': 1,
        '_primary_term': 1,
    }
    es = Mock(index=AsyncMock())
    download = AsyncMock(return_value={'balance': {'2026-11-18': 3007.45, '2026-11-25': 3010}})
    monkeypatch.setattr(bank_credit, '_state', None)
    monkeypatch.setattr(bank_credit, 'get_es', lambda: es)
    monkeypatch.setattr(bank_credit, '_load_state', AsyncMock(return_value=stored))
    monkeypatch.setattr(bank_credit, '_download_history', download)
    monkeypatch.setattr(bank_credit, 'time', lambda: eastern(2026, 12, 4))

    delay, stale = asyncio.run(bank_credit._refresh_state())

    assert not stale and delay == 6 * 86400
    assert download.await_args.args[1] == ('balance',)
    updated = es.index.await_args.kwargs['document']['value']
    assert updated['history']['standards'] == {'2026-10-01': 1.7}
    assert updated['history']['demand'] == {'2026-10-01': -11.7}
    assert updated['checkedAt'] == {'weekly': eastern(2026, 12, 4)}


def test_reads_single_series_csv():
    content = b'observation_date,TOTCI\n2026-11-18,3007.4514\n2026-11-25,\n'
    assert bank_credit._parse_download(content, ('balance',)) == {
        'balance': {'2026-11-18': 3007.4514},
    }


def test_backup_copies_legacy_history_without_fetching_fred(monkeypatch):
    legacy_doc = {'key': bank_credit.DOCUMENT_ID, 'value': {'history': {'balance': {'2026-11-18': 3007.45}}}}
    read = AsyncMock(side_effect=[None, {'_source': legacy_doc}])
    es = Mock(index=AsyncMock())
    monkeypatch.setattr(bank_credit, '_load_state', read)

    asyncio.run(bank_credit.include_legacy_bank_credit_in_backup(es))

    assert read.await_args.args == (es, bank_credit.RUNTIME_STATE_INDEX)
    es.index.assert_awaited_once_with(index=bank_credit.SETTINGS_INDEX, id=bank_credit.DOCUMENT_ID,
                                      document=legacy_doc, op_type='create', refresh='wait_for')
