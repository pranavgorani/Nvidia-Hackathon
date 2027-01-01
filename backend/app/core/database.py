import asyncio
import logging
import ssl
from typing import Any, AsyncGenerator, Dict, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import HTTPException
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import declarative_base
from sqlalchemy.pool import NullPool

from app.core.config import settings

logger = logging.getLogger(__name__)

REQUIRED_TABLES = {
    "users",
    "organizations",
    "organization_members",
    "crm_contacts",
    "crm_leads",
    "crm_properties",
    "crm_tasks",
    "crm_activities",
    "crm_notes",
    "documents",
    "document_extractions",
    "document_extraction_revisions",
    "skills",
    "workflow_executions",
    "workflow_steps",
    "approval_requests",
    "audit_events",
    "execution_receipts",
    "idempotency_records",
}


def normalize_database_url(raw_url: str) -> Tuple[str, Dict[str, Any]]:
    """
    Normalizes PostgreSQL (Neon, Supabase, Vercel Postgres) and SQLite URLs
    into SQLAlchemy async-compatible driver URLs and engine connect_args.
    """
    url = (raw_url or "").strip()
    if not url:
        return "", {}

    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]
    elif url.startswith("postgresql+psycopg2://"):
        url = "postgresql+asyncpg://" + url[len("postgresql+psycopg2://"):]

    parsed = urlsplit(url)
    params = parse_qsl(parsed.query, keep_blank_values=True)
    connect_args: Dict[str, Any] = {}
    filtered_params = []

    explicit_ssl_disable = False
    for key, val in params:
        lower_key = key.lower()
        if lower_key == "sslmode":
            mode = val.lower()
            if mode == "disable":
                connect_args["ssl"] = False
                explicit_ssl_disable = True
            else:
                # Always verify server certificate and hostname for TLS Postgres connections
                connect_args["ssl"] = ssl.create_default_context()
        elif lower_key in ("channel_binding", "target_session_attrs"):
            continue
        else:
            filtered_params.append((key, val))

    if "ssl" not in connect_args and not explicit_ssl_disable and settings.is_production_runtime:
        connect_args["ssl"] = ssl.create_default_context()

    normalized = urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlencode(filtered_params), parsed.fragment)
    )
    return normalized, connect_args


def _build_engine() -> Tuple[AsyncEngine | None, str | None]:
    if settings.is_production_runtime and (
        not settings.DATABASE_URL or settings.DATABASE_URL.strip().lower().startswith("sqlite")
    ):
        return None, "Production requires a managed PostgreSQL DATABASE_URL (SQLite is disabled in production)."

    normalized_url, connect_args = normalize_database_url(settings.DATABASE_URL)
    if not normalized_url:
        return None, "DATABASE_URL is not configured."

    kwargs: Dict[str, Any] = {"echo": False}

    if normalized_url.startswith("sqlite"):
        if connect_args:
            kwargs["connect_args"] = connect_args
        return create_async_engine(normalized_url, **kwargs), None

    # Safe asyncpg timeouts + transaction-pooler compatibility
    connect_args.setdefault("timeout", 5)
    connect_args.setdefault("command_timeout", 15)
    if settings.is_serverless_runtime:
        connect_args.setdefault("statement_cache_size", 0)
        kwargs["poolclass"] = NullPool
    else:
        kwargs["pool_pre_ping"] = True
        kwargs["pool_recycle"] = 300
        kwargs["pool_size"] = 5
        kwargs["max_overflow"] = 10
        kwargs["pool_timeout"] = 10
    kwargs["connect_args"] = connect_args

    return create_async_engine(normalized_url, **kwargs), None


engine, _engine_config_error = _build_engine()

AsyncSessionLocal = (
    async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    if engine is not None
    else None
)

Base = declarative_base()

_init_lock: asyncio.Lock | None = None
_schema_initialized = False


def _get_init_lock() -> asyncio.Lock:
    global _init_lock
    if _init_lock is None:
        _init_lock = asyncio.Lock()
    return _init_lock


async def ensure_database_ready() -> None:
    """
    Verifies production configuration, ensures schema exists cleanly on cold
    serverless starts without relying exclusively on ASGI lifespan, and seeds skills.
    """
    global _schema_initialized

    issues = settings.production_config_issues()
    if issues:
        raise HTTPException(status_code=503, detail=issues[0])
    if _engine_config_error or engine is None or AsyncSessionLocal is None:
        raise HTTPException(status_code=503, detail=_engine_config_error or "Database engine unavailable.")

    if _schema_initialized:
        return

    async with _get_init_lock():
        if _schema_initialized:
            return
        from app.db.init_db import init_models, seed_data

        try:
            await init_models()
            async with AsyncSessionLocal() as session:
                await seed_data(session)
            _schema_initialized = True
        except Exception as exc:
            logger.error("Database initialization failed (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=503,
                detail="Required database service is unavailable or not migrated.",
            ) from exc


async def check_database_readiness() -> Dict[str, Any]:
    """
    Non-raising readiness probe checking config, SELECT 1, and required schema tables.
    """
    issues = settings.production_config_issues()
    if issues:
        return {"ready": False, "reason": issues[0], "tables_verified": False}
    if _engine_config_error or engine is None:
        return {"ready": False, "reason": _engine_config_error or "Database engine unavailable.", "tables_verified": False}

    try:
        async with asyncio.timeout(5):
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
                table_names = await conn.run_sync(lambda sync_conn: set(inspect(sync_conn).get_table_names()))
        missing = sorted(REQUIRED_TABLES - table_names)
        if missing:
            logger.warning("Database readiness missing tables: %s", ", ".join(missing))
            return {
                "ready": False,
                "reason": "Database schema migration is incomplete.",
                "tables_verified": False,
            }
        return {"ready": True, "tables_verified": True}
    except Exception as exc:
        logger.error("Database readiness check failed (%s)", type(exc).__name__)
        return {"ready": False, "reason": "Database connection failed.", "tables_verified": False}


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    await ensure_database_ready()
    assert AsyncSessionLocal is not None
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
