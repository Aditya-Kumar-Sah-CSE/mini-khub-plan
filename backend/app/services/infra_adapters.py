"""Server-side official pricing & FX rate adapters.

Rules:
- Never expose secrets to frontend or store API keys in DB.
- Never invent or fabricate API prices when an adapter is unconfigured or unreachable.
- Enforce timeouts, bounded retries, and per-provider rate limiting.
"""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.models.infrastructure import (
    InfrastructureFxRate,
    InfrastructurePricingSnapshot,
    InfrastructureProviderCatalog,
    ProviderIntegration,
)

AZURE_RETAIL_URL = "https://prices.azure.com/api/retail/prices"
GCP_CATALOG_URL = "https://cloudbilling.googleapis.com/v1/services"
FRANKFURTER_FX_URL = "https://api.frankfurter.app/latest"

REQUEST_TIMEOUT_SECONDS = 12.0
MAX_RETRIES = 2
HOURS_PER_MONTH = Decimal("730")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class _AdapterRateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, max_per_hour: int) -> bool:
        now = time.monotonic()
        cutoff = now - 3600.0
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max(1, max_per_hour):
                return False
            bucket.append(now)
            return True


_adapter_limiter = _AdapterRateLimiter()


def _http_get_json(url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    last_err: Exception | None = None
    for attempt in range(MAX_RETRIES + 1):
        try:
            with httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS) as client:
                resp = client.get(url, params=params, headers={"User-Agent": "BuildFlow-FinOps/1.0"})
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:  # pragma: no cover - covered via mocked tests
            last_err = exc
            if attempt < MAX_RETRIES:
                time.sleep(0.4 * (attempt + 1))
    raise RuntimeError(f"Upstream pricing request failed: {last_err}")


def fetch_fx_rate(
    db: Session,
    base_currency: str = "USD",
    quote_currency: str = "INR",
    force_refresh: bool = False,
) -> dict[str, Any]:
    base = base_currency.upper().strip()
    quote = quote_currency.upper().strip()
    if base == quote:
        return {
            "base_currency": base,
            "quote_currency": quote,
            "rate": 1.0,
            "source_type": "identity",
            "source_url": None,
            "fetched_at": _utcnow(),
            "is_stale": False,
        }

    row = (
        db.query(InfrastructureFxRate)
        .filter(
            InfrastructureFxRate.base_currency == base,
            InfrastructureFxRate.quote_currency == quote,
        )
        .first()
    )
    now = _utcnow()
    cache_fresh = row is not None and row.fetched_at >= (now - timedelta(hours=24))
    if cache_fresh and not force_refresh:
        return {
            "base_currency": base,
            "quote_currency": quote,
            "rate": float(row.rate),
            "source_type": row.source_type,
            "source_url": row.source_url,
            "fetched_at": row.fetched_at,
            "is_stale": False,
        }

    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == "frankfurter_fx")
        .first()
    )
    limit_hr = integ.rate_limit_per_hour if integ else 12
    if _adapter_limiter.allow(f"fx:{base}:{quote}", limit_hr):
        try:
            data = _http_get_json(FRANKFURTER_FX_URL, params={"from": base, "to": quote})
            rate_val = data.get("rates", {}).get(quote)
            if rate_val is not None and float(rate_val) > 0:
                rate_dec = Decimal(str(rate_val)).quantize(Decimal("0.000001"))
                if row is None:
                    row = InfrastructureFxRate(
                        base_currency=base,
                        quote_currency=quote,
                        rate=rate_dec,
                        source_type="api",
                        source_url=f"{FRANKFURTER_FX_URL}?from={base}&to={quote}",
                        fetched_at=now,
                    )
                    db.add(row)
                else:
                    row.rate = rate_dec
                    row.source_type = "api"
                    row.source_url = f"{FRANKFURTER_FX_URL}?from={base}&to={quote}"
                    row.fetched_at = now
                if integ is not None:
                    integ.last_sync_at = now
                    integ.last_sync_status = "success"
                    integ.last_sync_message = f"1 {base} = {float(rate_dec):.4f} {quote}"
                db.commit()
                db.refresh(row)
                return {
                    "base_currency": base,
                    "quote_currency": quote,
                    "rate": float(row.rate),
                    "source_type": "api",
                    "source_url": row.source_url,
                    "fetched_at": row.fetched_at,
                    "is_stale": False,
                }
        except Exception as exc:
            if integ is not None:
                integ.last_sync_at = now
                integ.last_sync_status = "error"
                integ.last_sync_message = str(exc)[:300]
                db.commit()

    if row is not None:
        return {
            "base_currency": base,
            "quote_currency": quote,
            "rate": float(row.rate),
            "source_type": row.source_type,
            "source_url": row.source_url,
            "fetched_at": row.fetched_at,
            "is_stale": row.fetched_at < (now - timedelta(days=7)),
        }

    return {
        "base_currency": base,
        "quote_currency": quote,
        "rate": None,
        "source_type": "unavailable",
        "source_url": f"{FRANKFURTER_FX_URL}?from={base}&to={quote}",
        "fetched_at": None,
        "is_stale": True,
    }


def sync_azure_retail_prices(db: Session) -> dict[str, Any]:
    """Fetch live Linux App Service retail USD prices from the public Azure Retail Prices API."""
    now = _utcnow()
    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == "azure_retail")
        .first()
    )
    provider = (
        db.query(InfrastructureProviderCatalog)
        .filter(InfrastructureProviderCatalog.code == "azure_app_service")
        .first()
    )
    if provider is None:
        return {"adapter": "azure", "status": "skipped", "updated_count": 0, "message": "Azure App Service provider not found."}

    if integ and not _adapter_limiter.allow("adapter:azure", integ.rate_limit_per_hour):
        return {"adapter": "azure", "status": "rate_limited", "updated_count": 0, "message": "Hourly sync rate limit reached for Azure."}

    plans = (
        db.query(InfrastructurePricingSnapshot)
        .filter(
            InfrastructurePricingSnapshot.provider_id == provider.id,
            InfrastructurePricingSnapshot.sku_code.isnot(None),
        )
        .all()
    )
    updated = 0
    errors: list[str] = []

    for plan in plans:
        sku = (plan.sku_code or "").strip()
        region = (plan.region or "centralindia").strip()
        odata_filter = (
            f"serviceName eq 'Azure App Service' and armRegionName eq '{region}' "
            f"and skuName eq '{sku}' and priceType eq 'Consumption'"
        )
        try:
            data = _http_get_json(AZURE_RETAIL_URL, params={"$filter": odata_filter})
            items = data.get("Items") or []
            linux_match = next(
                (it for it in items if "linux" in str(it.get("productName", "")).lower()),
                items[0] if items else None,
            )
            if not linux_match:
                errors.append(f"No consumption SKU returned for {sku} in {region}")
                continue
            hourly_price = Decimal(str(linux_match.get("retailPrice") or 0))
            if hourly_price <= 0:
                continue
            monthly_usd = (hourly_price * HOURS_PER_MONTH).quantize(Decimal("0.01"))
            plan.base_price = monthly_usd
            plan.currency = str(linux_match.get("currencyCode") or "USD")
            plan.source_type = "api"
            plan.source_url = AZURE_RETAIL_URL
            plan.is_verified = True
            plan.last_fetched_at = now
            plan.last_verified_at = now
            plan.notes = (
                f"Live Azure Retail Prices API ({hourly_price}/hr × 730 hrs = ${monthly_usd}/mo)"
            )
            updated += 1
        except Exception as exc:
            errors.append(f"{sku}: {exc}")

    status_label = "success" if updated > 0 and not errors else ("partial" if updated > 0 else "error")
    msg = (
        f"Updated {updated} Azure plan(s) from Azure Retail Prices API."
        + (f" Issues: {'; '.join(errors[:2])}" if errors else "")
    )
    if integ is not None:
        integ.last_sync_at = now
        integ.last_sync_status = status_label
        integ.last_sync_message = msg[:500]
    db.commit()
    return {"adapter": "azure", "status": status_label, "updated_count": updated, "message": msg}


def sync_aws_pricing_status(db: Session) -> dict[str, Any]:
    """Check AWS Price List API configuration without fabricating any price."""
    now = _utcnow()
    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == "aws_pricelist")
        .first()
    )
    has_creds = bool(os.getenv("AWS_ACCESS_KEY_ID") and os.getenv("AWS_SECRET_ACCESS_KEY"))
    if not has_creds:
        msg = (
            "AWS credentials not configured (set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY "
            "on server). Existing AWS plans remain marked as manual estimates."
        )
        if integ is not None:
            integ.last_sync_at = now
            integ.last_sync_status = "not_configured"
            integ.last_sync_message = msg
            db.commit()
        return {"adapter": "aws", "status": "not_configured", "updated_count": 0, "message": msg}

    # Note: boto3 is optional; report transparently if not installed rather than inventing prices.
    msg = "AWS credentials detected; install boto3 for signed Price List Query API calls or enter verified prices manually."
    if integ is not None:
        integ.last_sync_at = now
        integ.last_sync_status = "manual_required"
        integ.last_sync_message = msg
        db.commit()
    return {"adapter": "aws", "status": "manual_required", "updated_count": 0, "message": msg}


def sync_gcp_billing_prices(db: Session) -> dict[str, Any]:
    """Verify Google Cloud Billing Catalog API availability when GCP_BILLING_API_KEY is configured."""
    now = _utcnow()
    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == "gcp_billing")
        .first()
    )
    api_key = os.getenv("GCP_BILLING_API_KEY")
    if not api_key:
        msg = (
            "GCP_BILLING_API_KEY not configured on server. "
            "Existing GCP plans remain marked as manual estimates."
        )
        if integ is not None:
            integ.last_sync_at = now
            integ.last_sync_status = "not_configured"
            integ.last_sync_message = msg
            db.commit()
        return {"adapter": "gcp", "status": "not_configured", "updated_count": 0, "message": msg}

    if integ and not _adapter_limiter.allow("adapter:gcp", integ.rate_limit_per_hour):
        return {"adapter": "gcp", "status": "rate_limited", "updated_count": 0, "message": "Hourly sync rate limit reached for GCP."}

    try:
        data = _http_get_json(GCP_CATALOG_URL, params={"key": api_key, "pageSize": 50})
        services = data.get("services") or []
        msg = f"Connected to GCP Cloud Billing Catalog API ({len(services)} services visible). Configure SKU mappings in catalog to auto-update."
        if integ is not None:
            integ.last_sync_at = now
            integ.last_sync_status = "connected"
            integ.last_sync_message = msg
            db.commit()
        return {"adapter": "gcp", "status": "connected", "updated_count": 0, "message": msg}
    except Exception as exc:
        msg = f"GCP Billing Catalog API request failed: {exc}"
        if integ is not None:
            integ.last_sync_at = now
            integ.last_sync_status = "error"
            integ.last_sync_message = msg[:500]
            db.commit()
        return {"adapter": "gcp", "status": "error", "updated_count": 0, "message": msg}


def sync_all_pricing_adapters(db: Session) -> dict[str, Any]:
    fx_res = fetch_fx_rate(db, "USD", "INR", force_refresh=True)
    azure_res = sync_azure_retail_prices(db)
    aws_res = sync_aws_pricing_status(db)
    gcp_res = sync_gcp_billing_prices(db)
    return {
        "fx": fx_res,
        "adapters": [azure_res, aws_res, gcp_res],
        "synced_at": _utcnow().isoformat(),
    }


def is_price_stale(
    source_type: str,
    last_verified_at: datetime | None,
    last_fetched_at: datetime | None,
) -> bool:
    ref = last_fetched_at if source_type == "api" else last_verified_at
    if ref is None:
        return True
    max_age_days = 7 if source_type == "api" else 30
    return ref < (_utcnow() - timedelta(days=max_age_days))

