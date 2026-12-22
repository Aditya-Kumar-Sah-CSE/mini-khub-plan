"""Reproducible server-side FinOps calculation, scaling & recommendation engine."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.data.infrastructure_seed import DEPLOYMENT_CHECKLIST_SEED
from app.models.infrastructure import (
    InfrastructureCostEstimate,
    InfrastructureCostLineItem,
    InfrastructureDeploymentChecklist,
    InfrastructurePricingSnapshot,
    InfrastructureProviderCatalog,
    InfrastructureScalingScenario,
    InfrastructureUsageAssumptions,
    ProjectInfrastructureProfile,
    ProjectServiceSelection,
)
from app.models.project import Project
from app.services.infra_adapters import fetch_fx_rate, is_price_stale

TWO_DP = Decimal("0.01")
FOUR_DP = Decimal("0.0001")
DEFAULT_TIERS = [100, 500, 1000, 5000, 10000]


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _q4(val: Decimal) -> Decimal:
    return val.quantize(FOUR_DP, rounding=ROUND_HALF_UP)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def ensure_project_infra_rows(
    db: Session, project: Project
) -> tuple[ProjectInfrastructureProfile, InfrastructureUsageAssumptions]:
    profile = (
        db.query(ProjectInfrastructureProfile)
        .filter(ProjectInfrastructureProfile.project_id == project.id)
        .first()
    )
    if profile is None:
        is_ecom = "e-com" in (project.category or "").lower() or "shop" in (project.name or "").lower()
        profile = ProjectInfrastructureProfile(
            project_id=project.id,
            currency=project.currency or "INR",
            is_ecommerce=is_ecom,
        )
        db.add(profile)
        db.flush()

    assumptions = (
        db.query(InfrastructureUsageAssumptions)
        .filter(InfrastructureUsageAssumptions.project_id == project.id)
        .first()
    )
    if assumptions is None:
        assumptions = InfrastructureUsageAssumptions(project_id=project.id)
        db.add(assumptions)
        db.flush()

    existing_keys = {
        row.item_key
        for row in db.query(InfrastructureDeploymentChecklist.item_key)
        .filter(InfrastructureDeploymentChecklist.project_id == project.id)
        .all()
    }
    for idx, (category, item_key, title, desc) in enumerate(DEPLOYMENT_CHECKLIST_SEED, start=1):
        if item_key in existing_keys:
            continue
        db.add(
            InfrastructureDeploymentChecklist(
                project_id=project.id,
                category=category,
                item_key=item_key,
                title=title,
                description=desc,
                sort_order=idx,
            )
        )
    db.flush()
    return profile, assumptions


def _fx_multiplier(
    db: Session,
    from_currency: str,
    to_currency: str,
    fx_cache: dict[tuple[str, str], dict[str, Any]],
) -> tuple[Decimal | None, dict[str, Any]]:
    src = (from_currency or "USD").upper()
    dst = (to_currency or "INR").upper()
    if src == dst:
        return Decimal("1"), {
            "base_currency": src,
            "quote_currency": dst,
            "rate": 1.0,
            "source_type": "identity",
            "source_url": None,
            "fetched_at": _utcnow(),
            "is_stale": False,
        }
    key = (src, dst)
    if key not in fx_cache:
        fx_cache[key] = fetch_fx_rate(db, src, dst, force_refresh=False)
    info = fx_cache[key]
    rate_val = info.get("rate")
    return (Decimal(str(rate_val)) if rate_val is not None else None), info


def _calc_payment_gateway(
    assumptions: InfrastructureUsageAssumptions,
) -> dict[str, Decimal]:
    orders = Decimal(str(assumptions.monthly_orders or 0))
    aov = Decimal(str(assumptions.avg_order_value or 0))
    pct_fee = Decimal(str(assumptions.gateway_percent_fee or 0))
    fixed_fee = Decimal(str(assumptions.gateway_fixed_fee or 0))
    gw_tax_pct = Decimal(str(assumptions.gateway_tax_percent or 0))

    gmv = _q2(orders * aov)
    base_fee = (gmv * pct_fee / Decimal("100")) + (orders * fixed_fee)
    gw_tax = base_fee * gw_tax_pct / Decimal("100")
    total_fee = _q2(base_fee + gw_tax)
    net_settlement = _q2(max(Decimal("0"), gmv - total_fee))
    return {
        "gmv": gmv,
        "base_fee": _q2(base_fee),
        "tax": _q2(gw_tax),
        "total_fee": total_fee,
        "net_settlement": net_settlement,
    }


def _estimate_unit_usage_cost(
    billing_unit: str,
    unit_price: Decimal,
    qty: Decimal,
    assumptions: InfrastructureUsageAssumptions,
    included_quota: dict[str, Any],
) -> tuple[Decimal, str]:
    """Return (monthly_native_amount, explanation_formula)."""
    if billing_unit == "gb_month":
        storage_needed = (
            Decimal(str(assumptions.product_image_storage_gb or 0))
            + Decimal(str(assumptions.file_upload_volume_gb or 0))
        )
        included = Decimal(str(included_quota.get("storage_gb", 0) or 0))
        billable = max(Decimal("0"), storage_needed - included)
        amt = billable * unit_price * qty
        return amt, f"max(0, {storage_needed}GB - {included}GB included) × {unit_price}/GB × {qty}"
    if billing_unit == "per_1k_emails":
        emails = Decimal(str(assumptions.emails_per_month or 0))
        included = Decimal(str(included_quota.get("emails_month", 0) or 0))
        billable_k = max(Decimal("0"), emails - included) / Decimal("1000")
        amt = billable_k * unit_price * qty
        return amt, f"max(0, {emails} - {included} free) / 1,000 × {unit_price} × {qty}"
    if billing_unit == "per_million_req":
        reqs = Decimal(str(assumptions.mau or 0)) * Decimal(str(assumptions.requests_per_user or 0))
        included = Decimal(str(included_quota.get("requests_month", 0) or 0))
        billable_m = max(Decimal("0"), reqs - included) / Decimal("1000000")
        amt = billable_m * unit_price * qty
        return amt, f"max(0, {reqs} - {included} free) / 1M × {unit_price} × {qty}"
    return unit_price * qty, f"{unit_price} × {qty}"


def compute_and_save_estimate(
    db: Session,
    project: Project,
    label: str = "Current Estimate",
    persist: bool = True,
) -> dict[str, Any]:
    profile, assumptions = ensure_project_infra_rows(db, project)
    target_currency = (profile.currency or project.currency or "INR").upper()

    selections = (
        db.query(ProjectServiceSelection)
        .options(
            joinedload(ProjectServiceSelection.provider),
            joinedload(ProjectServiceSelection.pricing_snapshot),
        )
        .filter(
            ProjectServiceSelection.project_id == project.id,
            ProjectServiceSelection.is_enabled.is_(True),
        )
        .order_by(ProjectServiceSelection.id)
        .all()
    )

    fx_cache: dict[tuple[str, str], dict[str, Any]] = {}
    fx_usd_rate, fx_usd_info = _fx_multiplier(db, "USD", target_currency, fx_cache)

    line_payloads: list[dict[str, Any]] = []
    one_time_total = Decimal("0")
    monthly_recurring_total = Decimal("0")
    annual_recurring_total = Decimal("0")
    annualized_domain_total = Decimal("0")
    monthly_usage_overage_total = Decimal("0")
    has_unverified = False
    stale_count = 0

    for sel in selections:
        provider_name = sel.provider.name if sel.provider else sel.service_slug.replace("_", " ").title()
        snap = sel.pricing_snapshot
        plan_name = snap.plan_name if snap else "Custom Selection"

        # Payment gateway fees are tracked strictly separately from infrastructure hosting totals
        if sel.service_slug == "payment_gateway":
            continue

        billing_unit = sel.custom_billing_unit or (snap.billing_unit if snap else "month")
        native_currency = (
            sel.custom_currency_override
            or (snap.currency if snap else target_currency)
        ).upper()
        qty = Decimal(str(sel.quantity or 1))
        included_quota = (snap.included_quota_json if snap and isinstance(snap.included_quota_json, dict) else {})
        source_type = "manual" if sel.custom_price_override is not None else (snap.source_type if snap else "manual")
        source_url = snap.source_url if snap else (sel.provider.official_pricing_url if sel.provider else None)
        is_verified = (
            True
            if sel.custom_price_override is not None
            else bool(snap.is_verified if snap else False)
        )
        last_verified = snap.last_verified_at if snap else None
        last_fetched = snap.last_fetched_at if snap else None
        stale = (
            False
            if sel.custom_price_override is not None
            else is_price_stale(source_type, last_verified, last_fetched)
        )
        if stale:
            stale_count += 1
        if not is_verified:
            has_unverified = True

        raw_price: Decimal | None
        if sel.custom_price_override is not None:
            raw_price = Decimal(str(sel.custom_price_override))
        elif snap is not None and snap.base_price is not None:
            raw_price = Decimal(str(snap.base_price))
        else:
            raw_price = None

        fx_rate, _ = _fx_multiplier(db, native_currency, target_currency, fx_cache)
        if raw_price is None:
            has_unverified = True
            line_payloads.append(
                {
                    "service_slug": sel.service_slug,
                    "provider_name": provider_name,
                    "plan_name": plan_name,
                    "category_type": "optional" if sel.is_optional else ("annual" if billing_unit == "year" else "monthly"),
                    "billing_unit": billing_unit,
                    "native_currency": native_currency,
                    "native_amount": None,
                    "fx_rate": float(fx_rate) if fx_rate is not None else None,
                    "converted_amount": 0.0,
                    "monthly_equivalent": 0.0,
                    "annual_equivalent": 0.0,
                    "formula_explanation": "Price pending verification — sync official API or enter verified price from source URL.",
                    "source_type": source_type,
                    "source_url": source_url,
                    "is_verified": False,
                    "is_stale": True,
                    "last_verified_at": last_verified,
                }
            )
            continue

        if fx_rate is None:
            has_unverified = True
            line_payloads.append(
                {
                    "service_slug": sel.service_slug,
                    "provider_name": provider_name,
                    "plan_name": plan_name,
                    "category_type": "optional" if sel.is_optional else ("annual" if billing_unit == "year" else "monthly"),
                    "billing_unit": billing_unit,
                    "native_currency": native_currency,
                    "native_amount": float(raw_price),
                    "fx_rate": None,
                    "converted_amount": 0.0,
                    "monthly_equivalent": 0.0,
                    "annual_equivalent": 0.0,
                    "formula_explanation": f"FX rate {native_currency}→{target_currency} unavailable. Refresh FX rates or set a manual rate.",
                    "source_type": source_type,
                    "source_url": source_url,
                    "is_verified": is_verified,
                    "is_stale": True,
                    "last_verified_at": last_verified,
                }
            )
            continue

        if billing_unit in ("gb_month", "per_1k_emails", "per_million_req"):
            native_amt, formula = _estimate_unit_usage_cost(
                billing_unit, raw_price, qty, assumptions, included_quota
            )
            converted = _q2(native_amt * fx_rate)
            monthly_usage_overage_total += converted
            cat_type = "optional" if sel.is_optional else "usage"
            monthly_eq = converted
            annual_eq = _q2(converted * Decimal("12"))
        elif billing_unit == "year":
            native_amt = raw_price * qty
            converted = _q2(native_amt * fx_rate)
            # NEVER double-count annual domain / annual plans in monthly_recurring_total!
            annual_recurring_total += converted
            if sel.service_slug == "domain":
                annualized_domain_total += converted
            cat_type = "optional" if sel.is_optional else "annual"
            monthly_eq = _q2(converted / Decimal("12"))
            annual_eq = converted
            formula = f"{raw_price} × {qty} ({native_currency}/year) × FX {float(fx_rate):.4f} = {converted} {target_currency}/year (excluded from monthly recurring)"
        elif billing_unit == "one_time":
            native_amt = raw_price * qty
            converted = _q2(native_amt * fx_rate)
            one_time_total += converted
            cat_type = "one_time"
            monthly_eq = Decimal("0")
            annual_eq = converted
            formula = f"{raw_price} × {qty} one-time × FX {float(fx_rate):.4f}"
        else:
            native_amt = raw_price * qty
            converted = _q2(native_amt * fx_rate)
            monthly_recurring_total += converted
            cat_type = "optional" if sel.is_optional else "monthly"
            monthly_eq = converted
            annual_eq = _q2(converted * Decimal("12"))
            formula = (
                f"{raw_price} × {qty} ({native_currency}/mo)"
                + (f" × FX {float(fx_rate):.4f}" if fx_rate != 1 else "")
                + f" = {converted} {target_currency}/mo"
            )

        line_payloads.append(
            {
                "service_slug": sel.service_slug,
                "provider_name": provider_name,
                "plan_name": plan_name,
                "category_type": cat_type,
                "billing_unit": billing_unit,
                "native_currency": native_currency,
                "native_amount": float(native_amt),
                "fx_rate": float(fx_rate),
                "converted_amount": float(converted),
                "monthly_equivalent": float(monthly_eq),
                "annual_equivalent": float(annual_eq),
                "formula_explanation": formula,
                "source_type": source_type,
                "source_url": source_url,
                "is_verified": is_verified,
                "is_stale": stale,
                "last_verified_at": last_verified,
            }
        )

    # Monthly base (strictly excludes annual domains so no double-counting)
    base_monthly = _q2(monthly_recurring_total + monthly_usage_overage_total)
    contingency_pct = Decimal(str(profile.contingency_percent or 0))
    tax_pct = Decimal(str(profile.tax_rate_percent or 0))
    margin_pct = Decimal(str(profile.developer_margin_percent or 0))
    mgmt_fee = _q2(Decimal(str(profile.management_fee_monthly or 0)))
    support_fee = _q2(Decimal(str(profile.support_fee_monthly or 0)))
    setup_fee = _q2(Decimal(str(profile.one_time_setup_fee or 0)))

    contingency_amt = _q2(base_monthly * contingency_pct / Decimal("100"))
    internal_pre_tax_monthly = _q2(base_monthly + contingency_amt)
    tax_amt_monthly = _q2(internal_pre_tax_monthly * tax_pct / Decimal("100"))
    internal_monthly_total = _q2(internal_pre_tax_monthly + tax_amt_monthly)
    internal_annual_total = _q2(
        (internal_monthly_total * Decimal("12"))
        + (annual_recurring_total * (Decimal("1") + tax_pct / Decimal("100")))
    )

    # Client cost based on billing arrangement
    if profile.billing_arrangement == "developer_managed":
        marked_up = _q2(internal_pre_tax_monthly * (Decimal("1") + margin_pct / Decimal("100")))
        client_pre_tax_monthly = _q2(marked_up + mgmt_fee + support_fee)
        client_annual_recurring = _q2(
            annual_recurring_total * (Decimal("1") + margin_pct / Decimal("100"))
        )
    elif profile.billing_arrangement == "monthly_maintenance":
        client_pre_tax_monthly = _q2(base_monthly + mgmt_fee + support_fee)
        client_annual_recurring = annual_recurring_total
    else:  # client_direct
        client_pre_tax_monthly = _q2(base_monthly + support_fee)
        client_annual_recurring = annual_recurring_total

    client_tax_monthly = _q2(client_pre_tax_monthly * tax_pct / Decimal("100"))
    client_monthly_total = _q2(client_pre_tax_monthly + client_tax_monthly)
    client_annual_total = _q2(
        (client_monthly_total * Decimal("12"))
        + (client_annual_recurring * (Decimal("1") + tax_pct / Decimal("100")))
    )
    client_one_time_total = _q2(one_time_total + setup_fee)
    dev_monthly_profit = _q2(max(Decimal("0"), client_pre_tax_monthly - internal_pre_tax_monthly))

    mau = max(1, int(assumptions.mau or 1))
    cost_per_active_user = _q4(internal_monthly_total / Decimal(str(mau)))

    gw = _calc_payment_gateway(assumptions)

    summary_json = {
        "billing_arrangement": profile.billing_arrangement,
        "tax_label": profile.tax_label,
        "tax_rate_percent": float(tax_pct),
        "contingency_percent": float(contingency_pct),
        "developer_margin_percent": float(margin_pct),
        "management_fee_monthly": float(mgmt_fee),
        "support_fee_monthly": float(support_fee),
        "one_time_setup_fee": float(setup_fee),
        "base_monthly": float(base_monthly),
        "internal_pre_tax_monthly": float(internal_pre_tax_monthly),
        "client_pre_tax_monthly": float(client_pre_tax_monthly),
        "client_tax_monthly": float(client_tax_monthly),
        "gateway_breakdown": {
            "gmv": float(gw["gmv"]),
            "base_fee": float(gw["base_fee"]),
            "tax": float(gw["tax"]),
            "total_fee": float(gw["total_fee"]),
            "net_settlement": float(gw["net_settlement"]),
        },
        "fx_is_stale": bool(fx_usd_info.get("is_stale")),
    }

    result_dict = {
        "project_id": project.id,
        "label": label,
        "currency": target_currency,
        "fx_rate_used": float(fx_usd_rate) if fx_usd_rate is not None else None,
        "fx_source": fx_usd_info.get("source_url") or fx_usd_info.get("source_type"),
        "fx_timestamp": fx_usd_info.get("fetched_at"),
        "one_time_total": float(one_time_total),
        "monthly_recurring_total": float(monthly_recurring_total),
        "annual_recurring_total": float(annual_recurring_total),
        "monthly_usage_overage_total": float(monthly_usage_overage_total),
        "annualized_domain_total": float(annualized_domain_total),
        "contingency_amount": float(contingency_amt),
        "tax_amount": float(tax_amt_monthly),
        "internal_monthly_total": float(internal_monthly_total),
        "internal_annual_total": float(internal_annual_total),
        "client_one_time_total": float(client_one_time_total),
        "client_monthly_total": float(client_monthly_total),
        "client_annual_total": float(client_annual_total),
        "developer_monthly_profit": float(dev_monthly_profit),
        "payment_gmv_monthly": float(gw["gmv"]),
        "payment_gateway_monthly_fee": float(gw["total_fee"]),
        "payment_net_settlement": float(gw["net_settlement"]),
        "cost_per_active_user": float(cost_per_active_user),
        "has_unverified_prices": has_unverified,
        "stale_price_count": stale_count,
        "summary_json": summary_json,
        "line_items": line_payloads,
    }

    if persist:
        est = InfrastructureCostEstimate(
            project_id=project.id,
            label=label,
            currency=target_currency,
            fx_rate_used=fx_usd_rate,
            fx_source=result_dict["fx_source"],
            fx_timestamp=result_dict["fx_timestamp"],
            one_time_total=one_time_total,
            monthly_recurring_total=monthly_recurring_total,
            annual_recurring_total=annual_recurring_total,
            monthly_usage_overage_total=monthly_usage_overage_total,
            annualized_domain_total=annualized_domain_total,
            contingency_amount=contingency_amt,
            tax_amount=tax_amt_monthly,
            internal_monthly_total=internal_monthly_total,
            internal_annual_total=internal_annual_total,
            client_one_time_total=client_one_time_total,
            client_monthly_total=client_monthly_total,
            client_annual_total=client_annual_total,
            developer_monthly_profit=dev_monthly_profit,
            payment_gmv_monthly=gw["gmv"],
            payment_gateway_monthly_fee=gw["total_fee"],
            payment_net_settlement=gw["net_settlement"],
            cost_per_active_user=cost_per_active_user,
            has_unverified_prices=has_unverified,
            stale_price_count=stale_count,
            summary_json=summary_json,
        )
        db.add(est)
        db.flush()
        for li in line_payloads:
            db.add(
                InfrastructureCostLineItem(
                    estimate_id=est.id,
                    project_id=project.id,
                    **li,
                )
            )
        db.flush()
        result_dict["id"] = est.id
        result_dict["created_at"] = est.created_at

    return result_dict


def _utilization_level(pct: float, warn: int, scale: int, critical: int) -> str:
    if pct >= critical:
        return "critical"
    if pct >= scale:
        return "scale"
    if pct >= warn:
        return "monitor"
    return "ok"


def _pick_plan_for_service(
    db: Session,
    service_slug: str,
    provider_id: int | None,
    min_ram: float = 0,
    min_storage: float = 0,
    min_bandwidth: float = 0,
    min_connections: int = 0,
    min_requests: int = 0,
) -> InfrastructurePricingSnapshot | None:
    query = db.query(InfrastructurePricingSnapshot).filter(
        InfrastructurePricingSnapshot.service_slug == service_slug
    )
    if provider_id is not None:
        query = query.filter(InfrastructurePricingSnapshot.provider_id == provider_id)
    candidates = query.all()
    if not candidates:
        candidates = (
            db.query(InfrastructurePricingSnapshot)
            .filter(InfrastructurePricingSnapshot.service_slug == service_slug)
            .all()
        )
    if not candidates:
        return None

    def fits(s: InfrastructurePricingSnapshot) -> bool:
        if min_ram and float(s.ram_gb or 0) < min_ram:
            return False
        if min_storage and float(s.storage_gb or 0) < min_storage:
            return False
        if min_bandwidth and float(s.bandwidth_gb or 0) < min_bandwidth:
            return False
        if min_connections and int(s.max_connections or 0) < min_connections:
            return False
        if min_requests and int(s.max_requests_month or 0) < min_requests:
            return False
        return True

    matching = [c for c in candidates if fits(c)]
    pool = matching if matching else candidates
    # Prefer verified/priced plans ordered by lowest price, falling back to smallest capacity that fits
    return sorted(
        pool,
        key=lambda s: (
            0 if s.base_price is not None else 1,
            float(s.base_price) if s.base_price is not None else 1e12,
            float(s.ram_gb or 0),
            float(s.storage_gb or 0),
        ),
    )[0]


def compute_scaling_scenarios(
    db: Session,
    project: Project,
    custom_users: int | None = None,
    persist: bool = True,
) -> list[dict[str, Any]]:
    profile, assumptions = ensure_project_infra_rows(db, project)
    target_currency = (profile.currency or project.currency or "INR").upper()
    fx_cache: dict[tuple[str, str], dict[str, Any]] = {}

    selections = (
        db.query(ProjectServiceSelection)
        .options(
            joinedload(ProjectServiceSelection.provider),
            joinedload(ProjectServiceSelection.pricing_snapshot),
        )
        .filter(
            ProjectServiceSelection.project_id == project.id,
            ProjectServiceSelection.is_enabled.is_(True),
        )
        .all()
    )
    sel_by_slug = {s.service_slug: s for s in selections}

    base_mau = max(1, int(assumptions.mau or 200))
    req_per_user = max(1, int(assumptions.requests_per_user or 40))
    base_storage = float(assumptions.product_image_storage_gb or 2) + float(assumptions.file_upload_volume_gb or 1)
    base_db_storage = float(assumptions.database_storage_gb or 1)
    base_bw = float(assumptions.monthly_bandwidth_gb or 20)
    base_emails = int(assumptions.emails_per_month or 1000)

    tiers = list(DEFAULT_TIERS)
    if custom_users and custom_users > 0 and custom_users not in tiers:
        tiers.append(custom_users)
        tiers.sort()

    warn_t = int(profile.warn_threshold_percent or 70)
    scale_t = int(profile.scale_threshold_percent or 85)
    crit_t = int(profile.critical_threshold_percent or 95)

    scenarios: list[dict[str, Any]] = []
    for tier in tiers:
        ratio = tier / base_mau
        # Scale workload realistically (storage grows sublinearly, requests linearly with MAU)
        monthly_requests = int(tier * req_per_user)
        peak_conc = max(5, int(math.ceil(tier * 0.05)))
        req_ram_gb = round(max(0.5, 0.5 + (peak_conc / 150) * 1.5), 2)
        req_cpu = (
            "0.5 vCPU"
            if tier <= 500
            else "1 vCPU"
            if tier <= 2500
            else "2 vCPU"
            if tier <= 7500
            else "4 vCPU"
        )
        req_storage_gb = round(max(base_storage, base_storage * (0.4 + 0.6 * ratio)), 2)
        req_db_gb = round(max(base_db_storage, base_db_storage * (0.5 + 0.5 * ratio)), 2)
        req_bw_gb = round(max(1.0, base_bw * ratio), 2)
        req_emails = int(max(100, base_emails * ratio))
        req_db_conns = max(20, int(peak_conc * 1.5))

        backend_sel = sel_by_slug.get("backend_hosting")
        db_sel = sel_by_slug.get("database")

        cur_backend_plan = backend_sel.pricing_snapshot if backend_sel else None
        cur_db_plan = db_sel.pricing_snapshot if db_sel else None

        rec_backend = _pick_plan_for_service(
            db,
            "backend_hosting",
            backend_sel.provider_id if backend_sel else None,
            min_ram=req_ram_gb,
            min_requests=monthly_requests,
        )
        rec_db = _pick_plan_for_service(
            db,
            "database",
            db_sel.provider_id if db_sel else None,
            min_storage=req_db_gb,
            min_connections=req_db_conns,
        )

        # Calculate utilization against currently selected (or recommended) plan
        eval_backend = cur_backend_plan or rec_backend
        eval_db = cur_db_plan or rec_db
        util_parts: list[float] = []
        if eval_backend and eval_backend.max_requests_month:
            util_parts.append((monthly_requests / eval_backend.max_requests_month) * 100)
        if eval_backend and eval_backend.ram_gb:
            util_parts.append((req_ram_gb / float(eval_backend.ram_gb)) * 100)
        if eval_db and eval_db.storage_gb:
            util_parts.append((req_db_gb / float(eval_db.storage_gb)) * 100)
        if eval_db and eval_db.max_connections:
            util_parts.append((req_db_conns / eval_db.max_connections) * 100)
        est_util = round(max(util_parts) if util_parts else min(95.0, tier / 120), 1)
        util_level = _utilization_level(est_util, warn_t, scale_t, crit_t)

        # Compute per-resource monthly costs from selected/recommended plans (honest $0 when unverified!)
        breakdown: dict[str, float] = {
            "frontend_hosting": 0.0,
            "backend_hosting": 0.0,
            "database": 0.0,
            "object_storage": 0.0,
            "bandwidth": 0.0,
            "email_service": 0.0,
            "caching": 0.0,
            "monitoring": 0.0,
        }
        annual_domain = Decimal("0")

        for slug, sel in sel_by_slug.items():
            if slug == "payment_gateway":
                continue
            snap = sel.pricing_snapshot
            if slug == "backend_hosting" and rec_backend and est_util >= scale_t:
                snap = rec_backend
            elif slug == "database" and rec_db and est_util >= scale_t:
                snap = rec_db
            price_raw = (
                Decimal(str(sel.custom_price_override))
                if sel.custom_price_override is not None
                else (Decimal(str(snap.base_price)) if snap and snap.base_price is not None else None)
            )
            if price_raw is None:
                continue
            cur = (sel.custom_currency_override or (snap.currency if snap else target_currency)).upper()
            fx_rate, _ = _fx_multiplier(db, cur, target_currency, fx_cache)
            if fx_rate is None:
                continue
            b_unit = sel.custom_billing_unit or (snap.billing_unit if snap else "month")
            qty = Decimal(str(sel.quantity or 1))
            quota = snap.included_quota_json if snap and isinstance(snap.included_quota_json, dict) else {}

            if b_unit == "year":
                annual_domain += _q2(price_raw * qty * fx_rate)
                continue
            if b_unit == "gb_month":
                inc = Decimal(str(quota.get("storage_gb", 0) or 0))
                amt = max(Decimal("0"), Decimal(str(req_storage_gb)) - inc) * price_raw * qty * fx_rate
            elif b_unit == "per_1k_emails":
                inc = Decimal(str(quota.get("emails_month", 0) or 0))
                amt = (max(Decimal("0"), Decimal(str(req_emails)) - inc) / Decimal("1000")) * price_raw * qty * fx_rate
            else:
                amt = price_raw * qty * fx_rate

            if slug in breakdown:
                breakdown[slug] = round(breakdown[slug] + float(_q2(amt)), 2)

        monthly_total = _q2(sum(Decimal(str(v)) for v in breakdown.values()))
        tax_mult = Decimal("1") + Decimal(str(profile.tax_rate_percent or 0)) / Decimal("100")
        monthly_with_tax = _q2(monthly_total * tax_mult)
        annual_with_tax = _q2((monthly_with_tax * Decimal("12")) + (annual_domain * tax_mult))
        cost_per_user = _q4(monthly_with_tax / Decimal(str(max(1, tier))))

        recs: list[dict[str, Any]] = []
        if cur_backend_plan and rec_backend and rec_backend.id != cur_backend_plan.id and est_util >= warn_t:
            recs.append(
                {
                    "current_resource": f"Backend: {cur_backend_plan.plan_name}",
                    "recommended_resource": f"Backend: {rec_backend.plan_name}",
                    "reason": f"At {tier:,} MAU ({monthly_requests:,} req/mo), estimated utilization hits {est_util}%.",
                    "expected_additional_cost": (
                        float(_q2(Decimal(str(rec_backend.base_price)) - Decimal(str(cur_backend_plan.base_price))))
                        if rec_backend.base_price is not None and cur_backend_plan.base_price is not None
                        else None
                    ),
                    "expected_performance_benefit": "Lower p95 latency and headroom for traffic spikes.",
                }
            )
        if cur_db_plan and rec_db and rec_db.id != cur_db_plan.id and est_util >= warn_t:
            recs.append(
                {
                    "current_resource": f"Database: {cur_db_plan.plan_name}",
                    "recommended_resource": f"Database: {rec_db.plan_name}",
                    "reason": f"Estimated DB size {req_db_gb} GB & {req_db_conns} connections at {tier:,} MAU.",
                    "expected_additional_cost": (
                        float(_q2(Decimal(str(rec_db.base_price)) - Decimal(str(cur_db_plan.base_price))))
                        if rec_db.base_price is not None and cur_db_plan.base_price is not None
                        else None
                    ),
                    "expected_performance_benefit": "Avoids connection exhaustion and slow disk I/O.",
                }
            )
        if tier >= 5000 and "caching" not in sel_by_slug:
            recs.append(
                {
                    "current_resource": "Caching: None",
                    "recommended_resource": "Upstash Redis / Managed Redis",
                    "reason": f"At {tier:,} MAU ({monthly_requests:,} req/mo), caching hot reads cuts DB load sharply.",
                    "expected_additional_cost": None,
                    "expected_performance_benefit": "40–70% fewer database queries and faster API responses.",
                }
            )
        if tier >= 10000:
            recs.append(
                {
                    "current_resource": "Synchronous Jobs & Single Pool",
                    "recommended_resource": "Background Queue + Connection Pooler + CDN",
                    "reason": "10,000+ active users benefit from async email/webhook workers and pooled Postgres connections.",
                    "expected_additional_cost": None,
                    "expected_performance_benefit": "Prevents timeout cascades during peak campaigns.",
                }
            )

        scenarios.append(
            {
                "project_id": project.id,
                "user_tier": tier,
                "label": f"{tier:,} Users",
                "monthly_total": float(monthly_with_tax),
                "annual_total": float(annual_with_tax),
                "cost_per_user": float(cost_per_user),
                "recommended_hosting_plan": rec_backend.plan_name if rec_backend else None,
                "recommended_db_plan": rec_db.plan_name if rec_db else None,
                "cpu_required": req_cpu,
                "ram_gb_required": req_ram_gb,
                "storage_gb_required": req_storage_gb,
                "bandwidth_gb_required": req_bw_gb,
                "db_connections_required": req_db_conns,
                "monthly_api_requests": monthly_requests,
                "estimated_utilization_pct": est_util,
                "utilization_level": util_level,
                "breakdown_json": breakdown,
                "recommendations_json": recs,
                "computed_at": _utcnow(),
            }
        )

    if persist:
        db.query(InfrastructureScalingScenario).filter(
            InfrastructureScalingScenario.project_id == project.id
        ).delete()
        for sc in scenarios:
            db.add(InfrastructureScalingScenario(**sc))
        db.flush()

    return scenarios


def compare_providers_for_service(
    db: Session,
    service_slug: str,
    target_currency: str = "INR",
    selected_provider_id: int | None = None,
) -> dict[str, Any]:
    providers = (
        db.query(InfrastructureProviderCatalog)
        .options(joinedload(InfrastructureProviderCatalog.pricing_snapshots))
        .filter(
            InfrastructureProviderCatalog.service_slug == service_slug,
            InfrastructureProviderCatalog.is_active.is_(True),
        )
        .order_by(InfrastructureProviderCatalog.name)
        .all()
    )
    fx_cache: dict[tuple[str, str], dict[str, Any]] = {}
    rows: list[dict[str, Any]] = []
    for p in providers:
        plans = sorted(
            p.pricing_snapshots,
            key=lambda s: (
                0 if s.base_price is not None else 1,
                float(s.base_price) if s.base_price is not None else 1e12,
            ),
        )
        best = plans[0] if plans else None
        monthly_converted: float | None = None
        annual_converted: float | None = None
        if best is not None and best.base_price is not None:
            fx, _ = _fx_multiplier(db, best.currency, target_currency, fx_cache)
            if fx is not None:
                val = _q2(Decimal(str(best.base_price)) * fx)
                if best.billing_unit == "year":
                    annual_converted = float(val)
                    monthly_converted = float(_q2(val / Decimal("12")))
                elif best.billing_unit == "month":
                    monthly_converted = float(val)
                    annual_converted = float(_q2(val * Decimal("12")))
        rows.append(
            {
                "provider_id": p.id,
                "provider_code": p.code,
                "provider_name": p.name,
                "description": p.description,
                "supports_api": bool(p.supports_api),
                "adapter_type": p.adapter_type,
                "official_pricing_url": p.official_pricing_url,
                "regions": p.regions_json or [],
                "pros": p.pros_json or [],
                "cons": p.cons_json or [],
                "is_selected": selected_provider_id == p.id,
                "plan_name": best.plan_name if best else None,
                "billing_unit": best.billing_unit if best else None,
                "native_currency": best.currency if best else None,
                "native_price": float(best.base_price) if best and best.base_price is not None else None,
                "monthly_converted": monthly_converted,
                "annual_converted": annual_converted,
                "included_quota": best.included_quota_json if best else {},
                "overage_price": float(best.overage_price) if best and best.overage_price is not None else None,
                "overage_unit": best.overage_unit if best else None,
                "source_type": best.source_type if best else "manual",
                "is_verified": bool(best.is_verified if best else False),
                "last_verified_at": best.last_verified_at.isoformat() if best and best.last_verified_at else None,
                "is_recommended": False,
                "recommendation_reason": None,
            }
        )

    # Recommend the best verified/lowest-cost provider with broad pros
    priced = [r for r in rows if r["monthly_converted"] is not None]
    if priced:
        pick = min(priced, key=lambda r: (0 if r["is_verified"] else 1, r["monthly_converted"]))
        pick["is_recommended"] = True
        pick["recommendation_reason"] = (
            "Lowest verified starting cost in this category"
            + (" with official pricing API support." if pick["supports_api"] else ".")
        )
    elif rows:
        api_pick = next((r for r in rows if r["supports_api"]), rows[0])
        api_pick["is_recommended"] = True
        api_pick["recommendation_reason"] = (
            "Supports official live pricing API."
            if api_pick["supports_api"]
            else "Verify current plans from official pricing page."
        )

    return {"service_slug": service_slug, "currency": target_currency, "providers": rows}

