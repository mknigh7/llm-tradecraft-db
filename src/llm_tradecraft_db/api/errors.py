"""The one error shape every response uses (design 8.4)."""

import logging
import traceback
from collections.abc import Mapping
from functools import partial
from math import ceil

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from llm_tradecraft_db.logs import log_safely, quiet_library_logs

logger = logging.getLogger(__name__)
_log_safely = partial(log_safely, logger)


class FieldError(BaseModel):
    field: str
    message: str


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: list[FieldError] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


class ApiError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        headers: Mapping[str, str] | None = None,
        fields: list[FieldError] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.headers = headers
        self.fields = fields


def unauthenticated() -> ApiError:
    """The same error whether the key is missing, malformed, unknown, expired, or revoked."""
    return ApiError(
        401, "unauthenticated", "A valid API key is required.", {"WWW-Authenticate": "Bearer"}
    )


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "This API key's role does not allow the request.")


def not_found(what: str) -> ApiError:
    return ApiError(404, "not_found", f"{what} not found.")


def conflict(message: str, field: str | None = None) -> ApiError:
    """The request is valid but the resource's state does not allow it.

    `field` names the body field at fault when one value clashes with what
    is stored, in the form validation errors use: `body.name`.
    """
    fields = None if field is None else [FieldError(field=f"body.{field}", message=message)]
    return ApiError(409, "conflict", message, fields=fields)


def too_large(message: str) -> ApiError:
    return ApiError(413, "too_large", message)


def invalid(message: str) -> ApiError:
    """A request the schema accepts but whose content breaks a stated rule."""
    return ApiError(422, "invalid_request", message)


def body_timeout() -> ApiError:
    return ApiError(408, "timeout", "The request body took too long to arrive.")


def unavailable() -> ApiError:
    return ApiError(503, "unavailable", "The service is temporarily unavailable.")


def rate_limited(retry_after: float) -> ApiError:
    return ApiError(
        429,
        "rate_limited",
        "Too many requests. Try again later.",
        {"Retry-After": str(max(1, ceil(retry_after)))},
    )


# Statuses the framework raises itself, for unknown paths and methods.
_HTTP_CODES = {404: ("not_found", "Not found."), 405: ("method_not_allowed", "Method not allowed.")}


def _response(
    status: int,
    code: str,
    message: str,
    headers: Mapping[str, str] | None = None,
    fields: list[FieldError] | None = None,
) -> JSONResponse:
    body = ErrorResponse(error=ErrorDetail(code=code, message=message, fields=fields))
    return JSONResponse(body.model_dump(exclude_none=True), status_code=status, headers=headers)


class UnexpectedErrorMiddleware:
    """Answer an unexpected exception with the fixed error and log it safely.

    The framework's own handler for this re-raises the exception after
    responding, and the server then logs its text. Exception text can hold
    request values and SQL parameters, key hashes among them, so the
    exception stops here and only its type and code locations are logged.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def track(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        caught: Exception | None = None
        try:
            await self.app(scope, receive, track)
        except Exception as error:  # noqa: BLE001  (the last resort, by design)
            caught = error
        if caught is None:
            return
        # From here on no exception is being handled, so nothing raised
        # below, a cancellation included, carries the caught one as context.
        _log_safely(
            "unexpected %s in %s %s\n%s",
            type(caught).__qualname__,
            scope.get("method", "?"),
            getattr(scope.get("route"), "path", "(no route)"),
            "".join(traceback.format_tb(caught.__traceback__)).rstrip(),
        )
        del caught
        if started:
            return  # too late for another response; this one ends here
        try:
            await _response(500, "internal", "Internal error.")(scope, receive, send)
        except Exception as failure:  # noqa: BLE001
            # Usually the client has gone.
            _log_safely("could not send the error response: %s", type(failure).__qualname__)


def install(app: FastAPI) -> None:
    quiet_library_logs()

    @app.exception_handler(ApiError)
    async def api_error(request: Request, error: ApiError) -> JSONResponse:
        return _response(error.status, error.code, error.message, error.headers, error.fields)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, error: HTTPException) -> JSONResponse:
        code, message = _HTTP_CODES.get(error.status_code, ("error", "The request failed."))
        return _response(error.status_code, code, message, error.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
        # Field and problem only: the rejected value is never repeated.
        fields = [
            FieldError(field=".".join(str(part) for part in item["loc"]), message=item["msg"])
            for item in error.errors()
        ]
        return _response(422, "invalid_request", "The request is not valid.", fields=fields)

    @app.exception_handler(OperationalError)
    @app.exception_handler(PoolTimeoutError)
    async def database_unavailable(request: Request, error: Exception) -> JSONResponse:
        logger.error("database unavailable: %s", type(error).__name__)
        return _response(503, "unavailable", "The service is temporarily unavailable.")

    app.add_middleware(UnexpectedErrorMiddleware)


def responses(*statuses: int) -> dict[int | str, dict[str, type[ErrorResponse]]]:
    """OpenAPI declarations that these statuses carry the error shape."""
    return {status: {"model": ErrorResponse} for status in statuses}
