"""SK Telecom A. all conversations and signed-in image uploads."""
import json
import mimetypes
from contextlib import ExitStack
from time import time_ns
from uuid import UUID, uuid4

from services.tool_messages import get_tool_language
from .ai4all_files import SKT, original_name, upload_paths
from .messages import llm_message

MODEL = SKT
ORIGIN = "https://all.adot.ai"
API = ORIGIN + "/api/v1"
AGENT = "b2c_core_agent"


def new_dialog_id() -> str:
    # Python 3.12 lacks uuid7(). Keep the random bits and RFC variant from uuid4.
    timestamp_ms = time_ns() // 1_000_000
    return f"{timestamp_ms:012x}7{uuid4().hex[13:]}"


def history_text(event):
    for message in event.get("history", {}).get("messages", []):
        for part in message.get("content", []):
            action = part.get("json", {})
            if action.get("action") == "core.llm_message.v1":
                answer = action.get("payload", {}).get("message", {})
                if answer.get("role") == "assistant" and isinstance(answer.get("content"), str):
                    yield answer["content"]


async def response_text(response):
    event = ""
    emitted = False
    fallback = []
    async for line in response.aiter_lines():
        if not line:
            event = ""
        elif line.startswith("event:"):
            event = line[6:].strip()
        elif line.startswith("data:"):
            if event == "block.delta":
                delta = json.loads(line[5:]).get("delta", {})
                if delta.get("role") == "assistant":
                    for part in delta.get("content", []):
                        if part.get("type") == "text" and part.get("text"):
                            emitted = True
                            yield part["text"]
            elif event == "history" and not emitted:
                fallback = list(history_text(json.loads(line[5:])))
            elif event in {"error", "block.error"}:
                raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=MODEL))
    if not emitted:
        if not any(fallback):
            raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=MODEL))
        # A reused conversation may include earlier assistant messages.
        yield fallback[-1]


async def _upload_images(client, headers, timeout, attachments):
    paths = await upload_paths(attachments, MODEL)
    if not paths:
        return []
    with ExitStack() as stack:
        files = [("files", (original_name(path), stack.enter_context(path.open("rb")),
                            mimetypes.guess_type(path.name)[0])) for path in paths]
        response = await client.post(f"{API}/drive/files", headers=headers, data={"agentId": AGENT},
                                     files=files, timeout=timeout)
    response.raise_for_status()
    data = response.json().get("data") or {}
    results = data.get("results") or []
    if len(results) != len(paths) or any(
        item.get("status") != "success" or not item.get("fileId") for item in results
    ):
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=MODEL))
    return [{"drive_file_id": item["fileId"], "name": item["filename"],
             "mime_type": item["mimeType"], "expires_at": data["expiresAt"]} for item in results]


async def stream(client, headers, timeout, prompt, attachments=(), *, on_event=None, room=None):
    if on_event:
        await on_event({"phase": "judging", "activity": "understanding"})
    images = await _upload_images(client, headers, timeout, attachments)
    if room and room.thread_id:
        conversation_id = str(UUID(room.thread_id))
    else:
        created = await client.post(f"{API}/conversations", headers=headers,
                                    json={"agent_id": AGENT}, timeout=timeout)
        created.raise_for_status()
        conversation_id = str(UUID(created.json()["id"]))
        if room:
            room.thread_id = conversation_id
    content = [{"type": "text", "text": prompt}]
    if images:
        complete = await client.post(
            f"{API}/drive/api/uploads/complete", headers=headers, timeout=timeout,
            json={"conversationId": conversation_id, "fileIds": [i["drive_file_id"] for i in images],
                  "query": prompt},
        )
        complete.raise_for_status()
        content.append({"type": "json", "template_id": "user_attachment",
                        "json": {"action": "attachment.v1", "payload": {"files": images}}})
    payload = {
        "dialog_id": new_dialog_id(),
        "context": {"client": {"channel": "web"}, "member": {"is_guest": not images}},
        "message": {"role": "user", "content": content},
        "metadata": {"conversation_id": conversation_id, "agent_id": AGENT},
    }
    async with client.stream("POST", f"{API}/events", params={"agent_id": AGENT}, headers=headers,
                             json=payload, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        if on_event:
            await on_event({"phase": "judging", "activity": "outlining"})
        async for text in response_text(response):
            yield text
