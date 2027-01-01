import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import normalize_database_url
from app.core.security import create_access_token
from app.db.init_db import init_models, seed_data
from app.db.models import User


@pytest.mark.asyncio
async def test_registration_duplicate_login_invalid_and_expired_jwt(client: AsyncClient, db_session: AsyncSession):
    # 1. Valid registration with uppercase email normalizes cleanly
    reg = await client.post(
        "/api/auth/register",
        json={
            "email": "CaseTest@Example.com",
            "full_name": "Case Tester",
            "password": "Password123!",
            "organization_name": "Case Org",
        },
    )
    assert reg.status_code == 200, reg.text
    assert reg.json()["user"]["email"] == "casetest@example.com"

    # 2. Duplicate registration returns 409 Conflict (even with different casing)
    dup = await client.post(
        "/api/auth/register",
        json={
            "email": "casetest@example.com",
            "full_name": "Duplicate User",
            "password": "Password123!",
            "organization_name": "Other Org",
        },
    )
    assert dup.status_code == 409

    # 3. Invalid email fails validation cleanly with 422
    bad_email = await client.post(
        "/api/auth/register",
        json={
            "email": "not-an-email",
            "full_name": "Bad Email",
            "password": "Password123!",
            "organization_name": "Org",
        },
    )
    assert bad_email.status_code == 422

    # 4. Correct login returns 200 and /me succeeds
    ok_login = await client.post(
        "/api/auth/login",
        json={"email": "CASETEST@example.com", "password": "Password123!"},
    )
    assert ok_login.status_code == 200
    token = ok_login.json()["access_token"]
    org_id = ok_login.json()["active_organization_id"]

    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}", "X-Organization-Id": org_id})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "casetest@example.com"

    # 5. Incorrect password returns 401
    bad_pw = await client.post(
        "/api/auth/login",
        json={"email": "casetest@example.com", "password": "WrongPassword999"},
    )
    assert bad_pw.status_code == 401

    # 6. Disabled user returns 403
    user = await db_session.scalar(select(User).where(User.email == "casetest@example.com"))
    user.is_active = False
    await db_session.commit()
    disabled = await client.post(
        "/api/auth/login",
        json={"email": "casetest@example.com", "password": "Password123!"},
    )
    assert disabled.status_code == 403

    # 7. Expired JWT returns 401
    expired_token = create_access_token({"sub": user.id, "email": user.email}, expires_delta=timedelta(minutes=-5))
    exp_res = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert exp_res.status_code == 401


@pytest.mark.asyncio
async def test_auth_and_readiness_without_ai_credentials(client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "AI_PROVIDER", "nvidia_nim")
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", "")
    monkeypatch.setattr(settings, "NVIDIA_MODEL", "")
    monkeypatch.setattr(settings, "NEBIUS_API_KEY", "")
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    health = await client.get("/api/health")
    assert health.status_code == 200
    assert health.headers.get("X-Request-ID")
    assert health.json()["status"] == "alive"

    # Auth and demo must work even with unconfigured AI keys
    reg = await client.post(
        "/api/auth/register",
        json={
            "email": "noai@example.com",
            "full_name": "No AI Key User",
            "password": "Password123!",
            "organization_name": "Offline Auth Org",
        },
    )
    assert reg.status_code == 200
    headers = {
        "Authorization": f"Bearer {reg.json()['access_token']}",
        "X-Organization-Id": reg.json()["active_organization_id"],
    }
    dash = await client.get("/api/dashboard/metrics", headers=headers)
    assert dash.status_code == 200
    assert dash.json()["ai_provider"]["status"] == "unconfigured"


@pytest.mark.asyncio
async def test_two_simultaneous_guest_demo_sessions_are_isolated(client: AsyncClient):
    s1 = await client.post("/api/demo/session")
    s2 = await client.post("/api/demo/session")
    assert s1.status_code == 200, s1.text
    assert s2.status_code == 200, s2.text

    d1, d2 = s1.json(), s2.json()
    assert d1["active_organization_id"] != d2["active_organization_id"]
    assert d1["user"]["id"] != d2["user"]["id"]

    h1 = {"Authorization": f"Bearer {d1['access_token']}", "X-Organization-Id": d1["active_organization_id"]}
    h2 = {"Authorization": f"Bearer {d2['access_token']}", "X-Organization-Id": d2["active_organization_id"]}

    # Guest 1 creates a private lead inside their isolated workspace
    created = await client.post(
        "/api/crm/leads",
        json={"contact_name": "Guest One Private Lead"},
        headers=h1,
    )
    assert created.status_code == 200
    lead_id = created.json()["id"]

    # Guest 2 cannot see or access Guest 1's lead
    cross = await client.get(f"/api/crm/leads/{lead_id}", headers=h2)
    assert cross.status_code == 404


def test_postgres_url_normalization():
    import ssl

    url1, args1 = normalize_database_url(
        "postgres://user:pass@ep-cool-123.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert url1 == "postgresql+asyncpg://user:pass@ep-cool-123.neon.tech/neondb"
    assert isinstance(args1["ssl"], ssl.SSLContext)

    url2, args2 = normalize_database_url("postgresql://user:pass@db.supabase.co:5432/postgres?sslmode=verify-full")
    assert url2 == "postgresql+asyncpg://user:pass@db.supabase.co:5432/postgres"
    assert isinstance(args2["ssl"], ssl.SSLContext)

    url3, args3 = normalize_database_url("postgresql://user:pass@localhost:5432/docuflow?sslmode=disable")
    assert url3 == "postgresql+asyncpg://user:pass@localhost:5432/docuflow"
    assert args3["ssl"] is False


@pytest.mark.asyncio
async def test_production_guard_returns_503_when_misconfigured(client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "APP_SECRET_KEY", "")
    monkeypatch.setattr(settings, "DATABASE_URL", "sqlite+aiosqlite:///./docuflow.db")

    ready = await client.get("/api/ready")
    assert ready.status_code == 503
    assert ready.json()["ready"] is False

    reg = await client.post(
        "/api/auth/register",
        json={
            "email": "prod@example.com",
            "full_name": "Prod Test",
            "password": "Password123!",
            "organization_name": "Prod Org",
        },
    )
    assert reg.status_code == 503


@pytest.mark.asyncio
async def test_cold_start_initializes_fresh_sqlite_without_lifespan(tmp_path, monkeypatch):
    import app.core.database as db_mod

    fresh_db = tmp_path / "cold_start.db"
    fresh_engine = db_mod.create_async_engine(
        f"sqlite+aiosqlite:///{fresh_db}", connect_args={"check_same_thread": False}
    )
    fresh_session_maker = db_mod.async_sessionmaker(
        bind=fresh_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
    )

    monkeypatch.setattr(db_mod, "engine", fresh_engine)
    monkeypatch.setattr(db_mod, "AsyncSessionLocal", fresh_session_maker)
    monkeypatch.setattr(db_mod, "_engine_config_error", None)
    monkeypatch.setattr(db_mod, "_schema_initialized", False)
    monkeypatch.setattr(db_mod, "_init_lock", None)

    import app.db.init_db as init_mod
    monkeypatch.setattr(init_mod, "engine", fresh_engine)

    from app.main import app as real_app
    # Clear dependency override so app hits real get_db() -> ensure_database_ready() cold start
    prev_overrides = dict(real_app.dependency_overrides)
    real_app.dependency_overrides.clear()
    try:
        async with AsyncClient(transport=ASGITransport(app=real_app), base_url="http://test") as cold_client:
            res = await cold_client.post(
                "/api/auth/register",
                json={
                    "email": "coldstart@example.com",
                    "full_name": "Cold Starter",
                    "password": "Password123!",
                    "organization_name": "Cold Org",
                },
            )
            assert res.status_code == 200, res.text
            demo = await cold_client.post("/api/demo/session")
            assert demo.status_code == 200, demo.text
    finally:
        real_app.dependency_overrides.update(prev_overrides)
        await fresh_engine.dispose()


@pytest.mark.asyncio
async def test_repeated_init_is_idempotent(db_session: AsyncSession):
    await init_models()
    await seed_data(db_session)
    await init_models()
    await seed_data(db_session)


def test_alembic_upgrade_head_on_fresh_sqlite(tmp_path):
    backend_dir = Path(__file__).resolve().parents[1]
    mig_db = tmp_path / "alembic_verify.db"
    env = {"DATABASE_URL": f"sqlite+aiosqlite:///{mig_db}", "PATH": ""}
    import os
    merged_env = {**os.environ, **env}
    res = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(backend_dir),
        env=merged_env,
        capture_output=True,
        text=True,
    )
    assert res.returncode == 0, res.stderr + res.stdout
