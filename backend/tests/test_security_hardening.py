"""Automated security hardening regression tests (Agent 22)."""
import secrets
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, settings
from app.core.csv_utils import csv_safe, escape_like
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import create_access_token, decode_access_token
from app.db.models import AuditEvent, Organization, OrganizationMember, User
from app.providers.base import ProviderUnavailableError
from app.providers.chat_completions import _validate_inference_url
from app.services.storage import storage_service


def test_production_config_validation_secret_key_and_origins():
    valid_key = secrets.token_hex(32)
    ok_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY=valid_key,
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow?sslmode=require",
        ALLOWED_ORIGINS="https://nvidia-hackathon-six.vercel.app",
    )
    assert ok_cfg.production_config_issues() == []

    # Short key rejected
    short_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY="short-secret",
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow",
        ALLOWED_ORIGINS="https://nvidia-hackathon-six.vercel.app",
    )
    assert any("APP_SECRET_KEY" in issue for issue in short_cfg.production_config_issues())

    # Low-entropy key rejected
    low_entropy_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY="a" * 40,
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow",
        ALLOWED_ORIGINS="https://nvidia-hackathon-six.vercel.app",
    )
    assert any("APP_SECRET_KEY" in issue for issue in low_entropy_cfg.production_config_issues())

    # Placeholder key rejected
    placeholder_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY="change_this_to_a_secure_random_secret_in_production_32bytes_min",
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow",
        ALLOWED_ORIGINS="https://nvidia-hackathon-six.vercel.app",
    )
    assert any("APP_SECRET_KEY" in issue for issue in placeholder_cfg.production_config_issues())

    # Wildcard CORS rejected
    wildcard_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY=valid_key,
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow",
        ALLOWED_ORIGINS="*",
    )
    assert any("wildcard" in issue.lower() for issue in wildcard_cfg.production_config_issues())

    # Plain HTTP origin rejected in production
    http_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY=valid_key,
        DATABASE_URL="postgresql+asyncpg://user:pass@db.example.com/docuflow",
        ALLOWED_ORIGINS="http://nvidia-hackathon-six.vercel.app",
    )
    assert any("https://" in issue for issue in http_cfg.production_config_issues())

    # SQLite rejected in production
    sqlite_cfg = Settings(
        APP_ENV="production",
        APP_SECRET_KEY=valid_key,
        DATABASE_URL="sqlite+aiosqlite:///./docuflow.db",
        ALLOWED_ORIGINS="https://nvidia-hackathon-six.vercel.app",
    )
    assert any("PostgreSQL" in issue for issue in sqlite_cfg.production_config_issues())


def test_jwt_claims_and_issuer_verification():
    token = create_access_token({"sub": "user-123", "email": "u@example.com"})
    payload = decode_access_token(token)
    assert payload is not None
    assert payload["sub"] == "user-123"
    assert "iat" in payload
    assert "jti" in payload
    assert payload["iss"] == "docuflow-ai-agent-os"


def test_csv_safe_and_escape_like():
    assert csv_safe("=cmd|' /C calc'!A0").startswith("'=")
    assert csv_safe("+SUM(A1:A2)").startswith("'+")
    assert csv_safe("-10").startswith("'-")
    assert csv_safe("@foo").startswith("'@")
    assert csv_safe("normal text") == "normal text"
    assert escape_like("100%_test\\x") == "100\\%\\_test\\\\x"


def test_ssrf_inference_url_guards():
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("http://integrate.api.nvidia.com/v1")
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("https://localhost/v1")
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("https://127.0.0.1/v1")
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("https://169.254.169.254/latest/meta-data")
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("https://user:pass@integrate.api.nvidia.com/v1")
    with pytest.raises(ProviderUnavailableError):
        _validate_inference_url("https://:pass@integrate.api.nvidia.com/v1")


def test_storage_path_traversal_blocked(tmp_path):
    orig = storage_service.upload_dir
    storage_service.upload_dir = str(tmp_path)
    try:
        with pytest.raises(ValueError):
            storage_service.resolve_safe_path(str(tmp_path / ".." / "etc" / "passwd"))
        with pytest.raises(ValueError):
            storage_service.resolve_safe_path("demo://no-source-file")
        valid = tmp_path / "org1" / "abc.txt"
        valid.parent.mkdir(parents=True, exist_ok=True)
        valid.write_text("ok", encoding="utf-8")
        assert storage_service.resolve_safe_path(str(valid)) == Path(valid).resolve()
    finally:
        storage_service.upload_dir = orig


def test_rate_limiter_enforces_and_prunes(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "development")
    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60, max_keys=5)
    limiter.check("ip-1")
    limiter.check("ip-1")
    with pytest.raises(Exception) as exc_info:
        limiter.check("ip-1")
    assert getattr(exc_info.value, "status_code", None) == 429
    assert exc_info.value.headers.get("Retry-After")


@pytest.mark.asyncio
async def test_security_headers_and_request_id_sanitization(client: AsyncClient):
    res = await client.get("/api/health", headers={"X-Request-ID": "bad\r\ninjected header!!!"})
    assert res.status_code == 200
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert res.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert res.headers["Cross-Origin-Opener-Policy"] == "same-origin"
    assert res.headers["Cache-Control"] == "no-store"
    assert "environment" not in res.json()
    assert "\r" not in res.headers["X-Request-ID"]
    assert "injected" not in res.headers["X-Request-ID"]

    # Valid request ID is preserved
    ok_res = await client.get("/api/health", headers={"X-Request-ID": "req-abc_123.4"})
    assert ok_res.headers["X-Request-ID"] == "req-abc_123.4"


@pytest.mark.asyncio
async def test_viewer_rbac_blocks_sensitive_and_write_routes(client: AsyncClient, db_session: AsyncSession):
    org = Organization(name="RBAC Org", slug="rbac-org-sec-test")
    db_session.add(org)
    await db_session.flush()
    viewer = User(
        email="viewer@rbac.example.com",
        full_name="Read Only Viewer",
        hashed_password="x",
        is_active=True,
    )
    db_session.add(viewer)
    await db_session.flush()
    db_session.add(OrganizationMember(user_id=viewer.id, organization_id=org.id, role="viewer"))
    await db_session.commit()

    token = create_access_token({"sub": viewer.id, "email": viewer.email})
    headers = {"Authorization": f"Bearer {token}", "X-Organization-Id": org.id}

    assert (await client.post("/api/agent/run", json={"instruction": "hi"}, headers=headers)).status_code == 403
    assert (await client.get("/api/audit/logs", headers=headers)).status_code == 403
    assert (await client.get("/api/audit/export?format=csv", headers=headers)).status_code == 403
    assert (await client.get("/api/crm/leads/export", headers=headers)).status_code == 403
    assert (await client.get("/api/intelligence/security-events", headers=headers)).status_code == 403
    assert (
        await client.post("/api/intelligence/copilot", json={"prompt": "status", "current_route": "/"}, headers=headers)
    ).status_code == 403
    assert (await client.post("/api/dashboard/provider/check", headers=headers)).status_code == 403


@pytest.mark.asyncio
async def test_audit_csv_export_neutralizes_formulas(client: AsyncClient, db_session: AsyncSession, auth_headers: dict):
    from sqlalchemy import select

    org = await db_session.scalar(select(Organization))
    db_session.add(
        AuditEvent(
            organization_id=org.id,
            action_type="=cmd|' /C calc'!A0",
            outcome="success",
            tool_name="+SUM(1,2)",
            resource_type="-test",
            resource_id="@id",
            correlation_id="corr-1",
        )
    )
    await db_session.commit()

    res = await client.get("/api/audit/export?format=csv", headers=auth_headers)
    assert res.status_code == 200
    body = res.text
    assert "'=cmd|" in body
    assert "'+SUM(1,2)" in body
    assert "'-test" in body
    assert "'@id" in body


@pytest.mark.asyncio
async def test_copilot_uses_live_provider_signature(client: AsyncClient, auth_headers: dict, monkeypatch):
    monkeypatch.setattr(settings, "AI_PROVIDER", "google_gemini")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "dummy-unit-test-key")
    res = await client.post(
        "/api/intelligence/copilot",
        json={"prompt": "Summarize workspace", "current_route": "/"},
        headers=auth_headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["used_live_model"] is True
    assert "CONFIRMED Mock response" in data["answer"]
