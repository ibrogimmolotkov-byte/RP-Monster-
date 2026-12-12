"""
AnimeSoul 2.0 — Очередь задач анализа ИИ с защитой от дублирования.
Гарантирует:
  - Не более MAX_CONCURRENT_ANALYSES одновременных запросов к ИИ.
  - Защита от повторного запуска одинакового анализа (in_flight lock по anilist_character_id).
  - Полная поддержка 5 статусов: pending, analyzing, ready, insufficient_data, error.
"""

import asyncio
import json
from typing import Dict, Optional, Set

from .ai_providers import AIConfigError
from .analyzer import InsufficientCanonDataError, run_character_analysis
from .config import settings
from .database import CharacterProfileRecord, SessionLocal, get_profile_by_anilist_id, utcnow

STATUS_LABELS_RU: Dict[str, str] = {
    "pending": "Ожидает анализа",
    "analyzing": "Анализируется",
    "ready": "Профиль готов",
    "insufficient_data": "Недостаточно информации",
    "error": "Ошибка анализа",
}


class AnalysisQueueManager:
    def __init__(self, max_concurrent: int = 2):
        self.semaphore = asyncio.Semaphore(max_concurrent)
        self.in_flight: Set[int] = set()
        self.queued: Set[int] = set()
        self._lock = asyncio.Lock()

    def get_metrics(self) -> Dict[str, int]:
        return {
            "active_count": len(self.in_flight),
            "queued_count": len(self.queued),
            "max_concurrent": settings.max_concurrent_analyses,
        }

    async def enqueue_analysis(
        self,
        anilist_character_id: int,
        anime_id: Optional[int] = None,
        character_name: Optional[str] = None,
        anime_title: Optional[str] = None,
        force_refresh: bool = False,
    ) -> CharacterProfileRecord:
        async with self._lock:
            db = SessionLocal()
            try:
                rec = get_profile_by_anilist_id(db, anilist_character_id)

                # Если профиль уже готов и не запрошено принудительное обновление — возвращаем из БД
                if rec and rec.status == "ready" and not force_refresh:
                    return rec

                # Защита от повторного запуска одинакового анализа
                if anilist_character_id in self.in_flight or anilist_character_id in self.queued:
                    if rec:
                        return rec

                if not rec:
                    rec = CharacterProfileRecord(
                        anilist_character_id=anilist_character_id,
                        anilist_anime_id=anime_id,
                        character_name=character_name or f"Персонаж #{anilist_character_id}",
                        anime_title=anime_title or "",
                        status="pending",
                        error_message=None,
                    )
                    db.add(rec)
                else:
                    rec.status = "pending"
                    rec.error_message = None
                    if anime_id:
                        rec.anilist_anime_id = anime_id
                    if character_name:
                        rec.character_name = character_name
                    if anime_title:
                        rec.anime_title = anime_title
                    rec.updated_at = utcnow()

                db.commit()
                db.refresh(rec)

                self.queued.add(anilist_character_id)
                asyncio.create_task(self._worker(anilist_character_id, anime_id))
                return rec
            finally:
                db.close()

    async def _worker(self, anilist_character_id: int, anime_id: Optional[int]) -> None:
        async with self.semaphore:
            self.queued.discard(anilist_character_id)
            self.in_flight.add(anilist_character_id)
            self._set_status(anilist_character_id, "analyzing")
            try:
                profile_dict, provider_name, model_name = await run_character_analysis(
                    anilist_character_id=anilist_character_id,
                    preferred_anime_id=anime_id,
                )
                self._save_ready(
                    anilist_character_id=anilist_character_id,
                    profile_dict=profile_dict,
                    provider_name=provider_name,
                    model_name=model_name,
                )
            except InsufficientCanonDataError as exc:
                self._set_status(anilist_character_id, "insufficient_data", str(exc))
            except AIConfigError as exc:
                self._set_status(anilist_character_id, "error", str(exc))
            except Exception as exc:
                self._set_status(
                    anilist_character_id,
                    "error",
                    f"Не удалось завершить анализ ИИ: {str(exc)[:260]}",
                )
            finally:
                self.in_flight.discard(anilist_character_id)

    def _set_status(self, anilist_character_id: int, status: str, error_message: Optional[str] = None) -> None:
        db = SessionLocal()
        try:
            rec = get_profile_by_anilist_id(db, anilist_character_id)
            if rec:
                rec.status = status
                rec.error_message = error_message
                rec.updated_at = utcnow()
                db.commit()
        finally:
            db.close()

    def _save_ready(
        self,
        anilist_character_id: int,
        profile_dict: dict,
        provider_name: str,
        model_name: str,
    ) -> None:
        db = SessionLocal()
        try:
            rec = get_profile_by_anilist_id(db, anilist_character_id)
            if rec:
                rec.status = "ready"
                rec.character_name = profile_dict.get("nameRu") or rec.character_name
                rec.character_name_native = profile_dict.get("nameNative") or rec.character_name_native
                rec.anime_title = profile_dict.get("animeTitleRu") or rec.anime_title
                rec.anilist_anime_id = profile_dict.get("anilistAnimeId") or rec.anilist_anime_id
                rec.profile_json = json.dumps(profile_dict, ensure_ascii=False)
                rec.provider_used = provider_name
                rec.model_used = model_name
                rec.error_message = None
                rec.updated_at = utcnow()
                db.commit()
        finally:
            db.close()


queue_manager = AnalysisQueueManager(max_concurrent=settings.max_concurrent_analyses)
