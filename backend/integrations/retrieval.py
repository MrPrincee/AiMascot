
from threading import Lock
from typing import TypedDict

from google import genai
from google.genai import types
from qdrant_client import QdrantClient, models

from backend.core.config import GeminiSettings, AiMascotQdrantSettings
import logging


logger = logging.getLogger(__name__)


EMBEDDING_MODEL = "gemini-embedding-2"
VECTOR_NAME = "dense"

_qdrant: QdrantClient | None = None
_collection_name: str | None = None
_vector_name: str | None = None
_dimensions: int | None = None

_initialization_lock = Lock()


class Passage(TypedDict):
    point_id: int | str
    title: str
    text: str


def initialize_retrieval() -> tuple[QdrantClient, str, str | None, int]:
    global _qdrant, _collection_name, _vector_name, _dimensions

    with _initialization_lock:
        if (
            _qdrant is not None
            and _collection_name is not None
            and _dimensions is not None
        ):
            return _qdrant, _collection_name, _vector_name, _dimensions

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

        except Exception:
            qdrant.close()
            raise

        _qdrant = qdrant
        _collection_name = collection_name
        _vector_name = vector_name
        _dimensions = dimensions

        return qdrant, collection_name, vector_name, dimensions


def close_retrieval() -> None:
    global _qdrant, _collection_name, _vector_name, _dimensions

    with _initialization_lock:
        if _qdrant is not None:
            _qdrant.close()

        _qdrant = None
        _collection_name = None
        _vector_name = None
        _dimensions = None


def retrieve_passages(question: str) -> list[Passage]:
    question = question.strip()

    if not question:
        return []

    qdrant, collection_name, vector_name, dimensions = initialize_retrieval()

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
        raise RuntimeError(
            "Gemini did not return exactly one query embedding."
        )

    vector = embeddings[0].values

    if vector is None or len(vector) != dimensions:
        raise RuntimeError(
            "Gemini returned an unexpected vector size."
        )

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
