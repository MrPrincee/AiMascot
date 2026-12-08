from qdrant_client import QdrantClient, models

from backend.core.config import QdrantSettings


def retrieve_passages(question: str) -> list[dict[str, str]]:
    settings = QdrantSettings()
    if not settings.qdrant_url or not settings.qdrant_api_key:
        raise RuntimeError("Set QDRANT_URL and QDRANT_API_KEY in .env")

    client = QdrantClient(
        url=settings.qdrant_url,
        api_key=settings.qdrant_api_key.get_secret_value(),
        cloud_inference=True,
    )
    try:
        result = client.query_points(
            collection_name=settings.qdrant_collection,
            prefetch=[
                models.Prefetch(
                    query=models.Document(
                        text=question,
                        model=settings.qdrant_embedding_model,
                    ),
                    using=settings.qdrant_vector_name,
                    limit=20,
                ),
                models.Prefetch(
                    query=models.Document(
                        text=question,
                        model=settings.qdrant_sparse_embedding_model,
                    ),
                    using=settings.qdrant_sparse_vector_name,
                    limit=20,
                ),
            ],
            query=models.RrfQuery(rrf=models.Rrf()),
            limit=5,
            with_payload=["title", settings.qdrant_text_field],
        )

        passages = []
        for point in result.points:
            payload = point.payload or {}
            title = payload.get("title")
            text = payload.get(settings.qdrant_text_field)
            if isinstance(title, str) and isinstance(text, str):
                passages.append({"title": title, "text": text})

        return passages
    finally:
        client.close()