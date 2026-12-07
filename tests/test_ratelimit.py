import threading

from llm_tradecraft_db.api.ratelimit import RateLimiter, Recent


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_hits_beyond_the_limit_are_refused_until_the_window_ends() -> None:
    clock = Clock()
    limiter = RateLimiter(limit=2, window_seconds=60, clock=clock)
    assert limiter.hit("a") is None
    clock.now += 10
    assert limiter.hit("a") is None
    assert limiter.hit("a") == 50
    assert limiter.hit("b") is None  # other keys are unaffected

    clock.now += 50
    assert limiter.hit("a") is None  # a new window


def test_a_refused_hit_does_not_extend_the_window() -> None:
    clock = Clock()
    limiter = RateLimiter(limit=1, window_seconds=60, clock=clock)
    limiter.hit("a")
    for _ in range(5):
        clock.now += 10
        assert limiter.hit("a") is not None
    clock.now += 10
    assert limiter.hit("a") is None


def test_a_released_reservation_is_not_counted() -> None:
    clock = Clock()
    limiter = RateLimiter(limit=2, window_seconds=60, clock=clock)
    for _ in range(5):
        reservation = limiter.reserve("a")
        assert reservation.wait is None
        limiter.release(reservation)
    kept = limiter.reserve("a")
    released = limiter.reserve("a")
    refused = limiter.reserve("a")
    assert (kept.wait, released.wait, refused.wait) == (None, None, 60)

    limiter.release(refused)  # it was never counted, so nothing is freed
    assert limiter.hit("a") is not None
    limiter.release(released)
    limiter.release(released)  # only once
    assert limiter.hit("a") is None
    assert limiter.hit("a") is not None


def test_a_reservation_is_released_only_from_its_own_window() -> None:
    clock = Clock()
    limiter = RateLimiter(limit=2, window_seconds=60, max_keys=2, clock=clock)

    # The window ends, and a new one fills, while the attempt is in progress.
    slow = limiter.reserve("a")
    clock.now += 60
    assert limiter.hit("a") is None and limiter.hit("a") is None
    limiter.release(slow)
    assert limiter.hit("a") is not None

    # The window is dropped to make room, and the key starts another.
    clock.now += 60
    slow = limiter.reserve("b")
    limiter.hit("c")
    limiter.hit("d")  # "b", the oldest, is dropped
    assert limiter.hit("b") is None and limiter.hit("b") is None
    limiter.release(slow)
    assert limiter.hit("b") is not None

    # Its window has ended and nothing replaced it.
    clock.now += 60
    slow = limiter.reserve("e")
    clock.now += 60
    limiter.release(slow)
    assert limiter.reserve("e").wait is None


def test_concurrent_reservations_do_not_exceed_the_limit() -> None:
    limiter = RateLimiter(limit=50, window_seconds=60)
    kept = []

    def worker(number: int) -> None:
        count = 0
        for attempt in range(200):
            reservation = limiter.reserve("a")
            if reservation.wait is None and attempt % 2:
                limiter.release(reservation)
            elif reservation.wait is None:
                count += 1
        kept.append(count)

    threads = [threading.Thread(target=worker, args=(number,)) for number in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sum(kept) == 50 and limiter._windows["a"][1] == 50


def test_the_number_of_keys_tracked_is_bounded() -> None:
    clock = Clock()
    limiter = RateLimiter(limit=1, window_seconds=60, max_keys=3, clock=clock)
    for key in "abc":
        limiter.hit(key)
        clock.now += 1
    limiter.hit("d")  # full, nothing expired: the oldest, "a", is dropped
    assert len(limiter._windows) == 3
    assert "a" not in limiter._windows
    assert limiter.hit("b") is not None

    clock.now += 60  # everything has expired
    limiter.hit("e")
    assert list(limiter._windows) == ["e"]


def test_concurrent_hits_do_not_exceed_the_limit() -> None:
    limiter = RateLimiter(limit=100, window_seconds=60)
    allowed = []

    def worker() -> None:
        allowed.append(sum(limiter.hit("a") is None for _ in range(100)))

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sum(allowed) == 100


def test_what_was_seen_lately_is_remembered_for_a_while_and_bounded() -> None:
    now = [0.0]
    recent = Recent(seconds=10, max_keys=2, clock=lambda: now[0])
    recent.add("a")
    now[0] = 5
    recent.add("b")
    assert "a" in recent and "b" in recent and "c" not in recent
    now[0] = 10
    assert "a" not in recent and "b" in recent
    recent.add("c")
    recent.add("d")
    assert "b" not in recent and "c" in recent and "d" in recent
