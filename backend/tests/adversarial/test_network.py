"""Ataques que só existem na rede: IP falsificado, conexões presas e corpos que nunca acabam."""

import socket
import struct
import time
from ipaddress import ip_address
from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import pytest

from app.api.application import create_app
from app.composition import build_services
from app.infra.config import Settings
from tests.adversarial.production import Production, running_production
from tests.adversarial.support import assert_problem, order_id_of, order_token_of
from tests.factories import pix_payload
from tests.live_server import live_server

if TYPE_CHECKING:
    from collections.abc import Generator
    from pathlib import Path

LIMIT: Final = 3
STREAMS_PER_IP: Final = 2
GUEST: Final = "198.51.100.7"

type Headers = list[tuple[str, str]]
type Address = tuple[str, int]


async def _codes(shop: Production, attempts: list[Headers]) -> list[int]:
    return [
        (
            await shop.client.post(
                "/api/orders", json=pix_payload(), headers=[*headers, ("Idempotency-Key", str(uuid4()))]
            )
        ).status_code
        for headers in attempts
    ]


@pytest.mark.anyio
async def test_a_direct_visitor_cannot_choose_the_address(tmp_path: Path) -> None:
    spoofed: list[Headers] = [
        [("CF-Connecting-IP", f"203.0.113.{turn}"), ("X-Forwarded-For", f"203.0.113.{turn}")] for turn in range(5)
    ]
    async with running_production(tmp_path, peer="192.0.2.66", rate_limit_orders=LIMIT) as shop:
        assert await _codes(shop, spoofed) == [201] * LIMIT + [429] * 2


@pytest.mark.anyio
@pytest.mark.parametrize("name", ["cloudflare", "sem Cloudflare", "cabeçalho repetido", "vizinhos IPv6"])
async def test_a_guest_behind_the_proxy_cannot_escape_the_limit(tmp_path: Path, name: str) -> None:
    attempts: dict[str, list[Headers]] = {
        "cloudflare": [[("CF-Connecting-IP", GUEST), ("X-Forwarded-For", f"203.0.113.{turn}")] for turn in range(5)],
        "sem Cloudflare": [[("X-Forwarded-For", f"203.0.113.{turn}, {GUEST}")] for turn in range(5)],
        "cabeçalho repetido": [
            [("X-Forwarded-For", f"203.0.113.{turn}"), ("X-Forwarded-For", GUEST)] for turn in range(5)
        ],
        "vizinhos IPv6": [[("CF-Connecting-IP", str(ip_address("2001:db8::") + turn))] for turn in range(5)],
    }
    async with running_production(tmp_path, rate_limit_orders=LIMIT) as shop:
        assert await _codes(shop, attempts[name]) == [201] * LIMIT + [429] * 2
        # Quem vem de outro endereço não paga pelo abuso.
        assert await _codes(shop, [[("CF-Connecting-IP", "198.51.100.8")]]) == [201]


@pytest.mark.anyio
async def test_another_spelling_of_the_path_has_the_same_limit(tmp_path: Path) -> None:
    async with running_production(tmp_path, rate_limit_orders=LIMIT) as shop:
        codes = [
            (await shop.client.post(path, json=pix_payload(), headers={"Idempotency-Key": str(uuid4())})).status_code
            for path in ("/api/%6Frders", "/%61pi/orders", "/api/order%73", "/api/%6F%72ders")
        ]
        assert codes == [201] * LIMIT + [429]
        for path in ("/api/orders/", "/api//orders", "/API/orders"):
            _ = assert_problem(await shop.client.post(path, json=pix_payload()), 404, "not-found")


@pytest.mark.anyio
async def test_failed_attempts_also_count(tmp_path: Path) -> None:
    """Testar cartões roubados é justamente mandar pedidos que falham."""
    async with running_production(tmp_path, rate_limit_orders=LIMIT) as shop:
        for _ in range(LIMIT):
            _ = assert_problem(await shop.order(lines=[]), 422, "validation")
        blocked = await shop.order()
        _ = assert_problem(blocked, 429, "rate-limited")
        assert int(blocked.headers["retry-after"]) > 0


@pytest.fixture
def address(tmp_path: Path) -> Generator[Address]:
    settings = Settings(database_path=tmp_path / "pokemart.db", sse_max_streams_per_ip=STREAMS_PER_IP)
    with live_server(create_app(build_services(settings))) as running:
        yield running


def _connect(address: Address) -> socket.socket:
    return socket.create_connection(address, timeout=5)


def _read(connection: socket.socket) -> bytes:
    received = b""
    while b"\r\n\r\n" not in received:
        chunk = connection.recv(65536)
        if not chunk:
            break
        received += chunk
    return received


def _follow(address: Address, order_id: object, token: str) -> tuple[socket.socket, bytes]:
    connection = _connect(address)
    connection.sendall(
        f"GET /api/orders/{order_id}/events HTTP/1.1\r\nHost: x\r\nCookie: order_token={token}\r\n\r\n".encode()
    )
    return connection, _read(connection).split(b"\r\n", 1)[0]


def _drop(connection: socket.socket) -> None:
    """Fecha com RST, como um celular que perdeu o sinal no meio."""
    connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
    connection.close()


def test_dropped_streams_give_their_places_back(address: Address) -> None:
    host, port = address
    created = httpx.post(
        f"http://{host}:{port}/api/orders", json=pix_payload(), headers={"Idempotency-Key": str(uuid4())}
    )
    order_id, token = order_id_of(created), order_token_of(created)
    for _ in range(3):
        streams = [_follow(address, order_id, token) for _ in range(STREAMS_PER_IP)]
        assert [status for _, status in streams] == [b"HTTP/1.1 200 OK"] * STREAMS_PER_IP
        refused, status = _follow(address, order_id, token)
        assert status == b"HTTP/1.1 429 Too Many Requests"
        for connection in (refused, *(stream for stream, _ in streams)):
            _drop(connection)
        deadline = time.monotonic() + 5
        while True:
            connection, status = _follow(address, order_id, token)
            _drop(connection)
            if status.endswith(b"200 OK"):
                break
            assert time.monotonic() < deadline
            time.sleep(0.02)
        time.sleep(0.05)


def test_an_endless_upload_is_cut_early(address: Address) -> None:
    """O corpo não declara tamanho e nunca termina: a recusa vem assim que passa do limite."""
    with _connect(address) as connection:
        connection.sendall(
            b"POST /api/orders HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
            + f"Idempotency-Key: {uuid4()}\r\nTransfer-Encoding: chunked\r\n\r\n".encode()
        )
        for _ in range(5):
            connection.sendall(b"2000\r\n" + b" " * 0x2000 + b"\r\n")
        assert _read(connection).startswith(b"HTTP/1.1 413")


@pytest.mark.parametrize(
    "headers",
    [
        b"Content-Length: 5\r\nTransfer-Encoding: chunked\r\n",
        b"Content-Length: 5\r\nContent-Length: 6\r\n",
        b"Content-Length: -1\r\n",
        b"Content-Length: 99999999999999999999999\r\n",
        b"Transfer-Encoding: xchunked\r\n",
    ],
)
def test_ambiguous_framing_never_smuggles_a_second_request(address: Address, headers: bytes) -> None:
    hidden = b"0\r\n\r\nGET /api/catalog HTTP/1.1\r\nHost: x\r\n\r\n"
    with _connect(address) as connection:
        connection.sendall(b"POST /api/orders HTTP/1.1\r\nHost: x\r\n" + headers + b"\r\n" + hidden)
        connection.shutdown(socket.SHUT_WR)
        received = b""
        while chunk := connection.recv(65536):
            received += chunk
    assert b"200 OK" not in received
    assert b"sofa-soneca" not in received
