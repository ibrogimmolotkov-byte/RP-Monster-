"""
AnimeSoul 3.0 — FastAPI Backend.
Обслуживает:
  - /api/health — статус сервера, БД и активного ИИ-провайдера (без утечки ключей).
  - /api/ai/settings — управление провайдерами ИИ (Gemini, OpenRouter, OpenAI, DeepSeek, Custom OpenAI),
    шифрование ключей в БД, переключение модели, удаление ключа. Полный ключ НИКОГДА не возвращается клиенту.
  - /api/ai/test — реальная проверка подключения к ИИ-провайдеру.
  - /api/ai/openrouter/models — загрузка актуального списка моделей OpenRouter.
  - /api/localize/batch — универсальная русификация названий аниме и имён персонажей с кэшированием в БД.
  - /api/queue/status — состояние очереди анализа ИИ.
  - /api/anime/{anime_id}/characters — полный постраничный состав персонажей с русификацией и HD-портретами.
  - /api/profiles — список готовых профилей из БД.
  - /api/profiles/{character_id} — получение профиля из БД.
  - /api/profiles/{character_id}/analyze — постановка персонажа в очередь анализа ИИ.
"""

import json
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .ai_providers import (
    PROVIDER_CATALOG,
    fetch_openrouter_models,
    get_active_db_provider_record,
    normalize_openai_base_url,
    test_provider_connection,
)
from .config import settings
from .crypto import decrypt_secret, encrypt_secret, mask_api_key
from .ai_providers import AIConfigError
from .database import (
    AIProviderSettingRecord,
    CharacterProfileRecord,
    RPScenarioRecord,
    UserOCRecord,
    get_db,
    get_profile_by_anilist_id,
    init_db,
    utcnow,
)
from .rp_studio import run_character_rp_prompt_generate, run_rp_studio_chat, run_rp_studio_generate_prompt
from .localization import localize_batch_with_ai, localize_sync
from .queue_manager import STATUS_LABELS_RU, queue_manager
from .schemas import AnalyzeRequest, ProfileResponse
from .sources import fetch_anime_characters_page

app = FastAPI(title="AnimeSoul 4.0", version="4.0.0")

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Ограничение частоты запросов (in-memory sliding window по IP)
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def enforce_rate_limit(request: Request) -> None:
    ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _rate_buckets[ip]
    while bucket and now - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= settings.rate_limit_per_minute:
        raise HTTPException(
            status_code=429,
            detail="Превышен лимит запросов к ИИ-анализу. Подождите минуту и попробуйте снова.",
        )
    bucket.append(now)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


# ---------------------------------------------------------------------------
# Pydantic-схемы для AnimeSoul 3.0 (Настройки ИИ и Локализация)
# ---------------------------------------------------------------------------

class SaveAISettingRequest(BaseModel):
    provider_id: str = Field(..., description="gemini | openrouter | openai | deepseek | custom_openai")
    api_key: Optional[str] = Field(default=None, description="Новый API-ключ (если не передан — сохраняется текущий)")
    model: str = Field(..., min_length=1)
    base_url: Optional[str] = Field(default=None)
    set_active: bool = Field(default=True)


class ActivateAISettingRequest(BaseModel):
    provider_id: str
    model: Optional[str] = None


class TestAIConnectionRequest(BaseModel):
    provider_id: str
    api_key: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None


class LocalizeItem(BaseModel):
    id: str
    entity_type: str = Field(default="character", description="anime | character")
    name: str
    romaji: Optional[str] = ""
    native: Optional[str] = ""
    description: Optional[str] = ""


class LocalizeBatchRequest(BaseModel):
    items: List[LocalizeItem] = Field(default_factory=list, max_length=60)


def _serialize_record(rec: CharacterProfileRecord) -> ProfileResponse:
    parsed_profile = None
    if rec.profile_json:
        try:
            parsed_profile = json.loads(rec.profile_json)
        except Exception:
            parsed_profile = None
    return ProfileResponse(
        anilist_character_id=rec.anilist_character_id,
        anilist_anime_id=rec.anilist_anime_id,
        status=rec.status,
        status_label_ru=STATUS_LABELS_RU.get(rec.status, rec.status),
        provider_used=rec.provider_used,
        model_used=rec.model_used,
        error_message=rec.error_message,
        updated_at=rec.updated_at.isoformat() if rec.updated_at else None,
        profile=parsed_profile,
    )


def _serialize_ai_setting(rec: AIProviderSettingRecord) -> Dict[str, Any]:
    """Никогда не возвращает расшифрованный API-ключ — только маску."""
    return {
        "provider_id": rec.provider_id,
        "display_name": rec.display_name,
        "key_masked": rec.key_masked,
        "has_key": bool(rec.encrypted_api_key),
        "base_url": rec.base_url or "",
        "active_model": rec.active_model,
        "is_active": bool(rec.is_active),
        "last_test_status": rec.last_test_status,
        "last_test_message": rec.last_test_message,
        "updated_at": rec.updated_at.isoformat() if rec.updated_at else None,
    }


@app.get("/api/health")
def health_check() -> dict:
    db_type = "sqlite" if settings.database_url.startswith("sqlite") else "postgresql"
    active_rec = get_active_db_provider_record()
    if active_rec and active_rec.encrypted_api_key:
        ai_configured = True
        ai_provider = active_rec.provider_id
        ai_model = active_rec.active_model
        ai_source = "database"
    elif settings.is_ai_configured:
        ai_configured = True
        ai_provider = settings.ai_provider
        ai_model = settings.ai_model
        ai_source = "env"
    else:
        ai_configured = False
        ai_provider = "не подключён"
        ai_model = ""
        ai_source = "none"

    last_test_status = active_rec.last_test_status if active_rec else ("untested" if ai_configured else "none")
    last_test_message = active_rec.last_test_message if active_rec else ""
    provider_name = PROVIDER_CATALOG.get(ai_provider, {}).get("name", ai_provider)

    return {
        "status": "ok",
        "server_online": True,
        "version": settings.app_version,
        "database": db_type,
        "ai_provider": ai_provider,
        "ai_provider_name": provider_name,
        "ai_model": ai_model,
        "ai_configured": ai_configured,
        "ai_source": ai_source,
        "last_test_status": last_test_status,
        "last_test_message": last_test_message,
        "queue": queue_manager.get_metrics(),
    }


@app.get("/api/ai/status")
def get_ai_status() -> dict:
    """Возвращает структурированный статус сервера, провайдера, ключа и последней проверки."""
    h = health_check()
    tested_ok = h["last_test_status"] == "ok"
    tested_err = h["last_test_status"] == "error"
    return {
        "server_online": True,
        "version": h["version"],
        "ai_configured": h["ai_configured"],
        "provider_id": h["ai_provider"] if h["ai_configured"] else None,
        "provider_name": h["ai_provider_name"] if h["ai_configured"] else None,
        "model": h["ai_model"],
        "source": h["ai_source"],
        "last_test_status": h["last_test_status"],
        "last_test_message": h["last_test_message"],
        "checks": {
            "server_online": True,
            "has_api_key": h["ai_configured"],
            "provider_connected": h["ai_configured"] and not tested_err,
            "api_key_valid": True if tested_ok else (False if tested_err else None),
            "model_available": True if tested_ok else (False if tested_err else None),
        },
    }


# ---------------------------------------------------------------------------
# Настройки ИИ-провайдеров (безопасное серверное хранение)
# ---------------------------------------------------------------------------

@app.get("/api/ai/settings")
def get_ai_settings(db: Session = Depends(get_db)) -> dict:
    rows = db.query(AIProviderSettingRecord).all()
    saved = [_serialize_ai_setting(r) for r in rows]
    active = next((s for s in saved if s["is_active"]), None)
    return {
        "catalog": list(PROVIDER_CATALOG.values()),
        "saved_providers": saved,
        "active_provider": active,
        "env_fallback_configured": settings.is_ai_configured,
        "env_fallback_provider": settings.ai_provider if settings.is_ai_configured else None,
        "env_fallback_model": settings.ai_model if settings.is_ai_configured else None,
    }


@app.post("/api/ai/settings")
def save_ai_settings(body: SaveAISettingRequest, db: Session = Depends(get_db)) -> dict:
    meta = PROVIDER_CATALOG.get(body.provider_id)
    if not meta:
        raise HTTPException(status_code=400, detail=f"Неподдерживаемый провайдер: {body.provider_id}")

    rec = db.query(AIProviderSettingRecord).filter(AIProviderSettingRecord.provider_id == body.provider_id).first()
    raw_key = (body.api_key or "").strip()

    if not rec and not raw_key:
        raise HTTPException(status_code=400, detail="Укажите API-ключ для сохранения нового провайдера.")

    if body.set_active:
        db.query(AIProviderSettingRecord).update({AIProviderSettingRecord.is_active: False})

    resolved_base = (body.base_url or "").strip() or meta["default_base_url"]
    if body.provider_id != "gemini":
        resolved_base = normalize_openai_base_url(resolved_base)
    if meta.get("requires_base_url") and not resolved_base.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Укажите корректный Base URL (начинается с https://).")
    if rec:
        if raw_key:
            rec.encrypted_api_key = encrypt_secret(raw_key)
            rec.key_masked = mask_api_key(raw_key)
        rec.active_model = body.model.strip()
        rec.base_url = resolved_base
        if body.set_active:
            rec.is_active = True
        rec.last_test_status = "untested"
        rec.last_test_message = ""
        rec.updated_at = utcnow()
    else:
        rec = AIProviderSettingRecord(
            provider_id=body.provider_id,
            display_name=meta["name"],
            encrypted_api_key=encrypt_secret(raw_key),
            key_masked=mask_api_key(raw_key),
            base_url=resolved_base,
            active_model=body.model.strip(),
            is_active=body.set_active,
            last_test_status="untested",
            last_test_message="",
        )
        db.add(rec)

    db.commit()
    db.refresh(rec)
    return {"status": "saved", "provider": _serialize_ai_setting(rec)}


@app.post("/api/ai/settings/activate")
def activate_ai_provider(body: ActivateAISettingRequest, db: Session = Depends(get_db)) -> dict:
    rec = db.query(AIProviderSettingRecord).filter(AIProviderSettingRecord.provider_id == body.provider_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Сначала сохраните API-ключ для этого провайдера.")
    db.query(AIProviderSettingRecord).update({AIProviderSettingRecord.is_active: False})
    rec.is_active = True
    if body.model and body.model.strip():
        rec.active_model = body.model.strip()
    rec.updated_at = utcnow()
    db.commit()
    db.refresh(rec)
    return {"status": "activated", "provider": _serialize_ai_setting(rec)}


@app.delete("/api/ai/settings/{provider_id}")
def delete_ai_provider(provider_id: str, db: Session = Depends(get_db)) -> dict:
    rec = db.query(AIProviderSettingRecord).filter(AIProviderSettingRecord.provider_id == provider_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Провайдер не найден в сохранённых настройках.")
    db.delete(rec)
    db.commit()
    return {"status": "deleted", "provider_id": provider_id}


@app.post("/api/ai/test")
async def test_ai_connection(body: TestAIConnectionRequest, db: Session = Depends(get_db)) -> dict:
    meta = PROVIDER_CATALOG.get(body.provider_id)
    if not meta:
        raise HTTPException(status_code=400, detail=f"Неподдерживаемый провайдер: {body.provider_id}")

    rec = db.query(AIProviderSettingRecord).filter(AIProviderSettingRecord.provider_id == body.provider_id).first()
    plain_key = (body.api_key or "").strip()
    if not plain_key and rec and rec.encrypted_api_key:
        plain_key = decrypt_secret(rec.encrypted_api_key)
    if not plain_key and settings.is_ai_configured:
        env_pid = "custom_openai" if settings.ai_provider == "openai_compatible" else settings.ai_provider
        if env_pid == body.provider_id:
            plain_key = settings.ai_api_key

    model = (body.model or (rec.active_model if rec else "") or meta["default_model"]).strip()
    base_url = (body.base_url or (rec.base_url if rec else "") or meta["default_base_url"]).strip()

    result = await test_provider_connection(
        provider_id=body.provider_id,
        api_key=plain_key,
        model=model,
        base_url=base_url,
    )

    if rec:
        rec.last_test_status = "ok" if result["ok"] else "error"
        rec.last_test_message = result["message"]
        rec.updated_at = utcnow()
        db.commit()

    return result


@app.get("/api/ai/openrouter/models")
async def get_openrouter_models(db: Session = Depends(get_db)) -> dict:
    rec = db.query(AIProviderSettingRecord).filter(AIProviderSettingRecord.provider_id == "openrouter").first()
    api_key = decrypt_secret(rec.encrypted_api_key) if rec and rec.encrypted_api_key else None
    try:
        models = await fetch_openrouter_models(api_key=api_key)
        return {"models": models, "count": len(models)}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Не удалось загрузить модели OpenRouter: {exc}")


# ---------------------------------------------------------------------------
# Универсальная русификация каталога
# ---------------------------------------------------------------------------

@app.post("/api/localize/batch")
async def localize_batch(body: LocalizeBatchRequest) -> dict:
    raw_items = [item.model_dump() for item in body.items]
    localized = await localize_batch_with_ai(raw_items)
    return {"items": localized}


# ---------------------------------------------------------------------------
# Очередь, каталог персонажей и профили
# ---------------------------------------------------------------------------

@app.get("/api/queue/status")
def queue_status() -> dict:
    return queue_manager.get_metrics()


@app.get("/api/anime/{anime_id}/characters")
async def get_anime_characters(
    anime_id: int,
    page: int = Query(1, ge=1),
    per_page: int = Query(25, ge=1, le=50),
    db: Session = Depends(get_db),
) -> dict:
    """Полный постраничный состав персонажей аниме с русификацией, HD-портретами и статусами профилей."""
    try:
        media = await fetch_anime_characters_page(anime_id=anime_id, page=page, per_page=per_page)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка обращения к AniList API: {exc}")

    char_block = media.get("characters") or {}
    edges = char_block.get("edges") or []
    char_ids = [e["node"]["id"] for e in edges if e.get("node")]

    existing_map: Dict[int, str] = {}
    if char_ids:
        rows = (
            db.query(CharacterProfileRecord.anilist_character_id, CharacterProfileRecord.status)
            .filter(CharacterProfileRecord.anilist_character_id.in_(char_ids))
            .all()
        )
        existing_map = {cid: st for cid, st in rows}

    enriched = []
    for edge in edges:
        node = edge.get("node") or {}
        cid = node.get("id")
        st = existing_map.get(cid, "pending")
        name_full = (node.get("name") or {}).get("full", "")
        name_ru, method = localize_sync("character", cid, name_full, native=(node.get("name") or {}).get("native", ""))
        img = node.get("image") or {}
        hd_img = img.get("large") or img.get("medium")
        enriched.append(
            {
                "id": cid,
                "role": edge.get("role", "SUPPORTING"),
                "nameRu": name_ru,
                "localizationMethod": method,
                "nameFull": name_full,
                "nameNative": (node.get("name") or {}).get("native", ""),
                "imageMedium": hd_img,
                "imageLarge": hd_img,
                "favourites": node.get("favourites", 0),
                "profileStatus": st,
                "profileStatusLabelRu": STATUS_LABELS_RU.get(st, "Ожидает анализа"),
            }
        )

    return {
        "anime_id": anime_id,
        "pageInfo": char_block.get("pageInfo") or {},
        "characters": enriched,
    }


@app.get("/api/profiles", response_model=List[ProfileResponse])
def list_ready_profiles(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> List[ProfileResponse]:
    rows = (
        db.query(CharacterProfileRecord)
        .filter(CharacterProfileRecord.status == "ready")
        .order_by(CharacterProfileRecord.updated_at.desc())
        .limit(limit)
        .all()
    )
    return [_serialize_record(r) for r in rows]


@app.get("/api/profiles/{anilist_character_id}", response_model=ProfileResponse)
def get_character_profile(
    anilist_character_id: int,
    db: Session = Depends(get_db),
) -> ProfileResponse:
    rec = get_profile_by_anilist_id(db, anilist_character_id)
    if not rec:
        return ProfileResponse(
            anilist_character_id=anilist_character_id,
            status="pending",
            status_label_ru=STATUS_LABELS_RU["pending"],
            profile=None,
        )
    return _serialize_record(rec)


@app.post("/api/profiles/{anilist_character_id}/analyze", response_model=ProfileResponse)
async def trigger_character_analysis(
    anilist_character_id: int,
    body: AnalyzeRequest,
    request: Request,
) -> ProfileResponse:
    enforce_rate_limit(request)
    rec = await queue_manager.enqueue_analysis(
        anilist_character_id=anilist_character_id,
        anime_id=body.anime_id,
        character_name=body.character_name,
        anime_title=body.anime_title,
        force_refresh=body.force_refresh,
    )
    return _serialize_record(rec)



# ---------------------------------------------------------------------------
# AnimeSoul RP Studio — OC, библиотека сценариев, ИИ-чат и генерация RP-промпта
# ---------------------------------------------------------------------------

class UserOCPayload(BaseModel):
    id: Optional[str] = None
    name: str = Field(..., min_length=1, max_length=160)
    is_self_insert: bool = False
    age: Optional[str] = ""
    gender: Optional[str] = ""
    appearance: Optional[str] = ""
    personality: Optional[str] = ""
    biography: Optional[str] = ""
    habits: Optional[str] = ""
    abilities: Optional[str] = ""
    goals: Optional[str] = ""
    fears: Optional[str] = ""
    relationships: Optional[str] = ""
    scenario_role: Optional[str] = ""


class RPScenarioPayload(BaseModel):
    id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = ""
    mode: str = Field(default="canon")
    universe: Dict[str, Any] = Field(default_factory=dict)
    characters: List[Dict[str, Any]] = Field(default_factory=list)
    ocs: List[Dict[str, Any]] = Field(default_factory=list)
    relationships: List[Dict[str, Any]] = Field(default_factory=list)
    settings: Dict[str, Any] = Field(default_factory=dict)
    chat_history: List[Dict[str, Any]] = Field(default_factory=list)
    target_model: str = Field(default="chatgpt")
    generated_prompt: Optional[str] = ""


class RPStudioChatRequest(BaseModel):
    messages: List[Dict[str, str]] = Field(default_factory=list)
    scenario: Dict[str, Any] = Field(default_factory=dict)


class RPStudioGenerateRequest(BaseModel):
    scenario: Dict[str, Any] = Field(default_factory=dict)
    target_model: str = Field(default="chatgpt")


def _serialize_oc(rec: UserOCRecord) -> Dict[str, Any]:
    return {
        "id": rec.id,
        "name": rec.name,
        "is_self_insert": bool(rec.is_self_insert),
        "age": rec.age or "",
        "gender": rec.gender or "",
        "appearance": rec.appearance or "",
        "personality": rec.personality or "",
        "biography": rec.biography or "",
        "habits": rec.habits or "",
        "abilities": rec.abilities or "",
        "goals": rec.goals or "",
        "fears": rec.fears or "",
        "relationships": rec.relationships or "",
        "scenario_role": rec.scenario_role or "",
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
        "updated_at": rec.updated_at.isoformat() if rec.updated_at else None,
    }


def _serialize_scenario(rec: RPScenarioRecord) -> Dict[str, Any]:
    def _j(raw: Optional[str], fallback: Any):
        if not raw:
            return fallback
        try:
            return json.loads(raw)
        except Exception:
            return fallback

    return {
        "id": rec.id,
        "title": rec.title,
        "description": rec.description or "",
        "mode": rec.mode,
        "universe": _j(rec.universe_json, {}),
        "characters": _j(rec.characters_json, []),
        "ocs": _j(rec.ocs_json, []),
        "relationships": _j(rec.relationships_json, []),
        "settings": _j(rec.settings_json, {}),
        "chat_history": _j(rec.chat_history_json, []),
        "target_model": rec.target_model or "chatgpt",
        "generated_prompt": rec.generated_prompt or "",
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
        "updated_at": rec.updated_at.isoformat() if rec.updated_at else None,
    }


@app.get("/api/rp-studio/ocs")
def list_user_ocs(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = db.query(UserOCRecord).order_by(UserOCRecord.updated_at.desc()).all()
    return [_serialize_oc(r) for r in rows]


@app.post("/api/rp-studio/ocs")
def upsert_user_oc(body: UserOCPayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    oc_id = body.id or f"oc_{uuid.uuid4().hex[:10]}"
    rec = db.query(UserOCRecord).filter(UserOCRecord.id == oc_id).first()
    if rec:
        rec.name = body.name.strip()
        rec.is_self_insert = body.is_self_insert
        rec.age = body.age
        rec.gender = body.gender
        rec.appearance = body.appearance
        rec.personality = body.personality
        rec.biography = body.biography
        rec.habits = body.habits
        rec.abilities = body.abilities
        rec.goals = body.goals
        rec.fears = body.fears
        rec.relationships = body.relationships
        rec.scenario_role = body.scenario_role
        rec.updated_at = utcnow()
    else:
        rec = UserOCRecord(
            id=oc_id,
            name=body.name.strip(),
            is_self_insert=body.is_self_insert,
            age=body.age,
            gender=body.gender,
            appearance=body.appearance,
            personality=body.personality,
            biography=body.biography,
            habits=body.habits,
            abilities=body.abilities,
            goals=body.goals,
            fears=body.fears,
            relationships=body.relationships,
            scenario_role=body.scenario_role,
        )
        db.add(rec)
    db.commit()
    db.refresh(rec)
    return _serialize_oc(rec)


@app.delete("/api/rp-studio/ocs/{oc_id}")
def delete_user_oc(oc_id: str, db: Session = Depends(get_db)) -> dict:
    rec = db.query(UserOCRecord).filter(UserOCRecord.id == oc_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Персонаж OC не найден.")
    db.delete(rec)
    db.commit()
    return {"status": "deleted", "id": oc_id}


@app.get("/api/rp-studio/scenarios")
def list_rp_scenarios(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    rows = db.query(RPScenarioRecord).order_by(RPScenarioRecord.updated_at.desc()).all()
    return [_serialize_scenario(r) for r in rows]


@app.post("/api/rp-studio/scenarios")
def upsert_rp_scenario(body: RPScenarioPayload, db: Session = Depends(get_db)) -> Dict[str, Any]:
    sc_id = body.id or f"sc_{uuid.uuid4().hex[:10]}"
    rec = db.query(RPScenarioRecord).filter(RPScenarioRecord.id == sc_id).first()
    if rec:
        rec.title = body.title.strip()
        rec.description = body.description or ""
        rec.mode = body.mode
        rec.universe_json = json.dumps(body.universe, ensure_ascii=False)
        rec.characters_json = json.dumps(body.characters, ensure_ascii=False)
        rec.ocs_json = json.dumps(body.ocs, ensure_ascii=False)
        rec.relationships_json = json.dumps(body.relationships, ensure_ascii=False)
        rec.settings_json = json.dumps(body.settings, ensure_ascii=False)
        rec.chat_history_json = json.dumps(body.chat_history, ensure_ascii=False)
        rec.target_model = body.target_model
        rec.generated_prompt = body.generated_prompt or ""
        rec.updated_at = utcnow()
    else:
        rec = RPScenarioRecord(
            id=sc_id,
            title=body.title.strip(),
            description=body.description or "",
            mode=body.mode,
            universe_json=json.dumps(body.universe, ensure_ascii=False),
            characters_json=json.dumps(body.characters, ensure_ascii=False),
            ocs_json=json.dumps(body.ocs, ensure_ascii=False),
            relationships_json=json.dumps(body.relationships, ensure_ascii=False),
            settings_json=json.dumps(body.settings, ensure_ascii=False),
            chat_history_json=json.dumps(body.chat_history, ensure_ascii=False),
            target_model=body.target_model,
            generated_prompt=body.generated_prompt or "",
        )
        db.add(rec)
    db.commit()
    db.refresh(rec)
    return _serialize_scenario(rec)


@app.delete("/api/rp-studio/scenarios/{scenario_id}")
def delete_rp_scenario(scenario_id: str, db: Session = Depends(get_db)) -> dict:
    rec = db.query(RPScenarioRecord).filter(RPScenarioRecord.id == scenario_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Сценарий не найден.")
    db.delete(rec)
    db.commit()
    return {"status": "deleted", "id": scenario_id}


@app.post("/api/rp-studio/chat")
async def rp_studio_chat_endpoint(body: RPStudioChatRequest, request: Request) -> Dict[str, Any]:
    enforce_rate_limit(request)
    try:
        return await run_rp_studio_chat(messages=body.messages, scenario_state=body.scenario)
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка ИИ-конструктора RP Studio: {exc}")


class CharacterRPGenerateRequest(BaseModel):
    character_name: str = Field(..., min_length=1)
    anime_title: Optional[str] = ""
    period_title: Optional[str] = ""
    strictness: str = Field(default="strict")
    format_type: str = Field(default="universal")
    profile_summary: Dict[str, Any] = Field(default_factory=dict)


@app.post("/api/rp/generate")
async def character_rp_generate_endpoint(body: CharacterRPGenerateRequest, request: Request) -> Dict[str, Any]:
    """Генерирует персональный RP-промпт персонажа через реально подключённого ИИ-провайдера."""
    enforce_rate_limit(request)
    try:
        return await run_character_rp_prompt_generate(body.model_dump())
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка генерации RP-промпта через ИИ: {exc}")


@app.post("/api/rp-studio/generate-prompt")
async def rp_studio_generate_endpoint(body: RPStudioGenerateRequest, request: Request) -> Dict[str, Any]:
    enforce_rate_limit(request)
    try:
        return await run_rp_studio_generate_prompt(scenario_state=body.scenario, target_model=body.target_model)
    except AIConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка генерации RP-промпта: {exc}")

# Раздача статического фронтенда (если папка frontend/ существует рядом с backend/)
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIR / "assets"), name="assets")
    app.mount("/data", StaticFiles(directory=FRONTEND_DIR / "data"), name="data")
    app.mount("/services", StaticFiles(directory=FRONTEND_DIR / "services"), name="services")

    @app.get("/style.css")
    def serve_css():
        return FileResponse(FRONTEND_DIR / "style.css")

    @app.get("/script.js")
    def serve_js():
        return FileResponse(FRONTEND_DIR / "script.js")

    @app.get("/")
    def serve_index():
        return FileResponse(FRONTEND_DIR / "index.html")
