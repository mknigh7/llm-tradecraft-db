"""The heartbeat of one claim, written from a thread of its own (design 6.9).

A database call can block for as long as the network lets it. The worker's
supervision loop must keep watching the child, its time limit, and the stop
signal meanwhile, so heartbeats are not written from that loop. They also
use no connection of the worker's pool: each has a deadline enforced here,
on the client, and a heartbeat that misses it has its connection dropped.
"""

import asyncio
import logging
import threading
import time
from typing import Any

import psycopg
from psycopg.errors import LockNotAvailable
from sqlalchemy import make_url

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.jobs.queue import Claim

logger = logging.getLogger(__name__)

# The same change `queue.heartbeat` makes.
HEARTBEAT = (
    "UPDATE job SET heartbeat_at = now() WHERE id = %s AND state = 'running' AND lease_token = %s"
)
# How often the thread looks at whether it should stop.
STEP_SECONDS = 0.05


class Heartbeat(threading.Thread):
    """Extends a claim's lease until told to stop or until the claim is lost.

    The supervision loop reads `lost` and `held_at` and sets `done`.
    """

    def __init__(self, database_url: str, claim: Claim, settings: Settings) -> None:
        super().__init__(name=f"heartbeat-{claim.job_id}", daemon=True)
        self.claim = claim
        self.settings = settings
        self._connection = connection_parameters(database_url)
        # When the claim was last known to be held, on the monotonic clock.
        self.held_at = time.monotonic()
        self.lost = False
        self.done = threading.Event()

    def run(self) -> None:
        asyncio.run(self._run())

    async def _run(self) -> None:
        while await self._wait():
            held = await self.beat()
            if held is False:
                self.lost = True
                return
            if held:
                self.held_at = time.monotonic()

    async def _wait(self) -> bool:
        """Wait for the next heartbeat. False when the thread should stop."""
        until = time.monotonic() + self.settings.worker_heartbeat_seconds
        while time.monotonic() < until:
            if self.done.is_set():
                return False
            await asyncio.sleep(STEP_SECONDS)
        return not self.done.is_set()

    async def beat(self) -> bool | None:
        """True if the claim is held, False if it is lost, None if that is unknown."""
        problem = "TimeoutError"
        try:
            async with asyncio.timeout(self.settings.worker_heartbeat_timeout_seconds):
                return await self._write()
        except LockNotAvailable:
            # The row is locked, almost always by the child storing its
            # results, which can take longer than a lease. While it is
            # locked nobody can reclaim the job, so the claim is held; if a
            # cancel or a reclaim held the lock instead, the next heartbeat
            # finds the claim lost.
            return True
        except TimeoutError:
            pass
        except Exception as error:  # noqa: BLE001
            # The thread must go on, and exception text is not logged.
            problem = type(error).__name__
        logger.warning("job %s: heartbeat not written: %s", self.claim.job_id, problem)
        return None

    async def _write(self) -> bool:
        lock_wait = int(self.settings.worker_lock_timeout_seconds * 1000)
        connection = await psycopg.AsyncConnection.connect(
            autocommit=True,
            **{
                "connect_timeout": 5,
                **self._connection,
                "options": f"-c lock_timeout={max(1, lock_wait)}",
            },
        )
        try:
            cursor = await connection.execute(
                HEARTBEAT, (self.claim.job_id, self.claim.lease_token)
            )
            return cursor.rowcount == 1
        finally:
            # Also when the deadline cancels the statement: the connection
            # is dropped, not waited for.
            await asyncio.shield(_close(connection))


def connection_parameters(database_url: str) -> dict[str, Any]:
    """The parameters of a SQLAlchemy database URL, decoded, for psycopg.

    Not the URL as text: the two libraries decode a URL differently, so a
    password or a file path with an encoded space would arrive changed.
    SQLAlchemy's own conversion is used, so a heartbeat connects exactly
    where the worker does, a host given in the URL's query included.
    """
    url = make_url(database_url)
    _, parameters = url.get_dialect()().create_connect_args(url)
    return dict(parameters)


async def _close(connection: psycopg.AsyncConnection) -> None:
    try:
        async with asyncio.timeout(2):
            await connection.close()
    except Exception:  # noqa: BLE001, S110
        pass
