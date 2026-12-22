from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
_DEFAULT_UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"


class Settings(BaseSettings):
    DATABASE_URL: str = "sqlite:///./buildflow_dev.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    PUBLIC_RATE_LIMIT_PER_MINUTE: int = 60
    RAZORPAY_KEY_ID: Optional[str] = None
    RAZORPAY_KEY_SECRET: Optional[str] = None
    UPLOAD_DIR: str = str(_DEFAULT_UPLOAD_DIR)
    SUPABASE_URL: Optional[str] = None
    SUPABASE_SERVICE_ROLE_KEY: Optional[str] = None
    SUPABASE_STORAGE_BUCKET: str = "project-ideas"
    ADMIN_PASSWORD: Optional[str] = None
    AUTH_SECRET: Optional[str] = None
    AUTH_TOKEN_TTL_HOURS: int = 168

    model_config = SettingsConfigDict(
        env_file=str(_DEFAULT_ENV_FILE) if _DEFAULT_ENV_FILE.exists() else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
