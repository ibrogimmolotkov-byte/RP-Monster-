"""
AnimeSoul 4.0 — Провайдеро-независимый слой подключения ИИ (5 провайдеров).
Поддерживаемые провайдеры:
  1. gemini        — Google AI Studio (Gemini API)
  2. openrouter    — OpenRouter (с загрузкой списка доступных моделей)
  3. openai        — OpenAI API
  4. deepseek      — DeepSeek API
  5. custom_openai — Другие провайдеры с совместимым OpenAI API

Приоритет конфигурации:
  1. Активный провайдер из зашифрованной таблицы ai_provider_settings в БД.
  2. Переменные окружения сервера (AI_PROVIDER, AI_API_KEY / GEMINI_API_KEY, AI_MODEL).
Никакой имитации ИИ нет.
"""

import json
import re
import time
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional

import httpx

from .config import settings
from .crypto import decrypt_secret
from .database import AIProviderSettingRecord, SessionLocal


PROVIDER_CATALOG: Dict[str, Dict[str, Any]] = {
    "gemini": {
        "id": "gemini",
        "name": "Google AI Studio (Gemini API)",
        "default_base_url": "https://generativelanguage.googleapis.com/v1beta",
        "default_model": "gemini-2.5-flash",
        "suggested_models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
        "requires_base_url": False,
    },
    "openrouter": {
        "id": "openrouter",
        "name": "OpenRouter",
        "default_base_url": "https://openrouter.ai/api/v1",
        "default_model": "google/gemini-2.5-flash",
        "suggested_models": [
            "google/gemini-2.5-flash",
            "deepseek/deepseek-chat-v3-0324",
            "openai/gpt-4o-mini",
            "anthropic/claude-3.5-sonnet",
        ],
        "requires_base_url": False,
    },
    "openai": {
        "id": "openai",
        "name": "OpenAI API",
        "default_base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "suggested_models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
        "requires_base_url": False,
    },
    "deepseek": {
        "id": "deepseek",
        "name": "DeepSeek API",
        "default_base_url": "https://api.deepseek.com/v1",
        "default_model": "deepseek-chat",
        "suggested_models": ["deepseek-chat", "deepseek-reasoner"],
        "requires_base_url": False,
    },
    "custom_openai": {
        "id": "custom_openai",
        "name": "Другой OpenAI-совместимый API",
        "default_base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "suggested_models": [],
        "requires_base_url": True,
    },
}


class AIConfigError(RuntimeError):
    """Ошибка отсутствия конфигурации ИИ-провайдера на сервере."""


class BaseAIProvider(ABC):
    provider_name: str
    model_name: str

    @abstractmethod
    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.4,
        max_tokens: Optional[int] = None,
    ) -> str:
        """Отправляет запрос в ИИ и возвращает текстовый ответ модели."""

    @abstractmethod
    async def generate_json(self, system_prompt: str, user_prompt: str) -> Dict[str, Any]:
        """Отправляет запрос в ИИ и возвращает распарсенный JSON-объект."""


def normalize_openai_base_url(base_url: str) -> str:
    """Нормализует базовый URL (убирает хвостовой / и случайно вставленный /chat/completions)."""
    clean = (base_url or "").strip().rstrip("/")
    for suffix in ("/chat/completions", "/completions"):
        if clean.lower().endswith(suffix):
            clean = clean[: -len(suffix)].rstrip("/")
    return clean


def _extract_json_object(raw_text: str) -> Dict[str, Any]:
    text = (raw_text or "").strip()
    if not text:
        raise ValueError("ИИ вернул пустой ответ")
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Ответ ИИ не содержит корректный JSON-объект")
    return json.loads(text[start : end + 1])


def _extract_http_error_message(resp: httpx.Response) -> str:
    """Извлекает понятное сообщение об ошибке из JSON/текста ответа провайдера."""
    try:
        payload = resp.json()
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict):
                msg = err.get("message") or err.get("status") or str(err)
                code = err.get("code") or err.get("type")
                return f"{msg} ({code})" if code else str(msg)
            if isinstance(err, str):
                return err
            if payload.get("message"):
                return str(payload["message"])
    except Exception:
        pass
    text = (resp.text or "").strip()
    return text[:260] if text else f"HTTP {resp.status_code}"


class GeminiAIProvider(BaseAIProvider):
    def __init__(self, api_key: str, model: str, timeout_sec: int = 90):
        self.provider_name = "gemini"
        self.api_key = api_key.strip()
        clean_model = (model or "gemini-2.5-flash").strip()
        if clean_model.startswith("models/"):
            clean_model = clean_model[len("models/") :]
        self.model_name = clean_model
        self.timeout_sec = timeout_sec

    async def _call_gemini(
        self,
        system_prompt: str,
        user_prompt: str,
        json_mode: bool = False,
        temperature: float = 0.35,
        max_tokens: Optional[int] = None,
    ) -> str:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model_name}:generateContent"
        )
        gen_cfg: Dict[str, Any] = {"temperature": temperature}
        if json_mode:
            gen_cfg["responseMimeType"] = "application/json"
        if max_tokens:
            gen_cfg["maxOutputTokens"] = max_tokens

        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": gen_cfg,
        }
        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.post(
                url,
                params={"key": self.api_key},
                json=payload,
                headers={"Content-Type": "application/json"},
            )
            if resp.status_code >= 400:
                raise httpx.HTTPStatusError(
                    _extract_http_error_message(resp),
                    request=resp.request,
                    response=resp,
                )
            data = resp.json()

        candidates = data.get("candidates") or []
        if not candidates:
            block_reason = (data.get("promptFeedback") or {}).get("blockReason")
            if block_reason:
                raise RuntimeError(f"Gemini заблокировал запрос (причина: {block_reason})")
            raise RuntimeError("Gemini API не вернул вариантов ответа")
        parts = (candidates[0].get("content") or {}).get("parts") or []
        return "".join(p.get("text", "") for p in parts)

    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.4,
        max_tokens: Optional[int] = None,
    ) -> str:
        return await self._call_gemini(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            json_mode=False,
            temperature=temperature,
            max_tokens=max_tokens,
        )

    async def generate_json(self, system_prompt: str, user_prompt: str) -> Dict[str, Any]:
        raw_text = await self._call_gemini(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            json_mode=True,
            temperature=0.35,
        )
        return _extract_json_object(raw_text)


class OpenAICompatibleProvider(BaseAIProvider):
    def __init__(
        self,
        provider_name: str,
        api_key: str,
        model: str,
        base_url: str,
        timeout_sec: int = 90,
    ):
        self.provider_name = provider_name
        self.api_key = api_key.strip()
        self.model_name = (model or "gpt-4o-mini").strip()
        self.base_url = normalize_openai_base_url(base_url)
        self.timeout_sec = timeout_sec

    def _build_headers(self) -> Dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        if self.provider_name == "openrouter":
            headers["HTTP-Referer"] = "https://animesoul.app"
            headers["X-Title"] = "AnimeSoul 4.0"
        return headers

    async def _call_chat(
        self,
        system_prompt: str,
        user_prompt: str,
        json_mode: bool = False,
        temperature: float = 0.35,
        max_tokens: Optional[int] = None,
    ) -> str:
        url = f"{self.base_url}/chat/completions"
        headers = self._build_headers()
        payload: Dict[str, Any] = {
            "model": self.model_name,
            "temperature": temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        if max_tokens:
            payload["max_tokens"] = max_tokens

        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.post(url, json=payload, headers=headers)
            # Некоторые OpenAI-совместимые модели (Claude, Llama, reasoning-модели) не поддерживают response_format
            if resp.status_code == 400 and json_mode:
                err_txt = _extract_http_error_message(resp).lower()
                if "response_format" in err_txt or "json_object" in err_txt or "unsupported" in err_txt:
                    payload.pop("response_format", None)
                    resp = await client.post(url, json=payload, headers=headers)

            if resp.status_code >= 400:
                raise httpx.HTTPStatusError(
                    _extract_http_error_message(resp),
                    request=resp.request,
                    response=resp,
                )
            data = resp.json()

        choices = data.get("choices") or []
        if not choices:
            raise RuntimeError("ИИ-провайдер не вернул вариантов ответа")
        content = (choices[0].get("message") or {}).get("content") or ""
        if isinstance(content, list):
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        return str(content)

    async def generate_text(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.4,
        max_tokens: Optional[int] = None,
    ) -> str:
        return await self._call_chat(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            json_mode=False,
            temperature=temperature,
            max_tokens=max_tokens,
        )

    async def generate_json(self, system_prompt: str, user_prompt: str) -> Dict[str, Any]:
        raw_text = await self._call_chat(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            json_mode=True,
            temperature=0.35,
        )
        return _extract_json_object(raw_text)


def build_provider(provider_id: str, api_key: str, model: str, base_url: Optional[str] = None) -> BaseAIProvider:
    meta = PROVIDER_CATALOG.get(provider_id)
    if not meta:
        raise AIConfigError(f"Неизвестный провайдер: {provider_id}")
    if provider_id == "gemini":
        return GeminiAIProvider(api_key=api_key, model=model or meta["default_model"], timeout_sec=settings.ai_timeout_sec)
    resolved_url = (base_url or meta["default_base_url"]).strip()
    return OpenAICompatibleProvider(
        provider_name=provider_id,
        api_key=api_key,
        model=model or meta["default_model"],
        base_url=resolved_url,
        timeout_sec=settings.ai_timeout_sec,
    )


def get_active_db_provider_record() -> Optional[AIProviderSettingRecord]:
    db = SessionLocal()
    try:
        return (
            db.query(AIProviderSettingRecord)
            .filter(AIProviderSettingRecord.is_active == True)  # noqa: E712
            .first()
        )
    except Exception:
        return None
    finally:
        db.close()


def get_ai_provider() -> BaseAIProvider:
    # 1. Сначала проверяем активного провайдера, сохранённого в зашифрованной БД
    rec = get_active_db_provider_record()
    if rec and rec.encrypted_api_key:
        plain_key = decrypt_secret(rec.encrypted_api_key)
        if plain_key:
            return build_provider(
                provider_id=rec.provider_id,
                api_key=plain_key,
                model=rec.active_model,
                base_url=rec.base_url,
            )

    # 2. Фоллбэк на переменные окружения Render / .env
    if settings.is_ai_configured:
        pid = settings.ai_provider
        if pid == "openai_compatible":
            pid = "custom_openai"
        return build_provider(
            provider_id=pid,
            api_key=settings.ai_api_key,
            model=settings.ai_model,
            base_url=settings.ai_base_url,
        )

    raise AIConfigError(
        "ИИ-провайдер не подключён. Добавьте API-ключ в разделе «Настройки ИИ» или задайте переменную окружения AI_API_KEY на сервере."
    )


async def test_provider_connection(
    provider_id: str,
    api_key: str,
    model: str,
    base_url: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Выполняет настоящий комплексный тест подключения к ИИ-провайдеру:
      - проверка наличия ключа;
      - реальный минимальный запрос к API провайдера;
      - проверка валидности API-ключа;
      - проверка доступности выбранной модели;
      - подробная диагностика ошибки при сбое.
    """
    meta = PROVIDER_CATALOG.get(provider_id)
    provider_name = meta["name"] if meta else provider_id
    started = time.monotonic()

    if not api_key or not api_key.strip():
        return {
            "ok": False,
            "status": "error",
            "status_label_ru": "Ошибка подключения",
            "provider_id": provider_id,
            "provider_name": provider_name,
            "model": model,
            "latency_ms": 0,
            "checks": {
                "server_online": True,
                "has_api_key": False,
                "provider_connected": False,
                "api_key_valid": False,
                "model_available": False,
            },
            "error_code": "missing_key",
            "error_details": "API-ключ не задан на сервере и не передан в запросе.",
            "message": "Ошибка подключения: отсутствует API-ключ для выбранного провайдера.",
        }

    try:
        provider = build_provider(
            provider_id=provider_id,
            api_key=api_key,
            model=model,
            base_url=base_url,
        )
        reply = await provider.generate_text(
            system_prompt="Ответь одним словом: OK",
            user_prompt="Проверка соединения AnimeSoul 4.0",
            temperature=0.0,
            max_tokens=16,
        )
        latency_ms = int((time.monotonic() - started) * 1000)
        if reply and reply.strip():
            return {
                "ok": True,
                "status": "connected",
                "status_label_ru": "Провайдер подключён",
                "provider_id": provider_id,
                "provider_name": provider_name,
                "model": provider.model_name,
                "latency_ms": latency_ms,
                "checks": {
                    "server_online": True,
                    "has_api_key": True,
                    "provider_connected": True,
                    "api_key_valid": True,
                    "model_available": True,
                },
                "error_code": None,
                "error_details": None,
                "message": f"Провайдер подключён · API-ключ действителен · Модель «{provider.model_name}» доступна ({latency_ms} мс)",
            }
        return {
            "ok": False,
            "status": "error",
            "status_label_ru": "Ошибка подключения",
            "provider_id": provider_id,
            "provider_name": provider_name,
            "model": provider.model_name,
            "latency_ms": latency_ms,
            "checks": {
                "server_online": True,
                "has_api_key": True,
                "provider_connected": False,
                "api_key_valid": True,
                "model_available": False,
            },
            "error_code": "empty_response",
            "error_details": "Провайдер вернул пустой ответ на тестовый запрос.",
            "message": "Ошибка подключения: модель вернула пустой ответ.",
        }

    except httpx.HTTPStatusError as exc:
        latency_ms = int((time.monotonic() - started) * 1000)
        status_code = exc.response.status_code if exc.response is not None else 0
        raw_err = str(exc)[:300]
        lower_err = raw_err.lower()

        api_key_valid = True
        model_available = False
        error_code = "provider_error"
        human_reason = f"Ответ провайдера (HTTP {status_code}): {raw_err}"

        if status_code in (401, 403) or "api_key_invalid" in lower_err or "invalid api key" in lower_err or "unauthorized" in lower_err:
            api_key_valid = False
            model_available = False
            error_code = "invalid_api_key"
            human_reason = f"API-ключ недействителен или отклонён провайдером (HTTP {status_code}): {raw_err}"
        elif status_code == 404 or ("model" in lower_err and ("not found" in lower_err or "does not exist" in lower_err or "not supported" in lower_err or "invalid" in lower_err)):
            api_key_valid = True
            model_available = False
            error_code = "model_not_found"
            human_reason = f"API-ключ принят, но выбранная модель «{model}» недоступна (HTTP {status_code}): {raw_err}"
        elif status_code in (402, 429) or "quota" in lower_err or "insufficient" in lower_err or "rate limit" in lower_err:
            api_key_valid = True
            model_available = True
            error_code = "quota_exceeded"
            human_reason = f"Превышен лимит или недостаточно баланса у провайдера (HTTP {status_code}): {raw_err}"

        return {
            "ok": False,
            "status": "error",
            "status_label_ru": "Ошибка подключения",
            "provider_id": provider_id,
            "provider_name": provider_name,
            "model": model,
            "latency_ms": latency_ms,
            "checks": {
                "server_online": True,
                "has_api_key": True,
                "provider_connected": False,
                "api_key_valid": api_key_valid,
                "model_available": model_available,
            },
            "error_code": error_code,
            "error_details": raw_err,
            "message": human_reason,
        }

    except httpx.RequestError as exc:
        latency_ms = int((time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "status": "error",
            "status_label_ru": "Ошибка подключения",
            "provider_id": provider_id,
            "provider_name": provider_name,
            "model": model,
            "latency_ms": latency_ms,
            "checks": {
                "server_online": True,
                "has_api_key": True,
                "provider_connected": False,
                "api_key_valid": False,
                "model_available": False,
            },
            "error_code": "network_error",
            "error_details": str(exc)[:300],
            "message": f"Сетевая ошибка при обращении к API провайдера (проверьте Base URL): {str(exc)[:220]}",
        }

    except Exception as exc:
        latency_ms = int((time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "status": "error",
            "status_label_ru": "Ошибка подключения",
            "provider_id": provider_id,
            "provider_name": provider_name,
            "model": model,
            "latency_ms": latency_ms,
            "checks": {
                "server_online": True,
                "has_api_key": True,
                "provider_connected": False,
                "api_key_valid": False,
                "model_available": False,
            },
            "error_code": "unknown_error",
            "error_details": str(exc)[:300],
            "message": f"Ошибка подключения: {str(exc)[:240]}",
        }


async def fetch_openrouter_models(api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """Загружает актуальный список моделей OpenRouter через сервер."""
    headers = {"Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get("https://openrouter.ai/api/v1/models", headers=headers)
        resp.raise_for_status()
        data = (resp.json() or {}).get("data") or []
    models = []
    for m in data[:120]:
        mid = m.get("id")
        if mid:
            models.append(
                {
                    "id": mid,
                    "name": m.get("name") or mid,
                    "context_length": m.get("context_length") or 0,
                }
            )
    return models
