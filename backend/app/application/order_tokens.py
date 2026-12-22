"""Credencial do convidado: 256 bits aleatórios no cookie, só o hash no banco."""

import hashlib
import hmac
import secrets
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Iterable


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str, hashes: Iterable[str]) -> bool:
    candidate = hash_token(token)
    matched = False
    # Compara com todos, sem parar no primeiro acerto, para o tempo não depender da posição.
    for stored in hashes:
        matched |= hmac.compare_digest(candidate, stored)
    return matched
