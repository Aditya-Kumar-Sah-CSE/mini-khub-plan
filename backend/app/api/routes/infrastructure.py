import csv
import io
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.core.secrets import (
    SECRETS_MANAGER_NOTE,
    encrypt_credentials,
    using_dedicated_encryption_key,
)
from app.core.security import enforce_public_rate_limit
from app.db.migrations import seed_infrastructure
from app.db.session import get_db
from app.models.infrastructure import (
    InfrastructureActualExpense,
    InfrastructureAlert,
    InfrastructureCostEstimate,
    InfrastructureCostHistory,
    InfrastructureDeploymentChecklist,
    InfrastructureFxRate,
    InfrastructurePricingSnapshot,
    InfrastructureProviderCatalog,
    InfrastructureScalingScenario,
    InfrastructureServiceCatalog,
    ProjectServiceSelection,
    ProviderIntegration,
)
from app.models.task import Task
from app.schemas.infrastructure import (
    ActualExpenseCreatePayload,
    CalculateEstimatePayload,
    ChecklistTogglePayload,
    CostHistoryCreatePayload,
    InfraProfileUpdate,
    IntegrationCredentialsPayload,
    ManualFxRatePayload,
    PricingPlanCreate,
    PricingPlanUpdate,
    ProviderCreate,
    ServiceSelectionsReplacePayload,
    UsageAssumptionsUpdate,
)
from app.services.buildflow import (
    get_project_or_404,
    log_activity,
    resolve_valid_share_token,
)
from app.services.infra_adapters import (
    fetch_fx_rate,
    is_price_stale,
    sync_all_pricing_adapters,
)
from app.services.infra_calculator import (
    compare_providers_for_service,
    compute_and_save_estimate,
    compute_scaling_scenarios,
    ensure_project_infra_rows,
)
from app.services.infra_intelligence import (
    analyze_architecture,
    compute_and_sync_alerts,
)

router = APIRouter()
client_router = APIRouter()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _serialize_plan(plan: InfrastructurePricingSnapshot) -> dict[str, Any]:
    return {
        "id": plan.id,
        "provider_id": plan.provider_id,
        "service_slug": plan.service_slug,
        "plan_name": plan.plan_name,
        "sku_code": plan.sku_code,
        "region": plan.region,
        "currency": plan.currency,
        "billing_unit": plan.billing_unit,
        "base_price": float(plan.base_price) if plan.base_price is not None else None,
        "included_quota_json": plan.included_quota_json or {},
        "overage_price": float(plan.overage_price) if plan.overage_price is not None else None,
        "overage_unit": plan.overage_unit,
        "cpu_spec": plan.cpu_spec,
        "ram_gb": float(plan.ram_gb) if plan.ram_gb is not None else None,
        "storage_gb": float(plan.storage_gb) if plan.storage_gb is not None else None,
        "bandwidth_gb": float(plan.bandwidth_gb) if plan.bandwidth_gb is not None else None,
        "max_connections": plan.max_connections,
        "max_requests_month": plan.max_requests_month,
        "source_type": plan.source_type,
        "source_url": plan.source_url,
        "is_verified": bool(plan.is_verified),
        "is_stale": is_price_stale(plan.source_type, plan.last_verified_at, plan.last_fetched_at),
        "last_fetched_at": plan.last_fetched_at,
        "last_verified_at": plan.last_verified_at,
        "notes": plan.notes,
    }


def _serialize_profile(profile) -> dict[str, Any]:
    return {
        "id": profile.id,
        "project_id": profile.project_id,
        "billing_arrangement": profile.billing_arrangement,
        "currency": profile.currency,
        "monthly_infra_budget": (
            float(profile.monthly_infra_budget) if profile.monthly_infra_budget is not None else None
        ),
        "tax_label": profile.tax_label,
        "tax_rate_percent": float(profile.tax_rate_percent or 0),
        "contingency_percent": float(profile.contingency_percent or 0),
        "developer_margin_percent": float(profile.developer_margin_percent or 0),
        "management_fee_monthly": float(profile.management_fee_monthly or 0),
        "support_fee_monthly": float(profile.support_fee_monthly or 0),
        "one_time_setup_fee": float(profile.one_time_setup_fee or 0),
        "warn_threshold_percent": int(profile.warn_threshold_percent or 70),
        "scale_threshold_percent": int(profile.scale_threshold_percent or 85),
        "critical_threshold_percent": int(profile.critical_threshold_percent or 95),
        "budget_alert_percent": int(profile.budget_alert_percent or 80),
        "expiry_warning_days": int(profile.expiry_warning_days or 30),
        "domain_expiry_date": profile.domain_expiry_date,
        "ssl_expiry_date": profile.ssl_expiry_date,
        "share_infra_with_client": bool(profile.share_infra_with_client),
        "is_ecommerce": bool(profile.is_ecommerce),
        "notes": profile.notes,
        "updated_at": profile.updated_at,
    }


def _serialize_assumptions(a) -> dict[str, Any]:
    return {
        "id": a.id,
        "project_id": a.project_id,
        "registered_users": int(a.registered_users or 0),
        "mau": int(a.mau or 0),
        "dau": int(a.dau or 0),
        "peak_concurrent_users": int(a.peak_concurrent_users or 0),
        "requests_per_user": int(a.requests_per_user or 0),
        "monthly_page_views": int(a.monthly_page_views or 0),
        "monthly_orders": int(a.monthly_orders or 0),
        "avg_order_value": float(a.avg_order_value or 0),
        "product_image_storage_gb": float(a.product_image_storage_gb or 0),
        "monthly_bandwidth_gb": float(a.monthly_bandwidth_gb or 0),
        "emails_per_month": int(a.emails_per_month or 0),
        "database_storage_gb": float(a.database_storage_gb or 0),
        "file_upload_volume_gb": float(a.file_upload_volume_gb or 0),
        "gateway_percent_fee": float(a.gateway_percent_fee or 0),
        "gateway_fixed_fee": float(a.gateway_fixed_fee or 0),
        "gateway_tax_percent": float(a.gateway_tax_percent or 0),
        "payment_method_mix_json": a.payment_method_mix_json or {},
        "updated_at": a.updated_at,
    }


def _serialize_estimate(est: InfrastructureCostEstimate) -> dict[str, Any]:
    return {
        "id": est.id,
        "project_id": est.project_id,
        "label": est.label,
        "currency": est.currency,
        "fx_rate_used": float(est.fx_rate_used) if est.fx_rate_used is not None else None,
        "fx_source": est.fx_source,
        "fx_timestamp": est.fx_timestamp,
        "one_time_total": float(est.one_time_total or 0),
        "monthly_recurring_total": float(est.monthly_recurring_total or 0),
        "annual_recurring_total": float(est.annual_recurring_total or 0),
        "monthly_usage_overage_total": float(est.monthly_usage_overage_total or 0),
        "annualized_domain_total": float(est.annualized_domain_total or 0),
        "contingency_amount": float(est.contingency_amount or 0),
        "tax_amount": float(est.tax_amount or 0),
        "internal_monthly_total": float(est.internal_monthly_total or 0),
        "internal_annual_total": float(est.internal_annual_total or 0),
        "client_one_time_total": float(est.client_one_time_total or 0),
        "client_monthly_total": float(est.client_monthly_total or 0),
        "client_annual_total": float(est.client_annual_total or 0),
        "developer_monthly_profit": float(est.developer_monthly_profit or 0),
        "payment_gmv_monthly": float(est.payment_gmv_monthly or 0),
        "payment_gateway_monthly_fee": float(est.payment_gateway_monthly_fee or 0),
        "payment_net_settlement": float(est.payment_net_settlement or 0),
        "cost_per_active_user": float(est.cost_per_active_user or 0),
        "has_unverified_prices": bool(est.has_unverified_prices),
        "stale_price_count": int(est.stale_price_count or 0),
        "summary_json": est.summary_json or {},
        "created_at": est.created_at,
        "line_items": [
            {
                "id": li.id,
                "service_slug": li.service_slug,
                "provider_name": li.provider_name,
                "plan_name": li.plan_name,
                "category_type": li.category_type,
                "billing_unit": li.billing_unit,
                "native_currency": li.native_currency,
                "native_amount": float(li.native_amount) if li.native_amount is not None else None,
                "fx_rate": float(li.fx_rate) if li.fx_rate is not None else None,
                "converted_amount": float(li.converted_amount or 0),
                "monthly_equivalent": float(li.monthly_equivalent or 0),
                "annual_equivalent": float(li.annual_equivalent or 0),
                "formula_explanation": li.formula_explanation,
                "source_type": li.source_type,
                "source_url": li.source_url,
                "is_verified": bool(li.is_verified),
                "is_stale": bool(li.is_stale),
                "last_verified_at": li.last_verified_at,
            }
            for li in est.line_items
        ],
    }


def _serialize_selection(sel: ProjectServiceSelection) -> dict[str, Any]:
    return {
        "id": sel.id,
        "project_id": sel.project_id,
        "service_slug": sel.service_slug,
        "provider_id": sel.provider_id,
        "provider_name": sel.provider.name if sel.provider else None,
        "pricing_snapshot_id": sel.pricing_snapshot_id,
        "plan_name": sel.pricing_snapshot.plan_name if sel.pricing_snapshot else None,
        "region": sel.region,
        "quantity": float(sel.quantity or 1),
        "is_optional": bool(sel.is_optional),
        "is_enabled": bool(sel.is_enabled),
        "custom_price_override": (
            float(sel.custom_price_override) if sel.custom_price_override is not None else None
        ),
        "custom_currency_override": sel.custom_currency_override,
        "custom_billing_unit": sel.custom_billing_unit,
        "notes": sel.notes,
        "plan": _serialize_plan(sel.pricing_snapshot) if sel.pricing_snapshot else None,
    }


def _serialize_scenario(sc: InfrastructureScalingScenario) -> dict[str, Any]:
    return {
        "id": sc.id,
        "user_tier": int(sc.user_tier),
        "label": sc.label,
        "monthly_total": float(sc.monthly_total or 0),
        "annual_total": float(sc.annual_total or 0),
        "cost_per_user": float(sc.cost_per_user or 0),
        "recommended_hosting_plan": sc.recommended_hosting_plan,
        "recommended_db_plan": sc.recommended_db_plan,
        "cpu_required": sc.cpu_spec if hasattr(sc, "cpu_spec") else sc.cpu_required,
        "ram_gb_required": float(sc.ram_gb_required or 0),
        "storage_gb_required": float(sc.storage_gb_required or 0),
        "bandwidth_gb_required": float(sc.bandwidth_gb_required or 0),
        "db_connections_required": int(sc.db_connections_required or 0),
        "monthly_api_requests": int(sc.monthly_api_requests or 0),
        "estimated_utilization_pct": float(sc.estimated_utilization_pct or 0),
        "utilization_level": sc.utilization_level,
        "breakdown_json": sc.breakdown_json or {},
        "recommendations_json": sc.recommendations_json or [],
        "computed_at": sc.computed_at,
    }


def _build_catalog_payload(db: Session) -> dict[str, Any]:
    seed_infrastructure(db)
    db.commit()

    services = (
        db.query(InfrastructureServiceCatalog)
        .order_by(InfrastructureServiceCatalog.sort_order)
        .all()
    )
    providers = (
        db.query(InfrastructureProviderCatalog)
        .options(joinedload(InfrastructureProviderCatalog.pricing_snapshots))
        .order_by(InfrastructureProviderCatalog.service_slug, InfrastructureProviderCatalog.name)
        .all()
    )
    integrations = (
        db.query(ProviderIntegration)
        .order_by(ProviderIntegration.id)
        .all()
    )
    fx_rows = db.query(InfrastructureFxRate).all()

    return {
        "services": [
            {
                "id": s.id,
                "slug": s.slug,
                "name": s.name,
                "description": s.description,
                "layer": s.layer,
                "default_billing_unit": s.default_billing_unit,
                "sort_order": s.sort_order,
            }
            for s in services
        ],
        "providers": [
            {
                "id": p.id,
                "code": p.code,
                "service_slug": p.service_slug,
                "name": p.name,
                "description": p.description,
                "official_pricing_url": p.official_pricing_url,
                "adapter_type": p.adapter_type,
                "supports_api": bool(p.supports_api),
                "regions": p.regions_json or [],
                "pros": p.pros_json or [],
                "cons": p.cons_json or [],
                "is_active": bool(p.is_active),
                "is_custom": bool(p.is_custom),
                "plans": [_serialize_plan(pl) for pl in p.pricing_snapshots],
            }
            for p in providers
        ],
        "integrations": [
            {
                "provider_code": i.provider_code,
                "display_name": i.display_name,
                "adapter_type": i.adapter_type,
                "enabled": bool(i.enabled),
                "requires_api_key": bool(i.requires_api_key),
                "env_var_names": i.env_var_names_json or [],
                "refresh_interval_hours": i.refresh_interval_hours,
                "last_sync_at": i.last_sync_at,
                "last_sync_status": i.last_sync_status,
                "last_sync_message": i.last_sync_message,
                "credentials_configured": bool(i.credentials_configured),
                "credentials_updated_at": i.credentials_updated_at,
                "dedicated_encryption_key": using_dedicated_encryption_key(),
                "secret_storage_note": SECRETS_MANAGER_NOTE,
            }
            for i in integrations
        ],
        "fx_rates": [
            {
                "base_currency": r.base_currency,
                "quote_currency": r.quote_currency,
                "rate": float(r.rate),
                "source_type": r.source_type,
                "source_url": r.source_url,
                "fetched_at": r.fetched_at,
            }
            for r in fx_rows
        ],
    }


def _build_variance_comparison(
    history: list[InfrastructureCostHistory],
    actual_expenses: list[InfrastructureActualExpense],
    latest_estimate: InfrastructureCostEstimate | None,
) -> list[dict[str, Any]]:
    by_period: dict[str, dict[str, Decimal]] = {}
    for h in history:
        bucket = by_period.setdefault(
            h.period_label,
            {"estimated": Decimal("0.00"), "actual": Decimal("0.00"), "has_history_actual": Decimal("0")},
        )
        est_val = Decimal(str(h.estimated_monthly or 0))
        if est_val > bucket["estimated"]:
            bucket["estimated"] = est_val
        if h.actual_monthly is not None and Decimal(str(h.actual_monthly)) > 0:
            bucket["actual"] = Decimal(str(h.actual_monthly))
            bucket["has_history_actual"] = Decimal("1")

    actual_sum_by_period: dict[str, Decimal] = {}
    for exp in actual_expenses:
        actual_sum_by_period[exp.period_label] = (
            actual_sum_by_period.get(exp.period_label, Decimal("0.00"))
            + Decimal(str(exp.monthly_equivalent or 0))
        )

    for period, total_actual in actual_sum_by_period.items():
        bucket = by_period.setdefault(
            period,
            {
                "estimated": Decimal(str(latest_estimate.internal_monthly_total or 0))
                if latest_estimate
                else Decimal("0.00"),
                "actual": Decimal("0.00"),
                "has_history_actual": Decimal("0"),
            },
        )
        bucket["actual"] = total_actual

    rows: list[dict[str, Any]] = []
    for period, vals in by_period.items():
        est = vals["estimated"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        act = vals["actual"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        var = (act - est).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        var_pct = (
            float(((var / est) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
            if est > 0
            else None
        )
        rows.append(
            {
                "period_label": period,
                "estimated_monthly": float(est),
                "actual_monthly": float(act),
                "variance_amount": float(var),
                "variance_percent": var_pct,
                "status": "over_budget" if var > 0 else ("under_budget" if var < 0 else "on_target"),
            }
        )
    return rows


def _serialize_actual_expense(exp: InfrastructureActualExpense) -> dict[str, Any]:
    return {
        "id": exp.id,
        "period_label": exp.period_label,
        "service_slug": exp.service_slug,
        "provider_name": exp.provider_name,
        "description": exp.description,
        "billing_cycle": exp.billing_cycle,
        "native_currency": exp.native_currency,
        "native_amount": float(exp.native_amount or 0),
        "fx_rate": float(exp.fx_rate or 1),
        "fx_source": exp.fx_source,
        "fx_timestamp": exp.fx_timestamp,
        "converted_amount": float(exp.converted_amount or 0),
        "monthly_equivalent": float(exp.monthly_equivalent or 0),
        "source_type": exp.source_type,
        "invoice_reference": exp.invoice_reference,
        "expense_date": exp.expense_date,
        "recorded_at": exp.recorded_at,
    }


def _build_project_workspace_payload(db: Session, project_id: int) -> dict[str, Any]:
    project = get_project_or_404(db, project_id)
    seed_infrastructure(db)
    profile, assumptions = ensure_project_infra_rows(db, project)
    db.commit()

    selections = (
        db.query(ProjectServiceSelection)
        .options(
            joinedload(ProjectServiceSelection.provider),
            joinedload(ProjectServiceSelection.pricing_snapshot),
        )
        .filter(ProjectServiceSelection.project_id == project.id)
        .order_by(ProjectServiceSelection.id)
        .all()
    )
    estimates = (
        db.query(InfrastructureCostEstimate)
        .options(joinedload(InfrastructureCostEstimate.line_items))
        .filter(InfrastructureCostEstimate.project_id == project.id)
        .order_by(desc(InfrastructureCostEstimate.created_at), desc(InfrastructureCostEstimate.id))
        .limit(10)
        .all()
    )
    scenarios = (
        db.query(InfrastructureScalingScenario)
        .filter(InfrastructureScalingScenario.project_id == project.id)
        .order_by(InfrastructureScalingScenario.user_tier)
        .all()
    )
    if not scenarios:
        compute_scaling_scenarios(db, project, persist=True)
        db.commit()
        scenarios = (
            db.query(InfrastructureScalingScenario)
            .filter(InfrastructureScalingScenario.project_id == project.id)
            .order_by(InfrastructureScalingScenario.user_tier)
            .all()
        )
    checklist = (
        db.query(InfrastructureDeploymentChecklist)
        .filter(InfrastructureDeploymentChecklist.project_id == project.id)
        .order_by(InfrastructureDeploymentChecklist.sort_order)
        .all()
    )
    history = (
        db.query(InfrastructureCostHistory)
        .filter(InfrastructureCostHistory.project_id == project.id)
        .order_by(desc(InfrastructureCostHistory.recorded_at), desc(InfrastructureCostHistory.id))
        .limit(24)
        .all()
    )
    done_cnt = sum(1 for c in checklist if c.is_completed)
    pct = round((done_cnt / len(checklist)) * 100) if checklist else 0

    latest_est = _serialize_estimate(estimates[0]) if estimates else None
    fx_info = fetch_fx_rate(db, "USD", profile.currency or "INR", force_refresh=False)
    actual_expenses = (
        db.query(InfrastructureActualExpense)
        .filter(InfrastructureActualExpense.project_id == project.id)
        .order_by(desc(InfrastructureActualExpense.recorded_at), desc(InfrastructureActualExpense.id))
        .limit(100)
        .all()
    )
    alerts = compute_and_sync_alerts(
        db,
        project=project,
        profile=profile,
        assumptions=assumptions,
        selections=selections,
        latest_estimate=estimates[0] if estimates else None,
    )
    arch_intel = analyze_architecture(
        db,
        project=project,
        profile=profile,
        assumptions=assumptions,
        selections=selections,
    )
    variance = _build_variance_comparison(history, actual_expenses, estimates[0] if estimates else None)
    db.commit()

    return {
        "project_id": project.id,
        "project_name": project.name,
        "profile": _serialize_profile(profile),
        "assumptions": _serialize_assumptions(assumptions),
        "selections": [_serialize_selection(s) for s in selections],
        "latest_estimate": latest_est,
        "estimates_history": [
            {
                "id": e.id,
                "label": e.label,
                "currency": e.currency,
                "internal_monthly_total": float(e.internal_monthly_total or 0),
                "internal_annual_total": float(e.internal_annual_total or 0),
                "client_monthly_total": float(e.client_monthly_total or 0),
                "client_annual_total": float(e.client_annual_total or 0),
                "developer_monthly_profit": float(e.developer_monthly_profit or 0),
                "has_unverified_prices": bool(e.has_unverified_prices),
                "created_at": e.created_at,
            }
            for e in estimates
        ],
        "scaling_scenarios": [_serialize_scenario(s) for s in scenarios],
        "checklist": [
            {
                "id": c.id,
                "category": c.category,
                "item_key": c.item_key,
                "title": c.title,
                "description": c.description,
                "is_completed": bool(c.is_completed),
                "completed_at": c.completed_at,
                "linked_task_id": c.linked_task_id,
                "sort_order": c.sort_order,
            }
            for c in checklist
        ],
        "checklist_completion_percent": pct,
        "cost_history": [
            {
                "id": h.id,
                "estimate_id": h.estimate_id,
                "period_label": h.period_label,
                "estimated_monthly": float(h.estimated_monthly or 0),
                "actual_monthly": float(h.actual_monthly) if h.actual_monthly is not None else None,
                "estimated_annual": float(h.estimated_annual or 0),
                "notes": h.notes,
                "recorded_at": h.recorded_at,
            }
            for h in history
        ],
        "actual_expenses": [_serialize_actual_expense(a) for a in actual_expenses],
        "variance_comparison": variance,
        "alerts": [
            {
                "id": al.id,
                "dedupe_key": al.dedupe_key,
                "alert_type": al.alert_type,
                "severity": al.severity,
                "title": al.title,
                "message": al.message,
                "metric_value": al.metric_value,
                "threshold_value": al.threshold_value,
                "recommended_action": al.recommended_action,
                "is_resolved": bool(al.is_resolved),
                "resolved_at": al.resolved_at,
                "created_at": al.created_at,
            }
            for al in alerts
        ],
        "architecture_intelligence": arch_intel,
        "fx_usd": fx_info,
    }


@router.get("/infrastructure/catalog")
def get_infrastructure_catalog(db: Session = Depends(get_db)):
    return _build_catalog_payload(db)


@router.post("/infrastructure/providers", status_code=status.HTTP_201_CREATED)
def create_custom_provider(payload: ProviderCreate, db: Session = Depends(get_db)):
    svc = (
        db.query(InfrastructureServiceCatalog)
        .filter(InfrastructureServiceCatalog.slug == payload.service_slug)
        .first()
    )
    if svc is None:
        raise HTTPException(status_code=404, detail="Service category not found")
    code = payload.code.strip().lower().replace(" ", "_")
    if db.query(InfrastructureProviderCatalog).filter(InfrastructureProviderCatalog.code == code).first():
        raise HTTPException(status_code=409, detail="Provider code already exists")

    provider = InfrastructureProviderCatalog(
        code=code,
        service_id=svc.id,
        service_slug=svc.slug,
        name=payload.name.strip(),
        description=payload.description,
        official_pricing_url=payload.official_pricing_url.strip(),
        adapter_type=payload.adapter_type,
        supports_api=payload.adapter_type in ("azure", "aws", "gcp"),
        regions_json=payload.regions,
        pros_json=payload.pros,
        cons_json=payload.cons,
        is_active=True,
        is_custom=True,
    )
    db.add(provider)
    db.commit()
    db.refresh(provider)
    return {
        "id": provider.id,
        "code": provider.code,
        "service_slug": provider.service_slug,
        "name": provider.name,
        "official_pricing_url": provider.official_pricing_url,
    }


@router.post("/infrastructure/plans", status_code=status.HTTP_201_CREATED)
def create_pricing_plan(payload: PricingPlanCreate, db: Session = Depends(get_db)):
    provider = (
        db.query(InfrastructureProviderCatalog)
        .filter(InfrastructureProviderCatalog.id == payload.provider_id)
        .first()
    )
    if provider is None:
        raise HTTPException(status_code=404, detail="Provider not found")
    now = _utcnow()
    plan = InfrastructurePricingSnapshot(
        provider_id=provider.id,
        service_slug=provider.service_slug,
        plan_name=payload.plan_name.strip(),
        sku_code=payload.sku_code,
        region=payload.region,
        currency=payload.currency.upper(),
        billing_unit=payload.billing_unit,
        base_price=payload.base_price,
        included_quota_json=payload.included_quota_json,
        overage_price=payload.overage_price,
        overage_unit=payload.overage_unit,
        cpu_spec=payload.cpu_spec,
        ram_gb=payload.ram_gb,
        storage_gb=payload.storage_gb,
        bandwidth_gb=payload.bandwidth_gb,
        max_connections=payload.max_connections,
        max_requests_month=payload.max_requests_month,
        source_type="manual",
        source_url=(payload.source_url or provider.official_pricing_url).strip(),
        is_verified=bool(payload.is_verified and payload.base_price is not None),
        last_verified_at=now if (payload.is_verified and payload.base_price is not None) else None,
        notes=payload.notes,
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan)


@router.patch("/infrastructure/plans/{plan_id}")
def update_pricing_plan(plan_id: int, payload: PricingPlanUpdate, db: Session = Depends(get_db)):
    plan = (
        db.query(InfrastructurePricingSnapshot)
        .filter(InfrastructurePricingSnapshot.id == plan_id)
        .first()
    )
    if plan is None:
        raise HTTPException(status_code=404, detail="Pricing plan not found")

    data = payload.model_dump(exclude_unset=True)
    for key, val in data.items():
        if key == "currency" and val:
            val = val.upper()
        setattr(plan, key, val)

    # Manual edits never pretend to be live API prices
    plan.source_type = "manual"
    if data.get("is_verified") or ("base_price" in data and data["base_price"] is not None):
        plan.last_verified_at = _utcnow()
        if plan.base_price is not None and data.get("is_verified") is not False:
            plan.is_verified = True
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan)


@router.post("/infrastructure/fx/manual")
def set_manual_fx_rate(payload: ManualFxRatePayload, db: Session = Depends(get_db)):
    base = payload.base_currency.upper().strip()
    quote = payload.quote_currency.upper().strip()
    row = (
        db.query(InfrastructureFxRate)
        .filter(
            InfrastructureFxRate.base_currency == base,
            InfrastructureFxRate.quote_currency == quote,
        )
        .first()
    )
    now = _utcnow()
    if row is None:
        row = InfrastructureFxRate(
            base_currency=base,
            quote_currency=quote,
            rate=payload.rate,
            source_type="manual",
            source_url=None,
            fetched_at=now,
        )
        db.add(row)
    else:
        row.rate = payload.rate
        row.source_type = "manual"
        row.source_url = None
        row.fetched_at = now
    db.commit()
    db.refresh(row)
    return {
        "base_currency": row.base_currency,
        "quote_currency": row.quote_currency,
        "rate": float(row.rate),
        "source_type": row.source_type,
        "fetched_at": row.fetched_at,
    }


@router.post("/infrastructure/fx/refresh")
def refresh_fx_rate(
    base_currency: str = Query("USD"),
    quote_currency: str = Query("INR"),
    db: Session = Depends(get_db),
):
    return fetch_fx_rate(db, base_currency, quote_currency, force_refresh=True)


@router.post("/infrastructure/sync")
def sync_pricing_sources(db: Session = Depends(get_db)):
    seed_infrastructure(db)
    db.commit()
    return sync_all_pricing_adapters(db)


@router.put("/infrastructure/integrations/{provider_code}/credentials")
def save_integration_credentials(
    provider_code: str,
    payload: IntegrationCredentialsPayload,
    db: Session = Depends(get_db),
):
    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == provider_code)
        .first()
    )
    if integ is None:
        raise HTTPException(status_code=404, detail="Provider integration not found")
    integ.encrypted_credentials = encrypt_credentials(payload.credentials)
    integ.credentials_configured = True
    integ.credentials_updated_at = _utcnow()
    db.commit()
    return {
        "provider_code": integ.provider_code,
        "credentials_configured": True,
        "credentials_updated_at": integ.credentials_updated_at,
        "dedicated_encryption_key": using_dedicated_encryption_key(),
        "secret_storage_note": SECRETS_MANAGER_NOTE,
    }


@router.delete("/infrastructure/integrations/{provider_code}/credentials", status_code=status.HTTP_204_NO_CONTENT)
def delete_integration_credentials(provider_code: str, db: Session = Depends(get_db)):
    integ = (
        db.query(ProviderIntegration)
        .filter(ProviderIntegration.provider_code == provider_code)
        .first()
    )
    if integ is None:
        raise HTTPException(status_code=404, detail="Provider integration not found")
    integ.encrypted_credentials = None
    integ.credentials_configured = False
    integ.credentials_updated_at = None
    db.commit()
    return None


@router.post(
    "/projects/{project_id}/infrastructure/actual-expenses",
    status_code=status.HTTP_201_CREATED,
)
def create_actual_expense(
    project_id: int,
    payload: ActualExpenseCreatePayload,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    profile, _ = ensure_project_infra_rows(db, project)
    target_currency = (profile.currency or project.currency or "INR").upper()
    native_cur = payload.native_currency.upper().strip()
    fx_info = fetch_fx_rate(db, native_cur, target_currency, force_refresh=False)
    rate_raw = fx_info.get("rate")
    fx_dec = Decimal(str(rate_raw)) if rate_raw is not None else Decimal("1")
    native_dec = Decimal(str(payload.native_amount)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    converted = (native_dec * fx_dec).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    monthly_eq = (
        (converted / Decimal("12")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if payload.billing_cycle == "annual"
        else (Decimal("0.00") if payload.billing_cycle == "one_time" else converted)
    )
    row = InfrastructureActualExpense(
        project_id=project.id,
        period_label=payload.period_label.strip(),
        service_slug=payload.service_slug.strip(),
        provider_name=payload.provider_name.strip(),
        description=(payload.description or "").strip() or None,
        billing_cycle=payload.billing_cycle,
        native_currency=native_cur,
        native_amount=native_dec,
        fx_rate=fx_dec,
        fx_source=fx_info.get("source_url") or fx_info.get("source_type"),
        fx_timestamp=fx_info.get("fetched_at"),
        converted_amount=converted,
        monthly_equivalent=monthly_eq,
        source_type="manual",
        invoice_reference=(payload.invoice_reference or "").strip() or None,
        expense_date=payload.expense_date,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_actual_expense(row)


@router.delete(
    "/projects/{project_id}/infrastructure/actual-expenses/{expense_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_actual_expense(project_id: int, expense_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    row = (
        db.query(InfrastructureActualExpense)
        .filter(
            InfrastructureActualExpense.id == expense_id,
            InfrastructureActualExpense.project_id == project_id,
        )
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Actual expense not found")
    db.delete(row)
    db.commit()
    return None


@router.post("/projects/{project_id}/infrastructure/actual-expenses/import-csv")
async def import_actual_expenses_csv(
    project_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    profile, _ = ensure_project_infra_rows(db, project)
    target_currency = (profile.currency or project.currency or "INR").upper()

    raw_bytes = await file.read()
    if len(raw_bytes) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="CSV file exceeds 2 MB limit.")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="CSV must be UTF-8 encoded.")

    reader = csv.DictReader(io.StringIO(text))
    imported = 0
    skipped = 0
    fx_cache: dict[str, dict[str, Any]] = {}

    for row_dict in reader:
        norm = {str(k).strip().lower(): (v or "").strip() for k, v in row_dict.items() if k}
        amount_str = norm.get("amount") or norm.get("native_amount") or norm.get("cost")
        provider = norm.get("provider") or norm.get("provider_name") or ""
        service = norm.get("service") or norm.get("service_slug") or "other"
        if not amount_str or not provider:
            skipped += 1
            continue
        try:
            native_dec = Decimal(amount_str.replace(",", "")).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )
            if native_dec < 0:
                skipped += 1
                continue
        except (InvalidOperation, ValueError):
            skipped += 1
            continue

        cur = (norm.get("currency") or target_currency).upper()
        if cur not in fx_cache:
            fx_cache[cur] = fetch_fx_rate(db, cur, target_currency, force_refresh=False)
        fx_info = fx_cache[cur]
        fx_dec = Decimal(str(fx_info.get("rate") or 1))
        converted = (native_dec * fx_dec).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        cycle = norm.get("billing_cycle", "monthly").lower()
        if cycle not in ("monthly", "annual", "one_time"):
            cycle = "monthly"
        monthly_eq = (
            (converted / Decimal("12")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if cycle == "annual"
            else (Decimal("0.00") if cycle == "one_time" else converted)
        )
        exp_date: date | None = None
        if norm.get("date"):
            try:
                exp_date = date.fromisoformat(norm["date"])
            except ValueError:
                exp_date = None
        period = norm.get("period") or (
            exp_date.strftime("%b %Y") if exp_date else _utcnow().strftime("%b %Y")
        )
        db.add(
            InfrastructureActualExpense(
                project_id=project.id,
                period_label=period,
                service_slug=service.lower().replace(" ", "_"),
                provider_name=provider,
                description=norm.get("notes") or norm.get("description") or None,
                billing_cycle=cycle,
                native_currency=cur,
                native_amount=native_dec,
                fx_rate=fx_dec,
                fx_source=fx_info.get("source_url") or fx_info.get("source_type"),
                fx_timestamp=fx_info.get("fetched_at"),
                converted_amount=converted,
                monthly_equivalent=monthly_eq,
                source_type="csv_import",
                invoice_reference=norm.get("reference") or norm.get("invoice_reference") or None,
                expense_date=exp_date,
            )
        )
        imported += 1

    db.commit()
    return {"imported_count": imported, "skipped_count": skipped}


@router.get("/projects/{project_id}/infrastructure/variance")
def get_infrastructure_variance(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    history = (
        db.query(InfrastructureCostHistory)
        .filter(InfrastructureCostHistory.project_id == project.id)
        .order_by(desc(InfrastructureCostHistory.recorded_at))
        .all()
    )
    actuals = (
        db.query(InfrastructureActualExpense)
        .filter(InfrastructureActualExpense.project_id == project.id)
        .all()
    )
    latest = (
        db.query(InfrastructureCostEstimate)
        .filter(InfrastructureCostEstimate.project_id == project.id)
        .order_by(desc(InfrastructureCostEstimate.id))
        .first()
    )
    return {"comparisons": _build_variance_comparison(history, actuals, latest)}


@router.post("/projects/{project_id}/infrastructure/alerts/{alert_id}/resolve")
def resolve_infrastructure_alert(project_id: int, alert_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    alert = (
        db.query(InfrastructureAlert)
        .filter(
            InfrastructureAlert.id == alert_id,
            InfrastructureAlert.project_id == project_id,
        )
        .first()
    )
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    alert.is_resolved = True
    alert.resolved_at = _utcnow()
    db.commit()
    return {"id": alert.id, "is_resolved": True, "resolved_at": alert.resolved_at}


@router.get("/projects/{project_id}/infrastructure")
def get_project_infrastructure(project_id: int, db: Session = Depends(get_db)):
    return _build_project_workspace_payload(db, project_id)


@router.put("/projects/{project_id}/infrastructure/profile")
def update_project_infra_profile(
    project_id: int, payload: InfraProfileUpdate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    profile, _ = ensure_project_infra_rows(db, project)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k == "currency" and v:
            v = v.upper()
        setattr(profile, k, v)
    db.flush()
    compute_and_save_estimate(db, project, label="Profile Updated", persist=True)
    compute_scaling_scenarios(db, project, persist=True)
    db.commit()
    return _build_project_workspace_payload(db, project_id)


@router.put("/projects/{project_id}/infrastructure/selections")
def replace_project_service_selections(
    project_id: int, payload: ServiceSelectionsReplacePayload, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    ensure_project_infra_rows(db, project)
    db.query(ProjectServiceSelection).filter(
        ProjectServiceSelection.project_id == project.id
    ).delete()
    db.flush()

    for sel in payload.selections:
        if sel.provider_id is not None:
            p = (
                db.query(InfrastructureProviderCatalog)
                .filter(InfrastructureProviderCatalog.id == sel.provider_id)
                .first()
            )
            if p is None:
                raise HTTPException(status_code=404, detail=f"Provider {sel.provider_id} not found")
        if sel.pricing_snapshot_id is not None:
            sn = (
                db.query(InfrastructurePricingSnapshot)
                .filter(InfrastructurePricingSnapshot.id == sel.pricing_snapshot_id)
                .first()
            )
            if sn is None:
                raise HTTPException(
                    status_code=404, detail=f"Pricing plan {sel.pricing_snapshot_id} not found"
                )
        db.add(
            ProjectServiceSelection(
                project_id=project.id,
                service_slug=sel.service_slug,
                provider_id=sel.provider_id,
                pricing_snapshot_id=sel.pricing_snapshot_id,
                region=sel.region,
                quantity=sel.quantity,
                is_optional=sel.is_optional,
                is_enabled=sel.is_enabled,
                custom_price_override=sel.custom_price_override,
                custom_currency_override=(
                    sel.custom_currency_override.upper() if sel.custom_currency_override else None
                ),
                custom_billing_unit=sel.custom_billing_unit,
                notes=sel.notes,
            )
        )
    db.flush()
    compute_and_save_estimate(db, project, label="Stack Updated", persist=True)
    compute_scaling_scenarios(db, project, persist=True)
    log_activity(
        db,
        project_id=project.id,
        event_type="infrastructure",
        title="Updated infrastructure service selections",
        description=f"{len(payload.selections)} service entries saved",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    return _build_project_workspace_payload(db, project_id)


@router.put("/projects/{project_id}/infrastructure/assumptions")
def update_project_usage_assumptions(
    project_id: int, payload: UsageAssumptionsUpdate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    _, assumptions = ensure_project_infra_rows(db, project)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(assumptions, k, v)
    db.flush()
    compute_and_save_estimate(db, project, label="Workload Recalculated", persist=True)
    compute_scaling_scenarios(db, project, persist=True)
    db.commit()
    return _build_project_workspace_payload(db, project_id)


@router.post("/projects/{project_id}/infrastructure/calculate")
def calculate_project_infrastructure(
    project_id: int, payload: CalculateEstimatePayload, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    ensure_project_infra_rows(db, project)
    est = compute_and_save_estimate(db, project, label=payload.label, persist=True)
    compute_scaling_scenarios(db, project, custom_users=payload.custom_users, persist=True)
    if payload.record_history:
        period = payload.period_label or _utcnow().strftime("%b %Y")
        db.add(
            InfrastructureCostHistory(
                project_id=project.id,
                estimate_id=est.get("id"),
                period_label=period,
                estimated_monthly=Decimal(str(est["internal_monthly_total"])),
                estimated_annual=Decimal(str(est["internal_annual_total"])),
                notes=payload.label,
            )
        )
    db.commit()
    return _build_project_workspace_payload(db, project_id)


@router.get("/projects/{project_id}/infrastructure/compare")
def compare_project_providers(
    project_id: int,
    service_slug: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    profile, _ = ensure_project_infra_rows(db, project)
    selected = (
        db.query(ProjectServiceSelection)
        .filter(
            ProjectServiceSelection.project_id == project.id,
            ProjectServiceSelection.service_slug == service_slug,
            ProjectServiceSelection.is_enabled.is_(True),
        )
        .first()
    )
    return compare_providers_for_service(
        db,
        service_slug=service_slug,
        target_currency=profile.currency or "INR",
        selected_provider_id=selected.provider_id if selected else None,
    )


@router.patch("/projects/{project_id}/infrastructure/checklist/{item_id}")
def toggle_checklist_item(
    project_id: int,
    item_id: int,
    payload: ChecklistTogglePayload,
    db: Session = Depends(get_db),
):
    get_project_or_404(db, project_id)
    item = (
        db.query(InfrastructureDeploymentChecklist)
        .filter(
            InfrastructureDeploymentChecklist.id == item_id,
            InfrastructureDeploymentChecklist.project_id == project_id,
        )
        .first()
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Checklist item not found")
    item.is_completed = payload.is_completed
    item.completed_at = _utcnow() if payload.is_completed else None
    db.commit()
    return {
        "id": item.id,
        "is_completed": bool(item.is_completed),
        "completed_at": item.completed_at,
        "linked_task_id": item.linked_task_id,
    }


@router.post(
    "/projects/{project_id}/infrastructure/checklist/{item_id}/create-task",
    status_code=status.HTTP_201_CREATED,
)
def create_task_from_checklist_item(
    project_id: int,
    item_id: int,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    item = (
        db.query(InfrastructureDeploymentChecklist)
        .filter(
            InfrastructureDeploymentChecklist.id == item_id,
            InfrastructureDeploymentChecklist.project_id == project_id,
        )
        .first()
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Checklist item not found")

    if item.linked_task_id is not None:
        existing_task = db.query(Task).filter(Task.id == item.linked_task_id).first()
        if existing_task is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Task #{existing_task.id} is already linked to this checklist item.",
            )

    task_title = f"[Infra · {item.category}] {item.title}"
    dup_by_title = (
        db.query(Task)
        .filter(Task.project_id == project.id, Task.title == task_title)
        .first()
    )
    if dup_by_title is not None:
        item.linked_task_id = dup_by_title.id
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Task #{dup_by_title.id} already exists for this checklist item.",
        )

    new_task = Task(
        project_id=project.id,
        title=task_title,
        description=item.description,
        priority="medium",
        status="todo",
    )
    db.add(new_task)
    db.flush()
    item.linked_task_id = new_task.id
    log_activity(
        db,
        project_id=project.id,
        event_type="task",
        title=f"Created deployment task: {task_title}",
        entity_type="task",
        entity_id=new_task.id,
    )
    db.commit()
    return {"task_id": new_task.id, "title": new_task.title, "checklist_item_id": item.id}


@router.post("/projects/{project_id}/infrastructure/history", status_code=status.HTTP_201_CREATED)
def record_cost_history(
    project_id: int,
    payload: CostHistoryCreatePayload,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    latest = (
        db.query(InfrastructureCostEstimate)
        .filter(InfrastructureCostEstimate.project_id == project.id)
        .order_by(desc(InfrastructureCostEstimate.id))
        .first()
    )
    est_m = (
        payload.estimated_monthly
        if payload.estimated_monthly is not None
        else (latest.internal_monthly_total if latest else Decimal("0"))
    )
    est_a = (
        payload.estimated_annual
        if payload.estimated_annual is not None
        else (latest.internal_annual_total if latest else Decimal("0"))
    )
    row = InfrastructureCostHistory(
        project_id=project.id,
        estimate_id=latest.id if latest else None,
        period_label=payload.period_label.strip(),
        estimated_monthly=est_m,
        actual_monthly=payload.actual_monthly,
        estimated_annual=est_a,
        notes=payload.notes,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "period_label": row.period_label,
        "estimated_monthly": float(row.estimated_monthly or 0),
        "actual_monthly": float(row.actual_monthly) if row.actual_monthly is not None else None,
        "estimated_annual": float(row.estimated_annual or 0),
        "notes": row.notes,
        "recorded_at": row.recorded_at,
    }


@router.get("/projects/{project_id}/infrastructure/export.csv")
def export_infrastructure_csv(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    latest = (
        db.query(InfrastructureCostEstimate)
        .options(joinedload(InfrastructureCostEstimate.line_items))
        .filter(InfrastructureCostEstimate.project_id == project.id)
        .order_by(desc(InfrastructureCostEstimate.id))
        .first()
    )
    if latest is None:
        compute_and_save_estimate(db, project, label="Export Snapshot", persist=True)
        db.commit()
        latest = (
            db.query(InfrastructureCostEstimate)
            .options(joinedload(InfrastructureCostEstimate.line_items))
            .filter(InfrastructureCostEstimate.project_id == project.id)
            .order_by(desc(InfrastructureCostEstimate.id))
            .first()
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Service",
        "Provider",
        "Plan",
        "Category Type",
        "Billing Unit",
        "Native Currency",
        "Native Amount",
        "FX Rate",
        f"Converted ({latest.currency})",
        "Monthly Equivalent",
        "Annual Equivalent",
        "Source Type",
        "Verified",
        "Formula",
    ])
    for li in latest.line_items:
        writer.writerow([
            li.service_slug,
            li.provider_name,
            li.plan_name,
            li.category_type,
            li.billing_unit,
            li.native_currency,
            li.native_amount if li.native_amount is not None else "Pending",
            li.fx_rate if li.fx_rate is not None else "N/A",
            float(li.converted_amount or 0),
            float(li.monthly_equivalent or 0),
            float(li.annual_equivalent or 0),
            li.source_type,
            "Yes" if li.is_verified else "No",
            li.formula_explanation or "",
        ])
    writer.writerow([])
    writer.writerow(["Internal Monthly Total", float(latest.internal_monthly_total or 0)])
    writer.writerow(["Internal Annual Total", float(latest.internal_annual_total or 0)])
    writer.writerow(["Client Monthly Total", float(latest.client_monthly_total or 0)])
    writer.writerow(["Client Annual Total", float(latest.client_annual_total or 0)])
    writer.writerow(["Payment Gateway Monthly Fee (Separate)", float(latest.payment_gateway_monthly_fee or 0)])

    buf.seek(0)
    filename = f"buildflow-infra-project-{project.id}.csv"
    return StreamingResponse(
        iter(["\ufeff" + buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@client_router.get(
    "/client/{token}/infrastructure-report",
    dependencies=[Depends(enforce_public_rate_limit)],
)
def get_client_infrastructure_report(token: str, db: Session = Depends(get_db)):
    """Client-safe, strictly redacted infrastructure report.

    NEVER exposes developer margins, developer profit, internal cost totals,
    contingency buffers, or private management-fee internals.
    """
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    profile, assumptions = ensure_project_infra_rows(db, project)
    if not profile.share_infra_with_client:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Infrastructure report sharing is not enabled for this project.",
        )

    latest = (
        db.query(InfrastructureCostEstimate)
        .options(joinedload(InfrastructureCostEstimate.line_items))
        .filter(InfrastructureCostEstimate.project_id == project.id)
        .order_by(desc(InfrastructureCostEstimate.id))
        .first()
    )
    scenarios = (
        db.query(InfrastructureScalingScenario)
        .filter(InfrastructureScalingScenario.project_id == project.id)
        .order_by(InfrastructureScalingScenario.user_tier)
        .all()
    )
    selections = (
        db.query(ProjectServiceSelection)
        .options(joinedload(ProjectServiceSelection.provider), joinedload(ProjectServiceSelection.pricing_snapshot))
        .filter(
            ProjectServiceSelection.project_id == project.id,
            ProjectServiceSelection.is_enabled.is_(True),
        )
        .all()
    )

    return {
        "project_name": project.name,
        "currency": profile.currency or project.currency or "INR",
        "billing_arrangement": profile.billing_arrangement,
        "tech_stack": project.tech_stack or {},
        "client_one_time_total": float(latest.client_one_time_total) if latest else 0.0,
        "client_monthly_total": float(latest.client_monthly_total) if latest else 0.0,
        "client_annual_total": float(latest.client_annual_total) if latest else 0.0,
        "annualized_domain_total": float(latest.annualized_domain_total) if latest else 0.0,
        "tax_label": profile.tax_label,
        "tax_rate_percent": float(profile.tax_rate_percent or 0),
        "payment_gmv_monthly": float(latest.payment_gmv_monthly) if latest else 0.0,
        "payment_gateway_monthly_fee": float(latest.payment_gateway_monthly_fee) if latest else 0.0,
        "payment_net_settlement": float(latest.payment_net_settlement) if latest else 0.0,
        "pricing_last_updated": latest.created_at if latest else None,
        "has_unverified_prices": bool(latest.has_unverified_prices) if latest else False,
        "fx_source": latest.fx_source if latest else None,
        "fx_timestamp": latest.fx_timestamp if latest else None,
        "providers": [
            {
                "service_slug": s.service_slug,
                "provider_name": s.provider.name if s.provider else s.service_slug,
                "plan_name": s.pricing_snapshot.plan_name if s.pricing_snapshot else "Custom",
                "region": s.region,
                "source_type": s.pricing_snapshot.source_type if s.pricing_snapshot else "manual",
                "last_verified_at": (
                    s.pricing_snapshot.last_verified_at if s.pricing_snapshot else None
                ),
            }
            for s in selections
        ],
        "assumptions": {
            "mau": int(assumptions.mau or 0),
            "dau": int(assumptions.dau or 0),
            "monthly_page_views": int(assumptions.monthly_page_views or 0),
            "monthly_bandwidth_gb": float(assumptions.monthly_bandwidth_gb or 0),
            "emails_per_month": int(assumptions.emails_per_month or 0),
        },
        "scaling_tiers": [
            {
                "user_tier": int(sc.user_tier),
                "label": sc.label,
                "monthly_total": float(sc.monthly_total or 0),
                "annual_total": float(sc.annual_total or 0),
                "cost_per_user": float(sc.cost_per_user or 0),
                "recommended_hosting_plan": sc.recommended_hosting_plan,
                "recommended_db_plan": sc.recommended_db_plan,
            }
            for sc in scenarios
        ],
    }

