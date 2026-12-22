"""Quem é o admin: JWT do Cloudflare Access em produção, identidade fixa em desenvolvimento."""

import asyncio
import logging
import time
from typing import TYPE_CHECKING, Annotated, Final

import httpx
import jwt
from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError

from app.domain.errors import ForbiddenError, UnauthorizedError

if TYPE_CHECKING:
    from collections.abc import Callable

logger = logging.getLogger(__name__)

DEV_ADMIN_EMAIL: Final = "dev@localhost"
_ALGORITHM: Final = "RS256"
_LEEWAY_SECONDS: Final = 30
_TIMEOUT: Final = httpx.Timeout(5.0)
_REFRESH_AFTER_SECONDS: Final = 3600.0
# Se o Cloudflare não responder, as chaves já conhecidas valem só até aqui; depois ninguém entra.
_KEYS_EXPIRE_AFTER_SECONDS: Final = 24 * 3600.0
_MIN_SECONDS_BETWEEN_REFRESHES: Final = 60.0


async def authenticate_dev_admin(assertion: str | None) -> str:
    del assertion
    return DEV_ADMIN_EMAIL


class _Header(BaseModel):
    model_config = ConfigDict(extra="ignore", hide_input_in_errors=True)

    alg: str
    kid: str


class _Claims(BaseModel):
    model_config = ConfigDict(extra="ignore", hide_input_in_errors=True)

    # Tokens de serviço do Access não têm e-mail e não entram no painel.
    email: Annotated[str, Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+$")]


class _KeySet(BaseModel):
    model_config = ConfigDict(extra="ignore", hide_input_in_errors=True)

    keys: list[dict[str, JsonValue]]


_headers: TypeAdapter[_Header] = TypeAdapter(_Header)
_claims: TypeAdapter[_Claims] = TypeAdapter(_Claims)
_key_sets: TypeAdapter[_KeySet] = TypeAdapter(_KeySet)


class CloudflareAccessAuthenticator:
    def __init__(
        self,
        *,
        client: httpx.AsyncClient,
        team_domain: str,
        audience: str,
        allowed_emails: tuple[str, ...] = (),
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client: httpx.AsyncClient = client
        self._team_domain: str = team_domain
        self._audience: str = audience
        self._allowed_emails: frozenset[str] = frozenset(email.casefold() for email in allowed_emails)
        self._clock: Callable[[], float] = clock
        self._keys: dict[str, jwt.PyJWK] = {}
        self._fetched_at: float | None = None
        self._attempted_at: float | None = None
        self._refresh_lock: asyncio.Lock = asyncio.Lock()

    async def authenticate(self, assertion: str | None) -> str:
        """Devolve o e-mail verificado ou levanta `UnauthorizedError`/`ForbiddenError`."""
        if not assertion:
            raise UnauthorizedError
        try:
            email = await self._verified_email(assertion)
        except (jwt.PyJWTError, ValidationError, RecursionError) as exc:
            # O RecursionError vem de um token com JSON aninhado demais.
            raise UnauthorizedError from exc
        if self._allowed_emails and email.casefold() not in self._allowed_emails:
            raise ForbiddenError
        return email

    async def _verified_email(self, assertion: str) -> str:
        header = _headers.validate_python(jwt.get_unverified_header(assertion))
        if header.alg != _ALGORITHM:
            raise UnauthorizedError
        payload: object = jwt.decode(
            assertion,
            await self._key(header.kid),
            algorithms=[_ALGORITHM],
            audience=self._audience,
            issuer=self._team_domain,
            leeway=_LEEWAY_SECONDS,
            options={"require": ["exp", "iat", "iss", "aud"]},
        )
        return _claims.validate_python(payload).email

    async def _key(self, kid: str) -> jwt.PyJWK:
        if kid not in self._keys or self._keys_age() > _REFRESH_AFTER_SECONDS:
            async with self._refresh_lock:
                # Outra requisição pode ter atualizado as chaves enquanto esta esperava.
                if kid not in self._keys or self._keys_age() > _REFRESH_AFTER_SECONDS:
                    await self._refresh()
        if kid not in self._keys or self._keys_age() > _KEYS_EXPIRE_AFTER_SECONDS:
            raise UnauthorizedError
        return self._keys[kid]

    def _keys_age(self) -> float:
        return float("inf") if self._fetched_at is None else self._clock() - self._fetched_at

    async def _refresh(self) -> None:
        """No máximo uma busca por minuto, para que tokens forjados não virem tráfego contra o Cloudflare."""
        now = self._clock()
        if self._attempted_at is not None and now - self._attempted_at < _MIN_SECONDS_BETWEEN_REFRESHES:
            return
        self._attempted_at = now
        try:
            response = await self._client.get(f"{self._team_domain}/cdn-cgi/access/certs", timeout=_TIMEOUT)
            key_set = _key_sets.validate_json(response.raise_for_status().content)
        except (httpx.HTTPError, ValidationError) as exc:
            logger.exception("access_keys_unavailable", extra={"reason": type(exc).__name__})
            return
        keys = [key for key in map(_load_key, key_set.keys) if key is not None]
        self._keys = {key.key_id: key for key in keys if key.key_id}
        self._fetched_at = now


def _load_key(data: dict[str, JsonValue]) -> jwt.PyJWK | None:
    """Uma chave estragada na lista não pode trancar quem usa as outras."""
    if data.get("kty") != "RSA":
        return None
    try:
        return jwt.PyJWK(data, algorithm=_ALGORITHM)
    except jwt.PyJWTError as exc:
        logger.warning("access_key_ignored", extra={"reason": type(exc).__name__})
        return None
