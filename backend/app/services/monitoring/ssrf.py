"""Strict SSRF protection and safe HTTP helpers for monitoring providers.

Covers:
- Scheme validation (https:// required unless ALLOW_LOCAL_MONITORING_URLS=true).
- Userinfo rejection (blocks user:pass@host bypass attempts).
- DNS resolution via socket.getaddrinfo() validating EVERY returned IP address.
- Blocking private, loopback, link-local (incl. 169.254.169.254), CGNAT
  (100.64.0.0/10), multicast, reserved, unspecified, and IPv4-mapped IPv6 IPs.
- Redirect destination re-validation (follow_redirects=False with bounded hops).
- Bounded timeout, safe transient retry (502/503/504), and 429 Retry-After surfacing.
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
_TRANSIENT_STATUSES = {502, 503, 504}


class SSRFBlockedError(ValueError):
    """Raised when a URL or any resolved IP/redirect violates SSRF policy."""


class UpstreamAPIError(RuntimeError):
    """Safe, credential-free error returned by an upstream monitoring provider."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        retry_after: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retry_after = retry_after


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

    # Direct IP literal check before DNS lookup (keep _check_ip outside try so SSRFBlockedError propagates)
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        pass
    else:
        _check_ip(hostname, allow_local)
        return cleaned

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


def _ssrf_safe_request_json(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_hops: int = MAX_REDIRECT_HOPS,
    max_retries: int = 1,
    resolver=socket.getaddrinfo,
    client_factory=httpx.Client,
) -> Any:
    """Execute a GET/POST JSON request validating the URL and EVERY redirect destination."""
    current_url = validate_monitoring_url(url, resolver=resolver)
    current_params = params
    attempts = max(1, max_retries + 1)

    with client_factory(timeout=timeout, follow_redirects=False) as client:
        for attempt in range(attempts):
            hop_url = current_url
            hop_params = current_params
            for _ in range(max_hops + 1):
                try:
                    if method.upper() == "POST":
                        resp = client.post(hop_url, headers=headers, params=hop_params, json=json_body)
                    else:
                        resp = client.get(hop_url, headers=headers, params=hop_params)
                except httpx.TimeoutException as exc:
                    if attempt + 1 < attempts:
                        break
                    raise UpstreamAPIError("Upstream request timed out.") from exc
                except httpx.RequestError as exc:
                    if attempt + 1 < attempts:
                        break
                    raise UpstreamAPIError(f"Upstream connection error: {type(exc).__name__}.") from exc

                if resp.is_redirect:
                    location = resp.headers.get("location")
                    if not location:
                        raise SSRFBlockedError("Redirect response missing Location header.")
                    next_url = urljoin(hop_url, location)
                    hop_url = validate_monitoring_url(next_url, resolver=resolver)
                    hop_params = None
                    continue

                if resp.status_code == 429:
                    retry_after = resp.headers.get("retry-after")
                    suffix = f" Retry-After: {retry_after}." if retry_after else ""
                    raise UpstreamAPIError(
                        f"Upstream rate limit reached (HTTP 429).{suffix}",
                        status_code=429,
                        retry_after=retry_after,
                    )

                if resp.status_code in _TRANSIENT_STATUSES and attempt + 1 < attempts:
                    break

                if resp.status_code in (401, 403):
                    raise UpstreamAPIError(
                        f"Upstream authentication or permission denied (HTTP {resp.status_code}). "
                        f"Verify the read-only token scope.",
                        status_code=resp.status_code,
                    )

                if resp.status_code == 404:
                    raise UpstreamAPIError(
                        "Upstream resource not found (HTTP 404). Verify repository/project/service ID.",
                        status_code=404,
                    )

                if resp.status_code >= 400:
                    raise UpstreamAPIError(
                        f"Upstream API returned HTTP {resp.status_code}.",
                        status_code=resp.status_code,
                    )

                try:
                    return resp.json()
                except ValueError as exc:
                    raise UpstreamAPIError("Upstream API returned malformed JSON.") from exc
            else:
                raise SSRFBlockedError(f"Exceeded maximum redirect hops ({max_hops}).")

    raise UpstreamAPIError("Upstream request failed after retry.")


def ssrf_safe_get_json(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_hops: int = MAX_REDIRECT_HOPS,
    max_retries: int = 1,
    resolver=socket.getaddrinfo,
    client_factory=httpx.Client,
) -> Any:
    return _ssrf_safe_request_json(
        "GET",
        url,
        headers=headers,
        params=params,
        timeout=timeout,
        max_hops=max_hops,
        max_retries=max_retries,
        resolver=resolver,
        client_factory=client_factory,
    )


def ssrf_safe_post_json(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    json_body: dict[str, Any] | None = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_hops: int = MAX_REDIRECT_HOPS,
    max_retries: int = 1,
    resolver=socket.getaddrinfo,
    client_factory=httpx.Client,
) -> Any:
    return _ssrf_safe_request_json(
        "POST",
        url,
        headers=headers,
        json_body=json_body,
        timeout=timeout,
        max_hops=max_hops,
        max_retries=max_retries,
        resolver=resolver,
        client_factory=client_factory,
    )
