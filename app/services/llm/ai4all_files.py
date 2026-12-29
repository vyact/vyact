"""Resolve only user-selected uploads supported by the active AI for All model."""
import re
from pathlib import Path

from config import INSTALL_DIR
from services.tool_messages import get_tool_language
from .messages import llm_message

KAKAO = "Kakao"
SKT = "SKT"
KT = "KT"
COMMON_DOCUMENTS = {".pdf", ".docx", ".pptx", ".xls", ".xlsx", ".hwp", ".hwpx"}
COMMON_IMAGES = {".png", ".jpg", ".jpeg", ".webp"}
FORMATS = {
    SKT: (set(), COMMON_IMAGES),
    KAKAO: (COMMON_DOCUMENTS | {".txt", ".md"}, COMMON_IMAGES),
    KT: (COMMON_DOCUMENTS | {".doc", ".ppt", ".csv", ".tsv"}, COMMON_IMAGES | {".bmp", ".tif", ".tiff"}),
}


def original_name(path):
    return re.sub(r"^[0-9a-f]{8}_", "", path.name)


def attachment_path(attachment, model):
    if model not in FORMATS:
        return None
    image = attachment.get("type") == "image"
    directory = INSTALL_DIR / "uploads" / ("images" if image else "files")
    name = attachment.get("filename" if image else "saved_name")
    if not isinstance(name, str) or not name or Path(name).name != name:
        return None
    path = directory / name
    if path.suffix.lower() not in FORMATS[model][int(image)]:
        return None
    return path if not path.is_symlink() and path.is_file() else None


async def upload_paths(attachments, model):
    # Retrieval can add inline images from other directories. Only send chat uploads.
    paths = []
    for attachment in attachments:
        if attachment.get("type") not in ("image", "file"):
            continue
        path = attachment_path(attachment, model)
        if attachment.get("path") and Path(attachment["path"]) != path:
            continue
        paths.append(path)
    if not paths:
        return []
    if None in paths:
        raise RuntimeError(llm_message("attachment_error", await get_tool_language(), provider=model))

    return paths
