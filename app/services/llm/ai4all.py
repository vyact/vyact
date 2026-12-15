"""Kakao ChatKit text adapter. Each call uses Vyact's own conversation history."""
import json
from uuid import UUID

from services import vyvow_credentials
from services.tool_messages import get_tool_language
from .messages import llm_message

PROVIDER = "ai4all"
MODEL = "Kakao"
CREDENTIAL = "ai4all_kakao"
THREADS = "https://chatkit.kakao.com/api/v1/threads"
ORIGIN = "https://ai4all.kakao.com"


async def enabled():
    return bool(await vyvow_credentials.read_token())


async def request_headers():
    if not await enabled():
        return {}
    credentials = await vyvow_credentials.read_credentials(CREDENTIAL)
    if not credentials.get("headers"):
        return {}
    headers = {"origin": ORIGIN, "referer": ORIGIN + "/"}
    headers.update({row["name"].lower(): row["value"] for row in credentials.get("headers", [])})
    return headers


def build_prompt(system, history, question):
    if not system and not history:
        return question
    turns = [{"role": "system", "content": system}] if system else []
    turns.extend({"role": m["role"], "content": m["content"]} for m in history
                 if m["role"] in ("user", "assistant") and m.get("content"))
    turns.append({"role": "user", "content": question})
    return json.dumps(turns, ensure_ascii=False)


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


async def stream(client, model, api_key, system, question, history, valid_slice, attachments, timeout, **kwargs):
    headers = await request_headers()
    if not headers:
        raise ValueError(llm_message("invalid_key", await get_tool_language(), provider=MODEL))
    created = await client.post(THREADS, headers=headers, timeout=timeout)
    created.raise_for_status()
    thread_id = UUID(created.json()["id"])
    body = {"input": {"prompt": build_prompt(system, history, question), "metadata": {"inputMode": "TEXT"}}}
    async with client.stream("POST", f"{THREADS}/{thread_id}/run", headers=headers,
                             json=body, timeout=timeout) as response:
        response.raise_for_status()
        async for text in response_text(response):
            yield text
