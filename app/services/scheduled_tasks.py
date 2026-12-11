"""Persistent local cron jobs and their execution history."""

import asyncio
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from croniter import croniter
from elasticsearch import BadRequestError, ConflictError, NotFoundError
from elasticsearch.helpers import async_scan
from pydantic import BaseModel, Field, HttpUrl, field_validator, model_validator
from tzlocal import get_localzone

from config import INSTALL_DIR
from logger import get_logger
from services.db import SCHEDULED_TASKS_INDEX, get_es
from services.scheduled_task_packages import normalize_requirements, task_python

logger = get_logger(__name__)
POLL_SECONDS = 2
RUN_TIMEOUT_SECONDS = 300
HISTORY_LIMIT = 50


def now() -> datetime:
    return datetime.now(timezone.utc)


class TaskDefinition(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    cron: str | None = Field(max_length=120)
    timezone: str | None = Field(default=None, max_length=100)
    enabled: bool = False
    python_code: str = Field(default="", max_length=65536)
    requirements: str = Field(default="", max_length=8192)
    # Keep existing saved tasks executable until the user replaces their action.
    executable: str = Field(default="", max_length=4096)
    arguments: list[str] = Field(default_factory=list, max_length=100)
    upload_url: HttpUrl | None = None
    bearer_env: str = Field(default="", pattern=r"^(|[a-zA-Z_][a-zA-Z0-9_]*)$", max_length=128)

    @field_validator("requirements")
    @classmethod
    def validate_requirements(cls, value: str) -> str:
        return normalize_requirements(value)

    @field_validator("upload_url")
    @classmethod
    def validate_upload_url(cls, value: HttpUrl | None) -> HttpUrl | None:
        if value is not None and (value.username is not None or value.password is not None):
            raise ValueError("Use a bearer token environment variable")
        return value

    @field_validator("cron")
    @classmethod
    def validate_cron(cls, value: str | None) -> str | None:
        if value is None:
            return None
        fields = value.split()
        expression = " ".join(fields)
        if (len(fields) != 6 or not re.fullmatch(r"[0-9a-zA-Z*?,/\- ]+", expression)
                or not croniter.is_valid(expression, second_at_beginning=True)):
            raise ValueError("Invalid cron expression")
        return expression

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str | None) -> str | None:
        if value is not None:
            try:
                ZoneInfo(value)
            except (ValueError, ZoneInfoNotFoundError) as error:
                raise ValueError("Invalid time zone") from error
        return value

    @model_validator(mode="after")
    def validate_schedule(self):
        if self.cron is None:
            self.timezone = None
            self.enabled = False
        else:
            next(occurrences(self, now()))
        return self


def occurrences(task: TaskDefinition, after: datetime):
    zone = ZoneInfo(task.timezone) if task.timezone else get_localzone()
    iterator = croniter(task.cron, after.astimezone(zone), second_at_beginning=True)
    while True:
        local_time = iterator.get_next(datetime)
        # croniter can shift a nonexistent spring-forward time to the next valid hour.
        if croniter.match(task.cron, local_time.replace(tzinfo=None), second_at_beginning=True):
            yield local_time.astimezone(timezone.utc)


async def ensure_index():
    es = get_es()
    if not await es.indices.exists(index=SCHEDULED_TASKS_INDEX):
        try:
            await es.indices.create(index=SCHEDULED_TASKS_INDEX, mappings={
                "dynamic": False,
                "properties": {"enabled": {"type": "boolean"}},
            })
        except BadRequestError as error:
            if error.error != "resource_already_exists_exception":
                raise


async def save_state(hit: dict, source: dict):
    await get_es().index(
        index=SCHEDULED_TASKS_INDEX, id=hit["_id"], document=source,
        if_seq_no=hit["_seq_no"], if_primary_term=hit["_primary_term"],
        refresh="wait_for",
    )


def validate_python_code(code: str):
    if not code.strip():
        raise ValueError("Python code is required")
    compile(code, "<scheduled-task>", "exec")


async def start_python(run_id: str, *, capture: bool, requirements: str = ""):
    return await asyncio.create_subprocess_exec(
        await task_python(requirements), "-I", "-B", "-u", "-", cwd=INSTALL_DIR,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE if capture else asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.STDOUT if capture else asyncio.subprocess.DEVNULL,
        env={**os.environ, "VYACT_SCHEDULED_RUN_ID": run_id},
    )


async def stop_python(process):
    if process.returncode is None:
        process.kill()
        await process.wait()


async def execute(task: TaskDefinition, run_id: str):
    if task.python_code:
        process = await start_python(run_id, capture=False, requirements=task.requirements)
        try:
            await process.communicate(task.python_code.encode("utf-8"))
            if process.returncode:
                raise ValueError("script_failed")
        finally:
            await stop_python(process)
        return

    headers = {"Idempotency-Key": run_id}
    if task.upload_url and task.bearer_env:
        token = os.environ.get(task.bearer_env)
        if not token:
            raise ValueError("missing_bearer")
        headers["Authorization"] = f"Bearer {token}"

    output = None
    if task.executable:
        executable = Path(task.executable).expanduser()
        if not executable.is_absolute() or not executable.is_file():
            raise ValueError("invalid_executable")
        process = await asyncio.create_subprocess_exec(
            str(executable), *task.arguments, cwd=executable.parent,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE if task.upload_url else asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
        )
        try:
            if process.stdout:
                output = bytearray()
                while chunk := await process.stdout.read(65536):
                    output.extend(chunk)
                    if len(output) > 16 * 1024 * 1024:
                        raise ValueError("output_too_large")
            if await process.wait():
                raise ValueError("script_failed")
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()
    if task.upload_url:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                str(task.upload_url), headers=headers, json=json.loads(output) if output is not None else None,
            )
            response.raise_for_status()


async def finish(hit: dict, status: str):
    source = hit["_source"]
    run = {**source["active"], "status": status, "finished_at": now().isoformat()}
    await save_state(hit, {**source, "active": None, "history": [run, *source.get("history", [])][:HISTORY_LIMIT]})


async def tick(task_id: str):
    es = get_es()
    hit = await es.get(index=SCHEDULED_TASKS_INDEX, id=task_id)
    source = hit["_source"]
    task = TaskDefinition.model_validate(source)
    if source.get("active"):
        await finish(hit, "interrupted")
        return True

    manual = source.get("manual")
    if manual:
        scheduled_at = manual
    else:
        if not task.enabled or task.cron is None:
            return False
        scheduled = next(occurrences(task, datetime.fromisoformat(source["cursor"])))
        if scheduled > now():
            return False
        scheduled_at = scheduled.isoformat()

    run = {
        "id": f"{task_id}:{scheduled_at}",
        "scheduled_at": scheduled_at,
        "started_at": now().isoformat(),
        "status": "running",
    }
    await save_state(hit, {**source, "active": run, "manual": None,
                           "cursor": source["cursor"] if manual else scheduled_at})
    status = "interrupted"
    try:
        async with asyncio.timeout(RUN_TIMEOUT_SECONDS):
            await execute(task, run["id"])
        status = "succeeded"
    except Exception as error:
        logger.warning("Scheduled task %s failed (%s)", task_id, type(error).__name__)
        status = "failed"
    finally:
        current = await es.get(index=SCHEDULED_TASKS_INDEX, id=task_id)
        if (current["_source"].get("active") or {}).get("id") == run["id"]:
            await finish(current, status)
    return True


async def task_documents(*, source: bool = True):
    async for hit in async_scan(get_es(), index=SCHEDULED_TASKS_INDEX, source=source):
        yield hit


async def run_scheduler():
    initialized = False
    while True:
        try:
            if not initialized:
                await ensure_index()
                initialized = True
            task_ids = [hit["_id"] async for hit in task_documents(source=False)]
            ran = False
            for task_id in task_ids:
                try:
                    ran = await tick(task_id) or ran
                except (ConflictError, NotFoundError):
                    continue
                except Exception as error:
                    logger.warning("Scheduled task %s could not be processed (%s)", task_id, type(error).__name__)
            if ran:
                continue
        except Exception as error:
            initialized = False
            logger.warning("Scheduled task check failed (%s)", type(error).__name__)
        await asyncio.sleep(POLL_SECONDS)


def new_task_state(task: TaskDefinition) -> dict:
    return {**task.model_dump(mode="json"), "cursor": now().isoformat(), "active": None, "history": []}


def new_task_id() -> str:
    return uuid4().hex
