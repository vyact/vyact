"""KT EeumCube guest chat via Daum."""
import json
import re
from uuid import UUID, uuid4

from services.tool_messages import get_tool_language
from .ai4all_files import KT, original_name, upload_paths
from .ai4all_sources import append_web_source
from .messages import llm_message

MODEL = KT
ORIGIN = "https://eeumcube.daum.net"
HEADERS = {
    "user-agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
    ),
    "origin": ORIGIN,
    "referer": ORIGIN + "/moai?w=ai",
    "accept": "text/event-stream",
    "x-requested-with": "XMLHttpRequest",
}


GATEWAY = "https://gateway.daum.net/media/moai-artifacts/v1/artifacts/v1/"


async def _upload(client, headers, timeout, attachments):
    paths = await upload_paths(attachments, MODEL)
    if not paths:
        return []

    # The guest device cookie is required for file tickets and the subsequent chat.
    if "cookie" not in headers:
        page = await client.get(HEADERS["referer"], headers={"accept": "text/html", "user-agent": headers["user-agent"]},
                                timeout=timeout)
        page.raise_for_status()
    tickets = await client.post(ORIGIN + "/ai/moai/file/ticket", headers={**headers, "accept": "application/json"},
                                json={"file_count": len(paths)}, timeout=timeout)
    tickets.raise_for_status()
    items = tickets.json().get("items", [])
    if len(items) != len(paths):
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=MODEL))
    ids = []
    for path, ticket in zip(paths, items):
        file_id = str(UUID(ticket["file_id"]))
        # Never forward user-configured headers or Daum cookies to the upload host.
        upload_headers = {"authorization": "Bearer " + ticket["gateway_ticket"],
                          "x-artifact-token": ticket["token"], "origin": ORIGIN, "referer": ORIGIN + "/"}
        name = original_name(path)
        with path.open("rb") as source:
            request = client.build_request("POST", GATEWAY + file_id, headers=upload_headers,
                                           files={"file": (name, source)}, timeout=timeout)
            request.headers.pop("cookie", None)
            uploaded = await client.send(request)
        uploaded.raise_for_status()
        ids.append(file_id)
    return ids


ACTIVITY_CODES = {"understanding", "planning", "analyzing", "outlining", "writing", "finishing",
                  "generating_followups"}
CITATION = re.compile(r" ?\[cite-(\d+)\](?!\()")


async def stream(client, headers, timeout, prompt, attachments=(), *, on_event=None, sources_out=None, room=None):
    body = {"q": prompt, "turn": 1, "delivery": "delta", "keep_running": True,
            "client_message_id": str(uuid4())}
    if room and room.thread_id:
        body.update(thread_id=room.thread_id, turn=room.turn + 1)
    file_ids = await _upload(client, headers, timeout, attachments)
    if file_ids:
        body["file_ids"] = file_ids
    async with client.stream("POST", ORIGIN + "/ai/moai/stream", params={"profile": "AURORA_CHAT"},
                             headers=headers, json=body, timeout=timeout) as response:
        if response.is_error:
            await response.aread()
        response.raise_for_status()
        references = {}
        last_progress = None
        # Aurora patches replace earlier text and include suggested questions.
        # Only the completed assistant item contains the authoritative answer.
        async for line in response.aiter_lines():
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if not data or data == "[DONE]":
                continue
            event = json.loads(data)
            if room:
                item = event.get("item") or {}
                thread_id = event.get("thread_id") or item.get("thread_id")
                if thread_id:
                    if room.thread_id and room.thread_id != thread_id:
                        raise ValueError("Unexpected KT thread ID")
                    room.thread_id = thread_id
                    room.turn = item.get("turn_seq") or body["turn"]
            activity = event.get("activity") or {}
            code = activity.get("code")
            count = activity.get("count") if code == "analyzing" else None
            if not isinstance(count, int) or count <= 0:
                count = None
            if on_event and code in ACTIVITY_CODES and (code, count) != last_progress:
                last_progress = (code, count)
                await on_event({"phase": "judging", "activity": code, "count": count})

            for patch in (event.get("aurora") or {}).get("patches") or []:
                if patch.get("op") == "upsert_source" and patch.get("id") is not None:
                    source = patch.get("source")
                    if isinstance(source, dict):
                        references[str(patch["id"])] = source
            if event.get("type") != "thread.item.done":
                continue
            item = event.get("item") or {}
            if item.get("type") != "assistant_message" or item.get("status") != "completed":
                continue
            answer = "".join(part.get("text", "") for part in item.get("content", [])
                             if part.get("type") == "output_text").strip()
            if answer:
                if sources_out is not None:
                    for source in references.values():
                        append_web_source(sources_out, source.get("url"), source.get("title"),
                                          source.get("publisher"), source.get("publishedAt"))
                # Attached files can be cited without a web source patch.
                citation_ids = set(references)
                citation_ids.update(str(i) for i in range(1, len(file_ids) + 1))
                if citation_ids:
                    answer = CITATION.sub(lambda match: "" if match[1] in citation_ids else match[0], answer)
                yield answer.strip()
                return
    raise RuntimeError(llm_message("unavailable", await get_tool_language(), provider=MODEL))
