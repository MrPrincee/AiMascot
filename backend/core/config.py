from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class GeminiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: SecretStr
    gemini_model: str = "gemini-4-live"

class QdrantSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    qdrant_url: str
    qdrant_api_key: SecretStr
    qdrant_collection: str
    qdrant_vector_name: str = "dense"
    qdrant_embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    qdrant_text_field: str = "content"
    qdrant_sparse_vector_name: str = "bm25"
    qdrant_sparse_embedding_model: str = "Qdrant/bm25"


class AiMascotQdrantSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    qdrant_url_aimascot: str
    qdrant_api_key_aimascot: SecretStr
    qdrant_collection_aimascot: str
