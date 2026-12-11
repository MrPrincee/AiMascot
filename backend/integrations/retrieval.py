import logging
from threading import Lock
from typing import Literal, TypedDict

from google import genai
from google.genai import types
from qdrant_client import QdrantClient, models

from backend.core.config import AiMascotQdrantSettings, GeminiSettings


logger = logging.getLogger(__name__)

EMBEDDING_MODEL = "gemini-embedding-2"
VECTOR_NAME = "dense"

MascotCollection = Literal["qdrant_collection_bao", "qdrant_collection_tiko"]

_qdrant: QdrantClient | None = None
_collections: dict[MascotCollection, tuple[str, str | None, int]] = {}
_initialization_lock = Lock()


class Passage(TypedDict):
    point_id: int | str
    title: str
    text: str


def initialize_retrieval(
    collection_setting: MascotCollection,
) -> tuple[QdrantClient, str, str | None, int]:
    global _qdrant

    with _initialization_lock:
        cached = _collections.get(collection_setting)
        if _qdrant is not None and cached is not None:
            return _qdrant, *cached

        settings = AiMascotQdrantSettings()
        if settings.qdrant_collection_bao == settings.qdrant_collection_tiko:
            raise ValueError("Bao and Tiko must use different Qdrant collections.")

        collection_name = getattr(settings, collection_setting)

        if _qdrant is None:
            _qdrant = QdrantClient(
                url=settings.qdrant_url_aimascot,
                api_key=settings.qdrant_api_key_aimascot.get_secret_value(),
            )

        collection = _qdrant.get_collection(collection_name)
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

        _collections[collection_setting] = (
            collection_name,
            vector_name,
            dimensions,
        )
        return _qdrant, collection_name, vector_name, dimensions


def close_retrieval() -> None:
    global _qdrant

    with _initialization_lock:
        if _qdrant is not None:
            _qdrant.close()

        _qdrant = None
        _collections.clear()


def retrieve_passages(question: str, collection: MascotCollection) -> list[Passage]:
    question = question.strip()

    if not question:
        return []

    qdrant, collection_name, vector_name, dimensions = initialize_retrieval(
        collection
    )

    with genai.Client(
        api_key=GeminiSettings().gemini_api_key.get_secret_value(),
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
        limit=3,
        with_payload=["title", "content"],
    )

    logger.warning(
        "Retrieval scores: %s",
        [
            {
                "title": (point.payload or {}).get("title"),
                "score": round(point.score, 4),
            }
            for point in result.points
        ],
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