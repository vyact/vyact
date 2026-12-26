"""Vyact local runtime chat prefix warm-up utilities."""
from services.runtime_ports import get_runtime_url

import asyncio
import time

import httpx

from prompts import build_system_message
from services.mcp_client import mcp_manager
from services.runtime_settings import get_runtime_settings
from services.user_profile import get_profile_text


from .config import logger
from .errors import is_insufficient_memory_error
from .tools import build_tool_directive


CHAT_WARMUP_USER_MESSAGE = "Hi! Reply briefly in one sentence."
CHAT_WARMUP_MAX_TOKENS = 32


def _warmup_user_message() -> dict[str, str]:
    return {
        "role": "user",
        "content": CHAT_WARMUP_USER_MESSAGE,
    }


async def _post_chat_warmup(client: httpx.AsyncClient, payload: dict, runtime: str) -> None:
    # oMLX recalculates its memory ceiling after the previous model releases Metal buffers.
    url = f"{get_runtime_url()}/chat/completions"
    delays = (2, 4) if runtime == "mlx" else ()
    for attempt in range(len(delays) + 1):
        response = await client.post(url, json=payload)
        try:
            response.raise_for_status()
            return
        except httpx.HTTPStatusError as error:
            if (attempt == len(delays) or response.status_code != 507
                    or not is_insufficient_memory_error(error)):
                raise
            delay = delays[attempt]
            logger.warning("[llm_warmup] oMLX memory limit, retry %d/%d in %ds model=%s",
                           attempt + 1, len(delays), delay, payload["model"])
            await asyncio.sleep(delay)


async def warm_vyact_chat_prefix(
        model: str, language: str, system_prompt: str, runtime: str = "gguf",
        raise_on_error: bool = False,
) -> bool:
    """Prime the OpenAI-compatible local runtime with Vyact's stable system prefix."""
    started_at = time.perf_counter()
    logger.info(
        "[llm_warmup] prefix_cache started (model=%s, runtime=%s, language=%s)",
        model, runtime, language or "default",
    )
    try:
        user_profile = await get_profile_text()
        system_message = build_system_message(
            system_prompt=system_prompt, format_instruction_override=None, user_profile=user_profile,
            user_language=language,
        )
        tools = await mcp_manager.get_tools()
        if tools:
            tool_names = [tool["function"]["name"] for tool in tools]
            system_message += await build_tool_directive(tool_names)
        payload = {
            "model": model,
            "stream": True,
            "max_tokens": CHAT_WARMUP_MAX_TOKENS,
            "temperature": get_runtime_settings()["llm_temperature"],
            "specprefill": False,
            "messages": [
                {"role": "system", "content": system_message},
                _warmup_user_message(),
            ],
        }
        if runtime == "gguf":
            payload["cache_prompt"] = True
        if tools:
            payload["tools"] = tools
        async with httpx.AsyncClient(timeout=120.0) as client:
            await _post_chat_warmup(client, payload, runtime)
        logger.info(
            "[llm_warmup] prefix_cache succeeded (model=%s, runtime=%s, language=%s, duration_ms=%d)",
            model, runtime, language or "default", round((time.perf_counter() - started_at) * 1000),
        )
        return True
    except Exception as error:
        logger.warning(
            "[llm_warmup] prefix_cache failed (model=%s, runtime=%s, language=%s, duration_ms=%d): %s",
            model, runtime, language or "default", round((time.perf_counter() - started_at) * 1000), error,
        )
        if raise_on_error:
            raise
        return False


async def warm_vyact_voice_prefix(model: str, language: str, system_prompt: str) -> bool:
    """Prime the local runtime with the same system prefix used by voice chat."""
    try:
        system_message = build_system_message(
            system_prompt=system_prompt,
            format_instruction_override="",
            user_language=language,
        )
        payload = {
            "model": model,
            "stream": False,
            "max_tokens": 1,
            "cache_prompt": True,
            "specprefill": False,
            "temperature": get_runtime_settings()["llm_temperature"],
            "messages": [
                {"role": "system", "content": system_message},
                {"role": "user", "content": "."},
            ],
        }
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(f"{get_runtime_url()}/chat/completions", json=payload)
            response.raise_for_status()
        logger.info("[llm_warmup] Vyact voice prefix warmed (model=%s, language=%s)", model, language or "default")
        return True
    except Exception as error:
        logger.debug("[llm_warmup] Vyact voice warm-up skipped: %s", error)
        return False
