"""IP real do convidado. Cabeçalhos de proxy só valem quando quem conectou é um proxy conhecido."""

from ipaddress import IPv4Address, IPv6Address, IPv6Network, ip_address
from typing import TYPE_CHECKING, Final

if TYPE_CHECKING:
    from collections.abc import Sequence

    from app.infra.config import Network

type Address = IPv4Address | IPv6Address

UNKNOWN_IP: Final = "0.0.0.0"  # noqa: S104 - marcador de "desconhecido", não é um bind
_SUBSCRIBER_PREFIX: Final = 64


def resolve_client_ip(
    peer: str | None, *, cf_connecting_ip: str | None, forwarded_for: str | None, trusted: Sequence[Network]
) -> str:
    address = _parse(peer)
    if address is None:
        return UNKNOWN_IP
    if not _is_trusted(address, trusted):
        return str(address)
    if (cloudflare := _parse(cf_connecting_ip)) is not None:
        return str(cloudflare)
    # Da direita para a esquerda: o primeiro que não é proxy nosso foi escrito por um proxy em que confiamos.
    for part in reversed((forwarded_for or "").split(",")):
        hop = _parse(part)
        if hop is None:
            break
        address = hop
        if not _is_trusted(hop, trusted):
            break
    return str(address)


def rate_limit_key(ip: str) -> str:
    """Um assinante IPv6 controla um /64 inteiro, então o limite vale para a rede."""
    address = _parse(ip)
    if isinstance(address, IPv6Address):
        return str(IPv6Network((int(address), _SUBSCRIBER_PREFIX), strict=False))
    return ip


def _parse(value: str | None) -> Address | None:
    try:
        address = ip_address((value or "").strip())
    except ValueError:
        return None
    mapped = address.ipv4_mapped if isinstance(address, IPv6Address) else None
    return mapped or address


def _is_trusted(address: Address, trusted: Sequence[Network]) -> bool:
    return any(address in network for network in trusted)
