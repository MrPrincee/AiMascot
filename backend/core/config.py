from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class GeminiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: SecretStr
    gemini_model: str = "gemini-4-live"
    knowledge_topics: list[str] = []


class AiMascotQdrantSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    qdrant_url_aimascot: str
    qdrant_api_key_aimascot: SecretStr
    qdrant_collection_aimascot: str
