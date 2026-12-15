"""KT EeumCube guest chat via Daum."""
import json
from uuid import uuid4

from services.tool_messages import get_tool_language
from .messages import llm_message

MODEL = "KT"
ORIGIN = "https://eeumcube.daum.net"
HEADERS = {
    "origin": ORIGIN,
    "referer": ORIGIN + "/moai?w=ai",
    "accept": "text/event-stream",
    "x-requested-with": "XMLHttpRequest",
}


async def stream(client, headers, timeout, prompt):
    body = {"q": prompt, "turn": 1, "delivery": "delta", "keep_running": True,
            "client_message_id": str(uuid4())}
    async with client.stream("POST", ORIGIN + "/ai/moai/stream", params={"profile": "AURORA_CHAT"},
                             headers=headers, json=body, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        # Aurora patches replace earlier text and include suggested questions.
        # Only the completed assistant item contains the authoritative answer.
        async for line in response.aiter_lines():
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if not data or data == "[DONE]":
                continue
            event = json.loads(data)
            if event.get("type") != "thread.item.done":
                continue
            item = event.get("item") or {}
            if item.get("type") != "assistant_message" or item.get("status") != "completed":
                continue
            answer = "".join(part.get("text", "") for part in item.get("content", [])
                             if part.get("type") == "output_text").strip()
            if answer:
                yield answer
                return
    raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=MODEL))
