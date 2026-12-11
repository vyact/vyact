"""Settings API for locally executed scheduled tasks."""

import asyncio
import codecs
import json

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from elasticsearch import ConflictError
from pydantic import BaseModel, Field

from services.db import SCHEDULED_TASKS_INDEX, get_es
from services.scheduled_tasks import (
    RUN_TIMEOUT_SECONDS, TaskDefinition, ensure_index, new_task_id, new_task_state, now,
    occurrences, save_state, start_python, stop_python, task_documents, validate_python_code,
)


def require_local_settings(request: Request):
    if (request.client is None or request.client.host not in {"127.0.0.1", "::1"}
            or request.url.hostname not in {"localhost", "127.0.0.1", "::1"}
            or request.headers.get("x-vyact-settings") != "scheduled-tasks"):
        raise HTTPException(403, "forbidden")


router = APIRouter(prefix="/scheduled-tasks", dependencies=[Depends(require_local_settings)])


class SchedulePreview(BaseModel):
    cron: str


class PythonTestInput(BaseModel):
    python_code: str = Field(max_length=65536)


class TaskInput(SchedulePreview, PythonTestInput):
    name: str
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
    visible_fields = ("name", "cron", "enabled", "python_code", "active", "manual", "history")
    tasks = [
        {"id": hit["_id"], **{key: hit["_source"][key] for key in visible_fields if key in hit["_source"]}}
        async for hit in task_documents()
    ]
    return sorted(tasks, key=lambda task: task["name"].casefold())


@router.post("/preview")
async def preview(payload: SchedulePreview):
    try:
        task = TaskDefinition(name="preview", **payload.model_dump())
        iterator = occurrences(task, now())
        return [next(iterator).isoformat() for _ in range(5)]
    except ValueError as error:
        raise HTTPException(422, "invalid_cron_schedule") from error


TEST_OUTPUT_LIMIT = 65536


def test_event(**payload) -> str:
    return json.dumps(payload) + "\n"


async def stream_python_test(code: str):
    process = None
    try:
        async with asyncio.timeout(RUN_TIMEOUT_SECONDS):
            process = await start_python(f"test:{new_task_id()}", capture=True)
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
    except (OSError, ValueError):
        yield test_event(status="failed")
    finally:
        if process is not None:
            await stop_python(process)


@router.post("/test")
async def test_code(payload: PythonTestInput):
    try:
        validate_python_code(payload.python_code)
    except SyntaxError as error:
        return StreamingResponse(iter([test_event(output=str(error)), test_event(status="failed")]),
                                 media_type="application/x-ndjson")
    except ValueError as error:
        raise HTTPException(422, "invalid_scheduled_task") from error
    return StreamingResponse(stream_python_test(payload.python_code), media_type="application/x-ndjson",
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
    schedule_changed = any(source[key] != settings[key] for key in ("cron", "enabled"))
    await update_task(hit, {
        **source, **settings, "cursor": now().isoformat() if schedule_changed else source["cursor"],
    })
    return {"id": task_id}


@router.post("/{task_id}/run", status_code=202)
async def run(task_id: str):
    hit = await get_task(task_id)
    source = hit["_source"]
    if source.get("active") or source.get("manual"):
        raise HTTPException(409, "scheduled_task_busy")
    await update_task(hit, {**source, "manual": now().isoformat()})
    return {"id": task_id}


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
