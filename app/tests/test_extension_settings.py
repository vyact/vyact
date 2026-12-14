import pytest

from starlette.requests import Request

from routers import browser_extension, chat
from services import extension_settings
from services.extension_settings import request_model_settings, request_tool_settings, settings_events


@pytest.mark.asyncio
async def test_settings_events_deliver_target_and_clean_up():
    assert not request_tool_settings("web")
    assert not request_model_settings()
    events = settings_events()
    assert await anext(events) is None
    assert request_tool_settings("web")
    assert await anext(events) == {"tab": "api", "mcpServerId": "web"}
    assert request_model_settings()
    assert await anext(events) == {"target": "model_settings"}
    await events.aclose()
    assert not request_tool_settings("web")
    assert not request_model_settings()


@pytest.mark.asyncio
async def test_settings_requests_keep_only_latest_target():
    events = settings_events()
    await anext(events)
    request_tool_settings("old")
    request_model_settings()
    request_tool_settings("new")
    assert (await anext(events))["mcpServerId"] == "new"
    await events.aclose()


@pytest.mark.asyncio
@pytest.mark.parametrize("value", [False, True, "none", "low", "high", "custom-stage:2"])
async def test_desktop_reasoning_only_applies_to_opted_in_streams(value, monkeypatch):
    monkeypatch.setattr(extension_settings, "desktop_reasoning", False)
    monkeypatch.setattr(chat, "_log_user_query", lambda _: None)
    request = Request({"type": "http", "client": ("127.0.0.1", 8000),
                       "headers": [(b"sec-fetch-site", b"same-origin")]})
    await browser_extension.sync_desktop_reasoning(browser_extension.DesktopReasoning(value=value), request)
    learning = chat.QueryRequest(question="subtitle", use_desktop_reasoning=True)
    ordinary = chat.QueryRequest(question="other", reasoning="medium")
    await chat.query_stream(learning)
    await chat.query_stream(ordinary)
    assert learning.reasoning == value
    assert ordinary.reasoning == "medium"
