from fastapi import APIRouter
from pydantic import BaseModel, Field
from backend.integrations.gemini_text import answer_from_passages
from backend.integrations.retrieval import retrieve_passages

router = APIRouter()


class AskRequest(BaseModel):
    question: str = Field(min_length=1)


@router.post("/ask")
def ask(request: AskRequest):
    passages = retrieve_passages(request.question)
    return answer_from_passages(request.question, passages)