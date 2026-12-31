"""One-time relocation of user records previously kept in system_settings."""
from elasticsearch import ConflictError
from elasticsearch.helpers import async_scan

from logger import get_logger
from services.db import (
    PLUGIN_STATE_INDEX, RUNTIME_STATE_INDEX, SETTINGS_INDEX, STOCK_GROUPS_INDEX,
    STOCK_PINNED_INDICES_INDEX, STOCK_QUESTIONS_INDEX, STOCK_TRADE_JOURNAL_INDEX, STOCK_WATCHLIST_INDEX, WEALTH_LAB_INDEX,
)

logger = get_logger(__name__)
MIGRATION_ID = "separate_settings_data_v1"
STOCK_INDICES = {
    "stock_analysis_trade_journal": STOCK_TRADE_JOURNAL_INDEX,
    "stock_analysis_groups": STOCK_GROUPS_INDEX,
    "stock_analysis_watchlist": STOCK_WATCHLIST_INDEX,
    "stock_analysis_questions_stock": STOCK_QUESTIONS_INDEX,
    "stock_analysis_questions_groups": STOCK_QUESTIONS_INDEX,
    "stock_analysis_pinned_indices": STOCK_PINNED_INDICES_INDEX,
    "stock_analysis_common_prompt": SETTINGS_INDEX,
    "stock_analysis_chart_settings": SETTINGS_INDEX,
    "stock_analysis_global_indicator_layout": SETTINGS_INDEX,
}
USER_DATA_INDICES = (set(STOCK_INDICES.values()) - {SETTINGS_INDEX}) | {WEALTH_LAB_INDEX}


def destination(key: str) -> str | None:
    if key == "wealth_lab" or key.startswith("wealth_lab_plan:"):
        return WEALTH_LAB_INDEX
    if key == "fred_bank_credit":
        return RUNTIME_STATE_INDEX
    if key.startswith("plugin_") and key.endswith("_legacy_migration"):
        return PLUGIN_STATE_INDEX
    index = STOCK_INDICES.get(key)
    return index if index != SETTINGS_INDEX else None


async def migrate_settings_data(es):
    if await es.exists(index=RUNTIME_STATE_INDEX, id=MIGRATION_ID):
        return

    # The scroll snapshot and conditional deletes protect concurrent writes.
    moved = set()
    conflicts = False
    async for hit in async_scan(es, index=SETTINGS_INDEX, query={"seq_no_primary_term": True}):
        key = hit["_id"]
        target = destination(key)
        if not target:
            continue
        source = hit["_source"]
        try:
            await es.create(index=target, id=key, document=source)
        except ConflictError:
            # An interrupted migration may have already copied this record.
            if (await es.get(index=target, id=key))["_source"] != source:
                logger.warning("Conflicting record in %s, retaining both copies: %s", target, key)
                conflicts = True
                continue
        moved.add(target)
        await es.delete(index=SETTINGS_INDEX, id=key, if_seq_no=hit["_seq_no"],
                        if_primary_term=hit["_primary_term"])
    if moved:
        await es.indices.refresh(index=[SETTINGS_INDEX, *sorted(moved)])
    if not conflicts:
        await es.index(index=RUNTIME_STATE_INDEX, id=MIGRATION_ID,
                       document={"key": MIGRATION_ID, "value": {"completed": True}})
