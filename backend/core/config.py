from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class GeminiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: SecretStr
    gemini_model: str = "gemini-4-live"


class AiMascotQdrantSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    qdrant_url_aimascot: str
    qdrant_api_key_aimascot: SecretStr
    qdrant_collection_bao: str = "aimascot_bao"
    qdrant_collection_tiko: str = "aimascot_tiko"