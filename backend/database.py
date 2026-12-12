"""
AnimeSoul 3.0 — Слой базы данных (SQLAlchemy 2.0).
Работает с SQLite локально и PostgreSQL (Supabase / Render) в продакшене.
Таблицы:
  - character_profiles: готовые и ожидающие ИИ-профили персонажей.
  - api_cache: кэш ответов AniList / Jikan с TTL.
  - localization_cache: кэш русификации названий, имён и синопсисов аниме/персонажей.
  - ai_provider_settings: зашифрованные настройки подключённых ИИ-провайдеров.
  - user_ocs: собственные персонажи пользователя (OC и персонажи на основе себя) для RP Studio.
  - rp_scenarios: библиотека сохранённых сценариев RP Studio.
"""

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, Column, DateTime, Integer, String, Text, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

engine = create_engine(
    settings.database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    future=True,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CharacterProfileRecord(Base):
    """Постоянное хранилище ИИ-профилей персонажей."""

    __tablename__ = "character_profiles"

    id = Column(Integer, primary_key=True, index=True)
    anilist_character_id = Column(Integer, unique=True, index=True, nullable=False)
    anilist_anime_id = Column(Integer, index=True, nullable=True)

    character_name = Column(String(255), nullable=False)
    character_name_native = Column(String(255), nullable=True)
    anime_title = Column(String(255), nullable=True)

    # Статусы: pending | analyzing | ready | insufficient_data | error
    status = Column(String(32), nullable=False, default="pending", index=True)
    profile_json = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)

    provider_used = Column(String(64), nullable=True)
    model_used = Column(String(128), nullable=True)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ApiCacheRecord(Base):
    """Кэш ответов AniList / Jikan с TTL."""

    __tablename__ = "api_cache"

    cache_key = Column(String(255), primary_key=True)
    payload_json = Column(Text, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class LocalizationCacheRecord(Base):
    """Кэш русификации названий аниме, имён персонажей и русских синопсисов."""

    __tablename__ = "localization_cache"

    cache_key = Column(String(255), primary_key=True)
    entity_type = Column(String(32), nullable=False, index=True)
    source_name = Column(String(255), nullable=False)
    source_native = Column(String(255), nullable=True)
    name_ru = Column(String(255), nullable=False)
    summary_ru = Column(Text, nullable=True)
    method = Column(String(32), nullable=False, default="translit")
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AIProviderSettingRecord(Base):
    """Зашифрованное серверное хранилище подключений ИИ-провайдеров."""

    __tablename__ = "ai_provider_settings"

    provider_id = Column(String(64), primary_key=True)
    display_name = Column(String(128), nullable=False, default="")
    encrypted_api_key = Column(Text, nullable=False)
    key_masked = Column(String(64), nullable=False)
    base_url = Column(String(255), nullable=True)
    active_model = Column(String(160), nullable=False)
    is_active = Column(Boolean, default=False, nullable=False)
    last_test_status = Column(String(32), nullable=True)
    last_test_message = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class UserOCRecord(Base):
    """Собственные персонажи пользователя (OC / персонаж на основе себя) для RP Studio."""

    __tablename__ = "user_ocs"

    id = Column(String(64), primary_key=True)
    name = Column(String(160), nullable=False)
    is_self_insert = Column(Boolean, default=False, nullable=False)
    age = Column(String(64), nullable=True)
    gender = Column(String(64), nullable=True)
    appearance = Column(Text, nullable=True)
    personality = Column(Text, nullable=True)
    biography = Column(Text, nullable=True)
    habits = Column(Text, nullable=True)
    abilities = Column(Text, nullable=True)
    goals = Column(Text, nullable=True)
    fears = Column(Text, nullable=True)
    relationships = Column(Text, nullable=True)
    scenario_role = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class RPScenarioRecord(Base):
    """Библиотека пользовательских сценариев AnimeSoul RP Studio."""

    __tablename__ = "rp_scenarios"

    id = Column(String(64), primary_key=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    mode = Column(String(32), nullable=False, default="canon")  # canon | au | custom
    universe_json = Column(Text, nullable=False, default="{}")
    characters_json = Column(Text, nullable=False, default="[]")
    ocs_json = Column(Text, nullable=False, default="[]")
    relationships_json = Column(Text, nullable=False, default="[]")
    settings_json = Column(Text, nullable=False, default="{}")
    chat_history_json = Column(Text, nullable=False, default="[]")
    target_model = Column(String(64), nullable=False, default="chatgpt")
    generated_prompt = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_profile_by_anilist_id(db, anilist_character_id: int) -> Optional[CharacterProfileRecord]:
    return (
        db.query(CharacterProfileRecord)
        .filter(CharacterProfileRecord.anilist_character_id == anilist_character_id)
        .first()
    )
