"""Device-local approvals for exact external MCP calls."""
import hashlib
import json
import sqlite3
from contextlib import closing, contextmanager

from config import INSTALL_DIR


def fingerprint(value: object) -> str | None:
    try:
        payload = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError):
        return None
    return hashlib.sha256(payload.encode()).hexdigest()


@contextmanager
def _database():
    with closing(sqlite3.connect(INSTALL_DIR / "mcp-approvals.sqlite3", timeout=1)) as db, db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS remembered_calls (
                server_id TEXT NOT NULL,
                call_hash TEXT NOT NULL,
                PRIMARY KEY (server_id, call_hash)
            )
        """)
        yield db


def is_remembered(server_id: str, call_hash: str) -> bool:
    if not (INSTALL_DIR / "mcp-approvals.sqlite3").is_file():
        return False
    with _database() as db:
        return db.execute(
            "SELECT 1 FROM remembered_calls WHERE server_id = ? AND call_hash = ?",
            (server_id, call_hash),
        ).fetchone() is not None


def remember(server_id: str, call_hash: str) -> None:
    with _database() as db:
        db.execute("INSERT OR IGNORE INTO remembered_calls VALUES (?, ?)", (server_id, call_hash))


def count_for_server(server_id: str) -> int:
    if not (INSTALL_DIR / "mcp-approvals.sqlite3").is_file():
        return 0
    with _database() as db:
        return int(db.execute(
            "SELECT COUNT(*) FROM remembered_calls WHERE server_id = ?", (server_id,),
        ).fetchone()[0])


def clear_server(server_id: str) -> None:
    if not (INSTALL_DIR / "mcp-approvals.sqlite3").is_file():
        return
    with _database() as db:
        db.execute("DELETE FROM remembered_calls WHERE server_id = ?", (server_id,))
