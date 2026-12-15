"""KT EeumCube guest chat via Daum."""
import json
import re
from pathlib import Path
from uuid import UUID, uuid4

from config import INSTALL_DIR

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


DOCUMENT_TYPES = {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".csv", ".tsv", ".hwp", ".hwpx"}
IMAGE_TYPES = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
GATEWAY = "https://gateway.daum.net/media/moai-artifacts/v1/artifacts/v1/"


def attachment_path(attachment):
    image = attachment.get("type") == "image"
    directory = INSTALL_DIR / "uploads" / ("images" if image else "files")
    name = attachment.get("filename" if image else "saved_name")
    if not isinstance(name, str) or not name or Path(name).name != name:
        return None
    path = directory / name
    if path.suffix.lower() not in (IMAGE_TYPES if image else DOCUMENT_TYPES):
        return None
    return path if not path.is_symlink() and path.is_file() else None


async def _upload(client, headers, timeout, attachments):
    # Retrieval can add inline images from other directories. Only send chat uploads.
    paths = []
    for attachment in attachments:
        if attachment.get("type") not in ("image", "file"):
            continue
        path = attachment_path(attachment)
        if attachment.get("path") and Path(attachment["path"]) != path:
            continue
        paths.append(path)
    if not paths:
        return []
    if None in paths:
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=MODEL))

    # The guest device cookie is required for file tickets and the subsequent chat.
    if "cookie" not in headers:
        page = await client.get(HEADERS["referer"], headers={"accept": "text/html"}, timeout=timeout)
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
        name = re.sub(r"^[0-9a-f]{8}_", "", path.name)
        with path.open("rb") as source:
            request = client.build_request("POST", GATEWAY + file_id, headers=upload_headers,
                                           files={"file": (name, source)}, timeout=timeout)
            request.headers.pop("cookie", None)
            uploaded = await client.send(request)
        uploaded.raise_for_status()
        ids.append(file_id)
    return ids


async def stream(client, headers, timeout, prompt, attachments=()):
    body = {"q": prompt, "turn": 1, "delivery": "delta", "keep_running": True,
            "client_message_id": str(uuid4())}
    file_ids = await _upload(client, headers, timeout, attachments)
    if file_ids:
        body["file_ids"] = file_ids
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
