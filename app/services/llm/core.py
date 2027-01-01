from services.prompt_processing import chat_composition_only, current_composition
"""
services/llm/core.py — 최상위 진입점

chat_stream_with_tools : MCP tool 처리 + 최종 답변 토큰 스트리밍
query_llm              : 논스트리밍 단발 응답
"""
import asyncio
import base64
import uuid
from datetime import datetime, timezone

import httpx

from routers.deps import load_config_async
from .tool_trace import tool_trace, record_tool_event

from prompts import build_user_prompt
from .config import (
    IMAGES_DIR, get_provider_config, log_llm_call, log_llm_interaction, logger,
)
from .helpers import (
    mime_type, history_for_gemini, history_for_claude,
)
from .errors import (
    http_err_msg, ContextBudgetExceeded,
    is_insufficient_memory_error,
    is_model_image_unsupported_error,
    openai_err,
    gemini_err,
    claude_err,
)
from . import ai4all
from .providers import openai_stream, gemini_stream, claude_stream
from .prepare import prepare_request
from .request_budget import fit_local_request, request_output_limit
from services.runtime_settings import get_runtime_settings, DEFAULT_RUNTIME_SETTINGS
from services.tool_messages import get_tool_language
from .messages import llm_message
from services.local_model_errors import LocalModelNotDownloadedError
from services.user_memory_tools import reset_memory_stages
from services.decision_models import decide_chat, resolve_decision_settings

_STREAMERS = {ai4all.PROVIDER: ai4all.stream, "openai": openai_stream, "gemini": gemini_stream, "claude": claude_stream}
_PROVIDER_LABEL = {"openai": "OpenAI", "gemini": "Gemini", "claude": "Claude"}


async def _route_chat_decision(question, docs, attachments, reason, *, allow_direct=True, warnings=None):
    if reason not in ('chat:general', 'chat:general_stream'):
        return None
    try:
        settings = resolve_decision_settings(await load_config_async())
    except ValueError:
        return None
    composition = current_composition.get()
    token = current_composition.set(None)
    try:
        answer = await decide_chat(question, settings,
                                 allow_direct=allow_direct and composition is None and not (docs or attachments),
                                 **({"warnings": warnings} if warnings is not None else {}))
    finally:
        current_composition.reset(token)
    return (answer, settings.get("model_path", "").split("/")[-1]) if answer is not None else None


@chat_composition_only
async def chat_stream_with_tools(
        question: str,
        context_docs: list[dict],
        system_prompt: str = "",
        attachments: list | None = None,
        conversation_history: list | None = None,
        timeout: float = 900.0,
        format_instruction_override: str | None = None,
        inject_user_profile: bool = True,
        conversation_summary: str = "",
        use_tools: bool = True,
        reasoning: bool = True,
        post_tool_docs=None,
        call_reason: str = "unspecified",
        include_skills: bool = True,
        isolated_system_prompt: bool = False,
        include_response_language: bool = True,
):
    """MCP tool 처리 + 최종 답변 토큰 스트리밍 (모든 provider 지원).

    dict 이벤트를 yield 한다:
      {"type": "tool",  "phase": "start"/"end", "name": ..., "args": ...}
      {"type": "token", "text": <조각>}
      {"type": "rag_fallback", "docs": [...]}  (local provider에서 post_tool_docs 지정 시)

    provider별로 tool 루프(function-calling) 후 최종 답변을 SSE로 스트리밍한다.
    use_tools=False 이면 tool 판정을 건너뛴다(선택 문서 기반 질의 등).

    post_tool_docs: async (tool_got_sources: bool, completed_tool_names: set[str]) -> list[dict]
        (local provider 전용, 선택)
        tool 판정 라운드가 끝나면 항상 한 번 호출된다. 인자로 "tool이 sources를
        가져왔는지"를 넘겨주므로, 호출부에서 다음처럼 알아서 판단하면 된다:
          - tool_got_sources=True  → 메모처럼 tool과 무관하게 항상 필요한 것만 조회
          - tool_got_sources=False → 메모 + ES(RAG) 뉴스를 병행 조회해서 보충
        (tool을 안 썼거나, 썼는데도 결과가 없을 때 모두 False로 들어온다.)
    """
    reset_memory_stages()
    attachments = attachments or []
    conversation_history = conversation_history or []
    decision_warnings = []
    direct_answer = await _route_chat_decision(
        question, context_docs, attachments, call_reason,
        allow_direct=not (post_tool_docs or isolated_system_prompt or format_instruction_override),
        warnings=decision_warnings,
    )
    for warning in decision_warnings:
        yield warning
    if direct_answer is not None:
        yield {'type': 'model', 'model': direct_answer[1]}
        yield {'type': 'token', 'text': direct_answer[0]}
        return
    provider_config = await get_provider_config()
    provider_type = provider_config["type"]
    provider_label = provider_config.get("connection_name", provider_type)

    if provider_type in _STREAMERS:
        model = provider_config["model"]
        if provider_type == ai4all.PROVIDER:
            conversation_history = ai4all.chat_history(model, call_reason, conversation_history)
            conversation_summary = ""
        collected: list[str] = []
        tools_used: list[str] = []
        trace = {"executions": [], "model_requests": []} if (await load_config_async()).get("llm_logging", False) else None
        trace_token = tool_trace.set(trace)
        log_entry = {
            "request_id": str(uuid.uuid4()),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "provider": provider_label, "model": model,
            "docs_count": len(context_docs),
            "streaming": True, "response": None, "error": None,
        }
        try:
            (api_key, sys_msg, usr_msg, history_messages, valid_slice) = await prepare_request(
                question, context_docs, system_prompt, attachments,
                conversation_history, format_instruction_override, inject_user_profile,
                provider_type, model, conversation_summary, include_skills, isolated_system_prompt,
                include_response_language,
                reasoning,
                use_tools=use_tools,
            )
            log_entry["system_message"] = sys_msg
            log_entry["user_prompt"] = usr_msg
            log_entry["history"] = [] if provider_type == ai4all.PROVIDER else history_messages
            output_token_limit = request_output_limit.get()

            async def budget_post_tool_prompt(extra_docs, required_messages, tool_definitions):
                updated_prompt, _, _ = await fit_local_request(
                    question, [*context_docs, *extra_docs], attachments, model,
                    required_messages[0]["content"], [], provider_config,
                    output_token_limit, 0, tools=tool_definitions,
                    required_messages=required_messages[1:],
                )
                return updated_prompt

            streamer = _STREAMERS.get(provider_type)
            if streamer is None:
                yield {"type": "token", "text": f"지원하지 않는 Provider: {provider_type}"}
                return

            # tool 진행 이벤트를 큐로 받아 실시간으로 흘린다.
            _queue: "asyncio.Queue[dict]" = asyncio.Queue()

            async def _on_tool_event(ev: dict):
                record_tool_event(ev)
                if ev.get("phase") == "reset":
                    await _queue.put({"type": "reset"})
                    return
                if ev.get("phase") == "rag_fallback":
                    await _queue.put({"type": "rag_fallback", "docs": ev.get("docs") or []})
                    return
                if ev.get("phase") == "start" and ev.get("name"):
                    tools_used.append(ev["name"])
                await _queue.put({"type": "tool", **ev})

            usage: dict = {}  # streamer가 채워주는 토큰 사용량 (prompt_tokens/completion_tokens)

            # 실제 호출별 로그(tool 판정 라운드/최종 스트리밍)는 각 provider의
            # openai_stream/gemini_stream/claude_stream 내부에서 남긴다 (call_reason 전달).
            async with httpx.AsyncClient(timeout=timeout) as client:
                provider_sources = []
                gen = streamer(client, model, api_key, sys_msg, usr_msg,
                               history_messages, valid_slice, attachments,
                               timeout, use_tools=use_tools, on_event=_on_tool_event, usage=usage,
                               call_reason=call_reason, reasoning=reasoning,
                               **({"sources_out": provider_sources, "history_out": log_entry["history"]} if provider_type == ai4all.PROVIDER else {}),
                               **({
                                   "post_tool_docs": post_tool_docs,
                                   "post_tool_prompt": budget_post_tool_prompt,
                                   "output_token_limit": output_token_limit,
                               } if provider_config.get("selection_type") == "vyact" else {}))

                # streamer는 async generator. tool 루프는 첫 토큰 전에 끝나고,
                # 그 사이 on_event가 큐에 tool 이벤트를 넣는다.
                # 큐와 토큰을 함께 흘리기 위해, 토큰 소비 태스크를 돌리며 큐를 먼저 비운다.
                async def _pump_tokens():
                    try:
                        async for piece in gen:
                            await _queue.put({"type": "token", "text": piece})
                    except Exception as error:
                        await _queue.put({"__error__": error})
                    finally:
                        await _queue.put({"__done__": True})

                pump = asyncio.create_task(_pump_tokens())
                try:
                    while True:
                        ev = await _queue.get()
                        if ev.get("__error__") is not None:
                            raise ev["__error__"]
                        if ev.get("__done__"):
                            break
                        if ev.get("type") == "token":
                            collected.append(ev["text"])
                        yield ev
                finally:
                    pump.cancel()
                    try:
                        await pump
                    except asyncio.CancelledError:
                        pass

            if provider_sources:
                yield {"type": "sources", "sources": provider_sources}
            if usage.get("prompt_tokens") is not None or usage.get("completion_tokens") is not None or "provider_remaining_tokens" in usage or "provider_remaining_requests" in usage:
                timings_complete = (
                    usage.get("_llm_call_count", 0) > 0
                    and usage.get("_timed_llm_call_count") == usage.get("_llm_call_count")
                )
                prompt_duration = usage.get("prompt_eval_duration") if timings_complete else None
                eval_duration = usage.get("eval_duration") if timings_complete else None
                stats = {
                    "prompt_eval_count": usage.get("prompt_tokens"),
                    "provider_rate_limit_is_groq": usage.get("provider_rate_limit_is_groq", False),
                    "provider_remaining_tokens": usage.get("provider_remaining_tokens"), "provider_remaining_requests": usage.get("provider_remaining_requests"),
                    "cached_tokens": usage.get("cached_tokens"),
                    "prompt_eval_duration": prompt_duration,
                    "prompt_tokens_per_second": (
                        usage.get("prompt_tokens_per_second") if timings_complete else None
                    ),
                    "eval_count": usage.get("completion_tokens"),
                    "eval_duration": eval_duration,
                    "completion_tokens_per_second": (
                        usage.get("completion_tokens_per_second") if timings_complete else None
                    ),
                    "llm_total_duration": usage.get("llm_total_duration"),
                    "total_duration": (
                        prompt_duration + eval_duration
                        if prompt_duration is not None and eval_duration is not None
                        else None
                    ),
                }
                log_entry["stats"] = stats
                yield {"type": "stats", **stats}
            if usage.get("finish_reason"):
                yield {"type": "finish", "reason": usage["finish_reason"]}
        except ContextBudgetExceeded as e:
            log_entry["error"] = "context_length_exceeded"
            yield {"type": "error", "code": "context_length_exceeded", "message": str(e)}
        except LocalModelNotDownloadedError as e:
            logger.warning("[chat_stream_with_tools] 선택한 로컬 모델 없음: %s", e)
            log_entry["error"] = "local_model_not_downloaded"
            yield {"type": "error", "code": "local_model_not_downloaded", "model": model}
        except httpx.HTTPStatusError as e:
            if "provider_remaining_tokens" in usage or "provider_remaining_requests" in usage:
                yield {"type": "stats", "provider_rate_limit_is_groq": usage.get("provider_rate_limit_is_groq", False),
                    "provider_remaining_tokens": usage.get("provider_remaining_tokens"), "provider_remaining_requests": usage.get("provider_remaining_requests"),
                }
            if is_insufficient_memory_error(e):
                log_entry["error"] = "model_insufficient_memory"
                yield {"type": "error", "code": "model_insufficient_memory", "model": model}
            elif attachments and is_model_image_unsupported_error(e):
                log_entry["error"] = "model_image_unsupported"
                yield {"type": "error", "code": "model_image_unsupported", "model": model}
            else:
                msg = http_err_msg(e, model if provider_type == ai4all.PROVIDER else _PROVIDER_LABEL.get(provider_type, provider_type), await get_tool_language())
                log_entry["error"] = msg
                yield {"type": "token", "text": f"\n\n❌ {msg}"}
        except Exception as e:
            logger.error("[chat_stream_with_tools] %s 스트리밍 실패: %s", provider_type, e)
            log_entry["error"] = f"{type(e).__name__}: {e}"
            msg = llm_message("stream_failed", await get_tool_language(), detail=type(e).__name__)
            yield {"type": "token", "text": f"\n\n❌ {msg}"}
        finally:
            log_entry["response"] = "".join(collected)
            log_entry["tools_used"] = tools_used or None
            if trace is not None:
                log_entry["tool_trace"] = trace
            tool_trace.reset(trace_token)
            try:
                await log_llm_interaction(log_entry)
            except Exception as _le:
                logger.warning("[chat_stream_with_tools] 로그 저장 실패: %s", _le)
        return


async def collect_llm_stream(
        question: str,
        context_docs: list[dict],
        system_prompt: str = "",
        attachments: list | None = None,
        conversation_history: list | None = None,
        timeout: float = 900.0,
        format_instruction_override: str | None = None,
        inject_user_profile: bool = True,
        conversation_summary: str = "",
        use_tools: bool = True,
        reasoning: bool = True,
        call_reason: str = "unspecified",
        include_skills: bool = True,
        isolated_system_prompt: bool = False,
        include_response_language: bool = True,
) -> tuple[str, dict | None]:
    """chat_stream_with_tools를 내부적으로 소비하여 (answer, stats)를 반환.

    query_llm과 동일한 결과를 돌려주되, 내부적으로 스트리밍이므로
    asyncio 취소(CancelledError/GeneratorExit)에 즉시 반응한다.
    장시간 블로킹 없이 토큰 단위로 await 포인트가 생겨
    클라이언트 disconnect 시 빠르게 중단된다.
    """
    parts: list[str] = []
    stats: dict | None = None
    async for ev in chat_stream_with_tools(
            question, context_docs, system_prompt=system_prompt,
            attachments=attachments, conversation_history=conversation_history,
            timeout=timeout, format_instruction_override=format_instruction_override,
            inject_user_profile=inject_user_profile, conversation_summary=conversation_summary, use_tools=use_tools,
            reasoning=reasoning, call_reason=call_reason, include_skills=include_skills,
            isolated_system_prompt=isolated_system_prompt,
            include_response_language=include_response_language,
    ):
        if ev.get("type") == "token":
            parts.append(ev.get("text", ""))
        elif ev.get("type") == "stats":
            stats = {k: v for k, v in ev.items() if k != "type"}
    return "".join(parts).strip(), stats


@chat_composition_only
async def query_llm(
        question: str,
        context_docs: list[dict],
        system_prompt: str = "",
        attachments: list | None = None,
        conversation_history: list | None = None,
        timeout: float = 900.0,
        format_instruction_override: str | None = None,
        inject_user_profile: bool = True,
        conversation_summary: str = "",
        use_tools: bool = True,
        top_k: int | None = None,
        top_p: float | None = None,
        num_predict: int | None = None,
        reasoning: bool = True,
        call_reason: str = "unspecified",
        stats_out: dict | None = None,
        include_skills: bool = True,
        structured_output_schema: dict | None = None,
        include_response_language: bool = True,
        sources_out: list | None = None,
        isolated_system_prompt: bool = False,
        raise_on_error: bool = False,
) -> str:
    """논스트리밍 단발 응답 (모든 provider).

    stats_out: 호출부가 빈 dict를 넘기면 provider 응답의 토큰수/처리시간 통계를 채워 넣는다.

    use_tools=False 이면 MCP tool 판정/루프를 건너뛴다. 번역처럼 tool이
    전혀 필요 없는 단발 호출에서 불필요한 tool 판정 왕복을 없애 속도를 높인다.

    reasoning=False 이면 지원하는 로컬 모델의 thinking(추론) 단계를 끈다.
    번역은 항상 reasoning=False 로 호출한다.

    structured_output_schema를 지정하면 지원하는 로컬 런타임에 JSON Schema를 전달한다.

    include_response_language=False이면 사용자 UI 언어 응답 규칙만 제외한다.
    기본값은 True이므로 기존 호출의 응답 언어 동작은 유지된다.
    """
    reset_memory_stages()
    attachments = attachments or []
    conversation_history = conversation_history or []
    request_id = str(uuid.uuid4())
    log_entry = {
        "request_id": request_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "provider": None, "model": None,
        "system_message": None, "user_prompt": None,
        "docs_count": len(context_docs),
        "origin_response": None, "response": None, "error": None,
    }

    direct_answer = await _route_chat_decision(
        question, context_docs, attachments, call_reason,
        allow_direct=not (format_instruction_override or structured_output_schema),
    )
    if direct_answer is not None:
        return direct_answer[0]
    provider_config = await get_provider_config()
    runtime = get_runtime_settings()
    num_predict = runtime["llm_num_predict"] if num_predict is None else num_predict
    provider_type = provider_config["type"]
    model = provider_config["model"]
    if provider_type == ai4all.PROVIDER:
        conversation_history = ai4all.chat_history(model, call_reason, conversation_history)
        conversation_summary = ""
    log_entry["provider"] = provider_config.get("connection_name", provider_type)
    log_entry["model"] = model

    (api_key, system_message, user_prompt, history_messages, valid_slice) = await prepare_request(
        question, context_docs, system_prompt, attachments,
        conversation_history, format_instruction_override, inject_user_profile,
        provider_type, model, conversation_summary, include_skills,
        isolated_system_prompt=isolated_system_prompt,
        include_response_language=include_response_language,
        reasoning=reasoning,
        use_tools=use_tools,
    )
    log_entry["system_message"] = system_message
    log_entry["user_prompt"] = user_prompt
    log_entry["history"] = [] if provider_type == ai4all.PROVIDER else history_messages

    async with httpx.AsyncClient(timeout=timeout) as client:
        try:
            if provider_type == ai4all.PROVIDER:
                pieces = [piece async for piece in ai4all.stream(
                    client, model, api_key, system_message, user_prompt, history_messages,
                    valid_slice, attachments, timeout, sources_out=sources_out, call_reason=call_reason,
                    history_out=log_entry["history"],
                )]
                log_entry["response"] = "".join(pieces)
                return log_entry["response"]
            if provider_type == "openai":
                try:
                    usage: dict = {}
                    pieces = []
                    async def collect_tool_event(event):
                        if sources_out is not None and event.get("phase") == "end":
                            sources_out.extend(event.get("sources") or [])
                    async for piece in openai_stream(
                            client, model, api_key, system_message, user_prompt,
                            history_messages, valid_slice, attachments, timeout,
                            use_tools=use_tools, usage=usage, call_reason=call_reason,
                            on_event=collect_tool_event if sources_out is not None else None,
                            reasoning=reasoning, structured_output_schema=structured_output_schema,
                            output_token_limit=request_output_limit.get()):
                        pieces.append(piece)
                    if stats_out is not None:
                        stats_out.update({
                            "prompt_eval_count": usage.get("prompt_tokens"),
                            "provider_rate_limit_is_groq": usage.get("provider_rate_limit_is_groq", False),
                            "provider_remaining_tokens": usage.get("provider_remaining_tokens"), "provider_remaining_requests": usage.get("provider_remaining_requests"),
                            "cached_tokens": usage.get("cached_tokens"),
                            "prompt_tokens_per_second": usage.get("prompt_tokens_per_second"),
                            "completion_tokens_per_second": usage.get("completion_tokens_per_second"),
                            "llm_total_duration": usage.get("llm_total_duration"),
                            "prompt_eval_duration": usage.get("prompt_eval_duration"),
                            "eval_count": usage.get("completion_tokens"),
                            "eval_duration": usage.get("eval_duration"),
                        })
                    text = "".join(pieces).strip()
                    log_entry["response"] = text
                    return text
                except httpx.HTTPStatusError as e:
                    if raise_on_error:
                        raise
                    return openai_err(e, log_entry, await get_tool_language())

            elif provider_type == "gemini":
                temperature = runtime["llm_temperature"]
                parts: list = [{"text": user_prompt}]
                for att in attachments:
                    if att.get("type") == "image":
                        path = IMAGES_DIR / att["filename"]
                        if path.exists():
                            parts.append({"inline_data": {"mime_type": mime_type(att["filename"]),
                                                          "data": base64.b64encode(path.read_bytes()).decode()}})
                try:
                    log_llm_call(call_reason, "gemini", model, streaming=False, reasoning=reasoning)
                    resp = await client.post(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
                        json={**({"systemInstruction": {"parts": [{"text": system_message}]}} if system_message else {}),
                              "contents": [*history_for_gemini(history_messages, valid_slice),
                                           {"role": "user", "parts": parts}],
                              "generationConfig": {"temperature": temperature}})
                    resp.raise_for_status()
                    result = resp.json()
                    log_entry["response"] = result
                    return result["candidates"][0]["content"]["parts"][0]["text"]
                except httpx.HTTPStatusError as e:
                    if raise_on_error:
                        raise
                    return gemini_err(e, log_entry, await get_tool_language())

            elif provider_type == "claude":
                temperature = runtime["llm_temperature"]
                max_tokens = provider_config.get("max_output_tokens") or runtime["llm_max_tokens"] or DEFAULT_RUNTIME_SETTINGS["llm_max_tokens"]
                blocks: list = [{"type": "text", "text": user_prompt}]
                for att in attachments:
                    if att.get("type") == "image":
                        path = IMAGES_DIR / att["filename"]
                        if path.exists():
                            blocks.append({"type": "image",
                                           "source": {"type": "base64",
                                                      "media_type": mime_type(att["filename"]),
                                                      "data": base64.b64encode(path.read_bytes()).decode()}})
                try:
                    log_llm_call(call_reason, "claude", model, streaming=False, reasoning=reasoning)
                    resp = await client.post(
                        "https://api.anthropic.com/v1/messages",
                        headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
                        json={"model": model, "max_tokens": max_tokens, "temperature": temperature,
                              **({"system": system_message} if system_message else {}),
                              "messages": [*history_for_claude(history_messages, valid_slice),
                                           {"role": "user", "content": blocks}]})
                    resp.raise_for_status()
                    result = resp.json()
                    log_entry["response"] = result
                    text = result["content"][0]["text"]
                    if text.startswith("```") and text.endswith("```"):
                        text = "\n".join(text.split("\n")[1:-1])
                    return text
                except httpx.HTTPStatusError as e:
                    if raise_on_error:
                        raise
                    return claude_err(e, log_entry, await get_tool_language())

            else:
                if raise_on_error:
                    raise ValueError(f"Unsupported provider: {provider_type}")
                return llm_message("unsupported_provider", await get_tool_language(), provider=provider_type)

        except Exception as e:
            import traceback
            err_detail = traceback.format_exc()
            log_entry["error"] = f"{type(e).__name__}: {str(e)}\n{err_detail}"
            logger.error("[ERROR] 예상치 못한 에러: %s: %s", type(e).__name__, e)
            logger.error(err_detail)
            await log_llm_interaction(log_entry)
            if raise_on_error:
                raise
            return "❌ " + llm_message("request_failed", await get_tool_language(), detail=f"{type(e).__name__}: {e}")
        finally:
            if not log_entry.get("error"):
                await log_llm_interaction(log_entry)
