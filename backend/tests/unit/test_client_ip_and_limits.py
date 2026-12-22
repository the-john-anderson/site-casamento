from ipaddress import ip_network

import pytest

from app.infra.security.client_ip import UNKNOWN_IP, rate_limit_key, resolve_client_ip
from app.infra.security.rate_limit import SlidingWindowLimiter, StreamSlots
from tests.fake_clock import FakeClock

TRUSTED = (ip_network("10.0.0.0/8"), ip_network("::1/128"))


@pytest.mark.parametrize(
    ("peer", "cloudflare", "forwarded", "expected"),
    [
        # Quem não é proxy conhecido não escolhe o próprio IP.
        ("203.0.113.7", "198.51.100.1", "198.51.100.2", "203.0.113.7"),
        ("10.0.0.2", "198.51.100.1", "198.51.100.2", "198.51.100.1"),
        ("10.0.0.2", None, "198.51.100.2", "198.51.100.2"),
        ("10.0.0.2", "lixo", "198.51.100.2", "198.51.100.2"),
        # O que o convidado escreveu fica à esquerda do que o proxy acrescentou.
        ("10.0.0.2", None, "1.1.1.1, 198.51.100.2, 10.0.0.9", "198.51.100.2"),
        ("10.0.0.2", None, "1.1.1.1, lixo, 10.0.0.9", "10.0.0.9"),
        ("10.0.0.2", None, "10.0.0.5", "10.0.0.5"),
        ("10.0.0.2", None, "", "10.0.0.2"),
        ("10.0.0.2", None, None, "10.0.0.2"),
        ("::1", None, "2001:db8::1", "2001:db8::1"),
        ("::ffff:10.0.0.2", None, "::ffff:198.51.100.2", "198.51.100.2"),
        (None, "198.51.100.1", None, UNKNOWN_IP),
        ("testclient", "198.51.100.1", None, UNKNOWN_IP),
    ],
)
def test_client_ip(peer: str | None, cloudflare: str | None, forwarded: str | None, expected: str) -> None:
    resolved = resolve_client_ip(peer, cf_connecting_ip=cloudflare, forwarded_for=forwarded, trusted=TRUSTED)
    assert resolved == expected


def test_ipv6_neighbours_share_the_limit() -> None:
    assert rate_limit_key("2001:db8:1:2::1") == rate_limit_key("2001:db8:1:2:ffff::9") == "2001:db8:1:2::/64"
    assert rate_limit_key("2001:db8:1:3::1") != rate_limit_key("2001:db8:1:2::1")
    assert rate_limit_key("203.0.113.7") == "203.0.113.7"


def test_window_slides() -> None:
    clock = FakeClock()
    limiter = SlidingWindowLimiter(limit=2, window_seconds=60, clock=clock)
    assert limiter.hit("a") is None
    clock.now += 20
    assert limiter.hit("a") is None
    assert limiter.hit("a") == 40
    assert limiter.hit("b") is None
    clock.now += 41
    assert limiter.hit("a") is None
    assert limiter.hit("a") == 19


def test_looking_at_the_window_does_not_use_it() -> None:
    clock = FakeClock()
    limiter = SlidingWindowLimiter(limit=1, window_seconds=60, clock=clock)
    assert [limiter.retry_after("a") for _ in range(3)] == [None] * 3
    assert limiter.hit("a") is None
    clock.now += 20
    assert [limiter.retry_after("a") for _ in range(3)] == [40] * 3
    clock.now += 40
    assert limiter.retry_after("a") is None
    assert limiter.hit("b") is None
    assert limiter.hit("a") is None


def test_limiter_memory_is_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.infra.security.rate_limit._MAX_TRACKED_KEYS", 3)
    clock = FakeClock()
    limiter = SlidingWindowLimiter(limit=1, window_seconds=60, clock=clock)
    for key in "abcd":
        assert limiter.hit(key) is None
    # "a" foi esquecido para caber o "d"; os recentes continuam contados.
    assert limiter.hit("d") is not None
    assert limiter.hit("a") is None
    clock.now += 61
    assert limiter.hit("z") is None
    assert limiter.hit("a") is None


def test_stream_slots_are_returned() -> None:
    slots = StreamSlots(total=2, per_key=1)
    with slots.hold("a") as first, slots.hold("a") as same_key, slots.hold("b") as second, slots.hold("c") as third:
        assert (first, same_key, second, third) == (True, False, True, False)
    with slots.hold("a") as again:
        assert again
