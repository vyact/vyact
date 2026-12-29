import json
import os
from pathlib import Path

_CONFIG_PATH = Path(__file__).resolve().parents[1] / "config" / "community.json"
_COMMUNITY = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))
COMMUNITY_API_BASE_URL = os.getenv(
    "VYACT_COMMUNITY_API_BASE_URL", _COMMUNITY["apiOrigin"]
).rstrip("/")
