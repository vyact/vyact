"""AI for All adapters. Each call uses Vyact's own conversation history."""
import asyncio
import json
import mimetypes
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from services import vyvow_credentials
from services.tool_messages import get_tool_language
from . import adot, eeumcube
from .ai4all_files import KAKAO, original_name, upload_paths
from .messages import llm_message

PROMPT_LIMIT = 1000
PROVIDER = "ai4all"
MODEL = KAKAO
CREDENTIAL = "ai4all_kakao"
API = "https://chatkit.kakao.com/api/v1"
THREADS = API + "/threads"
ORIGIN = "https://ai4all.kakao.com"


CREDENTIALS = {MODEL: CREDENTIAL, adot.MODEL: "ai4all_skt", eeumcube.MODEL: "ai4all_kt"}
ADAPTERS = {adot.MODEL: adot, eeumcube.MODEL: eeumcube}
DEFAULT_HEADERS = {
    MODEL: {"origin": ORIGIN, "referer": ORIGIN + "/"},
    adot.MODEL: {"origin": adot.ORIGIN, "referer": adot.ORIGIN + "/modu/home"},
    eeumcube.MODEL: eeumcube.HEADERS,
}


def headers_ready(model, headers):
    return model == eeumcube.MODEL or bool(headers)


def selected_model(config):
    model = config.get("model") if config.get("type") == PROVIDER else config.get("ai4all_config", {}).get("model")
    return model if model in CREDENTIALS else MODEL


async def enabled():
    return bool(await vyvow_credentials.read_token())


async def request_headers(model=MODEL):
    if model not in CREDENTIALS or not await enabled():
        return {}
    credentials = await vyvow_credentials.read_credentials(CREDENTIALS[model])
    if not headers_ready(model, credentials.get("headers")):
        return {}
    headers = DEFAULT_HEADERS[model].copy()
    headers.update({row["name"].lower(): row["value"] for row in credentials.get("headers", [])})
    return headers


def _length(text: str) -> int:
    # Conservatively count non-BMP characters as two UTF-16 units.
    return len(text.encode("utf-16-le")) // 2


def _prefix(text: str, limit: int) -> str:
    return text[:limit].encode("utf-16-le")[:limit * 2].decode("utf-16-le", errors="ignore")


def fit_document_prompt(prompt: str, question: str) -> str:
    """Reference documents precede the question in build_user_prompt."""
    if _length(prompt) <= PROMPT_LIMIT or not question:
        return prompt
    remaining = PROMPT_LIMIT - _length(question)
    if remaining <= 0:
        return _prefix(question, PROMPT_LIMIT)
    documents, _, _ = prompt.rpartition(question)
    return _prefix(documents, max(0, remaining - 2)) + ("\n\n" if remaining >= 2 else "") + question


def _turn(role: str, content: str) -> str:
    return json.dumps({"role": role, "content": content}, ensure_ascii=False, separators=(",", ":"))


def _fit_turn(role: str, content: str, budget: int, *, recent: bool = False) -> str:
    # Measure escaped JSON, never slice a serialized message.
    low, high = 0, min(len(content), budget)
    while low < high:
        size = (low + high + 1) // 2
        part = content[-size:] if recent else content[:size]
        if _length(_turn(role, part)) <= budget:
            low = size
        else:
            high = size - 1
    return _turn(role, content[-low:] if recent else content[:low]) if low else ""


def build_prompt(system, history, question, model=MODEL):
    if model in ADAPTERS:
        if not system and not history:
            return question
        turns = [_turn("system", system)] if system else []
        turns.extend(_turn(m["role"], m["content"]) for m in history
                     if m["role"] in ("user", "assistant") and m.get("content"))
        turns.append(_turn("user", question))
        return "[" + ",".join(turns) + "]"
    question = _prefix(question, PROMPT_LIMIT)
    if not system and not history:
        return question
    current = _turn("user", question)
    remaining = PROMPT_LIMIT - _length(current) - 2  # JSON array brackets
    system_turn = _fit_turn("system", system, remaining - 1) if system else ""
    if system_turn:
        remaining -= _length(system_turn) + 1
    previous = []
    for message in reversed(history):
        if remaining <= 1:
            break
        role, content = message["role"], message.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str) or not content:
            continue
        turn = _fit_turn(role, content, remaining - 1, recent=True)
        if not turn:
            break
        previous.append(turn)
        remaining -= _length(turn) + 1
    if not system_turn and not previous:
        return question
    turns = [system_turn] if system_turn else []
    turns.extend(reversed(previous))
    turns.append(current)
    return "[" + ",".join(turns) + "]"


async def response_text(response):
    # Only stream explicitly identified visible text. A done event repeats the full part.
    parts = {}
    emitted = False
    async for line in response.aiter_lines():
        if not line.startswith("data:") or not line[5:].strip():
            continue
        event = json.loads(line[5:])
        kind = event.get("type")
        if kind == "turn.ended":
            if emitted:
                return
            break
        if kind == "thread.item.done" and not emitted:
            item = event.get("item", {})
            if item.get("type") == "assistant_message" and item.get("visibility", "VISIBLE") == "VISIBLE":
                for part in item.get("contents", []):
                    if part.get("type") == "text" and part.get("text"):
                        emitted = True
                        yield part["text"]
        if kind != "thread.item.updated":
            continue
        update = event["update"]
        key = (event.get("itemId"), update.get("contentIndex"))
        content = update.get("content", {})
        action = update.get("type")
        if action == "assistant_message.content_part.added" and content.get("type") == "text":
            parts[key] = content.get("text", "")
            if parts[key]:
                emitted = True
                yield parts[key]
        elif action == "assistant_message.content_part.text_delta" and key in parts:
            delta = update["delta"]
            if delta:
                parts[key] += delta
                emitted = True
                yield delta
        elif action == "assistant_message.content_part.done" and content.get("type") == "text":
            previous = parts.pop(key, "")
            text = content.get("text", "")
            if text.startswith(previous) and len(text) > len(previous):
                emitted = True
                yield text[len(previous):]
    raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=MODEL))


async def _upload_kakao(client, headers, timeout, attachments):
    paths = await upload_paths(attachments, MODEL)
    if len(paths) > 1:
        raise ValueError(llm_message("one_attachment", await get_tool_language(), provider=MODEL))
    if not paths:
        return []
    path = paths[0]
    name = original_name(path)
    mime = {".hwp": "application/x-hwp", ".hwpx": "application/hwp+zip"}.get(
        path.suffix.lower(), mimetypes.guess_type(name)[0])
    metadata = {"filename": name, "mimeType": mime}
    prepared = await client.post(API + "/attachments/prepare", headers=headers, json=metadata, timeout=timeout)
    prepared.raise_for_status()
    ticket = prepared.json()
    target = ticket.get("uploadUrl", "")
    parsed = urlsplit(target)
    if parsed.scheme != "https" or parsed.netloc != "twg.kakaocdn.net" or not ticket.get("url"):
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=MODEL))
    # A signed CDN request must not inherit ChatKit credentials or cookies.
    request = httpx.Request("PUT", target, headers={"content-type": mime},
                            content=await asyncio.to_thread(path.read_bytes))
    response = await client.send(request, auth=None, follow_redirects=False)
    if not response.is_success:
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=MODEL))
    return [{"url": ticket["url"], **metadata}]


async def stream(client, model, api_key, system, question, history, valid_slice, attachments, timeout, **kwargs):
    headers = await request_headers(model)
    if not headers:
        raise ValueError(llm_message("invalid_key", await get_tool_language(), provider=model))
    prompt = build_prompt(system, history, question, model)
    if model in ADAPTERS:
        options = {"attachments": attachments} if model == eeumcube.MODEL else {}
        async for text in ADAPTERS[model].stream(client, headers, timeout, prompt, **options):
            yield text
        return
    uploaded = await _upload_kakao(client, headers, timeout, attachments)
    created = await client.post(THREADS, headers=headers, timeout=timeout)
    created.raise_for_status()
    thread_id = UUID(created.json()["id"])
    body = {"input": {"prompt": prompt, "metadata": {"inputMode": "TEXT"}}}
    if uploaded:
        body["input"]["attachments"] = uploaded
    async with client.stream("POST", f"{THREADS}/{thread_id}/run", headers=headers,
                             json=body, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        async for text in response_text(response):
            yield text
