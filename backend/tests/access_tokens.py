"""Tokens do Cloudflare Access para testes: um emissor de verdade e as falsificações conhecidas."""

import base64
import hmac
import json
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Final

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm
from pydantic import JsonValue, TypeAdapter

from tests.fake_http import reply

if TYPE_CHECKING:
    import httpx

TEAM: Final = "https://noivos.cloudflareaccess.com"
AUDIENCE: Final = "f" * 64
EMAIL: Final = "laila@example.com"
KEY: Final = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY: Final = rsa.generate_private_key(public_exponent=65537, key_size=2048)

type Jwk = dict[str, JsonValue]

_jwks: TypeAdapter[Jwk] = TypeAdapter(Jwk)


def public_jwk(key: rsa.RSAPrivateKey, kid: str) -> Jwk:
    return _jwks.validate_json(RSAAlgorithm.to_jwk(key.public_key())) | {"kid": kid, "alg": "RS256", "use": "sig"}


def certs(*keys: Jwk) -> httpx.Response:
    return reply(200, {"keys": list(keys), "public_certs": []})


def claims_for(**changes: object) -> dict[str, object]:
    now = datetime.now(UTC)
    claims: dict[str, object] = {
        "iss": TEAM,
        "aud": [AUDIENCE],
        "email": EMAIL,
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(hours=1),
        "type": "app",
    }
    return {name: value for name, value in (claims | changes).items() if value is not None}


def access_token(
    key: rsa.RSAPrivateKey = KEY,
    kid: str = "k1",
    *,
    claims: dict[str, object] | None = None,
    algorithm: str = "RS256",
    headers: dict[str, object] | None = None,
) -> str:
    return jwt.encode(
        claims_for(**(claims or {})), key, algorithm=algorithm, headers={"kid": kid, "typ": "JWT"} | (headers or {})
    )


BAD_CLAIMS: Final[dict[str, dict[str, object]]] = {
    "outra aplicação": {"aud": ["outra-aplicacao"]},
    "sem aud": {"aud": None},
    "outro time": {"iss": "https://outro.cloudflareaccess.com"},
    "iss com sufixo": {"iss": f"{TEAM}/"},
    "sem iss": {"iss": None},
    "vencido": {"exp": datetime(2020, 1, 1, tzinfo=UTC)},
    "sem exp": {"exp": None},
    "sem iat": {"iat": None},
    "ainda não vale": {"nbf": datetime(2090, 1, 1, tzinfo=UTC)},
    "token de serviço, sem e-mail": {"email": None},
    "e-mail vazio": {"email": ""},
    "e-mail sem arroba": {"email": "sem-arroba"},
    "e-mail em lista": {"email": ["a@example.com"]},
}


def _part(value: object) -> str:
    return _encode(json.dumps(value).encode())


def _encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def forged_tokens() -> dict[str, str]:
    header, payload, signature = access_token().split(".")
    confused = f"{_part({'alg': 'HS256', 'kid': 'k1'})}.{payload}"
    public_key = json.dumps(public_jwk(KEY, "k1")).encode()
    mac = _encode(hmac.digest(public_key, confused.encode(), "sha256"))
    stamps = {"iat": 1, "nbf": 1, "exp": 4_000_000_000}
    embedded: dict[str, object] = {"jwk": public_jwk(OTHER_KEY, "k1")}
    return {
        "vazio": "",
        "lixo": "lixo",
        "só pontos": "..",
        "não ASCII": "\xe3.\xe3.\xe3",
        "sem assinatura": f"{header}.{payload}.",
        "assinatura trocada": f"{header}.{payload}.{signature[::-1]}",
        "corpo trocado": f"{header}.{_part(claims_for(email='x@example.com') | stamps)}.{signature}",
        "outra chave": access_token(OTHER_KEY),
        "kid desconhecido": access_token(OTHER_KEY, kid="k9"),
        "kid com caminho": access_token(OTHER_KEY, kid="../../k1"),
        "chave embutida no cabeçalho": access_token(OTHER_KEY, headers=embedded),
        "chave em endereço do atacante": access_token(OTHER_KEY, headers={"jku": "https://golpe.example/certs"}),
        "algoritmo vizinho": access_token(algorithm="RS512"),
        "alg none": f"{_part({'alg': 'none', 'kid': 'k1'})}.{payload}.",
        "alg NoNe": f"{_part({'alg': 'NoNe', 'kid': 'k1'})}.{payload}.",
        "sem kid": jwt.encode(claims_for(), KEY, algorithm="RS256"),
        "kid numérico": f"{_part({'alg': 'RS256', 'kid': 1})}.{payload}.{signature}",
        "HS256 com a chave pública": f"{confused}.{mac}",
        "cabeçalho aninhado demais": f"{_encode(b'{"a":' + b'[' * 12_000)}.{payload}.{signature}",
    }
