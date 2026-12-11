
import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend.api.v1.router import router as v1_router
from backend.integrations.retrieval import close_retrieval


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    try:
        yield
    finally:
        await asyncio.to_thread(close_retrieval)


app = FastAPI(lifespan=lifespan)

app.include_router(v1_router, prefix="/api/v1")


@app.get("/")
async def root():
    return {"message": "Hello World"}
