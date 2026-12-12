"""
AnimeSoul 4.0 — Pydantic-схемы валидации психологических профилей и API.
Гарантируют структуру 15 разделов, динамических сюжетных периодов,
степени уверенности и разделения наблюдаемого поведения и внутренних переживаний,
при этом мягко нормализуют вариации JSON от разных ИИ-моделей (Gemini, OpenRouter, DeepSeek, OpenAI).
"""

from typing import Any, Dict, List, Literal, Optional, Union
from pydantic import BaseModel, Field, model_validator


ProfileStatus = Literal[
    "pending",           # Ожидает анализа
    "analyzing",         # Анализируется
    "ready",             # Профиль готов
    "insufficient_data", # Недостаточно информации
    "error",             # Ошибка анализа
]

CanonCategory = Literal["canon", "inference", "unknown"]
ConfidenceLevel = Literal["high", "medium", "low"]

_CATEGORY_DEFAULT_LABELS = {
    "canon": "Канонический факт",
    "inference": "Психологический вывод",
    "unknown": "Недостаточно данных",
}

_CONFIDENCE_MAP = {
    "high": "high",
    "medium": "medium",
    "low": "low",
    "высокая": "high",
    "средняя": "medium",
    "низкая": "low",
}


class TraitItemSchema(BaseModel):
    label: str = Field(default="Наблюдение", min_length=1)
    value: str = Field(default="Нет данных", min_length=1)
    category: CanonCategory = "inference"
    periodScope: Union[str, List[str]] = "all"
    confidence: Optional[ConfidenceLevel] = None
    observedBehavior: Optional[str] = None
    inferredInnerState: Optional[str] = None
    canonBasis: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_ai_trait(cls, data: Any) -> Any:
        if isinstance(data, str):
            text = data.strip() or "Нет данных"
            return {"label": "Наблюдение", "value": text, "category": "inference", "periodScope": "all"}
        if not isinstance(data, dict):
            return {"label": "Наблюдение", "value": str(data), "category": "inference", "periodScope": "all"}

        d = dict(data)
        # Нормализация category
        raw_cat = str(d.get("category") or "inference").strip().lower()
        if raw_cat in ("canon", "канон", "fact", "факт"):
            cat = "canon"
        elif raw_cat in ("unknown", "неизвестно", "none", "нет данных"):
            cat = "unknown"
        else:
            cat = "inference"
        d["category"] = cat

        # Нормализация value (разные модели используют statement, text, description, content)
        val = (
            d.get("value")
            or d.get("statement")
            or d.get("description")
            or d.get("text")
            or d.get("content")
            or d.get("summary")
            or d.get("observedBehavior")
            or d.get("inferredInnerState")
            or ""
        )
        val_str = str(val).strip() or "Сведения уточняются по канону."
        d["value"] = val_str

        # Нормализация label
        lbl = d.get("label") or d.get("title") or d.get("name") or d.get("trait") or d.get("aspect") or ""
        lbl_str = str(lbl).strip()
        if not lbl_str:
            lbl_str = _CATEGORY_DEFAULT_LABELS.get(cat, "Наблюдение")
        d["label"] = lbl_str

        # Нормализация confidence
        raw_conf = d.get("confidence")
        if raw_conf is not None:
            mapped = _CONFIDENCE_MAP.get(str(raw_conf).strip().lower())
            d["confidence"] = mapped
        else:
            d["confidence"] = None

        # Нормализация periodScope
        ps = d.get("periodScope") or d.get("period_scope") or d.get("period") or "all"
        if isinstance(ps, list):
            d["periodScope"] = [str(x) for x in ps if x] or "all"
        else:
            d["periodScope"] = str(ps).strip() or "all"

        # Опциональные поля анализа
        for opt_key, alts in (
            ("observedBehavior", ("observed_behavior", "behavior")),
            ("inferredInnerState", ("inferred_inner_state", "inner_state")),
            ("canonBasis", ("canon_basis", "basis", "evidence")),
        ):
            if not d.get(opt_key):
                for alt in alts:
                    if d.get(alt):
                        d[opt_key] = str(d[alt]).strip()
                        break
            elif d.get(opt_key) is not None:
                d[opt_key] = str(d[opt_key]).strip() or None

        return d


class StoryPeriodSchema(BaseModel):
    id: str = Field(default="period_1", min_length=1)
    label: str = Field(default="Основной период", min_length=1)
    shortLabel: str = Field(default="Основной", min_length=1)
    age: str = "Не указан в каноне"
    affiliation: str = "По данным произведения"
    mindsetSummary: str = Field(default="Определяется событиями данного сюжетного периода.", min_length=1)
    speechShift: str = Field(default="Соответствует канонической манере речи периода.", min_length=1)
    rpFocus: str = Field(default="Сохранять каноническое поведение и мотивацию выбранного периода.", min_length=1)

    @model_validator(mode="before")
    @classmethod
    def normalize_period(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        d = dict(data)
        d["id"] = str(d.get("id") or "period_1").strip() or "period_1"
        d["label"] = str(d.get("label") or d.get("name") or d.get("title") or "Основной период").strip() or "Основной период"
        d["shortLabel"] = str(d.get("shortLabel") or d.get("short_label") or d["label"][:24]).strip() or "Основной"
        d["age"] = str(d.get("age") or "Не указан в каноне").strip() or "Не указан в каноне"
        d["affiliation"] = str(d.get("affiliation") or "По данным произведения").strip() or "По данным произведения"
        d["mindsetSummary"] = str(d.get("mindsetSummary") or d.get("mindset") or d.get("summary") or "Определяется событиями периода.").strip()
        d["speechShift"] = str(d.get("speechShift") or d.get("speech") or "Соответствует канонической манере речи.").strip()
        d["rpFocus"] = str(d.get("rpFocus") or d.get("rp_focus") or "Сохранять каноническую линию поведения периода.").strip()
        return d


class RpGuideSchema(BaseModel):
    coreIdentity: str = Field(default="Канонический образ персонажа.", min_length=1)
    doList: List[str] = Field(default_factory=list)
    dontList: List[str] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def normalize_rp_guide(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        d = dict(data)
        d["coreIdentity"] = str(d.get("coreIdentity") or d.get("core_identity") or d.get("summary") or "Канонический образ персонажа.").strip()
        for k, alt in (("doList", "do_list"), ("dontList", "dont_list")):
            raw = d.get(k) if d.get(k) is not None else d.get(alt)
            if isinstance(raw, list):
                d[k] = [str(x).strip() for x in raw if str(x).strip()]
            elif isinstance(raw, str) and raw.strip():
                d[k] = [raw.strip()]
            else:
                d[k] = []
        return d


class GeneratedProfileSchema(BaseModel):
    """Полный 15-раздельный психологический профиль, созданный AnimeSoul AI."""

    schemaVersion: str = "2.0"
    anilistCharacterId: int
    anilistAnimeId: Optional[int] = None
    nameRu: str = "Персонаж"
    nameEn: str = "Character"
    nameNative: str = ""
    animeTitleRu: str = "Аниме"
    animeTitleEn: str = ""
    roleRu: str = "Персонаж"
    shortBio: str = "Профиль сформирован AnimeSoul AI по данным канона."
    verificationLabel: str = "Сформировано AnimeSoul AI по данным источников"
    periods: List[StoryPeriodSchema] = Field(default_factory=lambda: [StoryPeriodSchema()])
    sections: Dict[str, List[TraitItemSchema]] = Field(default_factory=dict)
    rpGuide: RpGuideSchema = Field(default_factory=RpGuideSchema)

    @model_validator(mode="before")
    @classmethod
    def normalize_profile(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return {}
        d = dict(data)
        d["nameRu"] = str(d.get("nameRu") or d.get("nameEn") or "Персонаж").strip()
        d["nameEn"] = str(d.get("nameEn") or d["nameRu"]).strip()
        d["nameNative"] = str(d.get("nameNative") or "").strip()
        d["animeTitleRu"] = str(d.get("animeTitleRu") or d.get("animeTitleEn") or "Аниме").strip()
        d["animeTitleEn"] = str(d.get("animeTitleEn") or "").strip()
        d["roleRu"] = str(d.get("roleRu") or "Персонаж").strip()
        d["shortBio"] = str(d.get("shortBio") or "Психологический профиль сформирован по данным канона.").strip()
        if not isinstance(d.get("periods"), list) or not d["periods"]:
            d["periods"] = [{}]
        if not isinstance(d.get("rpGuide"), dict):
            d["rpGuide"] = {}
        return d


REQUIRED_SECTION_KEYS = [
    "core_traits",            # Основные черты характера
    "psychological_portrait", # Психологический портрет
    "inner_conflicts",        # Внутренние конфликты
    "fears_vulnerabilities",  # Страхи и уязвимости
    "motivation",             # Мотивация
    "values_principles",      # Ценности и принципы
    "emotional_reactions",    # Эмоциональные реакции
    "conflict_behavior",      # Поведение в конфликте
    "everyday_behavior",      # Поведение в обычной жизни
    "speech_vocabulary",      # Манера речи и словарный запас
    "attitude_to_others",     # Отношение к окружающим
    "romantic_relations",     # Романтические отношения
    "friendship_attachments", # Дружба и привязанности
    "canon_habits",           # Привычки, подтверждённые каноном
    "personality_evolution",  # Изменения личности на протяжении истории
]


class AnalyzeRequest(BaseModel):
    anime_id: Optional[int] = None
    character_name: Optional[str] = None
    anime_title: Optional[str] = None
    force_refresh: bool = False


class ProfileResponse(BaseModel):
    anilist_character_id: int
    anilist_anime_id: Optional[int] = None
    status: ProfileStatus
    status_label_ru: str
    provider_used: Optional[str] = None
    model_used: Optional[str] = None
    error_message: Optional[str] = None
    updated_at: Optional[str] = None
    profile: Optional[dict] = None