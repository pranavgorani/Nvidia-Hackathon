import logging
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

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("docuflow")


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


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Document-based workflows with human approval and verified CRM execution.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def attach_request_id(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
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
        "environment": settings.APP_ENV,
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
