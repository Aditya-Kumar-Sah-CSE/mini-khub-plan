"""Strict SSRF protection for user-supplied monitoring URLs.

Covers:
- Scheme validation (https:// required unless ALLOW_LOCAL_MONITORING_URLS=true).
- Userinfo rejection (blocks user:pass@host bypass attempts).
- DNS resolution via socket.getaddrinfo() validating EVERY returned IP address.
- Blocking private, loopback, link-local (incl. 169.254.169.254), CGNAT
  (100.64.0.0/10), multicast, reserved, unspecified, and IPv4-mapped IPv6 IPs.
- Redirect destination re-validation (follow_redirects=False with bounded hops).
"""

from __future__ import annotations

import ipaddress
import os
import socket
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

MAX_REDIRECT_HOPS = 3
DEFAULT_TIMEOUT_SECONDS = 10.0

_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


class SSRFBlockedError(ValueError):
    """Raised when a URL or any resolved IP/redirect violates SSRF policy."""


def _allow_local_urls() -> bool:
    return os.getenv("ALLOW_LOCAL_MONITORING_URLS", "").strip().lower() in ("1", "true", "yes")


def _check_ip(ip_str: str, allow_local: bool) -> None:
    ip = ipaddress.ip_address(ip_str)
    # Unwrap IPv4-mapped IPv6 (e.g., ::ffff:169.254.169.254)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped

    if ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
        raise SSRFBlockedError(f"Blocked non-routable IP address: {ip}")

    if not allow_local:
        if ip.is_private or ip.is_loopback:
            raise SSRFBlockedError(f"Blocked private/loopback IP address: {ip}")
        if isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT_NET:
            raise SSRFBlockedError(f"Blocked carrier-grade NAT IP address: {ip}")


def validate_monitoring_url(
    url: str,
    resolver=socket.getaddrinfo,
) -> str:
    """Validate URL scheme, userinfo, hostname, and ALL resolved DNS IPs."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise SSRFBlockedError("URL is required.")

    parsed = urlparse(cleaned)
    allow_local = _allow_local_urls()

    if parsed.scheme not in ("https", "http"):
        raise SSRFBlockedError(f"Unsupported URL scheme: {parsed.scheme!r}. Use https://.")
    if parsed.scheme == "http" and not allow_local:
        raise SSRFBlockedError("Only https:// URLs are permitted unless ALLOW_LOCAL_MONITORING_URLS=true.")

    if parsed.username is not None or parsed.password is not None:
        raise SSRFBlockedError("URLs containing embedded credentials (userinfo) are blocked.")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise SSRFBlockedError("URL hostname is missing.")

    if not allow_local and hostname in ("localhost", "metadata.google.internal", "metadata"):
        raise SSRFBlockedError(f"Blocked restricted hostname: {hostname}")

    # Direct IP literal check before DNS lookup
    try:
        ipaddress.ip_address(hostname)
        _check_ip(hostname, allow_local)
        return cleaned
    except ValueError:
        pass

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = resolver(hostname, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise SSRFBlockedError(f"DNS resolution failed for {hostname}: {exc}") from exc

    if not infos:
        raise SSRFBlockedError(f"DNS resolution returned no addresses for {hostname}.")

    for entry in infos:
        sockaddr = entry[4]
        if sockaddr and sockaddr[0]:
            _check_ip(str(sockaddr[0]), allow_local)

    return cleaned


def ssrf_safe_get_json(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_hops: int = MAX_REDIRECT_HOPS,
    resolver=socket.getaddrinfo,
    client_factory=httpx.Client,
) -> dict[str, Any]:
    """Perform a GET request validating the initial URL and EVERY redirect destination."""
    current_url = validate_monitoring_url(url, resolver=resolver)
    current_params = params

    with client_factory(timeout=timeout, follow_redirects=False) as client:
        for _ in range(max_hops + 1):
            resp = client.get(current_url, headers=headers, params=current_params)
            if resp.is_redirect:
                location = resp.headers.get("location")
                if not location:
                    raise SSRFBlockedError("Redirect response missing Location header.")
                next_url = urljoin(current_url, location)
                current_url = validate_monitoring_url(next_url, resolver=resolver)
                current_params = None  # Query params already encoded on Location
                continue
            resp.raise_for_status()
            return resp.json()

    raise SSRFBlockedError(f"Exceeded maximum redirect hops ({max_hops}).")

