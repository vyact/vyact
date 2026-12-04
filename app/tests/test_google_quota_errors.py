import asyncio
import json
from unittest.mock import MagicMock, call

import pytest
from fastapi import HTTPException
from googleapiclient.errors import HttpError
from httplib2 import Response
from starlette.requests import Request

from error_responses import google_http_error_handler
from routers.google_workspace_browser import _execute_gmail_thread_batch, _gmail_thread_batch_progress
from services.google_workspace.errors import is_google_rate_limited


def google_error(status: int, reason: str) -> HttpError:
    body = json.dumps({"error": {"errors": [{"reason": reason}]}}).encode()
    return HttpError(Response({"status": str(status)}), body)


@pytest.mark.parametrize("status,reason,expected", [
    (403, "rateLimitExceeded", True),
    (403, "userRateLimitExceeded", True),
    (429, "unknown", True),
    (403, "forbidden", False),
    (403, "dailyLimitExceeded", False),
    (401, "rateLimitExceeded", False),
])
def test_google_rate_limit_requires_matching_reason(status, reason, expected):
    assert is_google_rate_limited(google_error(status, reason)) is expected


def test_google_error_handler_returns_public_rate_limit_code():
    request = Request({"type": "http", "method": "GET", "path": "/api/google-workspace/mail/messages", "headers": []})
    response = asyncio.run(google_http_error_handler(request, google_error(403, "rateLimitExceeded")))
    assert response.status_code == 429
    assert json.loads(response.body)["code"] == "google_rate_limited"
    assert "rateLimitExceeded" not in response.body.decode()


def test_google_permission_error_stays_permission_error():
    request = Request({"type": "http", "method": "GET", "path": "/api/google-workspace/mail/messages", "headers": []})
    response = asyncio.run(google_http_error_handler(request, google_error(403, "forbidden")))
    assert response.status_code == 403
    assert json.loads(response.body)["code"] == "permission_denied"


def test_batch_thread_quota_failure_is_not_generic_upstream_error(monkeypatch):
    service = MagicMock()
    quota_error = google_error(403, "rateLimitExceeded")
    monkeypatch.setattr("routers.google_workspace_browser.time.sleep", lambda _: None)
    service.users().threads().trash.return_value.execute.side_effect = quota_error

    def create_batch(callback):
        batch = MagicMock()
        batch.execute.side_effect = lambda: callback("thread-1", None, quota_error)
        return batch

    service.new_batch_http_request.side_effect = create_batch
    with pytest.raises(HTTPException) as caught:
        _execute_gmail_thread_batch(service, ["thread-1"], "trash")
    assert caught.value.status_code == 429
    assert caught.value.detail == "google_rate_limited"


def test_batch_thread_permission_failure_remains_upstream_error():
    service = MagicMock()
    permission_error = google_error(403, "forbidden")

    def create_batch(callback):
        batch = MagicMock()
        batch.execute.side_effect = lambda: callback("thread-1", None, permission_error)
        return batch

    service.new_batch_http_request.side_effect = create_batch
    with pytest.raises(HTTPException) as caught:
        _execute_gmail_thread_batch(service, ["thread-1"], "trash")
    assert caught.value.status_code == 502
    assert caught.value.detail == "upstream_error"


@pytest.mark.parametrize("action", ["trash", "delete"])
def test_bulk_thread_progress_batches_and_retries_only_failed_threads(monkeypatch, action):
    service = MagicMock()
    retry_delays = []
    monkeypatch.setattr("routers.google_workspace_browser.time.sleep", retry_delays.append)
    batches = []

    def create_batch(callback):
        batch = MagicMock()
        thread_ids = []
        batch.add.side_effect = lambda _, request_id: thread_ids.append(request_id)

        def execute():
            batches.append(thread_ids)
            for thread_id in thread_ids:
                error = google_error(429, "rateLimitExceeded") if thread_id == "2" else None
                callback(thread_id, None, error)

        batch.execute.side_effect = execute
        return batch

    service.new_batch_http_request.side_effect = create_batch
    ids = [str(index) for index in range(12)]
    assert list(_gmail_thread_batch_progress(service, ids, action)) == [4, 5, 10, 12]
    assert batches == [ids[:5], ids[5:10], ids[10:]]
    thread_action = getattr(service.users().threads(), action)
    assert thread_action.call_args_list == [call(userId="me", id=thread_id) for thread_id in ids[:5] + ["2"] + ids[5:]]
    assert thread_action.return_value.execute.call_count == 1
    assert retry_delays == [1]
