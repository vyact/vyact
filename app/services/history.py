"""
history.py – 대화 히스토리 CRUD
"""
from services.ai4all_room import current_room
from services.shutdown_guard import protected
from datetime import datetime, timezone
import re

from elasticsearch import NotFoundError

from services.db import CHAT_FILE_CHUNKS_INDEX, HIST_INDEX, get_es


def _message_identity(message: dict) -> tuple[str, str, str]:
    """저장된 대화에서 동일 메시지를 식별하는 안정적인 키."""
    return (
        str(message.get("role", "")),
        str(message.get("timestamp", "")),
        str(message.get("content", "")),
    )


def _preserve_stored_attachments(messages: list[dict], existing_messages: list[dict]) -> list[dict]:
    """LLM 전송용으로 축약된 이전 이력에도 화면용 첨부 메타데이터를 복원한다."""
    stored_attachments = {
        _message_identity(message): message["attachments"]
        for message in existing_messages
        if message.get("attachments")
    }
    return [
        {
            **message,
            **(
                {"attachments": stored_attachments[_message_identity(message)]}
                if not message.get("attachments") and _message_identity(message) in stored_attachments
                else {}
            ),
        }
        for message in messages
    ]


async def create_conversation_stub(conv_id: str, title: str, project_id: str | None = None) -> None:
    """새 대화방 첫 응답 시, 무거운 메시지 저장(save_conversation)을 백그라운드로 미루기 전에
    사이드바 목록(GET /api/history)에서 바로 조회 가능하도록 최소 필드만 담아 먼저 색인한다.
    이후 _save_history_bg의 save_conversation이 messages를 포함한 전체 문서로 덮어쓴다.
    (save_conversation은 기존 문서의 created_at을 이어받으므로 순서가 바뀌어도 안전)
    """
    es = get_es()
    try:
        now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        await es.index(
            index=HIST_INDEX,
            id=conv_id,
            document={
                "conv_id": conv_id,
                "title": title,
                "messages": [],
                "created_at": now,
                "updated_at": now,
                "is_favorite": False,
                **({"project_id": project_id} if project_id else {}),
            },
            refresh=True,
        )
    finally:
        await es.close()


@protected("saving")
async def save_conversation(conv_id: str, messages: list[dict], title: str = "", project_id: str | None = None) -> str:
    es = get_es()
    try:
        now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        # conv_summary/attachment_summaries는 messages와 별개 필드라, es.index()가 문서를
        # 통째로 교체하기 전에 기존 값을 읽어와 같이 실어보내야 한다. 안 그러면 이 필드들이
        # 없는 턴(예: 파일 재첨부 없는 후속 질문)마다 이전 값이 사라진다.
        created_at = now
        conv_summary = None
        attachment_summaries = None
        existing_project_id = None
        existing_is_favorite = False
        binding = None
        existing_title = None
        existing_messages: list[dict] = []
        try:
            existing = await es.get(index=HIST_INDEX, id=conv_id)
            created_at = existing["_source"]["created_at"]
            binding = existing["_source"].get("ai4all")
            existing_title = existing["_source"].get("title")
            conv_summary = existing["_source"].get("conv_summary")
            attachment_summaries = existing["_source"].get("attachment_summaries")
            existing_project_id = existing["_source"].get("project_id")
            existing_is_favorite = bool(existing["_source"].get("is_favorite"))
            existing_messages = existing["_source"].get("messages", [])
        except NotFoundError:
            pass
        messages = _preserve_stored_attachments(messages, existing_messages)
        # 기존 제목에는 사용자 rename도 포함되므로 절대 자동 제목으로 덮어쓰지 않는다.
        if existing_title:
            title = existing_title
        elif not title:
            first = next((m["content"] for m in messages if m["role"] == "user"), "대화")
            pasted = re.findall(r"«PASTE:.*?»\n([\s\S]*?)«/PASTE»", first)
            typed = re.sub(r"«PASTE:.*?»\n[\s\S]*?«/PASTE»", "", first).strip()
            clean_first = "\n\n".join([part.strip() for part in pasted if part.strip()] + ([typed] if typed else []))
            clean_first = re.sub(r"\s+", " ", clean_first or "대화").strip()
            title = clean_first[:30] + ("..." if len(clean_first) > 30 else "")
        document = {
            "conv_id": conv_id,
            "title": title,
            "messages": messages,
            "created_at": created_at,
            "updated_at": now,
            "is_favorite": existing_is_favorite,
        }
        room = current_room.get()
        if room and room.conv_id == conv_id and room.binding():
            document.update(room.binding())
        elif binding:
            document["ai4all"] = binding
        if conv_summary is not None:
            document["conv_summary"] = conv_summary
        if attachment_summaries is not None:
            document["attachment_summaries"] = attachment_summaries
        if project_id or existing_project_id:
            document["project_id"] = existing_project_id or project_id
        await es.index(
            index=HIST_INDEX,
            id=conv_id,
            document=document,
            refresh=True,
        )
        return conv_id
    finally:
        await es.close()


async def list_conversations(
    size: int = 50, offset: int = 0, project_id: str | None = None,
    exclude_project: bool = False,
) -> dict:
    """대화 목록을 페이징으로 반환. {conversations, total} 형태."""
    es = get_es()
    try:
        res = await es.search(index=HIST_INDEX, body={
            "query": (
                {"term": {"project_id.keyword": project_id}}
                if project_id else {"bool": {"must_not": {"exists": {"field": "project_id"}}}}
                if exclude_project else {"match_all": {}}
            ),
            "sort": [{"updated_at": {"order": "desc"}}],
            "from": offset,
            "size": size,
            "track_total_hits": True,
            "_source": ["conv_id", "title", "updated_at", "created_at", "project_id", "conv_summary", "is_favorite", "ai4all.model"],
        })
        total_raw = res["hits"].get("total", 0)
        total = total_raw.get("value", 0) if isinstance(total_raw, dict) else total_raw
        return {
            "conversations": [{
                "conv_id": h["_source"]["conv_id"],
                "title": h["_source"]["title"],
                "updated_at": h["_source"]["updated_at"],
                "project_id": h["_source"].get("project_id"),
                "is_favorite": bool(h["_source"].get("is_favorite")),
                "has_summary": bool(h["_source"].get("conv_summary")),
                **({"ai4all": h["_source"]["ai4all"]} if "ai4all" in h["_source"] else {}),
            } for h in res["hits"]["hits"]],
            "total": total,
        }
    except Exception:
        return {"conversations": [], "total": 0}
    finally:
        await es.close()


async def list_favorite_conversations() -> list[dict]:
    es = get_es()
    try:
        result = await es.search(
            index=HIST_INDEX,
            size=100,
            query={"term": {"is_favorite": True}},
            sort=[{"updated_at": {"order": "desc"}}],
            source_includes=[
                "conv_id", "title", "updated_at", "created_at", "project_id",
                "conv_summary", "is_favorite", "ai4all.model",
            ],
        )
        return [{
            "conv_id": hit["_source"]["conv_id"],
            "title": hit["_source"]["title"],
            "updated_at": hit["_source"].get("updated_at"),
            "created_at": hit["_source"].get("created_at"),
            "project_id": hit["_source"].get("project_id"),
            "is_favorite": True,
            "has_summary": bool(hit["_source"].get("conv_summary")),
            **({"ai4all": hit["_source"]["ai4all"]} if "ai4all" in hit["_source"] else {}),
        } for hit in result["hits"]["hits"]]
    except Exception:
        return []
    finally:
        await es.close()


async def set_conversation_favorite(conv_id: str, is_favorite: bool) -> None:
    es = get_es()
    try:
        await es.update(
            index=HIST_INDEX,
            id=conv_id,
            doc={"is_favorite": is_favorite},
            refresh=True,
        )
    finally:
        await es.close()


async def get_room_binding(conv_id: str) -> dict:
    es = get_es()
    try:
        result = await es.get(index=HIST_INDEX, id=conv_id, source_includes=["ai4all"])
        return result["_source"].get("ai4all") or {}
    except NotFoundError:
        return {}
    finally:
        await es.close()


async def get_conversation(conv_id: str) -> dict | None:
    es = get_es()
    try:
        res = await es.get(index=HIST_INDEX, id=conv_id)
        return res["_source"]
    except NotFoundError:
        return None
    finally:
        await es.close()


@protected("saving")
async def delete_conversation(conv_id: str):
    es = get_es()
    try:
        # PDF 파일 연관 삭제
        try:
            res = await es.get(index=HIST_INDEX, id=conv_id)
            messages = res["_source"].get("messages", [])
            _delete_conv_files(messages)
        except Exception:
            pass

        # 채팅 첨부(zip/파일) 청크 삭제 — conv_id 종속 인덱스라 방과 같이 정리
        try:
            from services.chat_file_index import delete_chat_files_for_conv
            await delete_chat_files_for_conv(conv_id)
        except Exception:
            pass

        await es.delete(index=HIST_INDEX, id=conv_id, ignore=[404], refresh=True)
    finally:
        await es.close()


def _delete_conv_files(messages: list[dict]):
    """대화 메시지에서 pdf_file 및 업로드 첨부파일을 찾아 삭제."""
    from pathlib import Path
    from config import INSTALL_DIR

    files_dir = INSTALL_DIR / "temp"
    upload_dirs = [
        INSTALL_DIR / "uploads" / "files",
        INSTALL_DIR / "uploads" / "images",
    ]

    for msg in messages:
        # 생성된 PDF 파일 삭제
        pdf_file = msg.get("pdf_file")
        if pdf_file:
            try:
                (files_dir / Path(pdf_file).name).unlink(missing_ok=True)
            except Exception:
                pass

        # 업로드 첨부파일 삭제 (saved_name 또는 filename 기준)
        for att in (msg.get("attachments") or []):
            fname = att.get("saved_name") or att.get("filename")
            if not fname:
                continue
            for d in upload_dirs:
                p = d / fname
                try:
                    p.unlink(missing_ok=True)
                except Exception:
                    pass


@protected("saving")
async def clear_conversation_messages(conv_id: str):
    """방과 제목은 유지하고 messages만 비운다."""
    es = get_es()
    try:
        existing = await es.get(index=HIST_INDEX, id=conv_id)
        messages = existing["_source"].get("messages", [])
        _delete_conv_files(messages)

        # 채팅 첨부 청크 삭제
        try:
            from services.chat_file_index import delete_chat_files_for_conv
            await delete_chat_files_for_conv(conv_id)
        except Exception:
            pass

        now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        await es.update(
            index=HIST_INDEX,
            id=conv_id,
            body={"doc": {
                "messages": [],
                "updated_at": now,
                "conv_summary": "",
                "attachment_summaries": [],
            }},
            refresh=True,
        )
    except NotFoundError:
        pass
    finally:
        await es.close()


async def rename_conversation(conv_id: str, title: str):
    es = get_es()
    try:
        await es.update(
            index=HIST_INDEX,
            id=conv_id,
            body={"doc": {"title": title}},
            refresh=True,
        )
    finally:
        await es.close()


async def set_conversation_project(conv_id: str, project_id: str | None):
    es = get_es()
    try:
        await es.update(index=HIST_INDEX, id=conv_id, body={"doc": {"project_id": project_id}, "doc_as_upsert": False}, refresh=True)
    except NotFoundError:
        pass
    finally:
        await es.close()


@protected("saving")
async def _delete_conversations_by_query(query: dict) -> None:
    """주어진 범위의 대화와 대화에 종속된 파일/검색 청크를 함께 삭제한다."""
    es = get_es()
    try:
        conversation_ids: list[str] = []
        try:
            res = await es.search(index=HIST_INDEX, body={
                "query": query,
                "size": 10_000,
                "_source": ["messages"],
            })
            for hit in res["hits"]["hits"]:
                conversation_ids.append(hit["_id"])
                _delete_conv_files(hit["_source"].get("messages", []))
        except Exception:
            pass

        if conversation_ids:
            try:
                await es.delete_by_query(
                    index=CHAT_FILE_CHUNKS_INDEX,
                    body={"query": {"terms": {"conv_id.keyword": conversation_ids}}},
                    refresh=True,
                )
            except Exception:
                pass

        await es.delete_by_query(
            index=HIST_INDEX,
            body={"query": query},
            refresh=True,
        )
    finally:
        await es.close()


async def delete_all_conversations():
    """프로젝트에 속하지 않은 일반 대화만 모두 삭제한다."""
    await _delete_conversations_by_query({
        "bool": {"must_not": {"exists": {"field": "project_id"}}},
    })


async def delete_project_conversations(project_id: str):
    """프로젝트는 유지하고 해당 프로젝트에 속한 대화만 모두 삭제한다."""
    await _delete_conversations_by_query({"term": {"project_id.keyword": project_id}})
