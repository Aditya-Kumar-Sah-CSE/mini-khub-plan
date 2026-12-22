"""Infrastructure Alerts & Architecture Intelligence engines.

All numeric math uses Decimal with ROUND_HALF_UP where financial impact is reported.
Never invents prices: alternative savings are computed strictly from verified DB plans.
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.models.infrastructure import (
    InfrastructureAlert,
    InfrastructureCostEstimate,
    InfrastructurePricingSnapshot,
    InfrastructureProviderCatalog,
    InfrastructureUsageAssumptions,
    ProjectInfrastructureProfile,
    ProjectServiceSelection,
)
from app.models.project import Project
from app.services.infra_adapters import fetch_fx_rate, is_price_stale

TWO_DP = Decimal("0.01")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def compute_and_sync_alerts(
    db: Session,
    project: Project,
    profile: ProjectInfrastructureProfile,
    assumptions: InfrastructureUsageAssumptions,
    selections: list[ProjectServiceSelection],
    latest_estimate: InfrastructureCostEstimate | None,
) -> list[InfrastructureAlert]:
    """Evaluate all 6 alert categories and upsert cleanly while preserving manual resolutions."""
    candidates: list[dict[str, Any]] = []
    warn_pct = int(profile.warn_threshold_percent or 70)
    scale_pct = int(profile.scale_threshold_percent or 85)
    crit_pct = int(profile.critical_threshold_percent or 95)
    budget_alert_pct = int(profile.budget_alert_percent or 80)
    expiry_days = int(profile.expiry_warning_days or 30)
    today = date.today()

    # 1. Budget threshold alerts
    if profile.monthly_infra_budget is not None and Decimal(str(profile.monthly_infra_budget)) > 0 and latest_estimate is not None:
        cap = Decimal(str(profile.monthly_infra_budget))
        spent = Decimal(str(latest_estimate.internal_monthly_total or 0))
        pct = _q2((spent / cap) * Decimal("100"))
        if pct >= Decimal("100"):
            candidates.append(
                {
                    "dedupe_key": "budget_exceeded",
                    "alert_type": "budget",
                    "severity": "critical",
                    "title": "Monthly infrastructure budget exceeded",
                    "message": f"Estimated monthly cost ({latest_estimate.currency} {spent}) is {pct}% of budget cap ({latest_estimate.currency} {cap}).",
                    "metric_value": f"{pct}%",
                    "threshold_value": "100%",
                    "recommended_action": "Review Architecture Intelligence for lower-cost alternatives or adjust the monthly cap.",
                }
            )
        elif pct >= Decimal(str(budget_alert_pct)):
            candidates.append(
                {
                    "dedupe_key": "budget_warning",
                    "alert_type": "budget",
                    "severity": "warning",
                    "title": "Approaching monthly infrastructure budget",
                    "message": f"Estimated monthly cost ({latest_estimate.currency} {spent}) reached {pct}% of budget cap ({latest_estimate.currency} {cap}).",
                    "metric_value": f"{pct}%",
                    "threshold_value": f"{budget_alert_pct}%",
                    "recommended_action": "Monitor usage trends and review optional services.",
                }
            )

    sel_by_slug = {s.service_slug: s for s in selections if s.is_enabled}
    storage_used = Decimal(str(assumptions.product_image_storage_gb or 0)) + Decimal(str(assumptions.file_upload_volume_gb or 0))
    db_used = Decimal(str(assumptions.database_storage_gb or 0))
    monthly_reqs = int(assumptions.mau or 0) * int(assumptions.requests_per_user or 0)
    monthly_emails = int(assumptions.emails_per_month or 0)
    monthly_bw = Decimal(str(assumptions.monthly_bandwidth_gb or 0))
    peak_conns = max(1, int(Decimal(str(assumptions.peak_concurrent_users or 1)) * Decimal("1.5")))

    # 2. Storage utilization alerts
    obj_sel = sel_by_slug.get("object_storage")
    if obj_sel and obj_sel.pricing_snapshot and obj_sel.pricing_snapshot.storage_gb:
        cap_gb = Decimal(str(obj_sel.pricing_snapshot.storage_gb))
        if cap_gb > 0:
            pct = _q2((storage_used / cap_gb) * Decimal("100"))
            if pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": "storage_utilization",
                        "alert_type": "storage",
                        "severity": "critical" if pct >= Decimal(str(crit_pct)) else "warning",
                        "title": "Object storage utilization warning",
                        "message": f"Projected file/image storage ({storage_used} GB) is {pct}% of {obj_sel.pricing_snapshot.plan_name} ({cap_gb} GB).",
                        "metric_value": f"{storage_used} GB ({pct}%)",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Enable image compression/WebP or plan storage expansion/Cloudflare R2.",
                    }
                )

    # 3. Database capacity warnings (storage & connections)
    db_sel = sel_by_slug.get("database")
    if db_sel and db_sel.pricing_snapshot:
        db_plan = db_sel.pricing_snapshot
        if db_plan.storage_gb and Decimal(str(db_plan.storage_gb)) > 0:
            cap_db = Decimal(str(db_plan.storage_gb))
            pct = _q2((db_used / cap_db) * Decimal("100"))
            if pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": "db_storage_capacity",
                        "alert_type": "database",
                        "severity": "critical" if pct >= Decimal(str(crit_pct)) else "warning",
                        "title": "Database storage nearing capacity",
                        "message": f"Projected DB size ({db_used} GB) uses {pct}% of {db_plan.plan_name} ({cap_db} GB).",
                        "metric_value": f"{db_used} GB ({pct}%)",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Upgrade database storage tier or archive old log tables.",
                    }
                )
        if db_plan.max_connections and db_plan.max_connections > 0:
            conn_pct = _q2((Decimal(str(peak_conns)) / Decimal(str(db_plan.max_connections))) * Decimal("100"))
            if conn_pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": "db_connections_capacity",
                        "alert_type": "database",
                        "severity": "critical" if conn_pct >= Decimal(str(scale_pct)) else "warning",
                        "title": "Database connection pool nearing limit",
                        "message": f"Estimated peak connections ({peak_conns}) reach {conn_pct}% of {db_plan.plan_name} limit ({db_plan.max_connections}).",
                        "metric_value": f"{peak_conns} ({conn_pct}%)",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Enable PgBouncer/Supavisor transaction pooling or upgrade DB tier.",
                    }
                )

    # 4. Domain and SSL expiry reminders
    for field_name, dedupe_key, label in (
        ("domain_expiry_date", "domain_expiry", "Domain registration"),
        ("ssl_expiry_date", "ssl_expiry", "SSL/TLS certificate"),
    ):
        exp_date = getattr(profile, field_name, None)
        if exp_date is not None:
            days_left = (exp_date - today).days
            if days_left <= expiry_days:
                candidates.append(
                    {
                        "dedupe_key": dedupe_key,
                        "alert_type": "expiry",
                        "severity": "critical" if days_left <= 7 else "warning",
                        "title": (
                            f"{label} expired!"
                            if days_left < 0
                            else f"{label} expires in {days_left} day{'s' if days_left != 1 else ''}"
                        ),
                        "message": f"{label} date is {exp_date.isoformat()}.",
                        "metric_value": f"{days_left}d remaining",
                        "threshold_value": f"{expiry_days}d",
                        "recommended_action": f"Renew {label.lower()} and confirm auto-renewal is enabled.",
                    }
                )

    # 5. Stale / unverified pricing notifications
    stale_names: list[str] = []
    unverified_names: list[str] = []
    for sel in selections:
        if not sel.is_enabled or sel.service_slug == "payment_gateway":
            continue
        if sel.custom_price_override is not None:
            continue
        snap = sel.pricing_snapshot
        if snap is None:
            continue
        p_label = f"{sel.provider.name if sel.provider else sel.service_slug} ({snap.plan_name})"
        if not snap.is_verified or snap.base_price is None:
            unverified_names.append(p_label)
        elif is_price_stale(snap.source_type, snap.last_verified_at, snap.last_fetched_at):
            stale_names.append(p_label)

    if unverified_names:
        candidates.append(
            {
                "dedupe_key": "pricing_unverified",
                "alert_type": "pricing",
                "severity": "warning",
                "title": f"{len(unverified_names)} selected plan(s) need verified pricing",
                "message": f"Unverified: {', '.join(unverified_names[:4])}.",
                "metric_value": str(len(unverified_names)),
                "threshold_value": "0",
                "recommended_action": "Open Manage Catalog & Sync APIs to pull live prices or verify manually.",
            }
        )
    if stale_names:
        candidates.append(
            {
                "dedupe_key": "pricing_stale",
                "alert_type": "pricing",
                "severity": "info",
                "title": f"{len(stale_names)} pricing record(s) are stale",
                "message": f"Stale: {', '.join(stale_names[:4])}.",
                "metric_value": str(len(stale_names)),
                "threshold_value": "7d API / 30d manual",
                "recommended_action": "Refresh official APIs or re-verify manual pricing links.",
            }
        )

    # 6. Provider quota warnings (API requests, emails, bandwidth)
    for sel in selections:
        if not sel.is_enabled or not sel.pricing_snapshot:
            continue
        snap = sel.pricing_snapshot
        quota = snap.included_quota_json if isinstance(snap.included_quota_json, dict) else {}
        if snap.max_requests_month and snap.max_requests_month > 0:
            req_pct = _q2((Decimal(str(monthly_reqs)) / Decimal(str(snap.max_requests_month))) * Decimal("100"))
            if req_pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": f"quota_req_{sel.service_slug}",
                        "alert_type": "quota",
                        "severity": "critical" if req_pct >= Decimal(str(scale_pct)) else "warning",
                        "title": f"{sel.service_slug.replace('_', ' ').title()} request quota warning",
                        "message": f"Projected {monthly_reqs:,} requests/mo is {req_pct}% of {snap.plan_name} ({snap.max_requests_month:,}).",
                        "metric_value": f"{req_pct}%",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Add caching/CDN or upgrade hosting tier.",
                    }
                )
        inc_emails = quota.get("emails_month")
        if sel.service_slug == "email_service" and inc_emails and int(inc_emails) > 0:
            email_pct = _q2((Decimal(str(monthly_emails)) / Decimal(str(inc_emails))) * Decimal("100"))
            if email_pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": "quota_emails",
                        "alert_type": "quota",
                        "severity": "critical" if email_pct >= Decimal("100") else "warning",
                        "title": "Email provider monthly quota warning",
                        "message": f"Projected {monthly_emails:,} emails/mo is {email_pct}% of {snap.plan_name} included quota ({int(inc_emails):,}).",
                        "metric_value": f"{email_pct}%",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Consider Amazon SES for high-volume sends or upgrade email tier.",
                    }
                )
        if snap.bandwidth_gb and Decimal(str(snap.bandwidth_gb)) > 0:
            bw_cap = Decimal(str(snap.bandwidth_gb))
            bw_pct = _q2((monthly_bw / bw_cap) * Decimal("100"))
            if bw_pct >= Decimal(str(warn_pct)):
                candidates.append(
                    {
                        "dedupe_key": f"quota_bw_{sel.service_slug}",
                        "alert_type": "quota",
                        "severity": "critical" if bw_pct >= Decimal("100") else "warning",
                        "title": f"{sel.service_slug.replace('_', ' ').title()} bandwidth quota warning",
                        "message": f"Projected {monthly_bw} GB/mo egress is {bw_pct}% of {snap.plan_name} ({bw_cap} GB).",
                        "metric_value": f"{bw_pct}%",
                        "threshold_value": f"{warn_pct}%",
                        "recommended_action": "Serve assets via Cloudflare CDN or Cloudflare R2 (zero egress).",
                    }
                )

    existing_rows = {
        a.dedupe_key: a
        for a in db.query(InfrastructureAlert)
        .filter(InfrastructureAlert.project_id == project.id)
        .all()
    }
    active_keys = {c["dedupe_key"] for c in candidates}

    # Auto-resolve cleared alerts that were no longer triggered
    for key, row in existing_rows.items():
        if key not in active_keys and not row.is_resolved:
            row.is_resolved = True
            row.resolved_at = _utcnow()

    for c in candidates:
        existing = existing_rows.get(c["dedupe_key"])
        if existing is None:
            db.add(InfrastructureAlert(project_id=project.id, **c))
        else:
            existing.alert_type = c["alert_type"]
            existing.severity = c["severity"]
            existing.title = c["title"]
            existing.message = c["message"]
            existing.metric_value = c["metric_value"]
            existing.threshold_value = c["threshold_value"]
            existing.recommended_action = c["recommended_action"]

    db.flush()
    return (
        db.query(InfrastructureAlert)
        .filter(InfrastructureAlert.project_id == project.id)
        .order_by(InfrastructureAlert.is_resolved, InfrastructureAlert.id.desc())
        .all()
    )


def analyze_architecture(
    db: Session,
    project: Project,
    profile: ProjectInfrastructureProfile,
    assumptions: InfrastructureUsageAssumptions,
    selections: list[ProjectServiceSelection],
) -> dict[str, Any]:
    """Generate explainable missing, redundant, and cost-efficient architecture findings."""
    enabled = [s for s in selections if s.is_enabled]
    by_slug: dict[str, list[ProjectServiceSelection]] = {}
    for s in enabled:
        by_slug.setdefault(s.service_slug, []).append(s)

    target_currency = (profile.currency or project.currency or "INR").upper()
    fx_cache: dict[tuple[str, str], dict[str, Any]] = {}

    def _to_target(amount: Decimal, src_cur: str) -> Decimal | None:
        src = (src_cur or "USD").upper()
        if src == target_currency:
            return _q2(amount)
        if (src, target_currency) not in fx_cache:
            fx_cache[(src, target_currency)] = fetch_fx_rate(db, src, target_currency, force_refresh=False)
        rate = fx_cache[(src, target_currency)].get("rate")
        if rate is None:
            return None
        return _q2(amount * Decimal(str(rate)))

    findings: list[dict[str, Any]] = []
    mau = int(assumptions.mau or 0)
    storage_needed = Decimal(str(assumptions.product_image_storage_gb or 0)) + Decimal(str(assumptions.file_upload_volume_gb or 0))

    # --- Redundant / Unnecessary services ---
    for slug, group in by_slug.items():
        if len(group) > 1 and slug in ("cdn_dns", "object_storage", "caching", "database", "frontend_hosting"):
            names = ", ".join(g.provider.name if g.provider else slug for g in group)
            findings.append(
                {
                    "kind": "redundant",
                    "severity": "warning",
                    "service_slug": slug,
                    "title": f"Multiple {slug.replace('_', ' ')} providers selected",
                    "reason": f"Selected together: {names}. Running overlapping providers increases operational complexity and duplicate bills.",
                    "trade_off": "Consolidating simplifies monitoring and secrets management; keep multiple only if multi-cloud failover is explicitly required.",
                    "estimated_monthly_impact": None,
                }
            )

    if "caching" in by_slug and mau < 200:
        cache_sel = by_slug["caching"][0]
        savings: float | None = None
        if cache_sel.pricing_snapshot and cache_sel.pricing_snapshot.base_price is not None and Decimal(str(cache_sel.pricing_snapshot.base_price)) > 0:
            conv = _to_target(Decimal(str(cache_sel.pricing_snapshot.base_price)), cache_sel.pricing_snapshot.currency)
            savings = float(-conv) if conv is not None else None
        findings.append(
            {
                "kind": "redundant",
                "severity": "info",
                "service_slug": "caching",
                "title": "Redis cache may be unnecessary under 200 MAU",
                "reason": f"At {mau} MAU, properly indexed PostgreSQL queries typically handle load without a dedicated caching tier.",
                "trade_off": "Removing Redis simplifies deployment now; add it back once MAU exceeds ~2,500–5,000 or latency degrades.",
                "estimated_monthly_impact": savings,
            }
        )

    # --- Missing infrastructure components ---
    required_checks = [
        ("frontend_hosting", "warning", "Missing Frontend Hosting", "No frontend/static hosting provider is selected for client delivery.", "Add Vercel, Netlify, or Cloudflare Pages."),
        ("backend_hosting", "warning", "Missing Backend Hosting", "No API/server compute provider is selected.", "Add Render, Railway, Cloud Run, Azure App Service, or AWS EC2."),
        ("database", "critical", "Missing Production Database", "Application has no managed database selected for persistent data.", "Add Supabase PostgreSQL, Neon, AWS RDS, or MongoDB Atlas."),
        ("monitoring", "warning", "Missing Error Monitoring & Logs", "Without error tracking and uptime checks, outages go unnoticed.", "Add Sentry or Better Stack (both have free starter tiers)."),
        ("domain", "info", "Missing Domain Registration", "Production deployment requires a custom domain and renewal tracking.", "Select .com/.in/.org and record domain expiry date."),
    ]
    for slug, sev, title, reason, tradeoff in required_checks:
        if slug not in by_slug:
            findings.append(
                {
                    "kind": "missing",
                    "severity": sev,
                    "service_slug": slug,
                    "title": title,
                    "reason": reason,
                    "trade_off": tradeoff,
                    "estimated_monthly_impact": None,
                }
            )

    if profile.is_ecommerce:
        if "email_service" not in by_slug:
            findings.append(
                {
                    "kind": "missing",
                    "severity": "warning",
                    "service_slug": "email_service",
                    "title": "Missing Email Service for E-Commerce",
                    "reason": "Order confirmations, OTPs, and invoice emails require a transactional email provider.",
                    "trade_off": "Add Resend, Brevo, or Amazon SES and configure SPF/DKIM/DMARC.",
                    "estimated_monthly_impact": None,
                }
            )
        if "payment_gateway" not in by_slug:
            findings.append(
                {
                    "kind": "missing",
                    "severity": "warning",
                    "service_slug": "payment_gateway",
                    "title": "Missing Payment Gateway Configuration",
                    "reason": "E-Commerce projects should explicitly configure Razorpay or Stripe for fee tracking.",
                    "trade_off": "Gateway fees remain separated from server hosting costs.",
                    "estimated_monthly_impact": None,
                }
            )

    if storage_needed >= Decimal("1") and "object_storage" not in by_slug:
        findings.append(
            {
                "kind": "missing",
                "severity": "warning",
                "service_slug": "object_storage",
                "title": "Missing Object Storage for uploaded assets",
                "reason": f"Workload assumes {storage_needed} GB of images/uploads without a dedicated object store.",
                "trade_off": "Storing binaries in a database or container disk hurts backups and ephemeral restarts.",
                "estimated_monthly_impact": None,
            }
        )

    if mau >= 2500 and "cdn_dns" not in by_slug:
        findings.append(
            {
                "kind": "missing",
                "severity": "warning",
                "service_slug": "cdn_dns",
                "title": "Add CDN / WAF layer for traffic scale",
                "reason": f"At {mau:,} MAU, placing Cloudflare DNS/CDN in front of origin cuts egress bandwidth and absorbs DDoS.",
                "trade_off": "Cloudflare Free adds edge caching and SSL with zero monthly cost.",
                "estimated_monthly_impact": 0.0,
            }
        )

    # --- Cost-efficient alternatives (strictly from verified DB catalog prices) ---
    for slug, group in by_slug.items():
        if slug in ("payment_gateway", "domain"):
            continue
        cur = group[0]
        cur_plan = cur.pricing_snapshot
        if not cur_plan or cur_plan.billing_unit != "month":
            continue
        cur_price = (
            Decimal(str(cur.custom_price_override))
            if cur.custom_price_override is not None
            else (Decimal(str(cur_plan.base_price)) if cur_plan.base_price is not None and cur_plan.is_verified else None)
        )
        if cur_price is None or cur_price <= 0:
            continue
        cur_conv = _to_target(cur_price, cur.custom_currency_override or cur_plan.currency)
        if cur_conv is None:
            continue

        alt_plans = (
            db.query(InfrastructurePricingSnapshot)
            .join(InfrastructureProviderCatalog)
            .filter(
                InfrastructurePricingSnapshot.service_slug == slug,
                InfrastructurePricingSnapshot.billing_unit == "month",
                InfrastructurePricingSnapshot.is_verified.is_(True),
                InfrastructurePricingSnapshot.base_price.isnot(None),
                InfrastructurePricingSnapshot.provider_id != cur.provider_id,
            )
            .all()
        )
        best_alt: tuple[Decimal, InfrastructurePricingSnapshot] | None = None
        for alt in alt_plans:
            alt_conv = _to_target(Decimal(str(alt.base_price)), alt.currency)
            if alt_conv is not None and alt_conv < cur_conv:
                if best_alt is None or alt_conv < best_alt[0]:
                    best_alt = (alt_conv, alt)
        if best_alt is not None:
            alt_conv, alt_plan = best_alt
            diff = _q2(alt_conv - cur_conv)  # negative = savings
            findings.append(
                {
                    "kind": "alternative",
                    "severity": "info",
                    "service_slug": slug,
                    "title": f"Lower-cost verified alternative: {alt_plan.provider.name} ({alt_plan.plan_name})",
                    "reason": (
                        f"Currently {cur.provider.name if cur.provider else slug} costs ~{target_currency} {cur_conv}/mo "
                        f"vs verified {alt_plan.provider.name} at ~{target_currency} {alt_conv}/mo."
                    ),
                    "trade_off": "Confirm quota limits, SLA, and region latency before migrating production workloads.",
                    "estimated_monthly_impact": float(diff),
                }
            )

    return {
        "total_findings": len(findings),
        "missing_count": sum(1 for f in findings if f["kind"] == "missing"),
        "redundant_count": sum(1 for f in findings if f["kind"] == "redundant"),
        "alternative_count": sum(1 for f in findings if f["kind"] == "alternative"),
        "findings": findings,
    }

