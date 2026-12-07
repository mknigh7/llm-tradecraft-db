"""Key management, for operators (design 10.1)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Response
from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import select

from llm_tradecraft_db import keys
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    MAX_ID,
    AuthenticatedRoute,
    Operator,
    Reader,
    RowId,
    SessionDep,
)
from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import ApiKey

router = APIRouter(
    tags=["keys"],
    route_class=AuthenticatedRoute,
    responses=errors.responses(401, 403, 422, 429),
)


class KeyOut(BaseModel):
    """A key's record. The key itself and its hash are never returned."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    prefix: str
    role: ApiKeyRole
    created_at: datetime
    expires_at: datetime | None
    revoked_at: datetime | None


class KeyCreate(BaseModel):
    name: Annotated[str, AfterValidator(keys.check_name)] = Field(
        min_length=1, max_length=keys.NAME_MAX_LENGTH
    )
    role: ApiKeyRole
    expires_at: AwareDatetime | None = None


class KeyCreated(KeyOut):
    key: str = Field(description="The key. Shown only in this response.")


class CurrentKey(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    prefix: str
    role: ApiKeyRole
    expires_at: datetime | None


class KeyList(BaseModel):
    keys: list[KeyOut]


@router.post("/keys", operation_id="create_key", status_code=201)
def create_key(
    body: KeyCreate, response: Response, session: SessionDep, principal: Operator
) -> KeyCreated:
    """Create a key. The response is the only time the key is shown."""
    if body.expires_at is not None and body.expires_at <= datetime.now(UTC):
        raise errors.ApiError(422, "invalid_request", "expires_at must be in the future.")
    row, key = keys.create_key(
        session,
        name=body.name,
        role=body.role,
        expires_at=body.expires_at,
        actor=principal.prefix,
    )
    session.commit()
    response.headers["Cache-Control"] = "no-store"
    return KeyCreated(**KeyOut.model_validate(row).model_dump(), key=key)


@router.get("/keys/current", operation_id="get_current_key")
def get_current_key(session: SessionDep, principal: Reader) -> CurrentKey:
    """The key this request was made with: what it is called and what it may do."""
    return CurrentKey.model_validate(session.get(ApiKey, principal.key_id))


@router.get("/keys", operation_id="list_keys")
def list_keys(
    session: SessionDep,
    principal: Operator,
    after: Annotated[
        int | None, Query(ge=0, le=MAX_ID, description="Return keys with an ID above this.")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> KeyList:
    """Keys in ID order, including expired and revoked ones."""
    query = select(ApiKey).order_by(ApiKey.id).limit(limit)
    if after is not None:
        query = query.where(ApiKey.id > after)
    return KeyList(keys=[KeyOut.model_validate(row) for row in session.scalars(query)])


@router.post("/keys/{key_id}/revoke", operation_id="revoke_key", responses=errors.responses(404))
def revoke_key(key_id: RowId, session: SessionDep, principal: Operator) -> KeyOut:
    """Revoke a key. Revoking a revoked key succeeds and changes nothing."""
    row = session.get(ApiKey, key_id, with_for_update=True)
    if row is None:
        raise errors.not_found("Key")
    keys.revoke_key(session, row, actor=principal.prefix)
    session.commit()
    return KeyOut.model_validate(row)
