"""Configuration and the HTTP client.

Every request is built from `operations.json`, which is generated from the
server's OpenAPI document. An operation, parameter, or body field that is
not in it cannot be sent.
"""

import http.client
import json
import os
import secrets
import stat
import tomllib
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Any

TIMEOUT_SECONDS = 120.0
MAX_RESPONSE_BYTES = 64 * 1024 * 1024
LOOPBACK = ("localhost", "127.0.0.1", "::1")

# (method, url, headers, body) -> (status, headers, body)
Send = Callable[[str, str, dict[str, str], bytes | None], tuple[int, Mapping[str, str], bytes]]


class CliError(Exception):
    """Something the person at the terminal can act on; the message is for them."""


class ApiError(CliError):
    """The API answered with an error."""

    def __init__(self, status: int, code: str, message: str, fields: list[dict] | None = None):
        detail = "".join(f"\n  {item['field']}: {item['message']}" for item in fields or [])
        super().__init__(f"{message} ({code}, HTTP {status}){detail}")
        self.status = status
        self.code = code


def config_path() -> Path:
    if os.environ.get("LTDB_CONFIG"):
        return Path(os.environ["LTDB_CONFIG"])
    base = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(base) / "llm-tradecraft" / "config.toml"


@dataclass(frozen=True)
class Config:
    url: str
    key: str


def _check_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise CliError(f"The server address is not an http or https URL: {url}")
    if parts.scheme == "http" and parts.hostname not in LOOPBACK:
        raise CliError(
            "The server address must be https: over plain http the API key could be read "
            "on the network. Only a server on this machine may be http."
        )
    return url.rstrip("/")


def read_file(path: Path) -> dict[str, str]:
    """The settings in the configuration file. Empty if there is none."""
    try:
        mode = path.stat().st_mode
    except FileNotFoundError:
        return {}
    if os.name == "posix" and mode & (stat.S_IRWXG | stat.S_IRWXO):
        raise CliError(
            f"{path} holds an API key and can be read by other users. Run: chmod 600 {path}"
        )
    try:
        with path.open("rb") as file:
            data = tomllib.load(file)
    except (OSError, tomllib.TOMLDecodeError) as error:
        raise CliError(f"{path} could not be read: {error}") from None
    return {key: value for key, value in data.items() if isinstance(value, str)}


def write_file(path: Path, url: str, key: str) -> None:
    """Write the configuration file, readable by its owner only."""
    content = f"url = {json.dumps(url)}\nkey = {json.dumps(key)}\n"
    # Written to a new file of our own and moved into place, so the key
    # never goes into a file or through a link that someone else made.
    scratch = path.with_name(f".{path.name}.{secrets.token_hex(8)}")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        with os.fdopen(os.open(scratch, flags, 0o600), "w", encoding="utf-8") as file:
            file.write(content)
        os.replace(scratch, path)
    except OSError as error:
        scratch.unlink(missing_ok=True)
        raise CliError(f"{path} could not be written: {error.strerror}") from None


def load_config() -> Config:
    """The server address and key: the environment first, then the file.
    The key is never taken from the command line (design 10.1)."""
    stored = read_file(config_path())
    url = (os.environ.get("LTDB_URL") or stored.get("url") or "").strip()
    key = (os.environ.get("LTDB_KEY") or stored.get("key") or "").strip()
    if not url or not key:
        raise CliError(
            "No server address or API key is configured. Run `ltdb login`, or set "
            "LTDB_URL and LTDB_KEY."
        )
    if not key.isascii() or not key.isprintable() or " " in key:
        raise CliError("The configured API key is not a key: it has spaces or control characters.")
    return Config(url=_check_url(url), key=key)


def operations() -> dict[str, Any]:
    text = resources.files(__package__).joinpath("operations.json").read_text(encoding="utf-8")
    return json.loads(text)["operations"]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        # The key goes to the configured address and nowhere else.
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _send(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, Mapping[str, str], bytes]:
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with _opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, response.headers, response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as error:
        with error:
            return error.code, error.headers, error.read(MAX_RESPONSE_BYTES + 1)
    except ValueError:
        # Raised for a malformed address or header. Its text can repeat the
        # header, and so the key: it is never shown.
        raise CliError(
            "The request could not be made: the address or the key is malformed."
        ) from None
    except (OSError, http.client.HTTPException) as error:
        # Unreachable, or cut off part way through the answer.
        reason = getattr(error, "reason", None) or type(error).__name__
        raise CliError(f"The server could not be reached: {reason}") from None


class Client:
    def __init__(self, config: Config, send: Send = _send) -> None:
        self._config = config
        self._send = send
        self._operations = operations()

    def call(
        self,
        operation: str,
        *,
        path: Mapping[str, Any] | None = None,
        query: Mapping[str, Any] | None = None,
        headers: Mapping[str, str] | None = None,
        body: Any = None,
    ) -> Any:
        """Carry out one API operation. Returns the parsed JSON, the bytes
        of a binary answer, or None when the answer has no content."""
        spec = self._operations[operation]
        path, query, headers = dict(path or {}), dict(query or {}), dict(headers or {})
        for place, given in (("path", path), ("query", query), ("header", headers)):
            unknown = set(given) - set(spec[place])
            if unknown or (place == "path" and set(given) != set(spec["path"])):
                raise ValueError(f"{operation}: wrong {place} parameters {sorted(given)}")
        url = self._config.url + spec["url"].format(
            **{name: urllib.parse.quote(str(value), safe="") for name, value in path.items()}
        )
        if query:
            url += "?" + urllib.parse.urlencode(
                {name: _plain(value) for name, value in query.items()}, doseq=True
            )
        sent = {"Authorization": f"Bearer {self._config.key}", "Accept": "application/json"}
        sent.update(headers)
        data = None
        if spec["body"] == "json" and body is not None:
            unknown = set(body) - set(spec["fields"])
            if unknown:
                raise ValueError(f"{operation}: unknown body fields {sorted(unknown)}")
            data = json.dumps(body).encode()
            sent["Content-Type"] = "application/json"
        elif spec["body"] == "binary":
            data = bytes(body)
            sent["Content-Type"] = "application/octet-stream"
        elif body is not None:
            raise ValueError(f"{operation} takes no body")
        status, _, raw = self._send(spec["method"], url, sent, data)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise CliError("The server's answer is larger than this client accepts.")
        if status >= 300:
            # A redirect is not followed: the key goes nowhere else.
            raise _api_error(status, raw)
        if spec["returns"] == "binary":
            return raw
        if not raw:
            return None
        try:
            return json.loads(raw)
        except ValueError:
            raise CliError(f"The server's answer was not JSON (HTTP {status}).") from None


def _plain(value: Any) -> Any:
    return str(value).lower() if isinstance(value, bool) else value


def _api_error(status: int, raw: bytes) -> ApiError:
    try:
        error = json.loads(raw)["error"]
        return ApiError(status, error["code"], error["message"], error.get("fields"))
    except (ValueError, LookupError, TypeError):
        # Not this API's error shape: a proxy in front of it, or another server.
        return ApiError(status, "unexpected", "The server answered with an error")
