"""Vyvow's user-managed API token, included in integration settings backups."""
from elasticsearch import NotFoundError

from services.db import INTEGRATION_SETTINGS_INDEX, get_es

TOKEN_DOCUMENT_ID = "vyvow_token"


async def read_token() -> str:
    return (await read_credentials(TOKEN_DOCUMENT_ID)).get("token", "")


async def read_credentials(document_id: str) -> dict:
    es = get_es()
    try:
        document = await es.get(index=INTEGRATION_SETTINGS_INDEX, id=document_id)
        return document.get("_source", {}).get("value", {})
    except NotFoundError:
        return {}
    finally:
        await es.close()


async def save_token(token: str) -> None:
    await save_credentials(TOKEN_DOCUMENT_ID, {"token": token.strip()})


async def save_credentials(document_id: str, credentials: dict) -> None:
    es = get_es()
    try:
        await es.index(
            index=INTEGRATION_SETTINGS_INDEX,
            id=document_id,
            document={"key": document_id, "value": credentials},
            refresh="wait_for",
        )
    finally:
        await es.close()
