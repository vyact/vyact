"""AI for All adapters. Reuse remote threads for saved chat turns."""
import asyncio
import json
import mimetypes
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from services import vyvow_credentials
from services.ai4all_room import request_room
from services.conv_summary import CONV_SUMMARY_TAG_RE, CONV_TITLE_TAG_RE
from services.prompt_processing import current_composition
from services.tool_messages import get_tool_language
from . import adot, eeumcube
from .ai4all_files import KAKAO, original_name, upload_paths
from .ai4all_sources import append_web_source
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


def _chat_instructions(system: str) -> str:
    # Web chats may drop XML tags or echo the summary as visible prose.
    # Remove only Vyact's conversation instructions, keeping project metadata.
    composition = current_composition.get()
    if composition is None:
        return system
    metadata = composition.parts.get("metadata", "").strip()
    conversation = composition.parts.get("conversationMetadata", "").strip()
    if not conversation or not metadata.startswith(conversation) or not system.endswith(metadata):
        return system
    context = system.removesuffix(metadata).rstrip()
    project = metadata.removeprefix(conversation).strip()
    return "\n\n".join(filter(None, [context, project]))


def build_prompt(system, history, question, model=MODEL, *, history_out=None):
    system = _chat_instructions(system or "")
    if model in ADAPTERS:
        if not system and not history:
            return question
        turns = [_turn("system", system)] if system else []
        for message in history:
            if message["role"] in ("user", "assistant") and message.get("content"):
                turns.append(_turn(message["role"], message["content"]))
                if history_out is not None:
                    history_out.append({"role": message["role"], "content": message["content"]})
        turns.append(_turn("user", question))
        return "[" + ",".join(turns) + "]"
    question = _prefix(question, PROMPT_LIMIT)
    if not system and not history:
        return question
    current = "Current question:\n" + question
    remaining = PROMPT_LIMIT - _length(current)
    if remaining <= 2:
        return question
    # Leave space for the latest exchange even with long application instructions.
    reserve = min(300, remaining // 2) if history else 0
    instructions = _prefix(system, remaining - 2 - reserve)
    if instructions:
        remaining -= _length(instructions) + 2
    previous = []
    for message in reversed(history):
        role, content = message["role"], message.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str) or not content:
            continue
        label = "User: " if role == "user" else "Assistant: "
        budget = remaining - len(label) - 2
        if budget <= 0:
            break
        suffix = _prefix(content[-budget:][::-1], budget)[::-1]
        if not suffix:
            break
        previous.append(label + suffix)
        if history_out is not None:
            history_out.append({"role": role, "content": suffix})
        remaining -= _length(previous[-1]) + 2
    if history_out is not None:
        history_out.reverse()
    if not instructions and not previous:
        return question
    return "\n\n".join(filter(None, [instructions, *reversed(previous), current]))


def _collect_sources(part, sources):
    if sources is None or part.get("type") != "text":
        return
    for annotation in part.get("annotations") or []:
        source = annotation.get("source") if isinstance(annotation, dict) else None
        if not isinstance(source, dict) or source.get("type") != "url":
            continue
        append_web_source(sources, source.get("url"), source.get("title"), source.get("siteName"))


async def _load_thread_sources(client, headers, thread_id, sources, message_id):
    # Citations may arrive late. Never merge citations from previous answers.
    try:
        response = await client.get(f"{THREADS}/{thread_id}/messages", headers=headers, timeout=3)
        response.raise_for_status()
        for message in response.json()["messages"]:
            if message_id and message.get("id") != message_id:
                continue
            if message.get("type") == "assistant_message" and message.get("visibility") == "VISIBLE":
                for part in message.get("contents") or []:
                    _collect_sources(part, sources)
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        # Optional metadata must never invalidate a completed answer.
        return


async def response_text(response, sources_out=None, load_sources=None, on_event=None):
    # Only stream explicitly identified visible text. A done event repeats the full part.
    parts = {}
    emitted = False
    used_search = False
    searching = False
    message_id = None
    initial_count = len(sources_out or [])
    async for line in response.aiter_lines():
        if not line.startswith("data:") or not line[5:].strip():
            continue
        event = json.loads(line[5:])
        kind = event.get("type")
        if kind == "turn.ended":
            if emitted:
                if used_search and load_sources and sources_out is not None and len(sources_out) == initial_count:
                    await load_sources(message_id)
                return
            break
        if kind == "thread.item.done":
            item = event.get("item", {})
            if item.get("type") == "assistant_message" and item.get("visibility", "VISIBLE") == "VISIBLE":
                message_id = item.get("id")
                streamed = emitted
                for part in item.get("contents", []):
                    used_search |= part.get("type") == "tool_result" or bool(part.get("inline_widgets"))
                    _collect_sources(part, sources_out)
                    if streamed:
                        continue
                    if part.get("type") == "text" and part.get("text"):
                        emitted = True
                        yield part["text"]
        if kind != "thread.item.updated":
            continue
        update = event["update"]
        key = (event.get("itemId"), update.get("contentIndex"))
        content = update.get("content", {})
        used_search |= content.get("type") == "tool_result" or bool(content.get("inline_widgets"))
        action = update.get("type")
        # Kakao sends empty placeholders on added. Only done identifies the tool and its outcome.
        if on_event and not emitted and action == "assistant_message.content_part.done":
            part_type = content.get("type")
            if searching and part_type == "tool_result":
                result = content.get("toolResult") or {}
                await on_event({"phase": "end", "name": "web_search", "provider_managed": True,
                                "result": json.dumps({"ok": not result.get("isError")})})
                searching = False
            elif part_type == "tool_call" and not searching:
                call = content.get("toolCall") or {}
                if call.get("name") == "web_search":
                    await on_event({"phase": "start", "name": "web_search", "provider_managed": True})
                    searching = True
                    used_search = True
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
            _collect_sources(content, sources_out)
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


_PRIVACY_NOTICE = "개인정보 또는 민감정보 입력에 주의해 주세요."


async def _validated_answer(chunks, model=MODEL):
    # Buffer suspected metadata or serialized calls only, so normal answers stream immediately.
    pending = ""
    streaming = False
    async for chunk in chunks:
        if streaming:
            yield chunk
            continue
        pending += chunk
        start = pending.lstrip()
        if start.startswith(("{", "<")) or _PRIVACY_NOTICE.startswith(start):
            continue
        streaming = True
        yield pending
        pending = ""
    if not pending:
        return
    visible = CONV_SUMMARY_TAG_RE.sub("", CONV_TITLE_TAG_RE.sub("", pending)).strip()
    body = visible.removesuffix(_PRIVACY_NOTICE).strip()
    try:
        call = json.loads(body) if body.startswith("{") else None
    except ValueError:
        call = None
    if not body or (isinstance(call, dict) and call.get("name") == "web_search"
                    and isinstance(call.get("arguments"), dict)):
        raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=model))
    yield pending


def chat_history(model, reason, history):
    conversation = request_room(reason)
    if conversation:
        if conversation.model or model in conversation.threads:
            return []
        return conversation.history or history
    return history


async def stream(client, model, api_key, system, question, history, valid_slice, attachments, timeout, **kwargs):
    conversation = request_room(kwargs.get("call_reason", ""))
    room = None
    if conversation:
        model = conversation.model or model
        room = conversation.select(model)
        if room.thread_id or conversation.model:
            history = []
    headers = await request_headers(model)
    if not headers:
        raise ValueError(llm_message("invalid_key", await get_tool_language(), provider=model))
    if model == MODEL and conversation and conversation.instruction:
        # Stock and writing requests can place the actual question after long context.
        limit = PROMPT_LIMIT - (400 if history else 150)
        if _length(question) > limit:
            instruction = conversation.instruction
            context = question.replace(instruction, "", 1)
            space = max(0, limit - _length(instruction) - 2)
            question = (_prefix(context, space) + "\n\n" if space else "") + instruction
    prompt = build_prompt(system, history, question, model, history_out=kwargs.get("history_out"))
    if model in ADAPTERS:
        options = {"attachments": attachments, "on_event": kwargs.get("on_event")}
        if room:
            options["room"] = room
        if model == eeumcube.MODEL:
            options["sources_out"] = kwargs.get("sources_out")
        chunks = ADAPTERS[model].stream(client, headers, timeout, prompt, **options)
        async for text in _validated_answer(chunks, model):
            yield text
        return
    uploaded = await _upload_kakao(client, headers, timeout, attachments)
    continuing = bool(room and room.thread_id)
    if continuing:
        thread_id = UUID(room.thread_id)
    else:
        created = await client.post(THREADS, headers=headers, timeout=timeout)
        created.raise_for_status()
        thread_id = UUID(created.json()["id"])
        if room:
            room.thread_id = str(thread_id)
    body = {"input": {"prompt": prompt, "metadata": {"inputMode": "TEXT"}}}
    if uploaded:
        body["input"]["attachments"] = uploaded
    on_event = kwargs.get("on_event")
    if on_event:
        await on_event({"phase": "judging"})
    async with client.stream("POST", f"{THREADS}/{thread_id}/run", headers=headers,
                             json=body, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        sources = kwargs.get("sources_out")
        async def load_sources(message_id):
            if message_id or not continuing:
                await _load_thread_sources(client, headers, thread_id, sources, message_id)

        chunks = response_text(
            response, sources, load_sources,
            on_event=on_event,
        )
        async for text in _validated_answer(chunks):
            yield text
