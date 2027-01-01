import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import bcrypt
from fastapi import HTTPException
from jose import JWTError, jwt

from app.core.config import settings

ALGORITHM = "HS256"
TOKEN_ISSUER = "docuflow-ai-agent-os"
_DUMMY_BCRYPT_HASH = bcrypt.hashpw(b"docuflow-timing-guard-placeholder", bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or not hashed_password:
        return False
    password_bytes = plain_password.encode("utf-8")
    if len(password_bytes) > 72:
        return False
    try:
        return bcrypt.checkpw(password_bytes, hashed_password.encode("utf-8"))
    except ValueError:
        return False


def verify_dummy_password(plain_password: str) -> None:
    """Runs bcrypt against a precomputed dummy hash to equalize login timing."""
    verify_password(plain_password or "x", _DUMMY_BCRYPT_HASH)


def get_password_hash(password: str) -> str:
    password_bytes = password.encode("utf-8")
    if len(password_bytes) > 72:
        raise ValueError("Password exceeds the 72-byte limit.")
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password_bytes, salt).decode("utf-8")


def _require_signing_key() -> str:
    if (settings.is_production_runtime or settings.is_serverless_runtime) and not settings.has_valid_secret_key:
        raise HTTPException(
            status_code=503,
            detail="Authentication service is not configured (APP_SECRET_KEY missing or invalid).",
        )
    if not settings.APP_SECRET_KEY:
        raise HTTPException(
            status_code=503,
            detail="Authentication service is not configured.",
        )
    return settings.APP_SECRET_KEY


def create_access_token(data: Dict[str, Any], expires_delta: Optional[timedelta] = None) -> str:
    now = datetime.now(timezone.utc)
    to_encode = data.copy()
    expire = now + (expires_delta if expires_delta else timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({
        "exp": expire,
        "iat": now,
        "jti": str(uuid.uuid4()),
        "iss": TOKEN_ISSUER,
    })
    return jwt.encode(to_encode, _require_signing_key(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    key = _require_signing_key()
    try:
        payload = jwt.decode(
            token,
            key,
            algorithms=[ALGORITHM],
            issuer=TOKEN_ISSUER,
            options={"require_exp": True, "require_sub": True, "verify_iss": True},
        )
        return payload
    except JWTError:
        return None


def compute_payload_hash(payload: Any) -> str:
    """
    Computes a deterministic SHA-256 hash of a payload dictionary or object.
    Used for binding human approvals cryptographically to the exact proposed action.
    """
    canonical_json = json.dumps(payload, sort_keys=True, default=str)
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()
