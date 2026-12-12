"""
AnimeSoul 3.0 — Серверное шифрование API-ключей (Fernet AES + HMAC).
Ключи шифруются перед сохранением в базу данных и никогда не возвращаются
в браузер в открытом виде (только маскированное отображение).
"""

import base64
import hashlib
import os
from cryptography.fernet import Fernet, InvalidToken


def _get_fernet() -> Fernet:
    raw_secret = (
        os.getenv("ANIMESOUL_ENCRYPTION_KEY")
        or os.getenv("SECRET_KEY")
        or "animesoul-local-dev-change-in-render-env"
    )
    # Если передан готовый 32-байтный Fernet-ключ — используем напрямую,
    # иначе детерминированно выводим 32-байтный ключ через SHA-256.
    try:
        decoded = base64.urlsafe_b64decode(raw_secret.encode("utf-8"))
        if len(decoded) == 32:
            return Fernet(raw_secret.encode("utf-8"))
    except Exception:
        pass
    digest = hashlib.sha256(raw_secret.encode("utf-8")).digest()
    fernet_key = base64.urlsafe_b64encode(digest)
    return Fernet(fernet_key)


def encrypt_secret(plain_text: str) -> str:
    if not plain_text:
        return ""
    return _get_fernet().encrypt(plain_text.encode("utf-8")).decode("utf-8")


def decrypt_secret(cipher_text: str) -> str:
    if not cipher_text:
        return ""
    try:
        return _get_fernet().decrypt(cipher_text.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def mask_api_key(api_key: str) -> str:
    """Возвращает безопасную маску ключа (например, AIza••••••8xQ)."""
    clean = (api_key or "").strip()
    if not clean:
        return ""
    if len(clean) <= 8:
        return "•" * len(clean)
    return f"{clean[:4]}{'•' * 6}{clean[-4:]}"
