"""
services/llm/errors.py — provider HTTP 에러 메시지 변환
"""
import httpx

from .messages import llm_message
from services.tool_messages import get_tool_language


HTTP_ERROR_BODY_LOG_LIMIT = 4_000
MODEL_IMAGE_UNSUPPORTED_ERROR = "this model does not support image input"
INSUFFICIENT_MEMORY_ERROR_MARKERS = (
    "out of memory",
    "insufficient memory",
    "not enough memory",
    "does not fit under the dynamic memory ceiling",
    "memory ceiling",
    "cuda out of memory",
    "metal out of memory",
    "failed to allocate memory",
    "memory allocation failed",
)


def is_insufficient_memory_message(value: object) -> bool:
    """Identify common local-runtime out-of-memory messages."""
    normalized = " ".join(str(value).strip().lower().split())
    return any(marker in normalized for marker in INSUFFICIENT_MEMORY_ERROR_MARKERS)


def http_error_response_body(error: httpx.HTTPStatusError) -> str:
    """Return a bounded provider error body suitable for application logs."""
    response = error.response
    try:
        body = response.text.strip()
    except Exception:
        body = "<응답 본문을 읽을 수 없음>"
    if not body:
        return "<빈 응답 본문>"
    if len(body) > HTTP_ERROR_BODY_LOG_LIMIT:
        return f"{body[:HTTP_ERROR_BODY_LOG_LIMIT]}… (truncated)"
    return body


def is_model_image_unsupported_error(error: httpx.HTTPStatusError) -> bool:
    """Identify text-only model errors from supported provider runtimes."""
    if error.response.status_code not in (400, 422):
        return False
    try:
        payload = error.response.json()
        error_data = payload.get("error", payload) if isinstance(payload, dict) else payload
        message = str(error_data.get("message", "")) if isinstance(error_data, dict) else str(error_data)
    except Exception:
        try:
            message = error.response.text
        except Exception:
            return False
    normalized = " ".join(message.strip().lower().split())
    if normalized == MODEL_IMAGE_UNSUPPORTED_ERROR:
        return True
    mentions_image = "image" in normalized or "vision" in normalized
    unsupported = (
        "does not support" in normalized
        or "doesn't support" in normalized
        or "not supported" in normalized
        or "unsupported" in normalized
        or "no image support" in normalized
        or "no vision support" in normalized
    )
    return mentions_image and unsupported


def is_insufficient_memory_error(error: httpx.HTTPStatusError) -> bool:
    """Identify model-load and inference failures caused by insufficient memory."""
    try:
        payload = error.response.json()
        error_data = payload.get("error", payload) if isinstance(payload, dict) else payload
        message = str(error_data.get("message", error_data)) if isinstance(error_data, dict) else str(error_data)
    except Exception:
        try:
            message = error.response.text
        except Exception:
            return False
    return is_insufficient_memory_message(message)


def http_err_msg(e: httpx.HTTPStatusError, provider: str, language: str = "en") -> str:
    code = e.response.status_code
    message = ""
    error_code = ""
    try:
        data = e.response.json()
        error = data.get("error", {}) if isinstance(data, dict) else {}
        if isinstance(error, dict):
            message = str(error.get("message", ""))
            error_code = str(error.get("code", error.get("type", "")))
        else:
            message = str(error)
    except Exception:
        pass
    host = e.request.url.host or ""
    if host == "all.adot.ai" and not message and e.response.headers.get("content-type", "").startswith("text/plain"):
        message = e.response.text.strip()[:300]
    is_alibaba = host.endswith(".aliyuncs.com") and ("dashscope" in host or ".maas." in host)
    if host == "api.groq.com" or is_alibaba:
        provider_name = "Alibaba Cloud" if is_alibaba else "Groq"
        if code == 429 or (code == 403 and error_code == "AllocationQuota.FreeTierOnly"):
            details = [llm_message("rate_limit", language, provider=provider_name)]
            metadata = [f"HTTP {code}"]
            if error_code:
                metadata.append(error_code)
            details.append(" · ".join(metadata))
            raw_message = message or e.response.text.strip()
            if raw_message:
                details.append(raw_message)
            for header in ("retry-after", "x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
                value = e.response.headers.get(header)
                if value:
                    details.append(f"{header}: {value}")
            return "\n\n".join(details)
        return message or e.response.text.strip() or llm_message("api_error", language, provider=provider_name, status=code, detail="")
    key = {429: "rate_limit", 401: "invalid_key", 503: "unavailable"}.get(code, "api_error")
    return llm_message(key, language, provider=provider, status=code, detail=message)


def _provider_error(e: httpx.HTTPStatusError, log_entry: dict, provider: str, language: str) -> str:
    msg = http_err_msg(e, provider, language)
    log_entry["error"] = msg
    return f"❌ {msg}"


def openai_err(e: httpx.HTTPStatusError, log_entry: dict, language: str = "en") -> str:
    return _provider_error(e, log_entry, "OpenAI", language)


def gemini_err(e: httpx.HTTPStatusError, log_entry: dict, language: str = "en") -> str:
    return _provider_error(e, log_entry, "Gemini", language)


def claude_err(e: httpx.HTTPStatusError, log_entry: dict, language: str = "en") -> str:
    return _provider_error(e, log_entry, "Claude", language)


class ContextBudgetExceeded(ValueError):
    """Required request content cannot fit the selected local context."""


async def context_budget_error() -> ContextBudgetExceeded:
    return ContextBudgetExceeded(llm_message("context_length_exceeded", await get_tool_language()))
