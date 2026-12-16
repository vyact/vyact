"""Normalize web references for the shared chat reference list."""
from urllib.parse import urlsplit


def append_web_source(sources, url, title, publisher, published_at=None):
    if not isinstance(url, str) or not url.startswith(("https://", "http://")):
        return
    try:
        host = urlsplit(url).hostname
    except ValueError:
        return
    if not host or any(row.get("url") == url for row in sources):
        return
    row = {"url": url, "title": title or url, "source": publisher or host}
    if published_at:
        row["indexed_at"] = published_at
    sources.append(row)
