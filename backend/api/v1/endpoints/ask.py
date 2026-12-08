from fastapi import APIRouter
from pydantic import BaseModel, Field

from backend.integrations.retrieval import retrieve_passages

router = APIRouter()


class AskRequest(BaseModel):
    question: str = Field(min_length=1)


@router.post("/ask")
def ask(request: AskRequest):
    return {"passages": retrieve_passages(request.question)}