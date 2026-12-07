"""The one function that makes an outbound request for a report (design 6.10).

A URL comes from whoever submitted the report, and an image address from
the report itself, so every request is treated as hostile: it may only
reach a public web server, and it is bounded in size and time.

The request is made with curl-cffi, a libcurl that presents a browser's TLS
and HTTP/2 handshake and a browser's headers, because many publishers sit
behind a service that refuses anything else. libcurl is given no decision
that matters here: this code resolves the name, checks every address, and
tells libcurl the one address to connect to; it follows redirects itself;
and it counts the body as it arrives.

Every outcome other than success is raised as a job failure with a fixed
code. Nothing here logs, and no exception carries the URL.
"""

import ipaddress
import socket
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import quote, urljoin, urlsplit

from curl_cffi import Curl, CurlError, CurlHttpVersion, CurlInfo, CurlOpt

# libcurl takes a list of strings as its own linked list, which curl-cffi
# builds only for the options it knows; CONNECT_TO is not one of them.
from curl_cffi._wrapper import ffi as _ffi
from curl_cffi._wrapper import lib as _lib
from curl_cffi.requests.impersonate import resolve_latest_browser_type

from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater

ALLOWED_PORTS = frozenset({80, 443})
DEFAULT_PORTS = {"http": 80, "https": 443}
MAX_REDIRECTS = 5
MAX_URL_LENGTH = 2000
CONNECT_SECONDS = 10.0
READ_SECONDS = 30.0
TOTAL_SECONDS = 120.0
# The browser whose handshake and headers the request carries: the newest
# Chrome this version of curl-cffi knows.
BROWSER = "chrome"
REDIRECT_STATUSES = frozenset({301, 302, 303, 307, 308})

# Address ranges that pass `is_global` but lead somewhere else: an IPv4
# address wrapped in IPv6 (NAT64, 6to4, Teredo) is checked by neither name.
_WRAPPING_NETWORKS = tuple(
    ipaddress.ip_network(network) for network in ("64:ff9b::/96", "2002::/16", "2001::/32")
)

Address = ipaddress.IPv4Address | ipaddress.IPv6Address


def is_public(address: Address) -> bool:
    """Whether an address is one on the public internet."""
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return is_public(address.ipv4_mapped)
        if any(address in network for network in _WRAPPING_NETWORKS):
            return False
    # is_global is false for loopback, private, link-local, carrier NAT,
    # reserved, and unspecified addresses.
    return address.is_global and not address.is_multicast


def resolve(host: str, port: int) -> list[str]:
    """The addresses a host name resolves to."""
    found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(entry[4][0] for entry in found))


def direct(address: str, port: int) -> tuple[str, int]:
    return address, port


@dataclass(frozen=True)
class Network:
    """How names are resolved and where a checked address is reached.
    Replaced in tests, where the address checks still run but the connection
    goes to a local server."""

    resolve: Callable[[str, int], list[str]] = resolve
    route: Callable[[str, int], tuple[str, int]] = direct


@dataclass(frozen=True)
class Fetched:
    body: bytes
    # Where the body came from, after redirects.
    url: str
    content_type: str | None
    redirects: int


@dataclass(frozen=True)
class _Target:
    scheme: str
    host: str
    port: int
    # Path and query as sent in the request line.
    path: str
    url: str


def _blocked() -> PermanentFailure:
    return PermanentFailure(FailureCode.FETCH_BLOCKED)


def check_url(url: str) -> None:
    """Raise ValueError unless the URL has a form this service fetches.

    This is the check a request can make; which address the name leads to
    is only known, and checked, when the fetch is made.
    """
    _parse(url)


def _parse(url: str) -> _Target:
    if len(url) > MAX_URL_LENGTH:
        raise ValueError("the URL is too long")
    if any(character.isspace() or ord(character) < 0x20 for character in url):
        raise ValueError("the URL contains whitespace or a control character")
    # The parser's own errors quote what it was given; these do not.
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        raise ValueError("the URL's host or port is not valid") from None
    scheme = parts.scheme.lower()
    if scheme not in DEFAULT_PORTS:
        raise ValueError("the URL must start with http:// or https://")
    if parts.username is not None or parts.password is not None:
        raise ValueError("the URL must not contain a user name or password")
    if not parts.hostname:
        raise ValueError("the URL has no host name")
    port = port or DEFAULT_PORTS[scheme]
    if port not in ALLOWED_PORTS:
        raise ValueError("the URL must use port 80 or 443")
    try:
        host = parts.hostname.encode("idna").decode("ascii")
    except UnicodeError:
        raise ValueError("the URL's host name is not valid") from None
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=~-._")
    if parts.query:
        path += "?" + quote(parts.query, safe="/%:@!$&'()*+,;=~-._?")
    netloc = host if port == DEFAULT_PORTS[scheme] else f"{host}:{port}"
    if ":" in host:  # an IPv6 literal
        netloc = f"[{host}]" if port == DEFAULT_PORTS[scheme] else f"[{host}]:{port}"
    return _Target(scheme, host, port, path, f"{scheme}://{netloc}{path}")


def _checked_address(target: _Target, network: Network) -> str:
    """Resolve the host once and return an address to connect to.

    Every address the name has must be public: a name with one public and
    one private address is refused, not tried.
    """
    try:
        literal = ipaddress.ip_address(target.host)
    except ValueError:
        literal = None
    if literal is not None:
        candidates = [str(literal)]
    else:
        try:
            candidates = network.resolve(target.host, target.port)
        except OSError:
            raise RetryLater(FailureCode.FETCH_FAILED) from None
    if not candidates:
        raise RetryLater(FailureCode.FETCH_FAILED)
    for candidate in candidates:
        try:
            # A scoped address ("fe80::1%eth0") is never public.
            public = is_public(ipaddress.ip_address(candidate))
        except ValueError:
            public = False
        if not public:
            raise _blocked()
    return candidates[0]


class _Deadline:
    def __init__(self, seconds: float) -> None:
        self._end = time.monotonic() + seconds

    def left(self) -> float:
        return self._end - time.monotonic()

    def check(self) -> None:
        if self.left() <= 0:
            raise RetryLater(FailureCode.FETCH_FAILED)

    def within(self, limit: float) -> float:
        """A socket timeout no longer than the time left."""
        self.check()
        return min(limit, self.left())


class _Stop(Exception):
    """Raised inside libcurl's callback to end a transfer whose body is not wanted."""


class _Reply:
    """What one response brought: its headers and, for a 200, its body, with
    the size cap applied as each piece arrives."""

    def __init__(self, curl: Curl, max_bytes: int) -> None:
        self._curl = curl
        self._max_bytes = max_bytes
        self.headers: dict[str, str] = {}
        self.body = bytearray()

    def status(self) -> int:
        return int(self._curl.getinfo(CurlInfo.RESPONSE_CODE))

    def header(self, line: bytes) -> int:
        if line.startswith(b"HTTP/"):
            # A new status line: what came before was an interim response.
            self.headers.clear()
        else:
            name, colon, value = line.partition(b":")
            if colon:
                self.headers[name.strip().lower().decode("latin-1")] = value.strip().decode(
                    "latin-1"
                )
        return len(line)

    def write(self, piece: bytes) -> int:
        """Take a piece of the body, already decompressed by libcurl, which
        hands it over in pieces of a few kilobytes: the cap is met before
        the memory for more is taken."""
        if self.status() != 200:
            raise _Stop  # the page of an error or a redirect is not read
        if not self.body:
            length = self.headers.get("content-length", "")
            if length.isdigit() and int(length) > self._max_bytes:
                raise PermanentFailure(FailureCode.TOO_LARGE)
        if len(self.body) + len(piece) > self._max_bytes:
            raise PermanentFailure(FailureCode.TOO_LARGE)
        self.body += piece
        return len(piece)


def _retry_after(headers: dict[str, str]) -> float | None:
    try:
        return float(headers.get("retry-after", ""))
    except ValueError:
        return None


def _milliseconds(seconds: float) -> int:
    return max(int(seconds * 1000), 1)


def _request(
    target: _Target, network: Network, max_bytes: int, deadline: _Deadline
) -> tuple[dict[str, str], bytes | None, str | None]:
    """One hop. Returns the response's headers and its body, or the address
    it redirects to."""
    address, port = network.route(_checked_address(target, network), target.port)
    literal = f"[{address}]" if ":" in address else address
    # Whatever host and port libcurl reads in the URL, it connects here, and
    # so never resolves a name itself. The name still goes in the Host
    # header and the TLS server name, and the certificate is checked
    # against it.
    connect_to = _lib.curl_slist_append(_ffi.NULL, f"::{literal}:{port}".encode())
    curl = Curl()
    reply = _Reply(curl, max_bytes)
    try:
        if curl.impersonate(resolve_latest_browser_type(BROWSER)) != 0:
            raise PermanentFailure(FailureCode.FETCH_FAILED)
        for option, value in (
            (CurlOpt.URL, target.url),
            (CurlOpt.CONNECT_TO, connect_to),
            (CurlOpt.PROTOCOLS_STR, "http,https"),
            # What the browser offers; naming it here is what makes libcurl
            # decompress the answer.
            (CurlOpt.ACCEPT_ENCODING, "gzip, deflate, br, zstd"),
            (CurlOpt.FOLLOWLOCATION, 0),
            # The path is sent as it was checked, "/../" included.
            (CurlOpt.PATH_AS_IS, 1),
            # No proxy, whatever the environment names.
            (CurlOpt.PROXY, ""),
            (CurlOpt.NOPROXY, "*"),
            (CurlOpt.FORBID_REUSE, 1),
            # libcurl must not use signals in a process with threads.
            (CurlOpt.NOSIGNAL, 1),
            (CurlOpt.CONNECTTIMEOUT_MS, _milliseconds(deadline.within(CONNECT_SECONDS))),
            (CurlOpt.TIMEOUT_MS, _milliseconds(deadline.within(TOTAL_SECONDS))),
            # Under one byte a second for READ_SECONDS is a stalled transfer.
            (CurlOpt.LOW_SPEED_LIMIT, 1),
            (CurlOpt.LOW_SPEED_TIME, int(READ_SECONDS)),
            # The cap on the body as it comes over the wire, which libcurl
            # applies to the announced length and then as the bytes arrive:
            # a compressed body can use the line and hand nothing over.
            (CurlOpt.MAXFILESIZE_LARGE, max_bytes),
            (CurlOpt.HEADERFUNCTION, reply.header),
            (CurlOpt.WRITEFUNCTION, reply.write),
        ):
            curl.setopt(option, value)
        if target.scheme == "http":
            # A browser does not offer HTTP/2 without TLS.
            curl.setopt(CurlOpt.HTTP_VERSION, CurlHttpVersion.V1_1)
        try:
            curl.perform()
        except _Stop:
            pass
        except CurlError as error:
            # Over the cap on the wire. Of an error page that is no matter:
            # its status is the answer.
            if error.code != _OVER_SIZE:
                raise
            if reply.status() == 200:
                raise PermanentFailure(FailureCode.TOO_LARGE) from None
        deadline.check()
        status = reply.status()
        if status in REDIRECT_STATUSES:
            location = reply.headers.get("location")
            if not location:
                raise PermanentFailure(FailureCode.FETCH_FAILED)
            return reply.headers, None, location
        if status == 429:
            raise RetryLater(FailureCode.FETCH_STATUS, _retry_after(reply.headers))
        if status >= 500:
            raise RetryLater(FailureCode.FETCH_STATUS)
        if status != 200:
            raise PermanentFailure(FailureCode.FETCH_STATUS)
        return reply.headers, bytes(reply.body), None
    finally:
        curl.close()
        _lib.curl_slist_free_all(connect_to)


_OVER_SIZE = 63  # CURLE_FILESIZE_EXCEEDED

# libcurl's error codes for a request that may succeed if made again: the
# name or the connection failed, the time ran out, or the answer stopped
# part way. https://curl.se/libcurl/c/libcurl-errors.html
_RETRIED_ERRORS = frozenset({5, 6, 7, 16, 18, 28, 35, 52, 55, 56, 92, 95})


def _failure(error: CurlError, deadline: _Deadline) -> PermanentFailure | RetryLater:
    """What a failed request means. The error itself goes no further."""
    if deadline.left() <= 0 or error.code in _RETRIED_ERRORS:
        return RetryLater(FailureCode.FETCH_FAILED)
    # A certificate that does not verify, a reply that is not HTTP, or a
    # body that is not the compression it claimed to be.
    return PermanentFailure(FailureCode.FETCH_FAILED)


def fetch(
    url: str,
    *,
    max_bytes: int,
    total_seconds: float = TOTAL_SECONDS,
    network: Network | None = None,
) -> Fetched:
    """GET a URL under the rules of design 6.10, or raise a job failure."""
    network = network or Network()
    deadline = _Deadline(total_seconds)
    try:
        target = _parse(url)
    except ValueError:
        raise _blocked() from None
    for redirects in range(MAX_REDIRECTS + 1):
        try:
            headers, body, location = _request(target, network, max_bytes, deadline)
        except CurlError as error:
            failure = _failure(error, deadline)
        else:
            failure = None
        if failure is not None:
            raise failure
        if location is None:
            return Fetched(
                body=body or b"",
                url=target.url,
                content_type=headers.get("content-type"),
                redirects=redirects,
            )
        try:
            following = _parse(urljoin(target.url, location))
        except ValueError:
            raise _blocked() from None
        if target.scheme == "https" and following.scheme != "https":
            raise _blocked()
        target = following
    raise PermanentFailure(FailureCode.FETCH_FAILED)
