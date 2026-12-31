from unittest.mock import AsyncMock, patch

from elasticsearch import ConflictError
import pytest

from routers.backup import _BACKUP_EXCLUDED_INDICES, _UPSERT_INDICES
from services import settings_data as migration
from services.db import SETTINGS_INDEX, STOCK_GROUPS_INDEX, STOCK_WATCHLIST_INDEX


def test_user_data_is_included_in_normal_data_backups():
    assert migration.USER_DATA_INDICES == {
        'wealth_lab', 'stock_trade_journal', 'stock_groups', 'stock_watchlist', 'stock_saved_questions', 'stock_pinned_indices',
    }
    assert migration.USER_DATA_INDICES.isdisjoint(_BACKUP_EXCLUDED_INDICES | _UPSERT_INDICES)
    assert migration.destination('fred_bank_credit') == 'runtime_state'
    assert migration.destination('plugin_example_legacy_migration') == 'plugin_state'
    for key in ('config', 'ui_theme', 'stock_api:KR', 'stock_analysis_chart_settings',
                'stock_analysis_global_indicator_layout', 'plugin_example_settings'):
        assert migration.destination(key) is None


def scan(*keys):
    async def records(es, index, query):
        assert index == SETTINGS_INDEX and query['seq_no_primary_term']
        for seq, key in enumerate(keys):
            yield {'_id': key, '_seq_no': seq, '_primary_term': 3,
                   '_source': {'key': key, 'value': {'items': []}}}
    return patch.object(migration, 'async_scan', records)


@pytest.mark.asyncio
async def test_migration_preserves_empty_lists_and_only_deletes_copied_versions():
    es = AsyncMock()
    es.exists.return_value = False
    with scan('config', 'stock_analysis_watchlist', 'stock_analysis_groups', 'wealth_lab',
              'wealth_lab_plan:123', 'stock_analysis_questions_stock', 'stock_analysis_questions_groups',
              'stock_analysis_pinned_indices'):
        await migration.migrate_settings_data(es)
    assert [c.kwargs['index'] for c in es.create.await_args_list] == [
        STOCK_WATCHLIST_INDEX, STOCK_GROUPS_INDEX, 'wealth_lab', 'wealth_lab',
        'stock_saved_questions', 'stock_saved_questions', 'stock_pinned_indices',
    ]
    assert es.delete.await_count == es.create.await_count
    for seq, (create, delete) in enumerate(zip(es.create.await_args_list, es.delete.await_args_list), 1):
        key = create.kwargs['id']
        assert create.kwargs['document'] == {'key': key, 'value': {'items': []}}
        assert delete.kwargs == dict(index=SETTINGS_INDEX, id=key, if_seq_no=seq, if_primary_term=3)
    assert es.index.await_args.kwargs['id'] == migration.MIGRATION_ID
    es.exists.return_value = True
    with scan('stock_analysis_groups'):
        await migration.migrate_settings_data(es)
    assert es.create.await_count == 7


@pytest.mark.asyncio
@pytest.mark.parametrize('same', [True, False])
async def test_retry_only_removes_identical_copies(same):
    es = AsyncMock()
    es.exists.return_value = False
    es.create.side_effect = ConflictError('exists', {}, {})
    key = 'stock_analysis_groups'
    es.get.return_value = {'_source': {'key': key, 'value': {'items': [] if same else ['new']}}}
    with scan(key):
        await migration.migrate_settings_data(es)
    assert es.delete.await_count == es.index.await_count == int(same)


@pytest.mark.asyncio
async def test_write_failure_keeps_source_and_does_not_mark_complete():
    es = AsyncMock()
    es.exists.return_value = False
    es.create.side_effect = RuntimeError('write failed')
    with scan('wealth_lab'), pytest.raises(RuntimeError, match='write failed'):
        await migration.migrate_settings_data(es)
    es.delete.assert_not_awaited()
    es.index.assert_not_awaited()
