"""Settings API for locally executed scheduled tasks."""

import asyncio
import codecs
import json
from zoneinfo import available_timezones

from black import InvalidInput, Mode, NothingChanged, format_file_contents
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from elasticsearch import ConflictError
from pydantic import BaseModel, Field
from tzlocal import get_localzone

from services.db import SCHEDULED_TASKS_INDEX, get_es
from services.scheduled_task_packages import PackageInstallError, normalize_requirements
from services.scheduled_tasks import (
    RUN_TIMEOUT_SECONDS, TaskDefinition, ensure_index, new_task_id, new_task_state, now,
    save_state, start_python, stop_python, task_documents, validate_python_code,
)


def require_local_settings(request: Request):
    if (request.client is None or request.client.host not in {"127.0.0.1", "::1"}
            or request.url.hostname not in {"localhost", "127.0.0.1", "::1"}
            or request.headers.get("x-vyact-settings") != "scheduled-tasks"):
        raise HTTPException(403, "forbidden")


router = APIRouter(prefix="/scheduled-tasks", dependencies=[Depends(require_local_settings)])


class ScheduleInput(BaseModel):
    cron: str
    timezone: str | None = None


class PythonTestInput(BaseModel):
    python_code: str = Field(max_length=65536)


class PythonRunInput(PythonTestInput):
    requirements: str = Field(default="", max_length=8192)


class TaskInput(PythonRunInput):
    name: str
    cron: str | None = None
    timezone: str | None = None
    enabled: bool


async def get_task(task_id: str):
    hit = await get_es().options(ignore_status=404).get(index=SCHEDULED_TASKS_INDEX, id=task_id)
    if not hit.get("found"):
        raise HTTPException(404, "scheduled_task_not_found")
    return hit


async def update_task(hit: dict, source: dict):
    try:
        await save_state(hit, source)
    except ConflictError as error:
        raise HTTPException(409, "scheduled_task_busy") from error


@router.get("")
async def list_tasks():
    await ensure_index()
    visible_fields = ("name", "cron", "timezone", "enabled", "python_code", "requirements", "active", "manual", "history")
    tasks = [
        {"id": hit["_id"], **{key: hit["_source"][key] for key in visible_fields if key in hit["_source"]}}
        async for hit in task_documents()
    ]
    return sorted(tasks, key=lambda task: task["name"].casefold())


@router.get("/timezones")
async def timezones():
    local = get_localzone().key
    return {"local": local, "options": sorted(available_timezones() | {local})}


@router.post("/validate")
async def validate_schedule(payload: ScheduleInput):
    try:
        TaskDefinition(name="schedule", **payload.model_dump())
    except ValueError as error:
        raise HTTPException(422, "invalid_cron_schedule") from error
    return {"valid": True}


TEST_OUTPUT_LIMIT = 65536


def test_event(**payload) -> str:
    return json.dumps(payload) + "\n"


async def stream_python_test(code: str, requirements: str):
    process = None
    try:
        async with asyncio.timeout(RUN_TIMEOUT_SECONDS):
            process = await start_python(f"test:{new_task_id()}", capture=True, requirements=requirements)
            process.stdin.write(code.encode("utf-8"))
            await process.stdin.drain()
            process.stdin.close()
            decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
            remaining = TEST_OUTPUT_LIMIT
            while chunk := await process.stdout.read(4096):
                if remaining:
                    output = decoder.decode(chunk[:remaining])
                    remaining -= min(remaining, len(chunk))
                    if output:
                        yield test_event(output=output)
                    if remaining == 0:
                        yield test_event(truncated=True)
            tail = decoder.decode(b"", final=True)
            if tail:
                yield test_event(output=tail)
            yield test_event(status="succeeded" if await process.wait() == 0 else "failed")
    except TimeoutError:
        yield test_event(status="timedOut")
    except PackageInstallError as error:
        yield test_event(output=str(error), status="failed")
    except (OSError, ValueError):
        yield test_event(status="failed")
    finally:
        if process is not None:
            await stop_python(process)


@router.post("/format")
async def format_code(payload: PythonTestInput):
    code = payload.python_code
    try:
        validate_python_code(code)
        code = await asyncio.to_thread(format_file_contents, code, fast=False, mode=Mode())
    except NothingChanged:
        pass
    except (InvalidInput, SyntaxError, ValueError) as error:
        raise HTTPException(422, "invalid_python_code") from error
    return {"python_code": code}


@router.post("/test")
async def test_code(payload: PythonRunInput):
    try:
        validate_python_code(payload.python_code)
        requirements = normalize_requirements(payload.requirements)
    except SyntaxError as error:
        return StreamingResponse(iter([test_event(output=str(error)), test_event(status="failed")]),
                                 media_type="application/x-ndjson")
    except ValueError as error:
        return StreamingResponse(iter([test_event(output=str(error), status="failed")]),
                                 media_type="application/x-ndjson")
    return StreamingResponse(stream_python_test(payload.python_code, requirements), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store"})


@router.post("", status_code=201)
async def create(payload: TaskInput):
    task = validate_task(payload)
    await ensure_index()
    task_id = new_task_id()
    await get_es().create(
        index=SCHEDULED_TASKS_INDEX, id=task_id, document=new_task_state(task), refresh="wait_for",
    )
    return {"id": task_id}


def validate_task(payload: TaskInput) -> TaskDefinition:
    try:
        task = TaskDefinition.model_validate(payload.model_dump())
        validate_python_code(task.python_code)
        return task
    except (ValueError, SyntaxError) as error:
        raise HTTPException(422, "invalid_scheduled_task") from error


@router.put("/{task_id}")
async def update(task_id: str, payload: TaskInput):
    task = validate_task(payload)
    hit = await get_task(task_id)
    source = hit["_source"]
    if source.get("active") or source.get("manual"):
        raise HTTPException(409, "scheduled_task_busy")
    settings = task.model_dump(mode="json")
    local_zone = get_localzone().key
    schedule_changed = (
        source["cron"] != task.cron
        or source["enabled"] != task.enabled
        or (source.get("timezone") or local_zone) != (task.timezone or local_zone)
    )
    await update_task(hit, {
        **source, **settings, "cursor": now().isoformat() if schedule_changed else source["cursor"],
    })
    return {"id": task_id}


class EnabledInput(BaseModel):
    enabled: bool


@router.patch("/{task_id}/enabled")
async def set_enabled(task_id: str, payload: EnabledInput):
    hit = await get_task(task_id)
    source = hit["_source"]
    if payload.enabled and source.get("cron") is None:
        raise HTTPException(422, "manual_task_has_no_schedule")
    if source["enabled"] != payload.enabled:
        if source.get("active") or source.get("manual"):
            raise HTTPException(409, "scheduled_task_busy")
        await update_task(hit, {**source, "enabled": payload.enabled, "cursor": now().isoformat()})
    return {"id": task_id, "enabled": payload.enabled}


@router.post("/{task_id}/run", status_code=202)
async def run(task_id: str):
    hit = await get_task(task_id)
    source = hit["_source"]
    if source.get("active") or source.get("manual"):
        raise HTTPException(409, "scheduled_task_busy")
    scheduled_at = now().isoformat()
    await update_task(hit, {**source, "manual": scheduled_at})
    return {"id": task_id, "scheduled_at": scheduled_at}


@router.delete("/{task_id}")
async def delete(task_id: str):
    hit = await get_task(task_id)
    if hit["_source"].get("active") or hit["_source"].get("manual"):
        raise HTTPException(409, "scheduled_task_busy")
    try:
        await get_es().delete(
            index=SCHEDULED_TASKS_INDEX, id=task_id, if_seq_no=hit["_seq_no"],
            if_primary_term=hit["_primary_term"], refresh="wait_for",
        )
    except ConflictError as error:
        raise HTTPException(409, "scheduled_task_busy") from error
    return {"id": task_id}
