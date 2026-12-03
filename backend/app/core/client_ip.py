"""Client IP for rate limiting.

Nginx (docker/nginx.conf) sets `X-Real-IP $remote_addr`. That header is only
trusted when the direct peer is a configured proxy (`TRUSTED_PROXY_CIDRS`);
anyone else could simply send their own. `X-Forwarded-For` is not parsed: there
is a single proxy layer and clients can prepend arbitrary entries to that chain.
"""

from __future__ import annotations

from ipaddress import IPv6Address, ip_address

from fastapi import Request

from app.core.config import settings

UNKNOWN = "unknown"


def _parse(value: str | None) -> str | None:
    """Canonical address text, or None. IPv4-mapped IPv6 (`::ffff:1.2.3.4`, what a
    dual-stack listener reports for IPv4 peers) becomes plain IPv4, so it matches
    IPv4 proxy ranges and shares a rate-limit key with the same client over IPv4."""
    if not value:
        return None
    try:
        addr = ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(addr, IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return str(addr)


def client_ip(request: Request) -> str:
    peer = _parse(request.client.host if request.client else None)
    if peer is None:
        return UNKNOWN
    peer_addr = ip_address(peer)
    if any(peer_addr in net for net in settings.trusted_proxy_networks):
        forwarded = _parse(request.headers.get("x-real-ip"))
        if forwarded is not None:
            return forwarded
    return peer
