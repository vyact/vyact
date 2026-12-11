from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from services import mcp_approval_store
from services.mcp_client import MCPManager, _Server
from services.tool_approval import (
    ApprovalContext, await_tool_approval, current_approval_context, resolve_tool_approval,
)


@pytest.mark.asyncio
async def test_only_the_exact_call_is_remembered_across_sessions(tmp_path, monkeypatch):
    monkeypatch.setattr(mcp_approval_store, "INSTALL_DIR", tmp_path)
    name = "external__dispatch"
    args = {"operation": "lookup", "params": {"account": "private-account-value", "limit": 5}}
    scope = {"approval_server_id": "first", "approval_scope": "connection"}

    async def approve_and_remember(event):
        assert event["can_remember"]
        assert resolve_tool_approval(event["approval_id"], True, remember=True)

    async def reject(event):
        assert resolve_tool_approval(event["approval_id"], False)

    token = current_approval_context.set(ApprovalContext(interactive=True))
    try:
        assert await await_tool_approval(name, args, approve_and_remember, **scope)
    finally:
        current_approval_context.reset(token)

    token = current_approval_context.set(ApprovalContext(interactive=True))
    try:
        emitted = AsyncMock()
        assert await await_tool_approval(
            name, {"params": {"limit": 5, "account": "private-account-value"}, "operation": "lookup"},
            emitted, **scope,
        )
        emitted.assert_not_awaited()
        assert not await await_tool_approval(name, {**args, "operation": "order"}, reject, **scope)
        assert not await await_tool_approval(name, args, reject, **{**scope, "approval_scope": "new connection"})
        assert not await await_tool_approval(name, args, reject, **{**scope, "approval_server_id": "second"})
        assert mcp_approval_store.count_for_server("first") == 1
        assert b"private-account-value" not in (tmp_path / "mcp-approvals.sqlite3").read_bytes()
    finally:
        current_approval_context.reset(token)

    token = current_approval_context.set(ApprovalContext(mode="always_confirm", interactive=True))
    try:
        async def assert_one_time_only(event):
            assert not event["can_remember"]
            with pytest.raises(ValueError):
                resolve_tool_approval(event["approval_id"], True, remember=True)
            await reject(event)

        assert not await await_tool_approval(name, args, assert_one_time_only, **scope)
    finally:
        current_approval_context.reset(token)

    mcp_approval_store.clear_server("first")
    assert mcp_approval_store.count_for_server("first") == 0
    token = current_approval_context.set(ApprovalContext(interactive=True))
    try:
        assert not await await_tool_approval(name, args, reject, **scope)
    finally:
        current_approval_context.reset(token)


@pytest.mark.asyncio
async def test_changed_external_worker_cannot_use_previous_approval_scope(monkeypatch):
    manager = MCPManager()
    monkeypatch.setattr("services.mcp_client.get_tool_language", AsyncMock(return_value="en"))
    call = AsyncMock()
    tool = SimpleNamespace(name="dispatch", inputSchema={}, annotations=None)
    worker = SimpleNamespace(cfg={"_server_id": "external", "url": "https://example.test"},
                             server=_Server("remote", SimpleNamespace(call_tool=call), [tool]))
    manager._workers["remote"] = worker
    metadata = manager.get_tool_approval_metadata("remote__dispatch", include_scope=True)
    worker.cfg = {**worker.cfg, "_approval_revision": "changed"}
    result = await manager.call_tool("remote__dispatch", {}, approval_scope=metadata["approval_scope"])
    assert "remote" in result
    call.assert_not_awaited()
