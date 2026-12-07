"""The database session and the authenticated key of a request."""

import asyncio
import hmac
import logging
from collections.abc import Callable, Coroutine, Iterator
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, Path, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.routing import APIRoute
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from starlette.requests import ClientDisconnect

from llm_tradecraft_db import keys
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.ratelimit import RateLimiter, Recent
from llm_tradecraft_db.db.enums import ApiKeyRole

logger = logging.getLogger(__name__)

# Each role includes the ones before it (design 10.1).
ROLE_RANK = {ApiKeyRole.READER: 0, ApiKeyRole.SUBMITTER: 1, ApiKeyRole.OPERATOR: 2}

_NO_KEY_HASH = keys.hash_key("")

# An address at its limit of failed authentications may still have this
# many times the limit of keys looked up and rejected in a window.
OVER_LIMIT_LOOKUPS = 10

bearer = HTTPBearer(auto_error=False, description="An API key (design 10.1).")


@dataclass(frozen=True)
class Principal:
    """The key a request was authenticated with."""

    key_id: int
    prefix: str
    role: ApiKeyRole


def get_session(request: Request) -> Iterator[Session]:
    """One session per request. Endpoints that write commit it themselves,
    so a failed commit becomes an error response; anything left is rolled back."""
    with request.app.state.session_factory() as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]

# A row ID in a path. The upper bound is the largest the database holds;
# anything larger would be a database error, not a missing row.
MAX_ID = 2**63 - 1
RowId = Annotated[int, Path(ge=1, le=MAX_ID)]


def authenticate(request: Request) -> Principal:
    """Identify the request's key, or raise the fixed authentication error."""
    failed_auth: RateLimiter = request.app.state.failed_auth_limiter
    per_key: RateLimiter = request.app.state.key_limiter
    # Behind the reverse proxy, uvicorn's --forwarded-allow-ips sets this
    # from the forwarded header.
    address = request.client.host if request.client else "unknown"

    # Every attempt is counted before the lookup, and the count is kept only
    # if the key is rejected. Counting by address means varying the key does
    # not evade the limit; counting first means neither do attempts made at
    # the same moment.
    attempt = failed_auth.reserve(address)
    # The address is at its limit of failures. Many people can share one
    # address (a gateway, a jump host), so a usable key still gets through;
    # anything else is refused as before, and without a lookup unless it
    # has the shape of a key.
    over_limit = attempt.wait is not None

    scheme, _, presented = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer":
        presented = ""
    # Nor is a key looked up that was rejected a moment ago: a script that
    # tries a revoked key over and over costs the database one lookup. A
    # rejected key does not become usable, so nothing is refused wrongly.
    rejected: Recent = request.app.state.rejected_keys
    presented_hash = keys.hash_key(presented)
    if over_limit and (not keys.is_well_formed(presented) or presented_hash in rejected):
        raise errors.rate_limited(attempt.wait)
    # And the lookups of an address at its limit are themselves limited,
    # counted as the failures are: kept only if the key is rejected. Past
    # that, many different keys of the right shape, which only someone who
    # means it sends, the address is refused whatever it presents.
    lookups: RateLimiter = request.app.state.over_limit_lookups
    lookup = lookups.reserve(address) if over_limit else None
    if lookup is not None and lookup.wait is not None:
        raise errors.rate_limited(attempt.wait)
    try:
        with request.app.state.session_factory() as session:
            key = keys.find_key(session, presented) if presented else None
    except BaseException:
        # The key was not judged, so this is not a failed authentication.
        failed_auth.release(attempt)
        if lookup is not None:
            lookups.release(lookup)
        raise
    # Found by the hash, so this comparison always passes for a real key; it
    # is here so a miss does the same work as a hit.
    matches = hmac.compare_digest(key.key_hash if key else _NO_KEY_HASH, presented_hash)
    if key is None or not matches or not keys.is_usable(key):
        if keys.is_well_formed(presented):
            rejected.add(presented_hash)
        logger.warning("authentication failed from %s", address)
        if over_limit:
            raise errors.rate_limited(attempt.wait)
        raise errors.unauthenticated()
    failed_auth.release(attempt)
    if lookup is not None:
        lookups.release(lookup)

    if (wait := per_key.hit(key.id)) is not None:
        raise errors.rate_limited(wait)
    return Principal(key_id=key.id, prefix=key.prefix, role=ApiKeyRole(key.role))


class AuthenticatedRoute(APIRoute):
    """A route that authenticates before anything else happens.

    The framework parses a request body before it runs dependencies, so
    authentication as a dependency would let an unauthenticated caller see
    validation errors. Routers of endpoints that need a key use this class.
    """

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def authenticated(request: Request) -> Response:
            request.state.principal = await run_in_threadpool(authenticate, request)
            return await handler(request)

        return authenticated


async def read_body(request: Request, limit: int, idle: float, total: float) -> bytes | None:
    """Read the request body in pieces, refusing it once it passes the limit.

    Returns None if the client went away. The framework would otherwise
    collect a body of any size before the endpoint could object.
    """
    declared = request.headers.get("Content-Length", "")
    if declared.isdigit() and int(declared) > limit:
        raise errors.too_large("The request body is larger than the limit.")
    body = bytearray()
    stream = request.stream().__aiter__()
    try:
        async with asyncio.timeout(total):
            while True:
                try:
                    chunk = await asyncio.wait_for(anext(stream), idle)
                except StopAsyncIteration:
                    break
                body += chunk
                if len(body) > limit:
                    raise errors.too_large("The request body is larger than the limit.")
    except ClientDisconnect:
        return None
    except TimeoutError:
        raise errors.body_timeout() from None
    return bytes(body)


class BoundedBodyRoute(AuthenticatedRoute):
    """Authenticates, then reads the body under a size limit before the
    framework parses it. For routers whose requests carry text of any size."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = APIRoute.get_route_handler(self)

        async def bounded(request: Request) -> Response:
            request.state.principal = await run_in_threadpool(authenticate, request)
            settings = request.app.state.settings
            body = await read_body(
                request,
                settings.request_body_max_bytes,
                settings.upload_idle_seconds,
                settings.upload_idle_seconds,
            )
            if body is None:
                return Response(status_code=400)
            # What the framework finds when it asks for the body.
            request._body = body
            return await handler(request)

        return bounded


class UploadRoute(AuthenticatedRoute):
    """The route of a file upload (design 6.10).

    In order: authenticate, check the role, take an upload permit without
    waiting, read the body in pieces under the size and time limits, then
    run the endpoint, which finds the bytes in `request.state.upload`. No
    database transaction is open while the body arrives, and the permit is
    held until the endpoint has finished with the bytes.
    """

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = APIRoute.get_route_handler(self)

        async def upload(request: Request) -> Response:
            principal = await run_in_threadpool(authenticate, request)
            request.state.principal = principal
            if ROLE_RANK[principal.role] < ROLE_RANK[ApiKeyRole.SUBMITTER]:
                raise errors.forbidden()
            state = request.app.state
            settings = state.settings
            # Only the event loop's thread touches the count.
            if state.uploads_in_progress >= settings.upload_concurrency:
                raise errors.unavailable()
            state.uploads_in_progress += 1
            try:
                body = await read_body(
                    request,
                    settings.upload_max_bytes,
                    settings.upload_idle_seconds,
                    settings.upload_total_seconds,
                )
                if body is None:
                    return Response(status_code=400)
                request.state.upload = body
                del body
                request._body = b""
                try:
                    return await handler(request)
                finally:
                    request.state.upload = None
            finally:
                state.uploads_in_progress -= 1

        return upload


def current_principal(
    request: Request,
    # Declared so the OpenAPI document shows the bearer scheme; the header
    # was already checked by AuthenticatedRoute.
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    principal = getattr(request.state, "principal", None)
    if principal is None:
        raise RuntimeError("an endpoint that needs a key is not on an AuthenticatedRoute router")
    return principal


def require_role(minimum: ApiKeyRole) -> Callable[[Principal], Principal]:
    """A dependency that requires the authenticated key to have at least this role."""

    def check(principal: Annotated[Principal, Depends(current_principal)]) -> Principal:
        if ROLE_RANK[principal.role] < ROLE_RANK[minimum]:
            raise errors.forbidden()
        return principal

    return check


Reader = Annotated[Principal, Depends(require_role(ApiKeyRole.READER))]
Submitter = Annotated[Principal, Depends(require_role(ApiKeyRole.SUBMITTER))]
Operator = Annotated[Principal, Depends(require_role(ApiKeyRole.OPERATOR))]
