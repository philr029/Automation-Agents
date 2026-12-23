"""Settings. Every value comes from the environment; see .env.example."""
from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="BF_", extra="ignore")
    environment: str = "development"
    database_url: SecretStr
    web_origin: str = "http://localhost:3000"
    api_public_url: str = "http://127.0.0.1:8000"
    database_dir: Path = ROOT / "database"
    content_dir: Path = ROOT / "packages" / "content"

    # Supabase Auth. Set jwt_secret for legacy HS256 projects, otherwise the JWKS endpoint is used.
    supabase_url: str = "http://127.0.0.1:54330"
    auth_path: str = "/auth/v1"
    jwt_secret: SecretStr | None = None
    service_role_key: SecretStr | None = None
    signing_key: SecretStr  # signs short-lived upload and download links

    storage: str = "local"  # local | r2
    storage_dir: Path = ROOT / ".local" / "storage"
    r2_endpoint: str | None = None
    r2_bucket: str | None = None
    r2_access_key_id: SecretStr | None = None
    r2_secret_access_key: SecretStr | None = None
    max_upload_bytes: int = 50 * 1024 * 1024

    anthropic_api_key: SecretStr | None = None
    anthropic_model: str = "claude-opus-5-6"
    openai_api_key: SecretStr | None = None
    openai_model: str | None = None
    openai_input_usd_per_mtok: float | None = None
    openai_output_usd_per_mtok: float | None = None
    nvd_api_key: SecretStr | None = None
    smtp_url: SecretStr | None = None
    mail_from: str | None = None
    run_worker_in_api: bool = False

    @property
    def auth_url(self) -> str:
        return self.supabase_url.rstrip("/") + self.auth_path


@lru_cache
def settings() -> Settings:
    return Settings()
