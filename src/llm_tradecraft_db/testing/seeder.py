"""The seed kept ready: a server that seeds the test database again each
time it is asked, for the write scenarios of the browser tests.

Run with:
    python -m llm_tradecraft_db.testing.seeder --out <directory> --port 8083 [--owner <pid>]

Every write scenario starts from the seed. Starting Python and loading the
application takes several times as long as the seeding itself, so this
process does that once and then answers:

    POST /seed   empty the database and seed it, and answer when the rows
                 and the two files are written: {"database": ..., "seeds": ...}
    GET  /seed   the same answer, and nothing is written

It is `testing.seed.seed` and nothing else: the same database
(`DATABASE_URL`), the same refusal of any whose name does not end in
`_e2e`, checked before each seeding, and the same `keys.json` and
`manifest.json` in `<directory>`. Which database and which directory are
fixed when it starts; a request chooses neither, and its body is not read.
It listens on the loopback address only. One seeding runs at a time.

With `--owner` it stops by itself once that process is gone, so a suite
that was killed leaves nothing behind that could empty the database under
the next one.

Nothing secret is answered or printed: the keys are in `keys.json` alone.
"""

import argparse
import json
import os
import signal
import sys
import threading
import time
import traceback
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.engine import URL

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.testing import database
from llm_tradecraft_db.testing.seed import seed

# Only this host reaches it: it empties a database when asked.
HOST = "127.0.0.1"


class Handler(BaseHTTPRequestHandler):
    server_version = "seeder"

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send(self, status: int, body: dict[str, Any]) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path == "/seed":
            self._send(200, self.server.described())  # type: ignore[attr-defined]
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path != "/seed":
            self._send(404, {"error": "not found"})
            return
        try:
            self.server.seed_again()  # type: ignore[attr-defined]
        except database.WrongDatabase as refusal:
            self._send(409, {"error": str(refusal)})
        except Exception as failure:  # noqa: BLE001  (answered as a failure, below)
            # The whole of it is for the terminal the suite runs in; the
            # answer names it, so that the scenario that asked fails.
            traceback.print_exc()
            self._send(500, {"error": f"the seeding failed: {type(failure).__name__}"})
        else:
            self._send(200, self.server.described())  # type: ignore[attr-defined]


def check(url: str | URL, allowed: Callable[[str | None], bool] = database.is_e2e) -> str:
    """The name of the database at `url`, or a refusal: what `seed` checks first."""
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            return database.require_allowed(engine.url, connection, allowed)
    finally:
        engine.dispose()


def make_server(
    url: str | URL,
    out: Path,
    port: int,
    *,
    allowed: Callable[[str | None], bool] = database.is_e2e,
) -> ThreadingHTTPServer:
    """A server ready to `serve_forever`. Port 0 picks a free one.

    Raises `WrongDatabase` at once for a database that may not be written
    to. `allowed` is as in `seed`: the command line never passes it.
    """
    name = check(url, allowed)
    server = ThreadingHTTPServer((HOST, port), Handler)
    server.daemon_threads = True
    lock = threading.Lock()
    seeds = 0

    def seed_again() -> None:
        nonlocal seeds
        with lock:
            seed(url, out, allowed=allowed)
            seeds += 1

    server.seed_again = seed_again  # type: ignore[attr-defined]
    server.described = lambda: {"database": name, "seeds": seeds}  # type: ignore[attr-defined]
    return server


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def stop_with(server: ThreadingHTTPServer, owner: int, every: float = 1.0) -> threading.Thread:
    """Shut `server` down once the process `owner` is gone."""

    def watch() -> None:
        while alive(owner):
            time.sleep(every)
        server.shutdown()

    thread = threading.Thread(target=watch, daemon=True)
    thread.start()
    return thread


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed the frontend's test database when asked.")
    parser.add_argument(
        "--out", type=Path, required=True, help="where keys.json and manifest.json go"
    )
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--owner", type=int, help="stop when this process is gone")
    arguments = parser.parse_args(argv)
    try:
        server = make_server(get_settings().database_url, arguments.out, arguments.port)
    except database.WrongDatabase as refusal:
        print(refusal, file=sys.stderr, flush=True)
        return 2

    def stop(signum: int, frame: Any) -> None:
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    if arguments.owner is not None:
        stop_with(server, arguments.owner)
    print(
        f"seeder for {server.described()['database']} on {HOST}:{server.server_address[1]}",  # type: ignore[attr-defined]
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
