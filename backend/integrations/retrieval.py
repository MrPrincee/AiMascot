#for gemini embed

from typing import TypedDict

from google import genai
from google.genai import types
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from qdrant_client import QdrantClient, models

from backend.core.config import Settings

EMBEDDING_MODEL = "gemini-embedding-2"
VECTOR_NAME = "dense"


class AiMascotQdrantSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    qdrant_url_aimascot: str
    qdrant_api_key_aimascot: SecretStr
    qdrant_collection_aimascot: str


class Passage(TypedDict):
    point_id: int | str
    title: str
    text: str


def retrieve_passages(question: str) -> list[Passage]:
    question = question.strip()
    if not question:
        return []

    settings = AiMascotQdrantSettings()
    collection_name = settings.qdrant_collection_aimascot
    qdrant = QdrantClient(
        url=settings.qdrant_url_aimascot,
        api_key=settings.qdrant_api_key_aimascot.get_secret_value(),
    )

    try:
        collection = qdrant.get_collection(collection_name)
        vectors = collection.config.params.vectors

        if isinstance(vectors, dict) and VECTOR_NAME in vectors:
            vector_name = VECTOR_NAME
            dimensions = vectors[VECTOR_NAME].size
        elif isinstance(vectors, models.VectorParams):
            vector_name = None
            dimensions = vectors.size
        else:
            raise RuntimeError(
                f"Collection {collection_name!r} needs a default dense vector "
                f"or one named {VECTOR_NAME!r}."
            )

        with genai.Client(
            api_key=Settings().gemini_api_key.get_secret_value(),
        ) as gemini:
            response = gemini.models.embed_content(
                model=EMBEDDING_MODEL,
                contents=f"task: search result | query: {question}",
                config=types.EmbedContentConfig(
                    output_dimensionality=dimensions,
                ),
            )

        embeddings = response.embeddings or []
        if len(embeddings) != 1:
            raise RuntimeError("Gemini did not return exactly one query embedding.")

        vector = embeddings[0].values
        if vector is None or len(vector) != dimensions:
            raise RuntimeError("Gemini returned an unexpected vector size.")

        result = qdrant.query_points(
            collection_name=collection_name,
            query=vector,
            using=vector_name,
            limit=5,
            with_payload=["title", "content"],
        )

        passages: list[Passage] = []
        for point in result.points:
            payload = point.payload or {}
            title = payload.get("title")
            text = payload.get("content")

            if isinstance(title, str) and isinstance(text, str):
                passages.append({
                    "point_id": point.id,
                    "title": title,
                    "text": text,
                })

        return passages
    finally:
        qdrant.close()

#
#
#
# #for mini lm
#
# from typing import TypedDict
#
# from qdrant_client import QdrantClient, models
#
# from backend.core.config import QdrantSettings
#
#
# class Passage(TypedDict):
#     point_id: int | str
#     title: str
#     text: str
#
#
# def retrieve_passages(question: str) -> list[Passage]:
#     settings = QdrantSettings()
#     if not settings.qdrant_url or not settings.qdrant_api_key:
#         raise RuntimeError("Set QDRANT_URL and QDRANT_API_KEY in .env")
#
#     client = QdrantClient(
#         url=settings.qdrant_url,
#         api_key=settings.qdrant_api_key.get_secret_value(),
#         cloud_inference=True,
#     )
#     try:
#         result = client.query_points(
#             collection_name=settings.qdrant_collection,
#             prefetch=[
#                 models.Prefetch(
#                     query=models.Document(
#                         text=question,
#                         model=settings.qdrant_embedding_model,
#                     ),
#                     using=settings.qdrant_vector_name,
#                     limit=20,
#                 ),
#                 models.Prefetch(
#                     query=models.Document(
#                         text=question,
#                         model=settings.qdrant_sparse_embedding_model,
#                     ),
#                     using=settings.qdrant_sparse_vector_name,
#                     limit=20,
#                 ),
#             ],
#             query=models.RrfQuery(rrf=models.Rrf()),
#             limit=5,
#             with_payload=["title", settings.qdrant_text_field],
#         )
#
#         passages: list[Passage] = []
#         for point in result.points:
#             payload = point.payload or {}
#             title = payload.get("title")
#             text = payload.get(settings.qdrant_text_field)
#             if isinstance(title, str) and isinstance(text, str):
#                 passages.append({"point_id": point.id, "title": title, "text": text})
#
#         return passages
#     finally:
#         client.close()