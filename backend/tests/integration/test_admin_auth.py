from typing import Final

import httpx
import pytest

from app.domain.errors import ForbiddenError, UnauthorizedError
from app.infra.security.admin_auth import DEV_ADMIN_EMAIL, CloudflareAccessAuthenticator, authenticate_dev_admin
from tests.access_tokens import (
    AUDIENCE,
    BAD_CLAIMS,
    EMAIL,
    KEY,
    OTHER_KEY,
    TEAM,
    Jwk,
    access_token,
    certs,
    forged_tokens,
    public_jwk,
)
from tests.fake_clock import FakeClock
from tests.fake_http import FakeHttp, Reply, reply

pytestmark = pytest.mark.anyio

CERTS: Final = "GET /cdn-cgi/access/certs"


def _access(
    *replies: Reply, allowed: tuple[str, ...] = (), clock: FakeClock | None = None
) -> tuple[CloudflareAccessAuthenticator, FakeHttp]:
    api = FakeHttp({CERTS: list(replies or [certs(public_jwk(KEY, "k1"))])})
    access = CloudflareAccessAuthenticator(
        client=api.client(), team_domain=TEAM, audience=AUDIENCE, allowed_emails=allowed, clock=clock or FakeClock()
    )
    return access, api


async def test_valid_token_gives_the_email_and_keys_are_cached() -> None:
    access, api = _access()
    for _ in range(3):
        assert await access.authenticate(access_token()) == EMAIL
    (request,) = api.requests
    assert str(request.url) == f"{TEAM}/cdn-cgi/access/certs"


@pytest.mark.parametrize("name", sorted(BAD_CLAIMS))
async def test_bad_claims_are_refused(name: str) -> None:
    access, _ = _access()
    with pytest.raises(UnauthorizedError):
        _ = await access.authenticate(access_token(claims=BAD_CLAIMS[name]))


@pytest.mark.parametrize("name", sorted(forged_tokens()))
async def test_forged_tokens_are_refused(name: str) -> None:
    access, _ = _access()
    with pytest.raises(UnauthorizedError):
        _ = await access.authenticate(forged_tokens()[name])


async def test_missing_token_never_asks_for_keys() -> None:
    access, api = _access()
    with pytest.raises(UnauthorizedError):
        _ = await access.authenticate(None)
    assert api.requests == []


async def test_optional_email_list() -> None:
    access, _ = _access(allowed=("LAILA@example.com",))
    assert await access.authenticate(access_token()) == EMAIL
    with pytest.raises(ForbiddenError):
        _ = await access.authenticate(access_token(claims={"email": "penetra@example.com"}))


async def test_key_rotation_is_picked_up_but_refreshes_are_rare() -> None:
    clock = FakeClock()
    rotated = certs(public_jwk(KEY, "k1"), public_jwk(OTHER_KEY, "k2"))
    access, api = _access(certs(public_jwk(KEY, "k1")), rotated, clock=clock)
    assert await access.authenticate(access_token()) == EMAIL
    for _ in range(5):
        with pytest.raises(UnauthorizedError):
            _ = await access.authenticate(access_token(OTHER_KEY, kid="k2"))
    assert len(api.requests) == 1
    clock.now += 61
    assert await access.authenticate(access_token(OTHER_KEY, kid="k2")) == EMAIL
    assert len(api.requests) == 2


@pytest.mark.parametrize(
    "broken",
    [
        {"kty": "RSA", "kid": "k0"},
        {"kty": "RSA", "kid": "k0", "n": "AQ", "e": "AQAB"},
        {"kty": "RSA", "kid": "k0", "n": 5, "e": "AQAB"},
        {"kty": "EC", "kid": "k0"},
        {"kid": "k0"},
        {},
    ],
)
async def test_one_broken_key_does_not_lock_everybody_out(broken: Jwk) -> None:
    access, _ = _access(certs(broken, public_jwk(KEY, "k1")))
    assert await access.authenticate(access_token()) == EMAIL


@pytest.mark.parametrize("failure", [httpx.ConnectError("sem rede"), reply(500), reply(200, {"nada": 1})])
async def test_without_keys_nobody_enters(failure: Reply) -> None:
    access, _ = _access(failure)
    with pytest.raises(UnauthorizedError):
        _ = await access.authenticate(access_token())


async def test_known_keys_survive_an_outage_only_for_a_day() -> None:
    clock = FakeClock()
    access, _ = _access(certs(public_jwk(KEY, "k1")), httpx.ConnectError("sem rede"), clock=clock)
    assert await access.authenticate(access_token()) == EMAIL
    clock.now += 23 * 3600
    assert await access.authenticate(access_token()) == EMAIL
    clock.now += 2 * 3600
    with pytest.raises(UnauthorizedError):
        _ = await access.authenticate(access_token())


async def test_dev_identity() -> None:
    assert await authenticate_dev_admin(None) == DEV_ADMIN_EMAIL
