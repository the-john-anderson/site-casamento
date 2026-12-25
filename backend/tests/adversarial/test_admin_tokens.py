"""Tokens falsos contra cada rota do admin, com o autenticador e a configuração de produção."""

from typing import TYPE_CHECKING, Final
from uuid import uuid4

import httpx
import pytest

from tests.access_tokens import (
    BAD_CLAIMS,
    EMAIL,
    KEY,
    OTHER_KEY,
    access_token,
    certs,
    forged_tokens,
    public_jwk,
)
from tests.adversarial.production import Production, running_production
from tests.adversarial.support import as_object, assert_problem
from tests.fake_http import reply

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator
    from pathlib import Path

pytestmark = pytest.mark.anyio

HEADER: Final = "Cf-Access-Jwt-Assertion"
ROUTES: Final = (
    ("GET", "/api/admin/summary"),
    ("GET", "/api/admin/orders"),
    ("GET", "/api/admin/mural"),
    ("PATCH", f"/api/admin/mural/{uuid4()}"),
    ("DELETE", f"/api/admin/orders/{uuid4()}/personal-data"),
)
_VOLATILE: Final = ("request_id", "trace_id", "instance")


@pytest.fixture
async def shop(tmp_path: Path) -> AsyncGenerator[Production]:
    async with running_production(tmp_path) as running:
        yield running


async def _call(shop: Production, method: str, path: str, *tokens: str) -> httpx.Response:
    content = b'{"hidden":true}' if method == "PATCH" else None
    headers = [(HEADER.encode(), token.encode("latin-1")) for token in tokens]
    headers.append((b"Content-Type", b"application/json"))
    return await shop.client.request(method, path, content=content, headers=headers)


async def test_every_forgery_fails_the_same_way_on_every_route(shop: Production) -> None:
    bad_claims = [access_token(claims=changes) for changes in BAD_CLAIMS.values()]
    attacks: list[tuple[str, ...]] = [(), *((token,) for token in (*forged_tokens().values(), *bad_claims))]
    shapes: set[str] = set()
    for method, path in ROUTES:
        for tokens in attacks:
            problem = assert_problem(await _call(shop, method, path, *tokens), 401, "unauthorized")
            shapes.add(str({field: value for field, value in problem.items() if field not in _VOLATILE}))
    # Uma resposta diferente contaria ao atacante o que faltou acertar.
    assert len(shapes) == 1
    # Tokens falsos não viram tráfego contra o Cloudflare.
    assert len(shop.network.sent("certs")) == 1


async def test_a_real_token_opens_every_route(shop: Production) -> None:
    codes = [(await _call(shop, method, path, access_token())).status_code for method, path in ROUTES]
    assert codes == [200, 200, 200, 404, 404]


async def test_two_headers_are_never_better_than_the_first(shop: Production) -> None:
    good, bad = access_token(), access_token(OTHER_KEY)
    assert (await _call(shop, "GET", "/api/admin/summary", bad, good)).status_code == 401
    assert (await _call(shop, "GET", "/api/admin/summary", f"{bad}, {good}")).status_code == 401
    assert (await _call(shop, "GET", "/api/admin/summary", f"Bearer {good}")).status_code == 401


@pytest.mark.parametrize(
    "outage",
    [
        httpx.ConnectError("sem rede"),
        httpx.ReadTimeout("demorou"),
        reply(500),
        reply(404),
        reply(200, []),
        reply(200, {"keys": []}),
        reply(200, {"keys": "k1"}),
        reply(302),
        httpx.Response(200, text="<html>manutenção</html>"),
        httpx.Response(200, content=b'{"keys":' + b"[" * 100_000),
        certs(public_jwk(OTHER_KEY, "k1")),
    ],
)
async def test_without_the_right_keys_the_door_stays_shut(
    shop: Production, outage: httpx.Response | httpx.RequestError
) -> None:
    shop.network.answers["certs"] = outage
    for method, path in ROUTES:
        _ = assert_problem(await _call(shop, method, path, access_token()), 401, "unauthorized")
    assert (await shop.client.get("/api/catalog")).status_code == 200


async def test_the_allow_list_is_checked_after_the_signature(tmp_path: Path) -> None:
    async with running_production(tmp_path, admin_emails=EMAIL) as shop:
        guest = access_token(claims={"email": "penetra@example.com"})
        forged = access_token(OTHER_KEY)
        for method, path in ROUTES:
            _ = assert_problem(await _call(shop, method, path, guest), 403, "forbidden")
            _ = assert_problem(await _call(shop, method, path, forged), 401, "unauthorized")
        allowed = await _call(shop, "GET", "/api/admin/summary", access_token(KEY, claims={"email": EMAIL.upper()}))
        assert as_object(allowed)["paid_orders"] == 0
