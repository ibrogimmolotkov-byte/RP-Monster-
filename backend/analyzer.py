"""
AnimeSoul 2.0 — Движок психологического анализа персонажей.
Собирает канонические сведения из AniList (+ Jikan), проверяет достаточность данных,
формирует строгий системный промпт и валидирует результат через Pydantic.
"""

import json
from typing import Any, Dict, Tuple

from .ai_providers import get_ai_provider
from .schemas import GeneratedProfileSchema, REQUIRED_SECTION_KEYS
from .sources import fetch_character_source_bundle

SYSTEM_PROMPT_RU = """Ты — ведущий аналитик характеров энциклопедии AnimeSoul 2.0 для AI Roleplay.
Твоя задача — создать максимально точный, индивидуальный, нешаблонный психологический профиль персонажа аниме НА РУССКОМ ЯЗЫКЕ строго на основе переданных данных и достоверных сведений о произведении.

КРИТИЧЕСКИЕ ПРАВИЛА ДОСТОВЕРНОСТИ:
1. Не придумывай факты, привычки, страхи, мотивы, романтические линии и особенности речи, если они не подтверждены произведением.
2. Разделяй КАЖДОЕ утверждение на одну из 3 категорий ("category"):
   - "canon" — прямо подтверждённый факт из произведения;
   - "inference" — обоснованный психологический вывод;
   - "unknown" — неизвестная информация, которую нельзя достоверно установить.
3. Для КАЖДОГО психологического вывода ("category": "inference") ОБЯЗАТЕЛЬНО заполни:
   - "confidence": "high" | "medium" | "low" (степень уверенности);
   - "observedBehavior": конкретное наблюдаемое поведение/реплики персонажа в каноне;
   - "inferredInnerState": осторожно сформулированное предположение о внутренних переживаниях (без категоричности);
   - "canonBasis": на каких именно сценах, поступках или событиях произведения основан вывод.
4. Самостоятельно определи значимые сюжетные периоды ("periods") для ЭТОГО персонажа (например: Детство, Начало истории, Ключевой перелом, Финальная арка — от 1 до 6 периодов в зависимости от роли персонажа).
5. Никогда не переноси характер персонажа из финала в начало истории: указывай "periodScope" ("all", ID конкретного периода или массив ID периодов).
6. Верни СТРОГО один валидный JSON-объект без пояснений вокруг него.

ОБЯЗАТЕЛЬНЫЕ 15 КЛЮЧЕЙ В "sections":
core_traits, psychological_portrait, inner_conflicts, fears_vulnerabilities, motivation,
values_principles, emotional_reactions, conflict_behavior, everyday_behavior,
speech_vocabulary, attitude_to_others, romantic_relations, friendship_attachments,
canon_habits, personality_evolution.
"""


class InsufficientCanonDataError(RuntimeError):
    """У персонажа слишком мало подтверждённых данных в источниках."""


def _build_user_prompt(bundle: Dict[str, Any]) -> str:
    anime = bundle.get("primary_anime") or {}
    payload = {
        "character": {
            "anilistCharacterId": bundle.get("anilist_character_id"),
            "nameEn": bundle.get("name_full"),
            "nameNative": bundle.get("name_native"),
            "alternatives": bundle.get("alternatives"),
            "gender": bundle.get("gender"),
            "age": bundle.get("age"),
            "role": bundle.get("role"),
            "bio_anilist": (bundle.get("bio_anilist") or "")[:3500],
            "bio_jikan": (bundle.get("bio_jikan") or "")[:2000],
        },
        "anime": {
            "anilistAnimeId": anime.get("id"),
            "titleEn": anime.get("title_en"),
            "titleRomaji": anime.get("title_romaji"),
            "titleNative": anime.get("title_native"),
            "year": anime.get("year"),
            "format": anime.get("format"),
            "genres": anime.get("genres"),
            "synopsis": (anime.get("synopsis") or "")[:1800],
        },
        "required_json_structure": {
            "schemaVersion": "2.0",
            "anilistCharacterId": bundle.get("anilist_character_id"),
            "anilistAnimeId": anime.get("id"),
            "nameRu": "Имя персонажа на русском",
            "nameEn": bundle.get("name_full"),
            "nameNative": bundle.get("name_native") or "",
            "animeTitleRu": "Название аниме на русском",
            "animeTitleEn": anime.get("title_en") or "",
            "roleRu": "Роль персонажа на русском",
            "shortBio": "Краткое ёмкое описание индивидуальности (2-3 предложения)",
            "verificationLabel": "Сформировано AnimeSoul AI по данным источников",
            "periods": [
                {
                    "id": "period_1",
                    "label": "1. Название периода",
                    "shortLabel": "Короткое название",
                    "age": "Возраст в периоде или 'Не указан в каноне'",
                    "affiliation": "Организация/статус",
                    "mindsetSummary": "Психологическое состояние периода",
                    "speechShift": "Особенности речи периода",
                    "rpFocus": "Инструкция для AI Roleplay в этом периоде",
                }
            ],
            "sections": {k: [] for k in REQUIRED_SECTION_KEYS},
            "rpGuide": {
                "coreIdentity": "Суть индивидуальности персонажа",
                "doList": ["Что обязательно соблюдать в RP"],
                "dontList": ["Чего категорически избегать в RP"],
            },
        },
    }
    return (
        "Проанализируй персонажа и верни JSON строго по указанной схеме. "
        "Если по какому-то разделу в каноне нет данных, добавь честный пункт с category='unknown'.\n\n"
        + json.dumps(payload, ensure_ascii=False)
    )


async def run_character_analysis(
    anilist_character_id: int, preferred_anime_id: int | None = None
) -> Tuple[Dict[str, Any], str, str]:
    """
    Выполняет полный цикл анализа:
      1. Загружает данные о персонаже и произведении из AniList (+ Jikan).
      2. Проверяет достаточность информации.
      3. Вызывает настроенный AI-провайдер.
      4. Валидирует структуру 15 разделов через Pydantic.
    """
    bundle = await fetch_character_source_bundle(
        anilist_character_id=anilist_character_id,
        preferred_anime_id=preferred_anime_id,
    )
    if not bundle or not bundle.get("name_full"):
        raise InsufficientCanonDataError("Персонаж не найден в источниках AniList.")

    combined_bio = ((bundle.get("bio_anilist") or "") + " " + (bundle.get("bio_jikan") or "")).strip()
    if len(combined_bio) < 40 and (bundle.get("favourites") or 0) < 15:
        raise InsufficientCanonDataError(
            "В открытых каталогах недостаточно канонических сведений для достоверного психологического анализа этого эпизодического персонажа."
        )

    provider = get_ai_provider()
    raw_profile = await provider.generate_json(SYSTEM_PROMPT_RU, _build_user_prompt(bundle))

    # Нормализуем обязательные поля и 15 разделов
    raw_profile["anilistCharacterId"] = anilist_character_id
    if bundle.get("primary_anime", {}).get("id"):
        raw_profile["anilistAnimeId"] = bundle["primary_anime"]["id"]
    raw_profile.setdefault("nameEn", bundle["name_full"])
    raw_profile.setdefault("nameNative", bundle.get("name_native") or "")
    raw_profile.setdefault("schemaVersion", "2.0")

    sections = raw_profile.get("sections") or {}
    for key in REQUIRED_SECTION_KEYS:
        if key not in sections or not isinstance(sections[key], list) or not sections[key]:
            sections[key] = [
                {
                    "label": "Сведения по разделу",
                    "value": "В доступных канонических источниках недостаточно подтверждённых данных по этому аспекту.",
                    "category": "unknown",
                    "periodScope": "all",
                }
            ]
    raw_profile["sections"] = sections

    validated = GeneratedProfileSchema.model_validate(raw_profile)
    result_dict = validated.model_dump()
    result_dict["imageMedium"] = bundle.get("image_medium")
    result_dict["imageLarge"] = bundle.get("image_large") or bundle.get("image_medium")
    return result_dict, provider.provider_name, provider.model_name
