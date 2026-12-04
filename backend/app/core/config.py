from functools import lru_cache
from typing import Annotated, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

INSECURE_JWT_SECRET = "dev-insecure-jwt-secret-change-me-in-prod"  # noqa: S105 — dev/test only


class Settings(BaseSettings):
    """Application settings. All values come from environment variables."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: Literal["dev", "test", "prod"] = "dev"
    app_name: str = "TaskWave"

    database_url: str = "postgresql+asyncpg://taskwave:taskwave@localhost:5440/taskwave"
    redis_url: str = "redis://localhost:6380/0"

    jwt_secret: str = INSECURE_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 30
    # Realtime (ARCHITECTURE.md §9): clients ping every 20 s
    ws_auth_timeout_seconds: float = 5
    ws_idle_timeout_seconds: float = 45
    ws_access_recheck_seconds: float = 30
    ws_queue_size: int = 256
    presence_ttl_seconds: int = 60
    # Refresh token lifetime without "Remember me" (the cookie lives until the browser closes)
    session_refresh_ttl_hours: int = 24
    invitation_ttl_days: int = 7
    # bcrypt cost (lowered in tests for speed)
    bcrypt_rounds: int = 12

    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://localhost:8080",
    ]

    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_from: str = "TaskWave <no-reply@taskwave.local>"
    smtp_username: str | None = None
    smtp_password: str | None = None
    # STARTTLS for a real mail server; Mailpit in development speaks plain SMTP
    smtp_starttls: bool = False
    smtp_timeout_seconds: float = 10
    # Due-date reminders (FR-NTF-01): cards due within this many hours
    due_reminder_hours: int = 24
    frontend_url: str = "http://localhost:5173"

    log_level: str = "INFO"

    # Files: a docker volume in development and production
    upload_dir: str = "/data/uploads"
    max_attachment_bytes: int = 10 * 1024 * 1024
    max_avatar_bytes: int = 2 * 1024 * 1024
    max_attachments_per_card: int = 100

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @model_validator(mode="after")
    def _check_prod_secrets(self) -> "Settings":
        if self.app_env == "prod" and (
            self.jwt_secret == INSECURE_JWT_SECRET or len(self.jwt_secret) < 32
        ):
            raise ValueError("JWT_SECRET must be set to a random value of 32+ chars in prod")
        return self

    @property
    def is_prod(self) -> bool:
        return self.app_env == "prod"


@lru_cache
def get_settings() -> Settings:
    return Settings()
