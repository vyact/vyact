import json
import sys
from copy import deepcopy
from datetime import datetime, timezone
from unittest.mock import AsyncMock
from zoneinfo import ZoneInfo
from zipfile import ZipFile

import httpx
import pytest
from fastapi import FastAPI

from routers import scheduled_tasks as task_routes
from routers.scheduled_tasks import router
from services import scheduled_task_packages, scheduled_tasks


@pytest.mark.asyncio
async def test_missed_slots_replay_once_in_order_and_manual_run_keeps_cursor(monkeypatch):
    monkeypatch.setattr(scheduled_tasks, "get_localzone", lambda: ZoneInfo("Asia/Seoul"))
    monkeypatch.setattr(scheduled_tasks, "now", lambda: datetime(2026, 12, 11, 12, tzinfo=timezone.utc))
    definition = scheduled_tasks.TaskDefinition(
        name="Fixture", cron="0 0 9,20 * * *", enabled=True,
    )
    state = scheduled_tasks.new_task_state(definition)
    state["cursor"] = "2026-12-10T23:00:00+00:00"
    es = AsyncMock()

    async def read(**kwargs):
        return {"_id": "task", "_source": deepcopy(state), "_seq_no": 1, "_primary_term": 1}

    async def write(**kwargs):
        state.update(kwargs["document"])

    es.get.side_effect = read
    es.index.side_effect = write
    monkeypatch.setattr(scheduled_tasks, "get_es", lambda: es)
    execute = AsyncMock()
    monkeypatch.setattr(scheduled_tasks, "execute", execute)

    assert await scheduled_tasks.tick("task")
    assert await scheduled_tasks.tick("task")
    assert not await scheduled_tasks.tick("task")
    assert [entry["scheduled_at"] for entry in reversed(state["history"])] == [
        "2026-12-11T00:00:00+00:00", "2026-12-11T11:00:00+00:00",
    ]

    cursor = state["cursor"]
    state["manual"] = scheduled_tasks.now().isoformat()
    assert await scheduled_tasks.tick("task")
    assert not await scheduled_tasks.tick("task")
    assert state["cursor"] == cursor
    assert execute.await_count == 3


@pytest.mark.asyncio
async def test_executable_output_is_posted_as_json(monkeypatch):
    response = AsyncMock()
    response.post.return_value.raise_for_status = lambda: None
    client = AsyncMock()
    client.__aenter__.return_value = response
    monkeypatch.setattr(scheduled_tasks.httpx, "AsyncClient", lambda **kwargs: client)
    definition = scheduled_tasks.TaskDefinition(
        name="Fixture", cron="0 0 9 * * *", executable=sys.executable,
        arguments=["-c", 'print(\'{"count": 3}\')'], upload_url="https://example.com/task",
    )

    await scheduled_tasks.execute(definition, "task:slot")

    response.post.assert_awaited_once_with(
        "https://example.com/task", headers={"Idempotency-Key": "task:slot"}, json={"count": 3},
    )


def test_spring_forward_does_not_shift_a_cron_slot_to_an_unscheduled_time(monkeypatch):
    monkeypatch.setattr(scheduled_tasks, "get_localzone", lambda: ZoneInfo("America/New_York"))
    definition = scheduled_tasks.TaskDefinition(
        name="Fixture", cron="0 30 2 * * *",
    )
    start = datetime(2026, 3, 7, 8, tzinfo=timezone.utc)
    assert next(scheduled_tasks.occurrences(definition, start)) == datetime(
        2026, 3, 9, 6, 30, tzinfo=timezone.utc,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("code", "status", "message"), [
    ("print('출력', flush=True)", "succeeded", "출력"),
    ("raise RuntimeError('failed fixture')", "failed", "RuntimeError: failed fixture"),
    ("print(", "failed", "never closed"),
])
async def test_python_test_api_returns_output_and_status(monkeypatch, tmp_path, code, status, message):
    monkeypatch.setattr(scheduled_tasks, "INSTALL_DIR", tmp_path)
    app = FastAPI()
    app.include_router(router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as client:
        response = await client.post(
            "/scheduled-tasks/test", json={"python_code": code},
            headers={"X-Vyact-Settings": "scheduled-tasks"},
        )
        response.raise_for_status()
    events = [json.loads(line) for line in response.text.splitlines()]
    assert message in "".join(event.get("output", "") for event in events)
    assert events[-1] == {"status": status}


def test_seconds_first_cron_uses_selected_time_zone(monkeypatch):
    monkeypatch.setattr(scheduled_tasks, "get_localzone", lambda: ZoneInfo("America/New_York"))
    definition = scheduled_tasks.TaskDefinition(
        name="Fixture", cron="15 0 21 * * *", timezone="Asia/Seoul",
    )
    start = datetime(2026, 12, 11, 11, tzinfo=timezone.utc)
    assert next(scheduled_tasks.occurrences(definition, start)) == datetime(
        2026, 12, 11, 12, 0, 15, tzinfo=timezone.utc,
    )
    with pytest.raises(ValueError, match="Invalid time zone"):
        scheduled_tasks.TaskDefinition(name="Fixture", cron="0 0 21 * * *", timezone="Bad/Zone")


def test_cron_requires_seconds_as_the_first_of_six_fields():
    with pytest.raises(ValueError, match="Invalid cron expression"):
        scheduled_tasks.TaskDefinition(name="Fixture", cron="0 21 * * *")


@pytest.mark.asyncio
async def test_list_toggle_changes_only_enabled_and_cursor(monkeypatch):
    source = {
        "enabled": True, "cursor": "2026-12-11T00:00:00+00:00",
        "cron": "0 30 9,20 * * *", "python_code": "print(1)", "history": [{"id": "prior_run"}],
    }
    hit = {"_id": "task", "_source": source}
    write = AsyncMock()
    monkeypatch.setattr(task_routes, "get_task", AsyncMock(return_value=hit))
    monkeypatch.setattr(task_routes, "save_state", write)
    monkeypatch.setattr(task_routes, "now", lambda: datetime(2026, 12, 11, 12, tzinfo=timezone.utc))
    app = FastAPI()
    app.include_router(router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as client:
        result = await client.patch("/scheduled-tasks/task/enabled", json={"enabled": False},
                                    headers={"X-Vyact-Settings": "scheduled-tasks"})
    assert result.raise_for_status().json() == {"id": "task", "enabled": False}
    write.assert_awaited_once_with(hit, {**source, "enabled": False, "cursor": "2026-12-11T12:00:00+00:00"})


@pytest.mark.asyncio
async def test_manual_run_returns_the_timestamp_used_to_track_its_result(monkeypatch):
    hit = {"_id": "task", "_source": {"enabled": True}}
    write = AsyncMock()
    monkeypatch.setattr(task_routes, "get_task", AsyncMock(return_value=hit))
    monkeypatch.setattr(task_routes, "save_state", write)
    monkeypatch.setattr(task_routes, "now", lambda: datetime(2026, 12, 11, 12, tzinfo=timezone.utc))
    app = FastAPI()
    app.include_router(router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as client:
        result = await client.post("/scheduled-tasks/task/run",
                                   headers={"X-Vyact-Settings": "scheduled-tasks"})
    assert result.status_code == 202
    assert result.json() == {"id": "task", "scheduled_at": "2026-12-11T12:00:00+00:00"}
    write.assert_awaited_once_with(hit, {"enabled": True, "manual": result.json()["scheduled_at"]})


@pytest.mark.asyncio
async def test_package_dependencies_are_installed_and_reused_by_test_and_scheduled_runs(monkeypatch, tmp_path):
    monkeypatch.setattr(scheduled_task_packages, "INSTALL_DIR", tmp_path)
    monkeypatch.setattr(scheduled_tasks, "INSTALL_DIR", tmp_path)
    dist_info = "vyact_fixture_dependency-1.0.dist-info"
    wheel = tmp_path / "vyact_fixture_dependency-1.0-py3-none-any.whl"
    with ZipFile(wheel, "w") as archive:
        archive.writestr("vyact_fixture_dependency.py", "VALUE = 'task package loaded'\n")
        archive.writestr(f"{dist_info}/METADATA", "Metadata-Version: 2.1\nName: vyact-fixture-dependency\nVersion: 1.0\n")
        archive.writestr(f"{dist_info}/WHEEL", "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n")
        archive.writestr(f"{dist_info}/RECORD", "")

    requirements = f"vyact-fixture-dependency @ {wheel.as_uri()}"
    code = "from vyact_fixture_dependency import VALUE; print(VALUE)"
    app = FastAPI()
    app.include_router(router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as client:
        response = await client.post(
            "/scheduled-tasks/test", json={"python_code": code, "requirements": requirements},
            headers={"X-Vyact-Settings": "scheduled-tasks"},
        )
    events = [json.loads(line) for line in response.raise_for_status().text.splitlines()]
    assert events[-1] == {"status": "succeeded"}
    assert "task package loaded" in "".join(event.get("output", "") for event in events)

    wheel.unlink()
    task = scheduled_tasks.TaskDefinition(
        name="Fixture", cron="0 0 9 * * *", python_code=code, requirements=requirements,
    )
    await scheduled_tasks.execute(task, "fixture:slot")
    assert await scheduled_task_packages.task_python("") == sys.executable


@pytest.mark.asyncio
async def test_task_without_cron_runs_only_when_manually_queued(monkeypatch):
    definition = task_routes.validate_task(task_routes.TaskInput(
        name="Manual", python_code="print(1)", enabled=True,
    ))
    assert definition.cron is None
    assert definition.timezone is None
    assert not definition.enabled

    state = scheduled_tasks.new_task_state(definition)
    hit = {"_id": "task", "_source": state, "_seq_no": 1, "_primary_term": 1}
    es = AsyncMock()
    es.get.return_value = hit

    async def write(**kwargs):
        state.update(kwargs["document"])

    es.index.side_effect = write
    monkeypatch.setattr(scheduled_tasks, "get_es", lambda: es)
    execute = AsyncMock()
    monkeypatch.setattr(scheduled_tasks, "execute", execute)

    assert not await scheduled_tasks.tick("task")
    execute.assert_not_awaited()
    state["manual"] = scheduled_tasks.now().isoformat()
    assert await scheduled_tasks.tick("task")
    assert state["history"][0]["status"] == "succeeded"
    assert not await scheduled_tasks.tick("task")
    assert execute.await_count == 1
