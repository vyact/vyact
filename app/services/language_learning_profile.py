"""언어별 자막 학습 포커스 프로필 저장소."""

from fastapi import HTTPException

from config import SETUP_DONE
from services.db import get_es


SUPPORTED_LANGUAGES = ("ko", "en", "ja", "zh", "th", "vi", "es", "fr")
LEARNING_FOCUS_AREAS = (
    "word_meaning",
    "usage_patterns",
    "listening",
    "grammar_choice",
    "reading_order",
    "speaker_intent",
)
# Older Chrome extensions still submit these IDs.
LEGACY_FOCUS_AREAS = (
    "chunks_idioms",
    "phrasal_verbs",
    "contractions_reduced_speech",
    "tenses_modals",
    "sentence_structure",
    "nuance_context",
)
PROFILE_INDEX = "language_learning_focus_profiles"


def empty_learning_profiles() -> dict:
    return {language: None for language in SUPPORTED_LANGUAGES}


async def ensure_language_learning_profile_index() -> None:
    es = get_es()
    try:
        if not await es.indices.exists(index=PROFILE_INDEX):
            await es.indices.create(index=PROFILE_INDEX, mappings={"properties": {
                "language": {"type": "keyword"},
                "learningFocusAreas": {"type": "keyword"},
            }})
    finally:
        await es.close()


async def get_learning_profiles() -> dict:
    # The Chrome extension can connect while the desktop setup wizard is still
    # installing Elasticsearch. Do not probe ES until setup has fully finished.
    if not SETUP_DONE.exists():
        return empty_learning_profiles()
    es = get_es()
    try:
        response = await es.mget(index=PROFILE_INDEX, ids=list(SUPPORTED_LANGUAGES))
        return {
            language: document.get("_source") if document.get("found") else None
            for language, document in zip(SUPPORTED_LANGUAGES, response.get("docs", []))
        }
    finally:
        await es.close()


async def set_learning_focus(language: str, focus_areas: list[str]) -> dict:
    if not SETUP_DONE.exists():
        raise HTTPException(status_code=503, detail="Initial setup is not complete")
    if language not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail="Unsupported learning language")
    normalized_focus_areas = list(dict.fromkeys(focus_areas))
    if set(normalized_focus_areas) - set(LEARNING_FOCUS_AREAS + LEGACY_FOCUS_AREAS):
        raise HTTPException(status_code=400, detail="Unsupported learning focus area")

    profile = {"language": language, "learningFocusAreas": normalized_focus_areas}
    es = get_es()
    try:
        await es.index(index=PROFILE_INDEX, id=language, document=profile, refresh=True)
        return profile
    finally:
        await es.close()
