"""The outbound fetch (design 6.10), against a local server reached through
a replaced network: the address checks run on the addresses the test names,
and the connection goes to the server."""

import gzip
import ipaddress
import socket
import threading
import time
from collections.abc import Iterator
from compression import zstd
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from llm_tradecraft_db.ingest import fetch as fetching
from llm_tradecraft_db.ingest.fetch import Network, check_url, fetch, is_public
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater

PUBLIC = "93.184.216.34"


class Site:
    """A local server whose answers the test sets per path."""

    def __init__(self) -> None:
        self.routes: dict[str, tuple[int, dict[str, str], bytes]] = {}
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.addresses: dict[str, list[str]] = {}
        self.connections: list[tuple[str, int]] = []
        site = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                site.requests.append((self.path, dict(self.headers)))
                answer = site.routes.get(self.path)
                if callable(answer):
                    answer(self)
                    return
                status, headers, body = answer or (404, {}, b"")
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                if "Content-Length" not in headers:
                    self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args: object) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.server.handle_error = lambda *args: None
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def network(self) -> Network:
        def resolve(host: str, port: int) -> list[str]:
            if host not in self.addresses:
                raise socket.gaierror("unknown host")
            return self.addresses[host]

        def route(address: str, port: int) -> tuple[str, int]:
            self.connections.append((address, port))
            return self.server.server_address

        return Network(resolve=resolve, route=route)

    def get(self, url: str, max_bytes: int = 1_000_000, **options: object):
        return fetch(url, max_bytes=max_bytes, network=self.network(), **options)


@pytest.fixture
def site() -> Iterator[Site]:
    site = Site()
    site.addresses["reports.example"] = [PUBLIC]
    yield site
    site.server.shutdown()
    site.server.server_close()


def failure(code: FailureCode, kind: type = PermanentFailure):
    return pytest.raises(kind, match=f"^{code.value}$")


@pytest.mark.parametrize(
    ("address", "public"),
    [
        ("93.184.216.34", True),
        ("2606:2800:220:1:248:1893:25c8:1946", True),
        ("127.0.0.1", False),
        ("10.1.2.3", False),
        ("172.16.0.1", False),
        ("192.168.1.1", False),
        ("169.254.169.254", False),
        ("100.64.0.1", False),
        ("0.0.0.0", False),
        ("224.0.0.1", False),
        ("240.0.0.1", False),
        ("::1", False),
        ("::", False),
        ("fe80::1", False),
        ("fc00::1", False),
        ("ff02::1", False),
        ("::ffff:127.0.0.1", False),
        ("::ffff:10.0.0.1", False),
        ("64:ff9b::7f00:1", False),
        ("2002:7f00:1::", False),
    ],
)
def test_only_public_addresses_pass(address: str, public: bool) -> None:
    assert is_public(ipaddress.ip_address(address)) is public


@pytest.mark.parametrize(
    "url",
    [
        "ftp://reports.example/a",
        "file:///etc/passwd",
        "//reports.example/a",
        "http://user:secret@reports.example/",
        "http://reports.example:8080/",
        "http://reports.example:22/",
        "http:///nohost",
        "http://reports.example/a b",
        "http://reports.example/" + "a" * 2000,
        "http://reports.example:notaport/",
        "http://reports.example:secret/",
        "http://[secret]/",
        "http://[::1/",
    ],
)
def test_urls_of_the_wrong_form_are_refused(url: str, site: Site) -> None:
    with pytest.raises(ValueError) as refused:
        check_url(url)
    assert "secret" not in str(refused.value) and "example" not in str(refused.value)
    with failure(FailureCode.FETCH_BLOCKED):
        site.get(url)
    assert site.connections == []


def test_a_page_is_fetched_from_the_checked_address(site: Site) -> None:
    site.routes["/report?id=1"] = (200, {"Content-Type": "text/html; charset=utf-8"}, b"<p>hi</p>")
    fetched = site.get("http://reports.example/report?id=1")
    assert fetched.body == b"<p>hi</p>"
    assert (fetched.url, fetched.redirects) == ("http://reports.example/report?id=1", 0)
    assert fetched.content_type == "text/html; charset=utf-8"
    # Connected to the address that was checked; the name went in the header.
    assert site.connections == [(PUBLIC, 80)]
    headers = {name.lower(): value for name, value in site.requests[0][1].items()}
    assert headers["host"] == "reports.example"
    # The request is a browser's, and carries nothing of this machine's.
    assert "Chrome/" in headers["user-agent"]
    assert "gzip" in headers["accept-encoding"]
    assert not {"cookie", "authorization", "upgrade"} & set(headers)


@pytest.mark.parametrize(
    "addresses",
    [["127.0.0.1"], ["10.0.0.5"], ["169.254.169.254"], [PUBLIC, "192.168.0.1"], ["::1"], ["junk"]],
)
def test_a_name_with_any_address_that_is_not_public_is_refused(
    site: Site, addresses: list[str]
) -> None:
    site.addresses["inside.example"] = addresses
    with failure(FailureCode.FETCH_BLOCKED):
        site.get("http://inside.example/")
    assert site.connections == []


@pytest.mark.parametrize("host", ["127.0.0.1", "[::1]", "169.254.169.254", "2130706433", "0x7f.1"])
def test_an_address_written_in_the_url_is_checked_too(site: Site, host: str) -> None:
    # The last two are forms some resolvers read as 127.0.0.1; here they are
    # names, which do not resolve.
    with pytest.raises((PermanentFailure, RetryLater)):
        site.get(f"http://{host}/")
    assert site.connections == []


def test_a_name_that_does_not_resolve_is_retried(site: Site) -> None:
    with failure(FailureCode.FETCH_FAILED, RetryLater):
        site.get("http://nowhere.example/")


def test_redirects_are_followed_and_each_hop_is_checked(site: Site) -> None:
    site.addresses["cdn.example"] = ["198.51.100.7"]  # documentation range: not public
    site.addresses["mirror.example"] = ["8.8.8.8"]
    site.routes["/a"] = (302, {"Location": "/b"}, b"")
    site.routes["/b"] = (301, {"Location": "http://mirror.example/c"}, b"")
    site.routes["/c"] = (200, {}, b"found")
    fetched = site.get("http://reports.example/a")
    assert (fetched.body, fetched.url, fetched.redirects) == (
        b"found",
        "http://mirror.example/c",
        2,
    )
    assert site.connections == [(PUBLIC, 80), (PUBLIC, 80), ("8.8.8.8", 80)]

    site.connections.clear()
    site.routes["/inward"] = (302, {"Location": "http://cdn.example/secret"}, b"")
    with failure(FailureCode.FETCH_BLOCKED):
        site.get("http://reports.example/inward")
    assert site.connections == [(PUBLIC, 80)]

    for target in ("http://127.0.0.1/", "http://reports.example:8080/", "file:///etc/passwd"):
        site.routes["/bad"] = (302, {"Location": target}, b"")
        with failure(FailureCode.FETCH_BLOCKED):
            site.get("http://reports.example/bad")


def test_too_many_redirects_fail(site: Site) -> None:
    site.routes["/loop"] = (302, {"Location": "/loop"}, b"")
    with failure(FailureCode.FETCH_FAILED):
        site.get("http://reports.example/loop")
    assert len(site.requests) == fetching.MAX_REDIRECTS + 1


def test_a_redirect_from_https_to_http_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    hops: list[str] = []

    def request(target, network, max_bytes, deadline):
        hops.append(target.url)
        return None, None, "http://reports.example/plain"

    monkeypatch.setattr(fetching, "_request", request)
    with failure(FailureCode.FETCH_BLOCKED):
        fetch("https://reports.example/secure", max_bytes=10)
    assert hops == ["https://reports.example/secure"]


@pytest.mark.parametrize(
    ("status", "kind", "code"),
    [
        (404, PermanentFailure, FailureCode.FETCH_STATUS),
        (403, PermanentFailure, FailureCode.FETCH_STATUS),
        (204, PermanentFailure, FailureCode.FETCH_STATUS),
        (500, RetryLater, FailureCode.FETCH_STATUS),
        (503, RetryLater, FailureCode.FETCH_STATUS),
        (429, RetryLater, FailureCode.FETCH_STATUS),
    ],
)
def test_error_statuses(site: Site, status: int, kind: type, code: FailureCode) -> None:
    site.routes["/x"] = (status, {"Retry-After": "120"}, b"")
    with failure(code, kind) as raised:
        site.get("http://reports.example/x")
    if status == 429:
        assert raised.value.delay == 120


def test_a_body_over_the_limit_is_refused(site: Site) -> None:
    site.routes["/declared"] = (200, {}, b"x" * 5000)
    with failure(FailureCode.TOO_LARGE):
        site.get("http://reports.example/declared", max_bytes=4999)
    assert site.get("http://reports.example/declared", max_bytes=5000).body == b"x" * 5000

    def undeclared(handler: BaseHTTPRequestHandler) -> None:
        handler.send_response(200)
        handler.send_header("Connection", "close")
        handler.end_headers()
        for _ in range(100):
            handler.wfile.write(b"y" * 1000)

    site.routes["/undeclared"] = undeclared
    with failure(FailureCode.TOO_LARGE):
        site.get("http://reports.example/undeclared", max_bytes=50_000)


def test_compressed_bodies_are_bounded_before_they_are_expanded(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    page = b"<p>report</p>" * 100
    site.routes["/gz"] = (200, {"Content-Encoding": "gzip"}, gzip.compress(page))
    assert site.get("http://reports.example/gz").body == page

    # A few kilobytes that expand to 50 MB.
    bomb = gzip.compress(b"\0" * 50_000_000)
    assert len(bomb) < 100_000
    site.routes["/bomb"] = (200, {"Content-Encoding": "gzip"}, bomb)
    pieces: list[int] = []
    write = fetching._Reply.write

    def watched(reply: object, piece: bytes) -> int:
        pieces.append(len(piece))
        return write(reply, piece)

    monkeypatch.setattr(fetching._Reply, "write", watched)
    with failure(FailureCode.TOO_LARGE):
        site.get("http://reports.example/bomb", max_bytes=200_000)
    # It was stopped at the cap, having been handed little more than that.
    assert sum(pieces) <= 200_000 + max(pieces) and max(pieces) <= 64 * 1024

    for encoding in ("gzip", "br", "compress"):
        site.routes["/lie"] = (200, {"Content-Encoding": encoding}, b"not that at all")
        with failure(FailureCode.FETCH_FAILED):
            site.get("http://reports.example/lie")


def test_a_compressed_body_that_expands_to_nothing_is_bounded_on_the_wire(site: Site) -> None:
    sent: list[int] = []

    def empty(handler: BaseHTTPRequestHandler) -> None:
        handler.send_response(200)
        handler.send_header("Content-Encoding", "deflate")
        handler.send_header("Connection", "close")
        handler.end_headers()
        handler.wfile.write(b"\x78\x9c")
        try:
            for _ in range(2000):
                # Deflate blocks with nothing in them.
                handler.wfile.write(b"\x00\x00\x00\xff\xff" * 1000)
                sent.append(5000)
        except OSError:
            pass

    site.routes["/empty"] = empty
    with failure(FailureCode.TOO_LARGE):
        site.get("http://reports.example/empty", max_bytes=100_000)
    assert sum(sent) < 10_000_000

    # An error page over the limit is still the error it is.
    site.routes["/missing"] = (404, {}, b"x" * 5000)
    with failure(FailureCode.FETCH_STATUS):
        site.get("http://reports.example/missing", max_bytes=1000)


def test_a_slow_server_runs_into_the_total_time_limit(site: Site) -> None:
    def drip(handler: BaseHTTPRequestHandler) -> None:
        handler.send_response(200)
        handler.send_header("Connection", "close")
        handler.end_headers()
        try:
            for _ in range(50):
                handler.wfile.write(b"z")
                handler.wfile.flush()
                time.sleep(0.1)
        except OSError:
            pass

    site.routes["/drip"] = drip
    started = time.monotonic()
    with failure(FailureCode.FETCH_FAILED, RetryLater):
        site.get("http://reports.example/drip", total_seconds=0.5)
    assert time.monotonic() - started < 3


def test_a_refused_connection_is_retried(site: Site) -> None:
    # A port that was just free: nothing listens on it.
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        closed = free.getsockname()

    network = Network(resolve=lambda host, port: [PUBLIC], route=lambda address, port: closed)
    with failure(FailureCode.FETCH_FAILED, RetryLater):
        fetch("http://reports.example/", max_bytes=10, network=network)


def test_a_server_that_does_not_speak_http_fails(site: Site) -> None:
    def garbage(handler: BaseHTTPRequestHandler) -> None:
        handler.wfile.write(b"\x00\x01\x02 not http\r\n\r\n")

    site.routes["/garbage"] = garbage
    with failure(FailureCode.FETCH_FAILED):
        site.get("http://reports.example/garbage")


def raw(site: Site, path: str, *pieces: bytes, pause: float = 0.0) -> None:
    """Answer a path with exactly these bytes, then close."""

    def answer(handler: BaseHTTPRequestHandler) -> None:
        try:
            for piece in pieces:
                handler.wfile.write(piece)
                handler.wfile.flush()
                time.sleep(pause)
        except OSError:
            pass

    site.routes[path] = answer


def test_the_time_limit_holds_while_headers_or_chunk_framing_trickle_in(site: Site) -> None:
    raw(site, "/headers", b"HTTP/1.1 200 OK\r\n", *[b"X-Pad: 1\r\n"] * 40, pause=0.05)
    raw(
        site,
        "/trailers",
        b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n",
        *[b"X-Trailer: 1\r\n"] * 40,
        b"\r\n",
        pause=0.05,
    )
    for path in ("/headers", "/trailers"):
        started = time.monotonic()
        with failure(FailureCode.FETCH_FAILED, RetryLater):
            site.get(f"http://reports.example{path}", total_seconds=0.3)
        assert time.monotonic() - started < 1.0, path


def test_a_body_cut_short_is_not_a_document(site: Site) -> None:
    raw(site, "/short", b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nreport cut off")
    with failure(FailureCode.FETCH_FAILED, RetryLater):
        site.get("http://reports.example/short")
    raw(site, "/chunk", b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n64\r\nreport")
    with failure(FailureCode.FETCH_FAILED, RetryLater):
        site.get("http://reports.example/chunk")


def test_compressed_bodies_are_read_whole_or_refused(site: Site) -> None:
    site.routes["/zstd"] = (200, {"Content-Encoding": "zstd"}, zstd.compress(b"report " * 50))
    assert site.get("http://reports.example/zstd").body == b"report " * 50
    with failure(FailureCode.TOO_LARGE):
        site.get("http://reports.example/zstd", max_bytes=349)

    # libcurl reads one gzip member: a body of several is refused, as is
    # one followed by something else. (One that stops in the middle of its
    # stream, with a length to match, is not noticed: a known gap.)
    several = gzip.compress(b"first ") + gzip.compress(b"second")
    site.routes["/members"] = (200, {"Content-Encoding": "gzip"}, several)
    site.routes["/junk"] = (200, {"Content-Encoding": "gzip"}, gzip.compress(b"first") + b"junk")
    for path in ("/members", "/junk"):
        with failure(FailureCode.FETCH_FAILED):
            site.get(f"http://reports.example{path}")
