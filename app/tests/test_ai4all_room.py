import json
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from elasticsearch import NotFoundError

from services import history
from services.ai4all_room import Room, chat_room, room_config, room_metadata, room_scope
from services.llm import ai4all


@pytest.mark.asyncio
@pytest.mark.parametrize("model", ["Kakao", "SKT", "KT"])
@pytest.mark.parametrize("mixed", [False, True])
async def test_room_survives_reload_and_provider_switch(monkeypatch, model, mixed):
    documents = {}
    remote_id = str(uuid4()) if model != "KT" else uuid4().hex
    creates = []
    turns = []

    async def get(*, id, **kwargs):
        if id not in documents:
            raise NotFoundError("missing", meta=Mock(), body={})
        return {"_source": documents[id]}

    async def index(*, id, document, **kwargs):
        documents[id] = document

    monkeypatch.setattr(history, "get_es", lambda: Mock(get=get, index=index, close=AsyncMock()))
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value={"origin": "test"}))

    def handle(request):
        if str(request.url) in (ai4all.THREADS, ai4all.adot.API + "/conversations"):
            creates.append(request.url)
            return httpx.Response(200, json={"id": remote_id})
        body = json.loads(request.content)
        assert ("old-local-text" in request.content.decode()) == (mixed and not turns)
        turns.append(body)
        if model == "Kakao":
            assert str(request.url) == f"{ai4all.THREADS}/{remote_id}/run"
            events = [{"type": "thread.item.done", "item": {"type": "assistant_message",
                       "contents": [{"type": "text", "text": "ok"}]}}, {"type": "turn.ended"}]
        elif model == "SKT":
            assert body["metadata"]["conversation_id"] == remote_id
            delta = {"delta": {"role": "assistant", "content": [{"type": "text", "text": "ok"}]}}
            return httpx.Response(200, text=f"event: block.delta\ndata: {json.dumps(delta)}\n\n")
        else:
            assert body["turn"] == len(turns)
            assert body.get("thread_id") == (None if len(turns) == 1 else remote_id)
            events = [{"thread_id": remote_id}, {"type": "thread.item.done", "item": {
                "thread_id": remote_id, "turn_seq": len(turns), "type": "assistant_message",
                "status": "completed", "content": [{"type": "output_text", "text": "ok"}]}}]
        return httpx.Response(200, text="".join(f"data: {json.dumps(e)}\n\n" for e in events))

    messages = [{"role": "user", "content": "old-local-text"}]
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        for i in range(2):
            async with chat_room("local", False, mixed):
                if i:
                    assert room_config({"type": "openai", "model": "other"})["model"] == ("other" if mixed else model)
                logged = []
                chunks = ai4all.stream(client, model if mixed or not i else "other", None, "", "new",
                                       messages, [], [], 10, call_reason="chat:general_stream", history_out=logged)
                assert "".join([part async for part in chunks]) == "ok"
                assert logged == (messages if mixed and not i else [])
                assert room_metadata() == ({} if mixed else {"ai4all_model": model})
                await history.save_conversation("local", messages)
        assert len(creates) == (0 if model == "KT" else 1)
        assert len(turns) == 2
        assert documents["local"]["messages"] == messages
        assert documents["local"]["ai4all"]["threads"][model]["thread_id"] == remote_id
        async with chat_room("new", False):
            assert room_config({"model": "other"})["model"] == "other"


@pytest.mark.parametrize("reason", ["chat:general", "stock_analysis:chat", "novel_studio:generate"])
def test_three_independent_threads_in_mixed_room(reason):
    messages = [{"role": "user", "content": "previous"}]
    binding = {}
    for i, model in enumerate(["Kakao", "SKT", "KT", "SKT", "Kakao", "KT"]):
        room = Room.restore("mixed", binding, True)
        with room_scope(room):
            assert ai4all.chat_history(model, reason, messages) == (messages if i < 3 else [])
            thread = room.select(model)
            if i < 3:
                thread.thread_id = model + "-id"
                thread.turn = i + 1
            else:
                assert thread.thread_id == model + "-id"
                assert thread.turn == ["Kakao", "SKT", "KT"].index(model) + 1
            binding = room.binding()["ai4all"]
            assert room_config({"type": "openai"}) == {"type": "openai"}
            assert room_metadata() == {}
    assert len(binding["threads"]) == 3


@pytest.mark.asyncio
async def test_novel_keeps_ordinary_history_and_isolates_chapters(monkeypatch):
    from routers import novel_studio as novel

    first, second = uuid4(), uuid4()
    source = {"chapters": [{"id": str(first)}, {"id": str(second)}], "writing_rooms": {}}
    es = AsyncMock()
    es.get.return_value = {"_source": source}

    async def update(**kwargs):
        params = kwargs["script"]["params"]
        source["writing_rooms"][params["key"]] = params["state"]

    es.update.side_effect = update
    monkeypatch.setattr(novel, "get_es", lambda: es)
    model = AsyncMock(return_value="chapter")
    monkeypatch.setattr(novel, "query_llm", model)
    body = novel.NovelGenerationRequest(story_id=uuid4(), chapter_id=first, title="A",
                                        bible="", previous="", manuscript="", instruction="write")
    await novel.generate_novel(body)
    await novel.generate_novel(body)
    assert [m["content"] for m in model.call_args.args[4]] == ["write", "chapter"]
    await novel.generate_novel(body.model_copy(update={"chapter_id": second}))
    assert model.call_args.args[4] == []


@pytest.mark.asyncio
async def test_stock_room_restores_pin_and_mixed_threads(monkeypatch):
    from routers import stock_analysis as stock
    from types import SimpleNamespace

    body = SimpleNamespace(conversation_id=uuid4(), market="KR", symbol="005930",
                           groups=None, messages=[], question="next")
    for mixed in (False, True):
        room = Room("stock", mixed)
        room.select("KT").thread_id = "remote"
        saved = {"messages": [{"role": "assistant", "content": "prior", **room.binding()}]}
        monkeypatch.setattr(stock, "get_stock_conversation", AsyncMock(return_value=saved))
        async with stock.stock_room(body) as restored:
            assert restored.model == ("" if mixed else "KT")
            assert restored.threads["KT"].thread_id == "remote"
            assert ai4all.chat_history("KT", "stock_analysis:chat", []) == []


def test_kakao_log_matches_truncated_prompt():
    logged = []
    history = [{"role": "user", "content": "old" * 1000}, {"role": "assistant", "content": "recent"}]
    prompt = ai4all.build_prompt("", history, "next", history_out=logged)
    assert len(logged) == 2 and logged[0]["content"] != history[0]["content"]
    assert prompt == f"User: {logged[0]['content']}\n\nAssistant: recent\n\nCurrent question:\nnext"


@pytest.mark.asyncio
async def test_ai_log_counts_only_prior_messages(monkeypatch, tmp_path):
    from services.llm import config
    from routers import deps

    path = tmp_path / "requests.log"
    monkeypatch.setattr(deps, "load_config_async", AsyncMock(return_value={"llm_logging": True}))
    monkeypatch.setattr(config, "get_log_file", lambda _: path)
    for history in ([], [{"role": "user", "content": "이전 질문"}]):
        await config.log_llm_interaction({"history": history, "user_prompt": "now"})
        entry = json.loads(path.read_text().splitlines()[-1])
        assert entry["history"] == history
        assert entry["history_count"] == len(history)
