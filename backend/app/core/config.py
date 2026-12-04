import os
import secrets
import tempfile
from pathlib import Path
from typing import List, Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).resolve().parents[2]
DEV_SECRET_FILE = Path(tempfile.gettempdir()) / "docuflow_dev_secret.key"


def _local_dev_secret() -> str:
    try:
        if DEV_SECRET_FILE.exists():
            existing = DEV_SECRET_FILE.read_text(encoding="utf-8").strip()
            if len(existing) >= 32:
                return existing
        generated = secrets.token_urlsafe(48)
        DEV_SECRET_FILE.write_text(generated, encoding="utf-8")
        return generated
    except OSError:
        return secrets.token_urlsafe(48)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BACKEND.parent / ".env", BACKEND / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    APP_NAME: str = "DocuFlow AI Agent OS"
    APP_ENV: Literal["development", "test", "production"] = "development"
    APP_SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(1440, gt=0)
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    AI_PROVIDER: str = "nvidia_nim"
    NVIDIA_API_KEY: str = ""
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_MODEL: str = ""
    NEBIUS_API_KEY: str = ""
    NEBIUS_BASE_URL: str = "https://api.tokenfactory.nebius.com/v1"
    NEBIUS_MODEL: str = ""
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"

    DATABASE_URL: str = "sqlite+aiosqlite:///./docuflow.db"
    STORAGE_PATH: str = "./storage/uploads"
    MAX_UPLOAD_SIZE_MB: int = Field(25, gt=0)
    MAX_AGENT_TURNS: int = Field(15, gt=0)
    TOOL_EXECUTION_TIMEOUT_SECONDS: int = Field(45, gt=0)
    REQUIRE_APPROVAL_FOR_WRITES: bool = True
    APPROVAL_EXPIRY_HOURS: int = Field(24, gt=0)

    ALLOW_GUEST_DEMO: bool = True
    GUEST_DEMO_TTL_HOURS: int = Field(12, gt=0)
    GUEST_DEMO_INITIAL_LEADS: int = Field(15, ge=1, le=100)
    DEMO_SAMPLE_COUNT: int = Field(100, ge=1, le=100)
    ALLOW_DEMO_SEED: bool = False

    @property
    def is_production_runtime(self) -> bool:
        return self.APP_ENV == "production" or os.getenv("VERCEL_ENV") == "production"

    @property
    def is_serverless_runtime(self) -> bool:
        return os.getenv("VERCEL") == "1" or bool(os.getenv("VERCEL_ENV"))

    @property
    def has_valid_secret_key(self) -> bool:
        key = (self.APP_SECRET_KEY or "").strip()
        return len(key) >= 32 and not key.startswith(("change_this", "docuflow_super_secret"))

    def production_config_issues(self) -> List[str]:
        issues: List[str] = []
        if not self.is_production_runtime:
            return issues
        if not self.has_valid_secret_key:
            issues.append("APP_SECRET_KEY must be set to a private secret of at least 32 characters in production.")
        db_url = (self.DATABASE_URL or "").strip().lower()
        if not db_url or db_url.startswith("sqlite"):
            issues.append("Production requires a managed PostgreSQL DATABASE_URL (SQLite is not supported in production).")
        return issues

    @model_validator(mode="after")
    def validate_environment(self):
        if not self.REQUIRE_APPROVAL_FOR_WRITES:
            raise ValueError("REQUIRE_APPROVAL_FOR_WRITES must be enabled.")
        if not self.is_production_runtime and not self.has_valid_secret_key:
            self.APP_SECRET_KEY = _local_dev_secret()
        return self

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]


settings = Settings()
