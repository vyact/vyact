import os

COMMUNITY_API_BASE_URL = os.getenv(
    "VYACT_COMMUNITY_API_BASE_URL", "https://api.vyact.vyvow.com"
).rstrip("/")
