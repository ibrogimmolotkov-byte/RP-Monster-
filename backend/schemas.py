"""
AnimeSoul 2.0 — Pydantic-схемы валидации психологических профилей и API.
Гарантируют строгую структуру 15 разделов, динамических сюжетных периодов,
степени уверенности и разделения наблюдаемого поведения и внутренних переживаний.
"""

from typing import Dict, List, Literal, Optional, Union
from pydantic import BaseModel, Field


ProfileStatus = Literal[
    "pending",           # Ожидает анализа
    "analyzing",         # Анализируется
    "ready",             # Профиль готов
    "insufficient_data", # Недостаточно информации
    "error",             # Ошибка анализа
]

CanonCategory = Literal["canon", "inference", "unknown"]
ConfidenceLevel = Literal["high", "medium", "low"]


class TraitItemSchema(BaseModel):
    label: str = Field(..., min_length=1)
    value: str = Field(..., min_length=1)
    category: CanonCategory = "inference"
    periodScope: Union[str, List[str]] = "all"
    confidence: Optional[ConfidenceLevel] = None
    observedBehavior: Optional[str] = None
    inferredInnerState: Optional[str] = None
    canonBasis: Optional[str] = None


class StoryPeriodSchema(BaseModel):
    id: str = Field(..., min_length=1)
    label: str = Field(..., min_length=1)
    shortLabel: str = Field(..., min_length=1)
    age: str = "Не указан в каноне"
    affiliation: str = "По данным произведения"
    mindsetSummary: str = Field(..., min_length=1)
    speechShift: str = Field(..., min_length=1)
    rpFocus: str = Field(..., min_length=1)


class RpGuideSchema(BaseModel):
    coreIdentity: str = Field(..., min_length=1)
    doList: List[str] = Field(default_factory=list)
    dontList: List[str] = Field(default_factory=list)


class GeneratedProfileSchema(BaseModel):
    """Полный 15-раздельный психологический профиль, созданный AnimeSoul AI."""

    schemaVersion: str = "2.0"
    anilistCharacterId: int
    anilistAnimeId: Optional[int] = None
    nameRu: str
    nameEn: str
    nameNative: str = ""
    animeTitleRu: str
    animeTitleEn: str = ""
    roleRu: str = "Персонаж"
    shortBio: str
    verificationLabel: str = "Сформировано AnimeSoul AI по данным источников"
    periods: List[StoryPeriodSchema] = Field(..., min_length=1)
    sections: Dict[str, List[TraitItemSchema]]
    rpGuide: RpGuideSchema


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
