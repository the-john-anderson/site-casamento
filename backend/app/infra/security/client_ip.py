"""IP real do convidado. Cabeçalhos de proxy só valem quando quem conectou é um proxy conhecido."""

from ipaddress import IPv4Address, IPv6Address, IPv6Network, ip_address
from typing import TYPE_CHECKING, Final

if TYPE_CHECKING:
    from collections.abc import Sequence

    from app.infra.config import Network

type Address = IPv4Address | IPv6Address

UNKNOWN_IP: Final = "0.0.0.0"  # noqa: S104 - marcador de "desconhecido", não é um bind
# Um assinante IPv6 controla um /64 inteiro, uma casa costuma receber um /56 e um servidor alugado, um /48. Cada rede
# maior tem uma folga maior, porque também pode juntar vários clientes da mesma operadora.
_IPV6_NETWORKS: Final = ((64, 1), (56, 2), (48, 10))
_WIDEST_PREFIX: Final = 48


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


def client_networks(ip: str) -> tuple[tuple[str, int], ...]:
    """As redes em que este cliente conta e quantas vezes o limite de um assinante cabe em cada uma."""
    address = _parse(ip)
    if isinstance(address, IPv6Address):
        return tuple((_network(address, prefix), share) for prefix, share in _IPV6_NETWORKS)
    return ((ip, 1),)


def widest_network(ip: str) -> str:
    """Devolve a maior rede que uma pessoa só costuma controlar."""
    address = _parse(ip)
    return _network(address, _WIDEST_PREFIX) if isinstance(address, IPv6Address) else ip


def _network(address: IPv6Address, prefix: int) -> str:
    return str(IPv6Network((int(address), prefix), strict=False))


def _parse(value: str | None) -> Address | None:
    try:
        address = ip_address((value or "").strip())
    except ValueError:
        return None
    mapped = address.ipv4_mapped if isinstance(address, IPv6Address) else None
    return mapped or address


def _is_trusted(address: Address, trusted: Sequence[Network]) -> bool:
    return any(address in network for network in trusted)
