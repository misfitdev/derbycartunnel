from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration sourced from environment variables."""

    app_name: str = "Pinewood CFD Lab"
    api_prefix: str = "/api"
    upload_dir: Path = Path("app_data/uploads")
    max_file_size_mb: int = 25
    default_air_density: float = 1.225  # kg/m^3 at sea level
    default_wind_speed: float = 10.0  # m/s baseline for drag computation

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="allow")

    @property
    def max_file_size_bytes(self) -> int:
        return self.max_file_size_mb * 1024 * 1024


settings = Settings()
settings.upload_dir.mkdir(parents=True, exist_ok=True)
