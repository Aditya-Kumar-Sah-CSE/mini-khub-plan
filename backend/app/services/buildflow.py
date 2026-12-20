import threading
import time
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional
from fastapi import HTTPException, status
from sqlalchemy import case, desc, func
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.security import generate_share_token, hash_share_token
from app.models.activity import ActivityLog, DeveloperSettings
from app.models.client import Client
from app.models.client_portal import ClientFeedback, ClientRequest, ProjectShareToken
from app.models.feature import FeatureCategory, ProjectFeature
from app.models.idea import (
    ProjectIdea,
    ProjectIdeaImage,
    ProjectIdeaLink,
    ProjectIdeaNote,
)
from app.models.milestone import Milestone
from app.models.payment import Invoice, Payment
from app.models.project import Project
from app.models.task import Task, TaskStatus
from app.models.template import PricingChangeLog
from app.schemas.buildflow import (
    ActivityLogResponse,
    ClientFeedbackResponse,
    ClientRequestResponse,
    ClientResponse,
    FeatureResponse,
    IdeaImageResponse,
    IdeaLinkResponse,
    IdeaNoteResponse,
    InvoiceResponse,
    MilestoneResponse,
    PaymentResponse,
    PricingChangeLogResponse,
    ProjectDetailResponse,
    ProjectIdeaResponse,
    ProjectMetrics,
    ProjectSummaryResponse,
    SettingsResponse,
    ShareTokenCreatedResponse,
    ShareTokenSummaryResponse,
)


class SimpleTTLCache:
    """Thread-safe in-process TTL cache for low-volatility read responses (templates, settings)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._store: dict[str, tuple[float, Any]] = {}

    def get(self, key: str) -> Any:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: str, value: Any, ttl_seconds: float) -> None:
        with self._lock:
            self._store[key] = (time.monotonic() + ttl_seconds, value)

    def invalidate_prefix(self, prefix: str) -> None:
        with self._lock:
            for key in [k for k in self._store if k.startswith(prefix)]:
                self._store.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


api_cache = SimpleTTLCache()


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def get_or_create_settings(db: Session) -> tuple[DeveloperSettings, bool]:
    row = db.query(DeveloperSettings).first()
    if row is not None:
        return row, False
    row = DeveloperSettings()
    db.add(row)
    db.flush()
    return row, True


def ensure_default_categories_and_settings(db: Session) -> DeveloperSettings:
    existing_slugs = {row.slug for row in db.query(FeatureCategory).all()}
    defaults = [
        ("basic", "Basic Features", 1),
        ("additional", "Additional Features", 2),
        ("client_requested", "Client Requested", 3),
        ("custom", "Custom Features", 4),
    ]
    created = False
    for slug, name, sort_order in defaults:
        if slug not in existing_slugs:
            db.add(FeatureCategory(slug=slug, name=name, sort_order=sort_order))
            created = True

    dev_settings = db.query(DeveloperSettings).first()
    if dev_settings is None:
        dev_settings = DeveloperSettings()
        db.add(dev_settings)
        created = True

    if created:
        db.flush()
    return dev_settings


def get_category_by_slug(db: Session, slug: Optional[str]) -> Optional[FeatureCategory]:
    ensure_default_categories_and_settings(db)
    target = slug or "basic"
    cat = db.query(FeatureCategory).filter(FeatureCategory.slug == target).first()
    if cat is None:
        cat = db.query(FeatureCategory).filter(FeatureCategory.slug == "custom").first()
    return cat


def log_activity(
    db: Session,
    *,
    project_id: Optional[int],
    event_type: str,
    title: str,
    description: Optional[str] = None,
    actor: str = "Developer",
    entity_type: Optional[str] = None,
    entity_id: Optional[int] = None,
) -> ActivityLog:
    entry = ActivityLog(
        project_id=project_id,
        event_type=event_type,
        title=title,
        description=description,
        actor=actor,
        entity_type=entity_type,
        entity_id=entity_id,
        created_at=utcnow_naive(),
    )
    db.add(entry)
    return entry


def effective_payment_status(payment: Payment, today: Optional[date] = None) -> str:
    if payment.status == "cancelled":
        return "cancelled"
    due = Decimal(str(payment.amount_due or 0))
    paid = Decimal(str(payment.amount_paid or 0))
    if paid >= due and due > 0:
        return "paid"
    ref_today = today or date.today()
    if payment.due_date and payment.due_date < ref_today and paid < due:
        return "overdue"
    if paid > 0:
        return "partial"
    return "pending"


def compute_project_metrics(db: Session, project: Project) -> ProjectMetrics:
    features = db.query(ProjectFeature).filter(ProjectFeature.project_id == project.id).all()
    active_features = [f for f in features if f.status not in ("requested", "rejected")]
    features_completed = sum(1 for f in active_features if f.status == "completed")
    features_in_progress = sum(1 for f in active_features if f.status in ("in_progress", "under_review"))
    features_pending = sum(1 for f in active_features if f.status == "not_started")
    features_total = len(active_features)

    pending_requests_count = (
        db.query(ClientRequest)
        .filter(ClientRequest.project_id == project.id, ClientRequest.status == "requested")
        .count()
    )

    tasks = db.query(Task).filter(Task.project_id == project.id).all()
    tasks_total = len(tasks)
    tasks_completed = sum(1 for t in tasks if t.status == TaskStatus.DONE.value)

    if features_total > 0:
        progress_percent = round((features_completed / features_total) * 100)
    elif tasks_total > 0:
        progress_percent = round((tasks_completed / tasks_total) * 100)
    else:
        progress_percent = 0

    payments = db.query(Payment).filter(Payment.project_id == project.id).all()
    today = date.today()
    amount_received = Decimal("0")
    pending_amount = Decimal("0")
    overdue_amount = Decimal("0")

    for p in payments:
        status_val = effective_payment_status(p, today=today)
        if status_val == "cancelled":
            continue
        due = Decimal(str(p.amount_due or 0))
        paid = Decimal(str(p.amount_paid or 0))
        amount_received += paid
        remaining = max(Decimal("0"), due - paid)
        if status_val == "overdue":
            overdue_amount += remaining
        elif status_val in ("pending", "partial"):
            pending_amount += remaining

    total_budget = Decimal(str(project.total_budget or 0))
    features_budget_total = sum(
        (Decimal(str(f.price or 0)) for f in active_features),
        Decimal("0"),
    )
    remaining_budget = max(Decimal("0"), total_budget - amount_received)

    return ProjectMetrics(
        progress_percent=progress_percent,
        features_total=features_total,
        features_completed=features_completed,
        features_in_progress=features_in_progress,
        features_pending=features_pending,
        pending_requests_count=pending_requests_count,
        tasks_total=tasks_total,
        tasks_completed=tasks_completed,
        total_budget=float(total_budget),
        features_budget_total=float(features_budget_total),
        amount_received=float(amount_received),
        pending_amount=float(pending_amount),
        overdue_amount=float(overdue_amount),
        remaining_budget=float(remaining_budget),
    )


def sync_project_budget_from_features(
    db: Session,
    project: Project,
    reason: str = "Synced project budget with active features",
) -> tuple[Decimal, Decimal]:
    active_features = (
        db.query(ProjectFeature)
        .filter(
            ProjectFeature.project_id == project.id,
            ProjectFeature.status.notin_(["requested", "rejected"]),
        )
        .all()
    )
    default_sum = Decimal("0.00")
    features_sum = Decimal("0.00")
    for feat in active_features:
        qty = int(feat.quantity or 1)
        price_val = Decimal(str(feat.price or 0)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        def_unit = (
            Decimal(str(feat.default_price))
            if feat.default_price is not None and Decimal(str(feat.default_price)) > 0
            else (price_val / qty if qty > 0 else price_val)
        )
        default_sum += (def_unit * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        features_sum += price_val

    other_charges = Decimal(str(project.other_charges or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    discount_amount = Decimal(str(project.discount_amount or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    old_total = Decimal(str(project.total_budget or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    new_total = max(
        Decimal("0.00"),
        (features_sum + other_charges - discount_amount).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ),
    )

    project.default_budget = default_sum
    project.negotiated_budget = features_sum
    project.total_budget = new_total

    if new_total != old_total:
        log_pricing_change(
            db,
            project_id=project.id,
            change_type="budget_recalculated",
            field_name="total_budget",
            old_value=f"{float(old_total):.2f}",
            new_value=f"{float(new_total):.2f}",
            reason=reason,
        )
    return old_total, new_total


def is_token_active(token: ProjectShareToken, now: Optional[datetime] = None) -> bool:
    if token.revoked_at is not None:
        return False
    ref_now = now or utcnow_naive()
    if token.expires_at is not None and token.expires_at <= ref_now:
        return False
    return True


def log_pricing_change(
    db: Session,
    *,
    project_id: int,
    feature_id: Optional[int] = None,
    change_type: str = "feature_price",
    field_name: str,
    old_value: Optional[object] = None,
    new_value: Optional[object] = None,
    reason: Optional[str] = None,
    actor: str = "Developer",
) -> PricingChangeLog:
    row = PricingChangeLog(
        project_id=project_id,
        feature_id=feature_id,
        change_type=change_type,
        field_name=field_name,
        old_value=str(old_value) if old_value is not None else None,
        new_value=str(new_value) if new_value is not None else None,
        reason=reason,
        actor=actor,
        created_at=utcnow_naive(),
    )
    db.add(row)
    return row


def serialize_feature(feature: ProjectFeature) -> FeatureResponse:
    default_price = float(
        feature.default_price if feature.default_price is not None else (feature.price or 0)
    )
    custom_price = float(feature.custom_price) if feature.custom_price is not None else None
    return FeatureResponse(
        id=feature.id,
        project_id=feature.project_id,
        project_name=feature.project.name if feature.project else None,
        category_id=feature.category_id,
        category_slug=feature.category.slug if feature.category else None,
        category_name=feature.category.name if feature.category else None,
        group_name=feature.group_name,
        title=feature.title,
        description=feature.description,
        status=feature.status,
        priority=feature.priority,
        default_price=default_price,
        custom_price=custom_price,
        quantity=int(feature.quantity or 1),
        estimated_days=float(feature.estimated_days) if feature.estimated_days is not None else None,
        price=float(feature.price or 0),
        is_required=bool(feature.is_required),
        is_custom=bool(feature.is_custom),
        is_client_requested=bool(feature.is_client_requested),
        assignee_name=feature.assignee_name,
        target_date=feature.target_date,
        completed_at=feature.completed_at,
        created_at=feature.created_at,
        updated_at=feature.updated_at,
    )


def serialize_milestone(m: Milestone) -> MilestoneResponse:
    return MilestoneResponse(
        id=m.id,
        project_id=m.project_id,
        title=m.title,
        phase_name=m.phase_name,
        description=m.description,
        amount=float(m.amount or 0),
        percentage=float(m.percentage) if m.percentage is not None else None,
        progress_percent=m.progress_percent,
        start_date=m.start_date,
        due_date=m.due_date,
        status=m.status,
        sort_order=m.sort_order,
        created_at=m.created_at,
        updated_at=m.updated_at,
    )


def serialize_payment(p: Payment) -> PaymentResponse:
    computed_status = effective_payment_status(p)
    return PaymentResponse(
        id=p.id,
        project_id=p.project_id,
        project_name=p.project.name if p.project else None,
        milestone_id=p.milestone_id,
        title=p.title,
        payment_kind=p.payment_kind,
        amount_due=float(p.amount_due or 0),
        amount_paid=float(p.amount_paid or 0),
        due_date=p.due_date,
        paid_at=p.paid_at,
        method=p.method,
        provider=p.provider,
        transaction_ref=p.transaction_ref,
        provider_order_id=p.provider_order_id,
        provider_payment_id=p.provider_payment_id,
        provider_signature_verified=bool(p.provider_signature_verified),
        status=computed_status,
        notes=p.notes,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


def serialize_invoice(inv: Invoice) -> InvoiceResponse:
    return InvoiceResponse(
        id=inv.id,
        project_id=inv.project_id,
        project_name=inv.project.name if inv.project else None,
        client_name=inv.project.client.name if inv.project and inv.project.client else None,
        payment_id=inv.payment_id,
        invoice_number=inv.invoice_number,
        amount=float(inv.amount or 0),
        currency=inv.currency,
        status=inv.status,
        issued_at=inv.issued_at,
        due_date=inv.due_date,
        paid_at=inv.paid_at,
        line_items=list(inv.line_items or []),
        notes=inv.notes,
        created_at=inv.created_at,
    )


def serialize_client_request(req: ClientRequest) -> ClientRequestResponse:
    return ClientRequestResponse(
        id=req.id,
        project_id=req.project_id,
        title=req.title,
        description=req.description,
        priority=req.priority,
        estimated_cost=float(req.estimated_cost) if req.estimated_cost is not None else None,
        suggested_deadline=req.suggested_deadline,
        status=req.status,
        converted_feature_id=req.converted_feature_id,
        developer_notes=req.developer_notes,
        created_at=req.created_at,
        updated_at=req.updated_at,
    )


def serialize_share_token(tok: ProjectShareToken) -> ShareTokenSummaryResponse:
    return ShareTokenSummaryResponse(
        id=tok.id,
        project_id=tok.project_id,
        token_prefix=tok.token_prefix,
        label=tok.label,
        expires_at=tok.expires_at,
        revoked_at=tok.revoked_at,
        last_accessed_at=tok.last_accessed_at,
        created_at=tok.created_at,
        is_active=is_token_active(tok),
    )


def serialize_activity(log: ActivityLog) -> ActivityLogResponse:
    return ActivityLogResponse(
        id=log.id,
        project_id=log.project_id,
        project_name=log.project.name if log.project else None,
        event_type=log.event_type,
        title=log.title,
        description=log.description,
        actor=log.actor,
        entity_type=log.entity_type,
        entity_id=log.entity_id,
        created_at=log.created_at,
    )


def build_project_summaries_batch(
    db: Session,
    projects: list[Project],
) -> tuple[list[ProjectSummaryResponse], int]:
    """Build ProjectSummaryResponse items in O(1) SQL round trips regardless of project count.

    Returns (summaries, global_active_share_links_count).
    """
    if not projects:
        return [], 0

    project_ids = [p.id for p in projects]

    # Single query: aggregate features, tasks, and pending client requests per project
    feat_agg = (
        db.query(
            ProjectFeature.project_id.label("pid"),
            func.sum(
                case((ProjectFeature.status.notin_(["requested", "rejected"]), 1), else_=0)
            ).label("feat_total"),
            func.sum(
                case((ProjectFeature.status == "completed", 1), else_=0)
            ).label("feat_completed"),
        )
        .filter(ProjectFeature.project_id.in_(project_ids))
        .group_by(ProjectFeature.project_id)
        .subquery()
    )
    task_agg = (
        db.query(
            Task.project_id.label("pid"),
            func.count(Task.id).label("task_total"),
            func.sum(
                case((Task.status == TaskStatus.DONE.value, 1), else_=0)
            ).label("task_completed"),
        )
        .filter(Task.project_id.in_(project_ids))
        .group_by(Task.project_id)
        .subquery()
    )
    req_agg = (
        db.query(
            ClientRequest.project_id.label("pid"),
            func.count(ClientRequest.id).label("req_pending"),
        )
        .filter(
            ClientRequest.project_id.in_(project_ids),
            ClientRequest.status == "requested",
        )
        .group_by(ClientRequest.project_id)
        .subquery()
    )

    agg_rows = (
        db.query(
            Project.id,
            feat_agg.c.feat_total,
            feat_agg.c.feat_completed,
            task_agg.c.task_total,
            task_agg.c.task_completed,
            req_agg.c.req_pending,
        )
        .outerjoin(feat_agg, feat_agg.c.pid == Project.id)
        .outerjoin(task_agg, task_agg.c.pid == Project.id)
        .outerjoin(req_agg, req_agg.c.pid == Project.id)
        .filter(Project.id.in_(project_ids))
        .all()
    )
    counts_by_pid = {
        row[0]: (
            int(row[1] or 0),
            int(row[2] or 0),
            int(row[3] or 0),
            int(row[4] or 0),
            int(row[5] or 0),
        )
        for row in agg_rows
    }

    # Single query: payment sums per project (evaluated against effective_payment_status)
    today = date.today()
    pay_rows = (
        db.query(
            Payment.project_id,
            Payment.status,
            Payment.amount_due,
            Payment.amount_paid,
            Payment.due_date,
        )
        .filter(Payment.project_id.in_(project_ids))
        .all()
    )
    pay_by_pid: dict[int, list[Decimal]] = {
        pid: [Decimal("0"), Decimal("0"), Decimal("0")] for pid in project_ids
    }
    for pid, p_status, amount_due, amount_paid, due_date in pay_rows:
        if p_status == "cancelled":
            continue
        due = Decimal(str(amount_due or 0))
        paid = Decimal(str(amount_paid or 0))
        if paid >= due and due > 0:
            eff = "paid"
        elif due_date and due_date < today and paid < due:
            eff = "overdue"
        elif paid > 0:
            eff = "partial"
        else:
            eff = "pending"
        bucket = pay_by_pid[pid]
        bucket[0] += paid
        remaining = max(Decimal("0"), due - paid)
        if eff == "overdue":
            bucket[2] += remaining
        elif eff in ("pending", "partial"):
            bucket[1] += remaining

    # Single query: non-revoked share tokens ordered newest first
    now = utcnow_naive()
    token_rows = (
        db.query(
            ProjectShareToken.project_id,
            ProjectShareToken.token_prefix,
            ProjectShareToken.expires_at,
        )
        .filter(
            ProjectShareToken.project_id.in_(project_ids),
            ProjectShareToken.revoked_at.is_(None),
        )
        .order_by(desc(ProjectShareToken.created_at))
        .all()
    )
    active_prefix_by_pid: dict[int, str] = {}
    active_links_count = 0
    for pid, prefix, expires_at in token_rows:
        if expires_at is not None and expires_at <= now:
            continue
        active_links_count += 1
        if pid not in active_prefix_by_pid:
            active_prefix_by_pid[pid] = prefix

    summaries: list[ProjectSummaryResponse] = []
    for project in projects:
        ft, fc, tt, tc, rp = counts_by_pid.get(project.id, (0, 0, 0, 0, 0))
        if ft > 0:
            progress_percent = round((fc / ft) * 100)
        elif tt > 0:
            progress_percent = round((tc / tt) * 100)
        else:
            progress_percent = 0
        recv, pend, ovd = pay_by_pid[project.id]
        summaries.append(
            ProjectSummaryResponse(
                id=project.id,
                name=project.name,
                category=project.category,
                description=project.description,
                status=project.status,
                currency=project.currency,
                payment_type=project.payment_type,
                template_id=project.template_id,
                pricing_mode=project.pricing_mode or "standard",
                default_budget=float(
                    project.default_budget
                    if project.default_budget is not None
                    else (project.total_budget or 0)
                ),
                negotiated_budget=float(
                    project.negotiated_budget
                    if project.negotiated_budget is not None
                    else (project.total_budget or 0)
                ),
                discount_amount=float(project.discount_amount or 0),
                other_charges=float(project.other_charges or 0),
                client_agreed_budget=(
                    float(project.client_agreed_budget)
                    if project.client_agreed_budget is not None
                    else None
                ),
                total_budget=float(project.total_budget or 0),
                start_date=project.start_date,
                expected_delivery_date=project.expected_delivery_date,
                client_id=project.client_id,
                client_name=project.client.name if project.client else "Client",
                client_company=project.client.company if project.client else None,
                tech_stack=dict(project.tech_stack or {}),
                progress_percent=progress_percent,
                features_total=ft,
                features_completed=fc,
                tasks_total=tt,
                tasks_completed=tc,
                amount_received=float(recv),
                pending_amount=float(pend),
                overdue_amount=float(ovd),
                pending_requests_count=rp,
                active_share_token_prefix=active_prefix_by_pid.get(project.id),
                archived_at=project.archived_at,
                created_at=project.created_at,
                updated_at=project.updated_at,
            )
        )
    return summaries, active_links_count


def serialize_project_summary(db: Session, project: Project) -> ProjectSummaryResponse:
    items, _ = build_project_summaries_batch(db, [project])
    return items[0]


def serialize_project_idea(
    db: Session, project_id: int, project: Optional[Project] = None
) -> ProjectIdeaResponse:
    proj = project or db.query(Project).filter(Project.id == project_id).first()
    idea = db.query(ProjectIdea).filter(ProjectIdea.project_id == project_id).first()
    notes = (
        db.query(ProjectIdeaNote)
        .filter(ProjectIdeaNote.project_id == project_id)
        .order_by(ProjectIdeaNote.created_at, ProjectIdeaNote.id)
        .all()
    )
    links = (
        db.query(ProjectIdeaLink)
        .filter(ProjectIdeaLink.project_id == project_id)
        .order_by(ProjectIdeaLink.created_at, ProjectIdeaLink.id)
        .all()
    )
    images = (
        db.query(ProjectIdeaImage)
        .filter(ProjectIdeaImage.project_id == project_id)
        .order_by(ProjectIdeaImage.sort_order, ProjectIdeaImage.id)
        .all()
    )
    return ProjectIdeaResponse(
        project_id=project_id,
        template_id=proj.template_id if proj else None,
        category=proj.category if proj else None,
        overall_idea=idea.overall_idea if idea else "",
        updated_by=idea.updated_by if idea else "Client",
        updated_at=idea.updated_at if idea else None,
        notes=[IdeaNoteResponse.model_validate(n) for n in notes],
        links=[IdeaLinkResponse.model_validate(l) for l in links],
        images=[IdeaImageResponse.model_validate(img) for img in images],
    )


def serialize_project_detail(
    db: Session,
    project: Project,
    newly_generated_token: Optional[ShareTokenCreatedResponse] = None,
) -> ProjectDetailResponse:
    features = (
        db.query(ProjectFeature)
        .options(joinedload(ProjectFeature.category), joinedload(ProjectFeature.project))
        .filter(ProjectFeature.project_id == project.id)
        .order_by(ProjectFeature.id)
        .all()
    )
    milestones = (
        db.query(Milestone)
        .filter(Milestone.project_id == project.id)
        .order_by(Milestone.sort_order, Milestone.id)
        .all()
    )
    payments = (
        db.query(Payment)
        .options(joinedload(Payment.project))
        .filter(Payment.project_id == project.id)
        .order_by(Payment.id)
        .all()
    )
    invoices = (
        db.query(Invoice)
        .options(joinedload(Invoice.project).joinedload(Project.client))
        .filter(Invoice.project_id == project.id)
        .order_by(desc(Invoice.issued_at))
        .all()
    )
    requests = (
        db.query(ClientRequest)
        .filter(ClientRequest.project_id == project.id)
        .order_by(desc(ClientRequest.created_at))
        .all()
    )
    feedback_items = (
        db.query(ClientFeedback)
        .filter(ClientFeedback.project_id == project.id)
        .order_by(desc(ClientFeedback.created_at))
        .all()
    )
    share_links = (
        db.query(ProjectShareToken)
        .filter(ProjectShareToken.project_id == project.id)
        .order_by(desc(ProjectShareToken.created_at))
        .all()
    )
    activities = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.project))
        .filter(ActivityLog.project_id == project.id)
        .order_by(desc(ActivityLog.created_at), desc(ActivityLog.id))
        .limit(50)
        .all()
    )
    pricing_logs = (
        db.query(PricingChangeLog)
        .filter(PricingChangeLog.project_id == project.id)
        .order_by(desc(PricingChangeLog.created_at), desc(PricingChangeLog.id))
        .limit(100)
        .all()
    )
    task_stats = (
        db.query(
            func.count(Task.id),
            func.sum(case((Task.status == TaskStatus.DONE.value, 1), else_=0)),
        )
        .filter(Task.project_id == project.id)
        .one()
    )

    # Reuse already-loaded collections to compute metrics & summary with ZERO extra queries!
    active_features = [f for f in features if f.status not in ("requested", "rejected")]
    features_completed = sum(1 for f in active_features if f.status == "completed")
    features_in_progress = sum(
        1 for f in active_features if f.status in ("in_progress", "under_review")
    )
    features_pending = sum(1 for f in active_features if f.status == "not_started")
    features_total = len(active_features)
    pending_requests_count = sum(1 for r in requests if r.status == "requested")
    tasks_total = int(task_stats[0] or 0)
    tasks_completed = int(task_stats[1] or 0)

    if features_total > 0:
        progress_percent = round((features_completed / features_total) * 100)
    elif tasks_total > 0:
        progress_percent = round((tasks_completed / tasks_total) * 100)
    else:
        progress_percent = 0

    today = date.today()
    amount_received = Decimal("0")
    pending_amount = Decimal("0")
    overdue_amount = Decimal("0")
    for p in payments:
        status_val = effective_payment_status(p, today=today)
        if status_val == "cancelled":
            continue
        due = Decimal(str(p.amount_due or 0))
        paid = Decimal(str(p.amount_paid or 0))
        amount_received += paid
        remaining = max(Decimal("0"), due - paid)
        if status_val == "overdue":
            overdue_amount += remaining
        elif status_val in ("pending", "partial"):
            pending_amount += remaining

    total_budget = Decimal(str(project.total_budget or 0))
    features_budget_total = sum(
        (Decimal(str(f.price or 0)) for f in active_features),
        Decimal("0"),
    )
    metrics = ProjectMetrics(
        progress_percent=progress_percent,
        features_total=features_total,
        features_completed=features_completed,
        features_in_progress=features_in_progress,
        features_pending=features_pending,
        pending_requests_count=pending_requests_count,
        tasks_total=tasks_total,
        tasks_completed=tasks_completed,
        total_budget=float(total_budget),
        features_budget_total=float(features_budget_total),
        amount_received=float(amount_received),
        pending_amount=float(pending_amount),
        overdue_amount=float(overdue_amount),
        remaining_budget=float(max(Decimal("0"), total_budget - amount_received)),
    )

    active_token = next((t for t in share_links if is_token_active(t)), None)
    summary = ProjectSummaryResponse(
        id=project.id,
        name=project.name,
        category=project.category,
        description=project.description,
        status=project.status,
        currency=project.currency,
        payment_type=project.payment_type,
        template_id=project.template_id,
        pricing_mode=project.pricing_mode or "standard",
        default_budget=float(
            project.default_budget
            if project.default_budget is not None
            else (project.total_budget or 0)
        ),
        negotiated_budget=float(
            project.negotiated_budget
            if project.negotiated_budget is not None
            else (project.total_budget or 0)
        ),
        discount_amount=float(project.discount_amount or 0),
        other_charges=float(project.other_charges or 0),
        client_agreed_budget=(
            float(project.client_agreed_budget)
            if project.client_agreed_budget is not None
            else None
        ),
        total_budget=float(total_budget),
        start_date=project.start_date,
        expected_delivery_date=project.expected_delivery_date,
        client_id=project.client_id,
        client_name=project.client.name if project.client else "Client",
        client_company=project.client.company if project.client else None,
        tech_stack=dict(project.tech_stack or {}),
        progress_percent=progress_percent,
        features_total=features_total,
        features_completed=features_completed,
        tasks_total=tasks_total,
        tasks_completed=tasks_completed,
        amount_received=float(amount_received),
        pending_amount=float(pending_amount),
        overdue_amount=float(overdue_amount),
        pending_requests_count=pending_requests_count,
        active_share_token_prefix=active_token.token_prefix if active_token else None,
        archived_at=project.archived_at,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )

    return ProjectDetailResponse(
        project=summary,
        client=ClientResponse.model_validate(project.client),
        metrics=metrics,
        allow_client_requests=bool(project.allow_client_requests),
        allow_client_task_visibility=bool(project.allow_client_task_visibility),
        enable_payment_tracking=bool(project.enable_payment_tracking),
        enable_progress_sharing=bool(project.enable_progress_sharing),
        include_itemized_in_client_view=bool(project.include_itemized_in_client_view),
        features=[serialize_feature(f) for f in features],
        milestones=[serialize_milestone(m) for m in milestones],
        payments=[serialize_payment(p) for p in payments],
        invoices=[serialize_invoice(inv) for inv in invoices],
        client_requests=[serialize_client_request(r) for r in requests],
        feedback_items=[ClientFeedbackResponse.model_validate(fb) for fb in feedback_items],
        share_links=[serialize_share_token(t) for t in share_links],
        activity_logs=[serialize_activity(a) for a in activities],
        pricing_history=[PricingChangeLogResponse.model_validate(p) for p in pricing_logs],
        client_idea=serialize_project_idea(db, project.id, project=project),
        newly_generated_token=newly_generated_token,
    )


def create_project_share_token(
    db: Session,
    project: Project,
    label: str = "Primary Client Link",
    expires_in_days: Optional[int] = 30,
) -> ShareTokenCreatedResponse:
    from datetime import timedelta

    raw_token, token_hash, prefix = generate_share_token()
    expires_at = utcnow_naive() + timedelta(days=expires_in_days) if expires_in_days else None
    record = ProjectShareToken(
        project_id=project.id,
        token_hash=token_hash,
        token_prefix=prefix,
        label=label,
        expires_at=expires_at,
    )
    db.add(record)
    db.flush()
    log_activity(
        db,
        project_id=project.id,
        event_type="share_link",
        title=f"Generated client workspace link ({prefix})",
        description=f"Label: {label}",
        entity_type="project_share_token",
        entity_id=record.id,
    )
    return ShareTokenCreatedResponse(
        id=record.id,
        project_id=record.project_id,
        token_prefix=record.token_prefix,
        label=record.label,
        expires_at=record.expires_at,
        revoked_at=record.revoked_at,
        last_accessed_at=record.last_accessed_at,
        created_at=record.created_at,
        is_active=True,
        raw_token=raw_token,
        share_path=f"/client/project/{raw_token}",
    )


def resolve_valid_share_token(db: Session, raw_token: str) -> ProjectShareToken:
    token_hash = hash_share_token(raw_token.strip())
    token_row = (
        db.query(ProjectShareToken)
        .filter(ProjectShareToken.token_hash == token_hash)
        .first()
    )
    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid or unknown client workspace link.",
        )
    if token_row.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This client workspace link has been revoked.",
        )
    if token_row.expires_at is not None and token_row.expires_at <= utcnow_naive():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This client workspace link has expired.",
        )
    project = db.query(Project).filter(Project.id == token_row.project_id).first()
    if project is None or not project.enable_progress_sharing or project.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Client workspace sharing is disabled for this project.",
        )
    token_row.last_accessed_at = utcnow_naive()
    return token_row


def generate_invoice_number(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    count = db.query(Invoice).count() + 1
    candidate = f"INV-{year}-{count:04d}"
    while db.query(Invoice).filter(Invoice.invoice_number == candidate).first() is not None:
        count += 1
        candidate = f"INV-{year}-{count:04d}"
    return candidate


def serialize_settings(row: DeveloperSettings) -> SettingsResponse:
    return SettingsResponse(
        id=row.id,
        developer_name=row.developer_name,
        developer_role=row.developer_role,
        studio_name=row.studio_name,
        default_currency=row.default_currency,
        upi_id=row.upi_id,
        razorpay_mode=row.razorpay_mode,
        razorpay_key_id=row.razorpay_key_id,
        default_token_expiry_days=row.default_token_expiry_days,
        include_itemized_default=bool(row.include_itemized_default),
        allow_client_requests_default=bool(row.allow_client_requests_default),
        razorpay_configured_on_server=bool(settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET),
    )


def get_project_or_404(db: Session, project_id: int) -> Project:
    project = db.query(Project).filter(Project.id == project_id).first()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project

