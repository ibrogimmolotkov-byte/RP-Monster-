"""
AnimeSoul 4.0 — Конфигурация сервера (только из переменных окружения).
Ни один секретный ключ не хранится в коде и не передаётся на фронтенд.
Поддерживает локальный SQLite и Render PostgreSQL (включая авто-нормализацию postgres://).
"""

import os
from dataclasses import dataclass


def _normalize_database_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        return "sqlite:///./animesoul.db"
    # Render и Heroku иногда выдают postgres:// — SQLAlchemy 2.0 требует postgresql://
    if url.startswith("postgres://"):
        return "postgresql://" + url[len("postgres://") :]
    return url


@dataclass(frozen=True)
class Settings:
    app_name: str = "AnimeSoul 4.0 API"
    app_version: str = "4.0.0"
    env: str = os.getenv("ANIMESOUL_ENV", "production")

    # База данных: по умолчанию SQLite; на Render/Supabase укажите PostgreSQL URL
    database_url: str = _normalize_database_url(os.getenv("DATABASE_URL", "sqlite:///./animesoul.db"))

    # Фоллбэк-провайдер ИИ из переменных окружения (если не сохранён в БД через UI)
    ai_provider: str = os.getenv("AI_PROVIDER", "gemini").strip().lower()
    ai_api_key: str = os.getenv("AI_API_KEY") or os.getenv("GEMINI_API_KEY", "")
    ai_model: str = os.getenv("AI_MODEL", "gemini-2.5-flash")
    ai_base_url: str = os.getenv("AI_BASE_URL", "https://api.openai.com/v1")
    ai_timeout_sec: int = int(os.getenv("AI_TIMEOUT_SEC", "90"))

    # Источники данных каталога
    anilist_url: str = os.getenv("ANILIST_GRAPHQL_URL", "https://graphql.anilist.co")
    jikan_base_url: str = os.getenv("JIKAN_BASE_URL", "https://api.jikan.moe/v4")
    enable_jikan_enrichment: bool = os.getenv("ENABLE_JIKAN_ENRICHMENT", "true").lower() == "true"

    # Кэширование, очередь и ограничение частоты запросов
    cache_ttl_seconds: int = int(os.getenv("CACHE_TTL_SECONDS", "3600"))
    max_concurrent_analyses: int = int(os.getenv("MAX_CONCURRENT_ANALYSES", "2"))
    rate_limit_per_minute: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "20"))

    # CORS (для раздельного хостинга фронтенда и бэкенда на Render / Vercel / iPhone Safari)
    cors_origins: str = os.getenv("CORS_ORIGINS", "*")

    @property
    def is_ai_configured(self) -> bool:
        return bool(self.ai_api_key and self.ai_api_key.strip())


settings = Settings()
