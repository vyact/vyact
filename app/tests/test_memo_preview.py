import asyncio
from uuid import uuid4

from PIL import Image

from routers import memo
from services.memo_preview import memo_preview


def test_preview_is_reused_and_removed_with_original(tmp_path, monkeypatch):
    monkeypatch.setattr(memo, "MEMO_ATTACHMENTS_DIR", tmp_path)
    memo_id = str(uuid4())
    source = tmp_path / memo_id / f"{uuid4().hex}_photo.jpg"
    source.parent.mkdir()
    Image.new("RGB", (3000, 2000)).save(source)
    response = asyncio.run(memo.get_memo_attachment(memo_id, source.name, preview=True))
    preview = response.path
    assert preview != source
    with Image.open(preview) as image:
        assert image.size == (1440, 960)
    modified = preview.stat().st_mtime_ns
    assert memo_preview(source).stat().st_mtime_ns == modified
    assert asyncio.run(memo.get_memo_attachment(memo_id, source.name)).path == source
    memo._cleanup_unreferenced_attachments(memo_id, "")
    assert not source.parent.exists()


def test_small_and_transparent_images_keep_original(tmp_path):
    source = tmp_path / "photo.png"
    for mode, size in [("RGB", (200, 100)), ("RGBA", (1600, 1200))]:
        Image.new(mode, size).save(source)
        assert memo_preview(source) == source
