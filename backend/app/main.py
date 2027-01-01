import logging
import re
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.api import agent, approvals, audit, auth, crm, dashboard, demo, documents, intelligence, skills
from app.core.config import settings
from app.core.database import AsyncSessionLocal, check_database_readiness, engine
from app.db.init_db import init_models, seed_data
from app.providers.base import ProviderUnavailableError
from app.providers.factory import configured_provider

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_SECRET_LOG_RE = re.compile(r"(nvapi-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{16,})")


class _SecretRedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
            redacted = _SECRET_LOG_RE.sub("[REDACTED]", msg)
            if redacted != msg:
                record.msg = redacted
                record.args = ()
        except Exception:
            pass
        return True


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
logger = logging.getLogger("docuflow")
logging.getLogger().addFilter(_SecretRedactionFilter())


@asynccontextmanager
async def lifespan(app: FastAPI):
    issues = settings.production_config_issues()
    if issues:
        logger.warning("Startup configuration issue detected: %s", issues[0])
    elif engine is not None and AsyncSessionLocal is not None:
        try:
            logger.info("Initializing DocuFlow AI Agent OS database...")
            await init_models()
            async with AsyncSessionLocal() as session:
                await seed_data(session)
            logger.info("DocuFlow database initialized successfully.")
        except Exception as exc:
            logger.error("Database initialization deferred (%s)", type(exc).__name__)
    yield
    logger.info("DocuFlow application shutting down.")


_is_prod = settings.is_production_runtime
app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Document-based workflows with human approval and verified CRM execution.",
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Organization-Id", "X-Request-ID"],
)

_MAX_JSON_BODY_BYTES = 2 * 1024 * 1024  # 2 MB for non-upload routes


@app.middleware("http")
async def security_and_request_id_middleware(request: Request, call_next):
    raw_req_id = (request.headers.get("X-Request-ID") or "").strip()
    request_id = raw_req_id if _REQUEST_ID_RE.match(raw_req_id) else str(uuid.uuid4())
    request.state.request_id = request_id

    # Guard against oversized request payloads before reading body
    content_length_hdr = request.headers.get("content-length")
    if content_length_hdr and content_length_hdr.isdigit():
        max_bytes = (
            (settings.MAX_UPLOAD_SIZE_MB + 2) * 1024 * 1024
            if request.url.path == "/api/documents/upload"
            else _MAX_JSON_BODY_BYTES
        )
        if int(content_length_hdr) > max_bytes:
            return JSONResponse(
                status_code=413,
                content={"detail": "Request payload exceeds the maximum allowed size.", "request_id": request_id},
            )

    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    if settings.is_production_runtime:
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    return response


@app.exception_handler(SQLAlchemyError)
async def database_exception_handler(request: Request, exc: SQLAlchemyError):
    req_id = getattr(request.state, "request_id", None)
    logger.error(
        "Database error %s on %s %s request_id=%s",
        type(exc).__name__,
        request.method,
        request.url.path,
        req_id,
    )
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Database service is temporarily unavailable.",
            "request_id": req_id,
        },
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    req_id = getattr(request.state, "request_id", None)
    logger.error(
        "Unhandled %s on %s %s request_id=%s",
        type(exc).__name__,
        request.method,
        request.url.path,
        req_id,
    )
    return JSONResponse(
        status_code=500,
        content={
            "detail": "An internal server error occurred. Technical logs have been recorded safely.",
            "request_id": req_id,
        },
    )


@app.exception_handler(ProviderUnavailableError)
async def unavailable_provider(request: Request, exc: ProviderUnavailableError):
    return JSONResponse(
        status_code=503,
        content={"detail": str(exc), "request_id": getattr(request.state, "request_id", None)},
    )


app.include_router(auth.router)
app.include_router(crm.router)
app.include_router(documents.router)
app.include_router(agent.router)
app.include_router(approvals.router)
app.include_router(skills.router)
app.include_router(audit.router)
app.include_router(dashboard.router)
app.include_router(demo.router)
app.include_router(intelligence.router)


def _health_payload():
    provider = configured_provider()
    return {
        "status": "alive",
        "app": settings.APP_NAME,
        "ai_provider": provider["name"],
        "model": provider["model"],
        "ai_status": provider["status"],
        "guest_demo_enabled": settings.ALLOW_GUEST_DEMO,
    }


@app.get("/health", tags=["Health"])
@app.get("/api/health", tags=["Health"])
async def health_check(request: Request):
    return {
        **_health_payload(),
        "request_id": getattr(request.state, "request_id", None),
    }


@app.get("/api/ready", tags=["Health"])
async def readiness_check(request: Request):
    db_status = await check_database_readiness()
    provider = configured_provider()
    payload = {
        "ready": db_status["ready"],
        "database": db_status,
        "ai_provider": {
            "name": provider["name"],
            "model": provider["model"],
            "status": provider["status"],
        },
        "guest_demo_enabled": settings.ALLOW_GUEST_DEMO,
        "request_id": getattr(request.state, "request_id", None),
    }
    status_code = 200 if db_status["ready"] else 503
    return JSONResponse(status_code=status_code, content=payload)
