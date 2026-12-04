import secrets
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BACKEND.parent / ".env", BACKEND / ".env"),
        env_file_encoding="utf-8", extra="ignore", hide_input_in_errors=True,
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
    DEMO_SAMPLE_COUNT: int = Field(100, ge=1, le=100)
    ALLOW_DEMO_SEED: bool = False

    @model_validator(mode="after")
    def validate_environment(self):
        if not self.REQUIRE_APPROVAL_FOR_WRITES:
            raise ValueError("REQUIRE_APPROVAL_FOR_WRITES must be enabled.")
        weak_secret = (
            len(self.APP_SECRET_KEY) < 32
            or self.APP_SECRET_KEY.startswith(("change_this", "docuflow_super_secret"))
        )
        if self.APP_ENV == "production":
            if weak_secret:
                raise ValueError("Production requires a private APP_SECRET_KEY of at least 32 characters.")
            if "*" in self.cors_origins:
                raise ValueError("Production requires explicit ALLOWED_ORIGINS.")
            if self.AI_PROVIDER == "deterministic":
                raise ValueError("The deterministic provider is available only in test or development.")
        elif weak_secret:
            self.APP_SECRET_KEY = secrets.token_urlsafe(48)
        return self

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]


settings = Settings()
