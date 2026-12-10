from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Teacher LMS"
    environment: str = "development"
    api_prefix: str = "/api/v1"

    # Public URLs
    public_site_url: str = "http://localhost:3000"  # used in QR codes: {public_site_url}/verify/{uuid}
    public_api_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:3000"

    # Database / cache
    database_url: str = "postgresql+psycopg://lms:lms@localhost:5432/lms"
    redis_url: str = "redis://localhost:6379/0"
    celery_broker_url: str | None = None
    celery_eager: bool = False

    # Auth
    secret_key: str = "change-me-in-production"
    access_token_minutes: int = 30
    refresh_token_days: int = 14
    stream_token_minutes: int = 120

    # Storage: "minio" or "local"
    storage_backend: str = "minio"
    local_storage_dir: str = "/tmp/lms-storage"
    minio_endpoint: str = "localhost:9000"
    minio_public_endpoint: str | None = None  # host:port the browser can reach, for presigned URLs
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin"
    minio_secure: bool = False
    minio_public_secure: bool | None = None
    minio_bucket: str = "lms-files"
    presigned_minutes: int = 120

    # Video
    ffmpeg_bin: str = "ffmpeg"
    ffprobe_bin: str = "ffprobe"
    hls_renditions: str = "360,720,1080"
    heartbeat_interval_sec: int = 10
    default_min_watch_percent: int = 85

    # Certificates
    certificate_prefix: str = "PKM"

    # Telegram
    telegram_bot_token: str | None = None
    telegram_bot_username: str | None = None

    # Rate limits (requests per minute)
    rate_limit_login: int = 10
    rate_limit_quiz_submit: int = 30

    # Catalog cache
    catalog_cache_seconds: int = 60

    def model_post_init(self, __context) -> None:
        if self.environment == "production" and (self.secret_key == "change-me-in-production" or len(self.secret_key) < 32):
            raise ValueError("Production: SECRET_KEY kamida 32 belgili tasodifiy qiymat bo'lishi kerak")

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def rendition_heights(self) -> list[int]:
        return sorted(int(x) for x in self.hls_renditions.split(",") if x.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
