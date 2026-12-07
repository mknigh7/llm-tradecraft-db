from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from llm_tradecraft_db.api.deps import SessionDep
from llm_tradecraft_db.api.errors import responses

router = APIRouter(tags=["service"])


class Health(BaseModel):
    status: str


@router.get("/health", operation_id="get_health", responses=responses(503))
def get_health(session: SessionDep) -> Health:
    """The service is up and can reach its database. Needs no key."""
    session.execute(text("SELECT 1"))
    return Health(status="ok")
