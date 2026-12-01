"""SSRF guard for URLs the server itself connects to (model / Ollama base URLs).

In production a base URL may only point at public addresses, unless
``ALLOW_PRIVATE_MODEL_URLS=true`` (e.g. an Ollama on the same private
network). Every resolved address is checked, so a public hostname that
resolves to a private IP is rejected too.

Residual risk: DNS rebinding between this check and the provider SDK's own
connection. Closing it would mean pinning the resolved IP inside every SDK's
HTTP client, which is out of scope; the check still blocks the common cases
(typed internal addresses, metadata endpoints, hostnames that resolve to
private ranges).
"""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Callable
from typing import TYPE_CHECKING
from urllib.parse import urlsplit

if TYPE_CHECKING:
    from src.core.settings import Settings

MESSAGE = (
    "This URL points to a private or reserved address. "
    "Set ALLOW_PRIVATE_MODEL_URLS=true to allow it."
)
_METADATA = {
    ipaddress.ip_address("169.254.169.254"),
    ipaddress.ip_address("fd00:ec2::254"),
}

Resolver = Callable[[str, int], list[str]]


class UnsafeURLError(ValueError):
    def __init__(self) -> None:
        super().__init__(MESSAGE)


def _getaddrinfo(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]).split("%", 1)[0] for info in infos]


def _is_unsafe(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return (
        ip in _METADATA
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


def assert_public_url(url: str, *, resolver: Resolver = _getaddrinfo) -> None:
    """Raise UnsafeURLError unless ``url`` is http(s) and every address is public."""
    parts = urlsplit(url.strip())
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise UnsafeURLError
    host = parts.hostname
    try:
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError as err:
        raise UnsafeURLError from err
    try:
        addresses = [ipaddress.ip_address(host)]
    except ValueError:
        try:
            addresses = [ipaddress.ip_address(a) for a in resolver(host, port)]
        except (OSError, ValueError) as err:
            raise UnsafeURLError from err
    if not addresses or any(_is_unsafe(ip) for ip in addresses):
        raise UnsafeURLError


def guard_model_url(url: str | None, settings: Settings) -> None:
    """Apply assert_public_url only in production without the opt-out flag."""
    if not url or not settings.is_production or settings.allow_private_model_urls:
        return
    assert_public_url(url)
