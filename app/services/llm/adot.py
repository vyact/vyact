"""SK Telecom A. all guest text conversations."""
import json
from time import time_ns
from uuid import UUID, uuid4

from services.tool_messages import get_tool_language
from .messages import llm_message

MODEL = "SKT"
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
        for text in fallback:
            yield text


async def stream(client, headers, timeout, prompt):
    created = await client.post(f"{API}/conversations", headers=headers,
                                json={"agent_id": AGENT}, timeout=timeout)
    created.raise_for_status()
    conversation_id = str(UUID(created.json()["id"]))
    payload = {
        "dialog_id": new_dialog_id(),
        "context": {"client": {"channel": "web"}, "member": {"is_guest": True}},
        "message": {"role": "user", "content": [{"type": "text", "text": prompt}]},
        "metadata": {"conversation_id": conversation_id, "agent_id": AGENT},
    }
    async with client.stream("POST", f"{API}/events", params={"agent_id": AGENT}, headers=headers,
                             json=payload, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        async for text in response_text(response):
            yield text
