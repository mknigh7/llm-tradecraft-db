"""In-memory request counters (design 10.1).

Counts are per process and lost on restart, so the API runs as one process.
"""

import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Hashable


class Reservation:
    """A hit counted by `RateLimiter.reserve`. `wait` is None if it was within
    the limit, otherwise the seconds until the key's window ends."""

    __slots__ = ("_key", "_window", "wait")

    def __init__(self, wait: float | None, key: Hashable, window: list[float] | None) -> None:
        self.wait = wait
        self._key = key
        self._window = window


class RateLimiter:
    """At most `limit` hits per key in each window of `window_seconds`.

    Windows are fixed, starting at a key's first hit. The number of keys
    tracked is bounded: when full, expired windows are dropped, then the
    oldest ones.
    """

    def __init__(
        self,
        limit: int,
        window_seconds: float,
        max_keys: int = 10_000,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._clock = clock
        self._lock = threading.Lock()
        # key -> [window start, hits], oldest window first
        self._windows: OrderedDict[Hashable, list[float]] = OrderedDict()

    def hit(self, key: Hashable) -> float | None:
        """Count one hit. Returns None if it is within the limit, otherwise
        the seconds until the key's window ends; a refused hit is not counted."""
        with self._lock:
            return self._hit(key)[0]

    def reserve(self, key: Hashable) -> Reservation:
        """Count one hit that `release` can take back.

        For counting failures: reserve before every attempt and release the
        ones that do not fail. Attempts in progress then count against the
        limit, so attempts made at the same moment cannot all slip under it.
        """
        with self._lock:
            wait, window = self._hit(key)
            return Reservation(wait, key, window)

    def release(self, reservation: Reservation) -> None:
        """Take back a reserved hit, once, and only from the window it was
        counted in: a window that has since ended or been dropped is left alone."""
        with self._lock:
            window, reservation._window = reservation._window, None
            if window is not None and self._current(reservation._key, self._clock()) is window:
                window[1] -= 1

    def _hit(self, key: Hashable) -> tuple[float | None, list[float] | None]:
        """The wait if refused, and the window the hit was counted in if not."""
        now = self._clock()
        window = self._current(key, now)
        if window is None:
            self._make_room(now)
            window = self._windows[key] = [now, 1]
            return None, window
        if window[1] >= self.limit:
            return window[0] + self.window_seconds - now, None
        window[1] += 1
        return None, window

    def _current(self, key: Hashable, now: float) -> list[float] | None:
        window = self._windows.get(key)
        if window is not None and now - window[0] >= self.window_seconds:
            del self._windows[key]
            return None
        return window

    def _make_room(self, now: float) -> None:
        if len(self._windows) < self.max_keys:
            return
        # Windows are in start order, so the expired ones are at the front.
        while self._windows:
            key, window = next(iter(self._windows.items()))
            if now - window[0] < self.window_seconds:
                break
            del self._windows[key]
        while len(self._windows) >= self.max_keys:
            self._windows.popitem(last=False)


class Recent:
    """What was seen in the last `seconds`, up to `max_keys` things; the
    oldest go first."""

    def __init__(
        self,
        seconds: float,
        max_keys: int = 10_000,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.seconds = seconds
        self.max_keys = max_keys
        self._clock = clock
        self._lock = threading.Lock()
        # key -> when it was added, oldest first
        self._seen: OrderedDict[Hashable, float] = OrderedDict()

    def add(self, key: Hashable) -> None:
        with self._lock:
            self._seen.pop(key, None)
            self._seen[key] = self._clock()
            while len(self._seen) > self.max_keys:
                self._seen.popitem(last=False)

    def __contains__(self, key: Hashable) -> bool:
        with self._lock:
            added = self._seen.get(key)
            if added is None:
                return False
            if self._clock() - added >= self.seconds:
                del self._seen[key]
                return False
            return True
