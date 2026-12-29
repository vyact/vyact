import json
from unittest.mock import AsyncMock, Mock
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import HTTPException

from routers import backup, chat, setup
from services.conv_summary import build_summary_instruction
from services.prompt_processing import PromptComposition, compose, current_composition
from services.llm import adot, ai4all, ai4all_files
from services.llm.errors import http_err_msg


@pytest.mark.asyncio
async def test_kakao_stream_creates_fresh_threads_and_returns_only_visible_text(monkeypatch):
    monkeypatch.setattr(ai4all, "enabled", AsyncMock(return_value=True))
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_credentials", AsyncMock(return_value={
        "headers": [{"name": "Authorization", "value": "test-authorization"}, {"name": "X-Test", "value": "extra"}],
    }))
    ids = []

    def handle(request):
        assert request.headers["X-Test"] == "extra"
        assert request.method == "POST"
        assert request.headers["Authorization"] == "test-authorization"
        if str(request.url) == ai4all.THREADS:
            ids.append(str(uuid4()))
            return httpx.Response(200, json={"id": ids[-1]})
        assert str(request.url) == f"{ai4all.THREADS}/{ids[-1]}/run"
        payload = json.loads(request.content)["input"]
        assert payload["metadata"] == {"inputMode": "TEXT"}
        assert payload["prompt"] == "system\n\nAssistant: 23\n\nCurrent question:\n+5"
        events = []
        for index, kind, text in [(0, "thinking", "hidden"), (1, "text", "28")]:
            part = {"type": kind, "text": text}
            for action, data in [("added", {"content": {"type": kind, "text": text[0]}}),
                                 ("text_delta", {"delta": text[1:]}), ("done", {"content": part})]:
                events.append({"type": "thread.item.updated", "itemId": "one", "update": {
                    "contentIndex": index, "type": "assistant_message.content_part." + action, **data}})
        events.append({"type": "thread.item.done", "item": {"type": "assistant_message", "contents": [part]}})
        events.append({"type": "turn.ended"})
        return httpx.Response(200, text="".join(f"data:{json.dumps(e)}\n\n" for e in events))

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        for _ in range(2):
            history = [{"role": "assistant", "content": "23"}]
            assert [s async for s in ai4all.stream(client, "Kakao", None, "system", "+5",
                                                  history, [], [], 10)] == ["2", "8"]
    assert len(set(ids)) == 2


@pytest.mark.asyncio
async def test_ai4all_visibility_selection_and_credential_isolation(monkeypatch):
    tokens = {}
    config = {"type": "vyact", "model": ""}
    monkeypatch.setattr(setup, "load_config_async", AsyncMock(return_value=config))
    monkeypatch.setattr(setup, "save_config_async", AsyncMock())
    monkeypatch.setattr(setup, "get_provider_config", AsyncMock(return_value={"type": "openai"}))
    monkeypatch.setattr(setup, "stop_all_vyact_runtimes", Mock())
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_token", AsyncMock(side_effect=lambda key="gate": tokens.get(key, "")))
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_credentials", AsyncMock(side_effect=lambda key: tokens.get(key, {})))
    monkeypatch.setattr(ai4all.vyvow_credentials, "save_credentials", AsyncMock(side_effect=lambda key, value: tokens.update({key: value})))
    request = setup.ProviderConfigRequest(api_key="", model="Kakao", headers=[
        {"name": "Authorization", "value": "example-secret"},
    ])
    selection = setup.ProviderSelectRequest(provider="ai4all")
    assert "ai4all" not in (await setup.get_providers())["providers"]
    with pytest.raises(HTTPException):
        await setup.save_provider("ai4all", request)
    assert not await ai4all.request_headers("KT")
    tokens["gate"] = "present"
    tokens[ai4all.CREDENTIAL] = {"token": "old-secret"}
    assert not await ai4all.request_headers()
    await setup.save_provider("ai4all", request)
    assert "token" not in tokens[ai4all.CREDENTIAL]
    assert (await ai4all.request_headers())["authorization"] == "example-secret"
    await setup.select_provider(selection)
    assert config["model"] == "Kakao" and config["type"] == "ai4all" and config["model_type"] == "chat"
    result = await setup.get_providers()
    models = result["providers"]["ai4all"]["models"]
    assert models["Kakao"] == {"has_key": True, "headers": [{"name": "Authorization", "has_value": True}]}
    assert models["SKT"] == {"has_key": False, "headers": []}
    assert models["KT"] == {"has_key": True, "headers": []}
    await setup.select_provider(setup.ProviderSelectRequest(provider="ai4all", model="KT"))
    assert config["model"] == "KT"
    for rows in [[{"name": "X-Test", "value": "optional"}], []]:
        await setup.save_provider("ai4all", setup.ProviderConfigRequest(api_key="", model="KT", headers=rows))
        assert ("x-test" in await ai4all.request_headers("KT")) == bool(rows)
        assert "x-test" not in await ai4all.request_headers("Kakao")
    skt = setup.ProviderSelectRequest(provider="ai4all", model="SKT")
    with pytest.raises(HTTPException):
        await setup.select_provider(skt)
    await setup.save_provider("ai4all", setup.ProviderConfigRequest(
        api_key="", model="SKT", headers=[{"name": "Cookie", "value": "guest=sk-secret"}]))
    await setup.select_provider(skt)
    assert ai4all.selected_model(config) == "SKT"
    assert (await ai4all.request_headers("SKT"))["cookie"] == "guest=sk-secret"
    assert "authorization" not in await ai4all.request_headers("SKT")
    assert "cookie" not in await ai4all.request_headers("Kakao")
    config.update(type="openai", model="other")
    await setup.select_provider(selection)
    assert config["model"] == "SKT"
    assert "sk-secret" not in str(await setup.get_providers())
    await setup.select_provider(setup.ProviderSelectRequest(provider="ai4all", model="Kakao"))
    assert config["model"] == "Kakao"
    assert "example-secret" not in str(result)
    async def save_headers(*rows):
        await setup.save_provider("ai4all", setup.ProviderConfigRequest(
            api_key="", model="Kakao", headers=[{"name": name, "value": value} for name, value in rows],
        ))

    await setup.save_provider("ai4all", setup.ProviderConfigRequest(api_key="", model="Kakao", headers=[
        {"name": "X-Auth", "original_name": "Authorization", "value": ""},
    ]))
    assert (await ai4all.request_headers())["x-auth"] == "example-secret"
    assert "authorization" not in await ai4all.request_headers()
    await save_headers(("X-Test", "private"))
    await save_headers(("x-test", ""))
    assert (await ai4all.request_headers())["x-test"] == "private"
    assert "private" not in str(await setup.get_providers())
    for rows in [[("Host", "bad")], [], [("x", "a"), ("X", "b")],
                 [("X-Test", "a\r\nb")]]:
        with pytest.raises(HTTPException):
            await save_headers(*rows)
    await save_headers(("X-Test", "updated"))
    assert (await ai4all.request_headers())["x-test"] == "updated"
    await save_headers(("Authorization", "example-secret"))
    assert "x-test" not in await ai4all.request_headers()
    assert (await ai4all.request_headers())["authorization"] == "example-secret"
    tokens.clear()
    with pytest.raises(HTTPException):
        await setup.select_provider(selection)
    assert (await setup.get_providers())["current_type"] == "vyact"


@pytest.mark.asyncio
async def test_backup_includes_kakao_authorization_and_headers():
    es = AsyncMock()
    ordinary = {"_id": "other", "_source": {}}
    credentials = {"headers": [{"name": "Authorization", "value": "test-token"}, {"name": "X-Test", "value": "extra"}]}
    kakao = {"_id": ai4all.CREDENTIAL, "_source": {"key": ai4all.CREDENTIAL, "value": credentials}}
    es.search.return_value = {"hits": {"hits": [ordinary, kakao]}}
    assert await backup._scroll_all(es, backup.INTEGRATION_SETTINGS_INDEX) == [ordinary, kakao]
    assert backup.INTEGRATION_SETTINGS_INDEX in backup._UPSERT_INDICES


def test_kakao_prompt_keeps_latest_history_and_counts_utf16_units():
    history = [{"role": "user", "content": "old" * 500},
               {"role": "assistant", "content": "가" * 1200 + "끝"},
               {"role": "user", "content": '최근 "질문"\n'},
               {"role": "assistant", "content": "답변😀"}]
    prompt = ai4all.build_prompt("system", history, "현재 질문")
    assert len(prompt.encode("utf-16-le")) // 2 == 1000
    assert prompt.startswith("system\n\nAssistant: ")
    assert prompt.endswith('끝\n\nUser: 최근 "질문"\n\n\nAssistant: 답변😀\n\nCurrent question:\n현재 질문')
    assert len(history[1]["content"]) == 1201


@pytest.mark.parametrize("question,expected", [
    ("가" * 1000, "가" * 1000), ("A" * 1001, "A" * 1000),
    ("a" * 999 + "😀", "a" * 999), ('"\n' * 490, '"\n' * 490),
])
def test_kakao_prompt_falls_back_to_raw_question(question, expected):
    assert ai4all.build_prompt("instructions", [{"role": "user", "content": "old"}], question) == expected


def test_kakao_long_documents_and_system_keep_question():
    question = "질문은 마지막에"
    prompt = ai4all.fit_document_prompt("문서" * 900 + question, question)
    assert len(prompt) == 1000 and prompt.endswith(question)
    assert ai4all.build_prompt("system", [], prompt) == prompt
    prompt = ai4all.build_prompt("시스템" * 900, [], question)
    assert len(prompt) <= 1000
    assert prompt.endswith("Current question:\n" + question)


@pytest.mark.asyncio
@pytest.mark.parametrize("deltas", [True, False])
async def test_skt_guest_stream_and_history_fallback(monkeypatch, deltas):
    monkeypatch.setattr(ai4all, "enabled", AsyncMock(return_value=True))
    settings = AsyncMock(return_value={"headers": [{"name": "Cookie", "value": "guest=test"}]})
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_credentials", settings)
    conversation = str(uuid4())
    history = [{"role": "user", "content": "가" * 1100}]

    def handle(request):
        assert request.headers["cookie"] == "guest=test"
        assert request.headers["origin"] == adot.ORIGIN
        assert request.method == "POST"
        body = json.loads(request.content)
        if request.url.path == "/api/v1/conversations":
            assert body == {"agent_id": "b2c_core_agent"}
            return httpx.Response(201, json={"id": conversation})
        assert request.url.path == "/api/v1/events"
        assert request.url.params["agent_id"] == "b2c_core_agent"
        assert len(body["dialog_id"]) == 32
        assert UUID(body["dialog_id"]).version == 7
        assert body["metadata"] == {"conversation_id": conversation, "agent_id": "b2c_core_agent"}
        assert body["context"] == {"client": {"channel": "web"}, "member": {"is_guest": True}}
        turns = json.loads(body["message"]["content"][0]["text"])
        assert turns[1] == history[0]
        assert turns[-1]["content"] == "question"
        events = [("start", {}), ("block.template", {"template": {"content": "<html/>"}}),
                  ("block.message", {"message": {"content": [{"type": "json"}]}})]
        if deltas:
            for text in ("23", "이에요."):
                events.append(("block.delta", {"delta": {"role": "assistant", "content": [
                    {"type": "text", "text": text}]}}))
        action = {"action": "core.llm_message.v1", "payload": {
            "message": {"role": "assistant", "content": "23이에요."}}}
        events.append(("history", {"history": {"messages": [{"content": [{"json": action}]}]}}))
        return httpx.Response(200, text="".join(
            f"event: {event}\ndata: {json.dumps(data)}\n\n" for event, data in events))

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        parts = [part async for part in ai4all.stream(
            client, "SKT", None, "system", "question", history, [], [], 10)]
    settings.assert_awaited_once_with("ai4all_skt")
    assert parts == (["23", "이에요."] if deltas else ["23이에요."])


def test_adot_plain_text_validation_error():
    request = httpx.Request("POST", f"{adot.API}/events")
    response = httpx.Response(400, text="dialog_id must be a UUIDv7\n", request=request)
    with pytest.raises(httpx.HTTPStatusError) as error:
        response.raise_for_status()
    assert "dialog_id must be a UUIDv7" in http_err_msg(error.value, "SKT", "ko")


@pytest.mark.asyncio
async def test_kt_guest_chat_returns_only_completed_answer(monkeypatch):
    monkeypatch.setattr(ai4all, "enabled", AsyncMock(return_value=True))
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_credentials", AsyncMock(return_value={}))

    def handle(request):
        assert request.method == "POST"
        assert request.headers["user-agent"] == (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
        )
        assert str(request.url) == "https://eeumcube.daum.net/ai/moai/stream?profile=AURORA_CHAT"
        assert "cookie" not in request.headers and "authorization" not in request.headers
        body = json.loads(request.content)
        assert UUID(body["client_message_id"]).version == 4
        assert body["turn"] == 1
        assert [m["content"] for m in json.loads(body["q"])] == ["23", "+5"]
        events = [
            {"type": "thread.item.done", "item": {"type": "user_message"}},
            {"type": "snapshot", "aurora": {"patches": [{"op": "append_text", "text": "8"}]}},
            {"type": "thread.item.done", "item": {"type": "assistant_message", "status": "completed",
                                                  "content": [{"type": "output_text", "text": "28"}]}},
        ]
        return httpx.Response(200, text="".join(f"data: {json.dumps(e)}\n\n" for e in events))

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        history = [{"role": "assistant", "content": "23"}]
        assert [s async for s in ai4all.stream(client, "KT", None, "", "+5", history, [], [], 10)] == ["28"]


@pytest.mark.asyncio
async def test_kt_mixed_attachments(monkeypatch, tmp_path):
    monkeypatch.setattr(ai4all_files, "INSTALL_DIR", tmp_path)
    monkeypatch.setattr(ai4all, "enabled", AsyncMock(return_value=True))
    monkeypatch.setattr(ai4all.vyvow_credentials, "read_credentials", AsyncMock(return_value={
        "headers": [{"name": "X-Private", "value": "private"}, {"name": "User-Agent", "value": "Custom"}]}))
    config = {"type": "ai4all", "model": "KT"}
    monkeypatch.setattr(chat, "load_config_async", AsyncMock(return_value=config))
    image = {"type": "image", "filename": "12345678_test.png"}
    doc = {"type": "file", "saved_name": "12345678_test.pdf", "content": "extracted"}
    txt = {"type": "file", "saved_name": "test.txt", "content": "fallback"}
    for folder, name in [("images", image["filename"]), ("files", doc["saved_name"])]:
        directory = tmp_path / "uploads" / folder
        directory.mkdir(parents=True)
        (directory / name).write_bytes(name.encode())
    docs, media = await chat._split_chat_attachments([image, doc, txt])
    assert [d["content"] for d in docs] == ["fallback"]
    assert media == [image, doc]
    media.append(dict(image, path="/knowledge/inline.png"))
    ids = [str(uuid4()), str(uuid4())]
    uploads = []

    def handle(request):
        if request.url.host == "eeumcube.daum.net":
            assert request.headers["user-agent"] == "Custom"
        if request.method == "GET":
            return httpx.Response(200, headers={"set-cookie": "device=guest; Domain=daum.net; Path=/"})
        if request.url.host == "gateway.daum.net":
            assert "cookie" not in request.headers and "x-private" not in request.headers
            file_id = request.url.path.split("/")[-1]
            assert request.headers["authorization"] == "Bearer gateway-" + file_id
            assert request.headers["x-artifact-token"] == file_id
            assert b'name="file"; filename="test.' in request.content
            assert (image["filename"] if not uploads else doc["saved_name"]).encode() in request.content
            uploads.append(file_id)
            return httpx.Response(200)
        assert request.headers["cookie"] == "device=guest"
        assert request.headers["x-private"] == "private"
        if request.url.path.endswith("/file/ticket"):
            assert json.loads(request.content) == {"file_count": 2}
            return httpx.Response(200, json={"items": [
                {"file_id": i, "token": i, "gateway_ticket": "gateway-" + i} for i in ids]})
        assert json.loads(request.content)["file_ids"] == uploads == ids
        event = {"type": "thread.item.done", "item": {"type": "assistant_message", "status": "completed",
                                                       "content": [{"type": "output_text", "text": "A [cite-1]\nB [cite-2] [cite-1]"}]}}
        return httpx.Response(200, text=f"data: {json.dumps(event)}\n\n")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        sources = []
        stream = ai4all.stream(client, "KT", None, "", "?", [], [], media, 10, sources_out=sources)
        assert [s async for s in stream] == ["A\nB"]
        assert sources == []
    config["model"] = "SKT"
    docs, media = await chat._split_chat_attachments([image, doc])
    assert media == [image] and docs[0]["content"] == "extracted"
    assert ai4all_files.attachment_path(dict(image, filename="../files/12345678_test.pdf"), "KT") is None


@pytest.mark.asyncio
@pytest.mark.parametrize("filename,mime", [("image.png", "image/png"), ("note.txt", "text/plain")])
async def test_kakao_native_attachments_and_single_file_limit(monkeypatch, tmp_path, filename, mime):
    monkeypatch.setattr(ai4all_files, "INSTALL_DIR", tmp_path)
    monkeypatch.setattr(chat, "load_config_async", AsyncMock(return_value={"type": "ai4all", "model": "Kakao"}))
    monkeypatch.setattr(ai4all, "get_tool_language", AsyncMock(return_value="ko"))
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value={"authorization": "test", "cookie": "a=b"}))
    for folder, name in [("images", "12345678_image.png"), ("files", "12345678_note.txt")]:
        directory = tmp_path / "uploads" / folder
        directory.mkdir(parents=True)
        (directory / name).write_bytes(b"example")
    image = {"type": "image", "filename": "12345678_image.png"}
    note = {"type": "file", "saved_name": "12345678_note.txt", "content": "fruit"}
    docs, media = await chat._split_chat_attachments([note, image])
    assert media == [image] and docs[0]["content"] == "fruit"
    assert await chat._split_chat_attachments([note]) == ([], [note])
    target = "https://twg.kakaocdn.net/upload?signature=example"
    attachment = image if mime.startswith("image/") else note
    metadata = {"filename": filename, "mimeType": mime}
    calls = []

    def handle(request):
        calls.append(request.method)
        if request.method == "PUT":
            assert str(request.url) == target
            assert request.content == b"example" and request.headers["content-type"] == mime
            assert "authorization" not in request.headers and "cookie" not in request.headers
            return httpx.Response(200)
        assert request.headers["authorization"] == "test"
        if request.url.path.endswith("/prepare"):
            assert json.loads(request.content) == metadata
            return httpx.Response(200, json={"uploadUrl": target, "url": "tenth:example"})
        if str(request.url) == ai4all.THREADS:
            return httpx.Response(200, json={"id": str(uuid4())})
        payload = json.loads(request.content)["input"]
        assert payload["metadata"] == {"inputMode": "TEXT"}
        assert payload["attachments"] == [{"url": "tenth:example", **metadata}]
        event = {"type": "thread.item.done", "item": {"type": "assistant_message",
                                                       "contents": [{"type": "text", "text": "ok"}]}}
        return httpx.Response(200, text=f'data:{json.dumps(event)}\n\ndata:{{"type":"turn.ended"}}\n\n')

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(ValueError, match="한 장씩"):
            await ai4all._upload_kakao(client, {}, 10, [image, image])
        assert not calls
        assert [s async for s in ai4all.stream(client, "Kakao", None, "", "?", [], [], [attachment], 10)] == ["ok"]
        assert calls == ["POST", "PUT", "POST", "POST"]


@pytest.mark.asyncio
async def test_kakao_collects_late_sources_without_repeating_streamed_text():
    url = "https://news.example/article"
    source = {"type": "url", "url": url, "title": "Article", "siteName": "News"}
    part = {"type": "text", "text": "answer", "annotations": [
        {"type": "annotation", "source": source},
        {"source": {**source, "url": "javascript:invalid"}},
        {"source": {**source, "url": "https://["}},
    ]}
    final = {**part, "annotations": [*part["annotations"],
                                     {"source": {"type": "url", "url": "https://other.example/a"}}]}
    events = [
        {"type": "thread.item.updated", "itemId": "one", "update": {
            "contentIndex": 0, "type": "assistant_message.content_part.done", "content": part}},
        {"type": "thread.item.done", "item": {"type": "assistant_message", "contents": [final]}},
        {"type": "turn.ended"},
    ]
    response = httpx.Response(200, text="".join(f"data:{json.dumps(e)}\n\n" for e in events))
    sources = []
    assert [piece async for piece in ai4all.response_text(response, sources)] == ["answer"]
    assert sources == [{"url": url, "title": "Article", "source": "News"},
                       {"url": "https://other.example/a", "title": "https://other.example/a", "source": "other.example"}]


@pytest.mark.asyncio
async def test_kakao_recovers_missing_search_annotations_from_same_thread(monkeypatch):
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value={"origin": ai4all.ORIGIN}))
    thread_id = uuid4()
    item = {"type": "assistant_message", "visibility": "VISIBLE",
            "contents": [{"type": "tool_result"}, {"type": "text", "text": "answer"}]}
    source = {"type": "url", "url": "https://news.example/a", "siteName": "News", "title": "Article"}

    def handle(request):
        if str(request.url) == ai4all.THREADS:
            return httpx.Response(200, json={"id": str(thread_id)})
        if request.method == "GET":
            assert str(request.url) == f"{ai4all.THREADS}/{thread_id}/messages"
            return httpx.Response(200, json={"messages": [{**item, "contents": [
                {"type": "text", "annotations": [{"source": source}]}]}]})
        events = [{"type": "thread.item.done", "item": item}, {"type": "turn.ended"}]
        return httpx.Response(200, text="".join(f"data:{json.dumps(e)}\n\n" for e in events))

    sources = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        assert [s async for s in ai4all.stream(client, "Kakao", None, "", "news", [], [], [], 10,
                                              sources_out=sources)] == ["answer"]
    assert sources == [{"url": source["url"], "title": "Article", "source": "News"}]


@pytest.mark.asyncio
@pytest.mark.parametrize("failed", [False, True])
async def test_kakao_progress_uses_only_public_search_status(monkeypatch, failed):
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value={"origin": ai4all.ORIGIN}))
    parts = [
        {"type": "thinking", "text": "private reasoning"},
        {"type": "tool_call", "toolCall": {"name": "web_search", "arguments": {"query": "private"}}},
        {"type": "tool_result", "toolResult": {"isError": failed, "content": "private result"}},
        {"type": "text", "text": "", "inline_widgets": [{}]},
        {"type": "thinking", "text": "private reasoning"},
        {"type": "text", "text": "answer"},
    ]
    events = [{"type": "thread.item.updated", "itemId": "one", "update": {
        "contentIndex": index, "type": f"assistant_message.content_part.{action}",
        "content": part if action == "done" else {"type": part["type"], "text": ""},
    }} for index, part in enumerate(parts) for action in ("added", "done")]
    events.append({"type": "turn.ended"})

    def handle(request):
        if str(request.url) == ai4all.THREADS:
            return httpx.Response(200, json={"id": str(uuid4())})
        return httpx.Response(200, text="".join(f"data:{json.dumps(e)}\n\n" for e in events))

    progress = AsyncMock()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        stream = ai4all.stream(client, "Kakao", None, "", "news", [], [], [], 10, on_event=progress)
        assert await anext(stream) == "answer"
        assert [call.args[0] for call in progress.await_args_list] == [
            {"phase": "judging"},
            {"phase": "start", "name": "web_search", "provider_managed": True},
            {"phase": "end", "name": "web_search", "provider_managed": True,
             "result": json.dumps({"ok": not failed})},
        ]
        assert [piece async for piece in stream] == []


@pytest.mark.asyncio
async def test_kt_snapshot_progress_and_references(monkeypatch):
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value=ai4all.eeumcube.HEADERS))
    url = "https://news.example/story"
    published = "2026-08-22T02:22:00+09:00"
    source = {"title": "Story", "url": url, "publisher": "News", "publishedAt": published}
    events = [
        {"activity": {"code": "understanding"}},
        {"activity": {"code": "planning"}},
        {"activity": {"code": "analyzing", "count": 1}},
        {"activity": {"code": "analyzing", "count": 1}},
        {"activity": {"code": "analyzing", "count": 2}},
        {"activity": {"code": "outlining"}, "aurora": {"patches": [
            {"op": "upsert_source", "id": "1", "source": {"url": url}},
            {"op": "upsert_source", "id": "2", "source": {"url": "https://other.example/a"}},
            {"op": "append_text", "text": "draft"},
        ]}},
        {"activity": {"code": "writing"}, "aurora": {"patches": [
            {"op": "upsert_source", "id": "1", "source": source},
            {"op": "upsert_source", "id": "3", "source": source},
            {"op": "upsert_source", "id": "4", "source": {"url": "javascript:invalid"}},
        ]}},
        {"activity": {"code": "finishing"}},
        {"activity": {"code": "generating_followups"}},
        {"type": "thread.item.done", "item": {"type": "assistant_message", "status": "completed",
            "content": [{"type": "output_text", "text": "Answer. [cite-1] [cite-2]\n\n[cite-1](https://example.org)"}]}},
    ]
    response = httpx.Response(200, text="".join(f"data: {json.dumps(e)}\n\n" for e in events))
    progress = AsyncMock()
    sources = []
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: response)) as client:
        stream = ai4all.stream(client, "KT", None, "", "news", [], [], [], 10,
                               on_event=progress, sources_out=sources)
        assert await anext(stream) == "Answer.\n\n[cite-1](https://example.org)"
        assert [call.args[0] for call in progress.await_args_list] == [
            {"phase": "judging", "activity": code, "count": count}
            for code, count in [("understanding", None), ("planning", None), ("analyzing", 1),
                                ("analyzing", 2), ("outlining", None), ("writing", None),
                                ("finishing", None), ("generating_followups", None)]
        ]
        assert [piece async for piece in stream] == []
    assert sources == [
        {"url": url, "title": "Story", "source": "News", "indexed_at": published},
        {"url": "https://other.example/a", "title": "https://other.example/a", "source": "other.example"},
    ]


@pytest.mark.parametrize("first", [True, False])
@pytest.mark.parametrize("model", ["Kakao", "SKT", "KT"])
@pytest.mark.parametrize("attachment", [True, False])
def test_web_chat_omits_only_conversation_metadata(first, model, attachment):
    question = "오늘의 한국증시 요약해줘"
    composition = PromptComposition([{"id": "base", "enabled": True}], {"base": "Custom instructions"})
    token = current_composition.set(composition)
    try:
        build_summary_instruction("", attachment, request_conversation_title=first)
        system = compose()
        assert "<conv_summary>" in system and ("<conv_title>" in system) == first
        prompt = ai4all.build_prompt(system, [], question, model)
        assert question in prompt and "Custom instructions" in prompt
        assert "<conv_summary>" not in prompt and "<conv_title>" not in prompt
        assert ("<project_summary>" in prompt) == attachment
        assert compose() == system
        assert "<conv_title>" in ai4all.build_prompt("", [], "<conv_title>", model)
    finally:
        current_composition.reset(token)


@pytest.mark.asyncio
@pytest.mark.parametrize("body", ["", '{"name":"web_search","arguments":{"query":"오늘의 한국증시 요약"}}'])
@pytest.mark.parametrize("model", ["Kakao", "SKT", "KT"])
async def test_rejects_metadata_and_unexecuted_search_without_leaking_chunks(monkeypatch, body, model):
    monkeypatch.setattr(ai4all, "get_tool_language", AsyncMock(return_value="ko"))

    async def chunks():
        yield "<conv_"
        yield "title>한국증시</conv_title>"
        yield body
        yield "<conv_summary>요약</conv_summary>"
        yield "개인정보 또는 민감정보 입력에 주의해 주세요."

    with pytest.raises(RuntimeError):
        await anext(ai4all._validated_answer(chunks(), model))


@pytest.mark.asyncio
async def test_kakao_keeps_regular_json_answers():
    async def chunks():
        yield '{"name":'
        yield '"example"}'

    assert "".join([chunk async for chunk in ai4all._validated_answer(chunks())]) == '{"name":"example"}'


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [None, "partial", "complete"])
async def test_skt_image_delivery(monkeypatch, tmp_path, failure):
    monkeypatch.setattr(ai4all_files, "INSTALL_DIR", tmp_path)
    monkeypatch.setattr(ai4all, "request_headers", AsyncMock(return_value={"cookie": "session=test"}))
    monkeypatch.setattr(adot, "get_tool_language", AsyncMock(return_value="ko"))
    directory = tmp_path / "uploads" / "images"
    directory.mkdir(parents=True)
    images = [{"type": "image", "filename": f"12345678_{i}.png"} for i in range(2)]
    for image in images:
        (directory / image["filename"]).write_bytes(image["filename"].encode())
    conversation = str(uuid4())
    ids = [str(uuid4()), str(uuid4())]
    expires = "2027-01-05T16:42:07+09:00"
    calls = []

    def handle(request):
        assert request.headers["cookie"] == "session=test"
        path = request.url.path.removeprefix("/api/v1/")
        calls.append(path)
        if path == "drive/files":
            assert b'name="agentId"\r\n\r\nb2c_core_agent' in request.content
            assert request.content.count(b'name="files"') == 2
            results = []
            for i, file_id in enumerate(ids):
                assert f'filename="{i}.png"'.encode() in request.content
                assert images[i]["filename"].encode() in request.content
                results.append({"fileId": file_id, "filename": f"{i}.png", "mimeType": "image/png",
                                "status": "success"})
            if failure == "partial":
                results.pop()
            return httpx.Response(200, json={"data": {"results": results, "expiresAt": expires}})
        if path == "conversations":
            return httpx.Response(201, json={"id": conversation})
        body = json.loads(request.content)
        if path == "drive/api/uploads/complete":
            assert body == {"conversationId": conversation, "fileIds": ids, "query": "describe"}
            return httpx.Response(403 if failure == "complete" else 200)
        assert path == "events"
        assert body["context"]["member"]["is_guest"] is False
        assert body["metadata"]["conversation_id"] == conversation
        text, attachment = body["message"]["content"]
        assert text == {"type": "text", "text": "describe"}
        files = [{"drive_file_id": fid, "name": f"{i}.png", "mime_type": "image/png",
                  "expires_at": expires} for i, fid in enumerate(ids)]
        assert attachment == {"type": "json", "template_id": "user_attachment",
                              "json": {"action": "attachment.v1", "payload": {"files": files}}}
        delta = {"delta": {"role": "assistant", "content": [{"type": "text", "text": "ok"}]}}
        return httpx.Response(200, text=f"event: block.delta\ndata: {json.dumps(delta)}\n\n")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        progress = AsyncMock()
        stream = ai4all.stream(client, "SKT", None, "", "describe", [], [], images, 10, on_event=progress)
        if failure:
            with pytest.raises(RuntimeError if failure == "partial" else httpx.HTTPStatusError):
                await anext(stream)
            assert "events" not in calls
            progress.assert_awaited_once_with({"phase": "judging", "activity": "understanding"})
        else:
            assert await anext(stream) == "ok"
            assert [call.args[0] for call in progress.await_args_list] == [
                {"phase": "judging", "activity": "understanding"},
                {"phase": "judging", "activity": "outlining"},
            ]
            assert [chunk async for chunk in stream] == []
            assert calls == ["drive/files", "conversations", "drive/api/uploads/complete", "events"]
