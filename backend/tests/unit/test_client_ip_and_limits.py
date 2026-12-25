from contextlib import ExitStack
from ipaddress import ip_network

import pytest

from app.infra.security.client_ip import UNKNOWN_IP, client_networks, resolve_client_ip, widest_network
from app.infra.security.rate_limit import ClientLimiter, SlidingWindowCardBrake, SlidingWindowLimiter, StreamSlots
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


def test_an_ipv6_client_counts_in_each_network_it_controls() -> None:
    networks = client_networks("2001:db8:1:2::1")
    assert networks == (("2001:db8:1:2::/64", 1), ("2001:db8:1::/56", 2), ("2001:db8:1::/48", 10))
    assert client_networks("2001:db8:1:2:ffff::9") == networks
    assert client_networks("2001:db8:1:3::1")[0] != networks[0]
    assert client_networks("203.0.113.7") == (("203.0.113.7", 1),)
    assert client_networks("::ffff:203.0.113.7") == (("::ffff:203.0.113.7", 1),)
    assert (widest_network("2001:db8:1:2::1"), widest_network("203.0.113.7")) == ("2001:db8:1::/48", "203.0.113.7")


def test_changing_ipv6_networks_does_not_reset_the_limit() -> None:
    limiter = ClientLimiter(limit=2, window_seconds=60, clock=FakeClock())

    def allowed(address: str) -> int:
        return [limiter.hit(address) for _ in range(5)].count(None)

    # Um /64 tem o limite; o /56 da casa inteira, o dobro; o /48, dez vezes.
    assert [allowed(f"2001:db8:1:{turn:x}::1") for turn in range(4)] == [2, 2, 0, 0]
    assert sum(allowed(f"2001:db8:1:{turn:x}00::1") for turn in range(1, 40)) == 2 * 10 - 4
    # Outro cliente, e quem usa IPv4, não são afetados.
    assert [allowed("2001:db8:2::1"), allowed("203.0.113.7"), allowed("203.0.113.8")] == [2, 2, 2]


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
    slots = StreamSlots(total=2, per_client=1)
    with slots.hold("a") as first, slots.hold("a") as same_key, slots.hold("b") as second, slots.hold("c") as third:
        assert (first, same_key, second, third) == (True, False, True, False)
    with slots.hold("a") as again:
        assert again


def test_one_ipv6_customer_does_not_take_every_stream() -> None:
    slots = StreamSlots(total=200, per_client=6)
    with ExitStack() as stack:
        held = [
            stack.enter_context(slots.hold(f"2001:db8:1:{network:x}::{tab}"))
            for network in range(0, 0x4000, 0x100)
            for tab in range(6)
        ]
        assert held.count(True) == 6 * 10
        assert stack.enter_context(slots.hold("203.0.113.7"))
    with slots.hold("2001:db8:1::1") as again:
        assert again


def test_card_charges_in_flight_take_a_place_in_the_brake() -> None:
    clock = FakeClock()
    brake = SlidingWindowCardBrake(limit=3, window_seconds=600, clock=clock)
    addresses = [f"203.0.113.{turn}" for turn in range(4)]
    assert [brake.start(address) for address in addresses] == [None, None, None, 30]
    # A vaga volta quando o cartão passa, e a recusa fica contada.
    assert not brake.finish(addresses[0], declined=False)
    assert brake.start(addresses[3]) is None
    assert [brake.finish(address, declined=True) for address in addresses[1:]] == [False, False, True]
    assert brake.start("203.0.113.9") == 600
    clock.now += 600
    assert brake.start("203.0.113.9") is None


def test_one_network_pauses_itself_before_the_whole_site() -> None:
    brake = SlidingWindowCardBrake(limit=30, client_limit=10, window_seconds=600, clock=FakeClock())
    refused = 0
    for turn in range(200):
        address = f"2001:db8:1:{turn:x}::1"
        if brake.start(address) is None:
            assert not brake.finish(address, declined=True)
            refused += 1
    assert refused == 10
    assert brake.start("203.0.113.7") is None
