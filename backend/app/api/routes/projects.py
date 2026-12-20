from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.activity import ActivityLog
from app.models.client import Client
from app.models.client_portal import ClientRequest, ProjectShareToken
from app.models.feature import ProjectFeature
from app.models.milestone import Milestone
from app.models.payment import Payment
from app.models.project import Project
from app.models.task import Task, TaskStatus
from app.models.template import FeatureTemplate, PricingChangeLog
from app.schemas.buildflow import (
    ClientCreate,
    ClientResponse,
    DashboardResponse,
    MilestoneCreate,
    MilestoneResponse,
    MilestoneUpdate,
    PricingChangeLogResponse,
    ProjectCreate,
    ProjectDetailResponse,
    ProjectListResponse,
    ProjectUpdate,
)
from app.services.buildflow import (
    build_project_summaries_batch,
    create_project_share_token,
    ensure_default_categories_and_settings,
    get_category_by_slug,
    get_project_or_404,
    log_activity,
    log_pricing_change,
    serialize_activity,
    serialize_milestone,
    serialize_project_detail,
    sync_project_budget_from_features,
    utcnow_naive,
)

router = APIRouter()


@router.get("/dashboard", response_model=DashboardResponse)
def get_dashboard(db: Session = Depends(get_db)):
    projects = (
        db.query(Project)
        .options(joinedload(Project.client))
        .order_by(desc(Project.updated_at), desc(Project.id))
        .all()
    )
    all_summaries, active_tokens = build_project_summaries_batch(db, projects)
    summaries = [s for s in all_summaries if s.status != "archived"]

    total_revenue = sum(s.amount_received for s in all_summaries)
    pending_payments = sum(s.pending_amount for s in all_summaries)
    overdue_payments = sum(s.overdue_amount for s in all_summaries)
    active_projects = sum(
        1 for p in projects if p.status in ("active", "in_progress", "review")
    )
    pending_requests = sum(s.pending_requests_count for s in all_summaries)
    pending_tasks_count = (
        db.query(Task.id).filter(Task.status != TaskStatus.DONE.value).count()
    )
    recent_logs = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.project))
        .order_by(desc(ActivityLog.created_at), desc(ActivityLog.id))
        .limit(12)
        .all()
    )

    return DashboardResponse(
        total_projects=len(all_summaries),
        active_projects=active_projects,
        total_revenue=round(total_revenue, 2),
        pending_payments=round(pending_payments, 2),
        overdue_payments=round(overdue_payments, 2),
        pending_tasks_count=pending_tasks_count,
        pending_client_requests_count=pending_requests,
        active_share_links_count=active_tokens,
        projects=summaries,
        recent_activity=[serialize_activity(a) for a in recent_logs],
    )


@router.get("/clients", response_model=list[ClientResponse])
def list_clients(db: Session = Depends(get_db)):
    clients = db.query(Client).order_by(Client.name).all()
    return [ClientResponse.model_validate(c) for c in clients]


@router.post("/clients", response_model=ClientResponse, status_code=status.HTTP_201_CREATED)
def create_client(payload: ClientCreate, db: Session = Depends(get_db)):
    client = Client(**payload.model_dump())
    db.add(client)
    db.commit()
    db.refresh(client)
    return ClientResponse.model_validate(client)


@router.get("/projects", response_model=ProjectListResponse)
def list_projects(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    include_archived: bool = Query(False),
    limit: Optional[int] = Query(None, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(Project).options(joinedload(Project.client))
    if status_filter and status_filter != "all":
        query = query.filter(Project.status == status_filter)
    elif not include_archived:
        query = query.filter(Project.status != "archived")

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.join(Client).filter(
            Project.name.ilike(term) | Client.name.ilike(term) | Project.category.ilike(term)
        )

    ordered = query.order_by(desc(Project.updated_at), desc(Project.id))
    if offset:
        ordered = ordered.offset(offset)
    if limit is not None:
        total = query.count()
        ordered = ordered.limit(limit)
        projects = ordered.all()
    else:
        projects = ordered.all()
        total = len(projects) if offset == 0 else query.count()
    items, _ = build_project_summaries_batch(db, projects)
    return ProjectListResponse(items=items, total=total)


@router.post("/projects", response_model=ProjectDetailResponse, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    dev_settings = ensure_default_categories_and_settings(db)

    if payload.client_id is not None:
        client = db.query(Client).filter(Client.id == payload.client_id).first()
        if client is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found")
    else:
        if not payload.client_name or not payload.client_name.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="client_name is required when client_id is omitted.",
            )
        client = Client(
            name=payload.client_name.strip(),
            company=payload.client_company,
            email=payload.client_email,
        )
        db.add(client)
        db.flush()

    if payload.template_id is not None:
        tpl_exists = (
            db.query(FeatureTemplate.id).filter(FeatureTemplate.id == payload.template_id).first()
        )
        if tpl_exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Selected template not found."
            )

    computed_default = Decimal("0")
    computed_negotiated = Decimal("0")
    prepared_features: list[tuple] = []
    for feat_in in payload.features:
        qty = int(feat_in.quantity or 1)
        def_price = (
            Decimal(str(feat_in.default_price))
            if feat_in.default_price is not None
            else Decimal(str(feat_in.price))
        )
        cust_price = (
            Decimal(str(feat_in.custom_price)) if feat_in.custom_price is not None else None
        )
        unit_final = cust_price if (payload.pricing_mode == "negotiated" and cust_price is not None) else (cust_price if cust_price is not None else def_price)
        final_price = unit_final * qty
        computed_default += def_price * qty
        computed_negotiated += final_price
        prepared_features.append((feat_in, def_price, cust_price, qty, final_price))

    discount = Decimal(str(payload.discount_amount or 0))
    other_charges = Decimal(str(payload.other_charges or 0))
    final_calc = max(Decimal("0"), computed_negotiated + other_charges - discount)
    final_budget = (
        final_calc
        if payload.features
        else (payload.total_budget if payload.total_budget is not None else final_calc)
    )
    default_budget = (
        computed_default
        if payload.features
        else (payload.default_budget if payload.default_budget is not None else final_budget)
    )
    negotiated_budget = (
        computed_negotiated
        if payload.features
        else (payload.negotiated_budget if payload.negotiated_budget is not None else final_budget)
    )

    if payload.milestones:
        total_pct = sum((Decimal(str(m.percentage or 0)) for m in payload.milestones), Decimal("0"))
        if total_pct > 0 and abs(total_pct - Decimal("100")) > Decimal("0.05"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Milestone percentages must equal 100% (currently {float(total_pct):.2f}%).",
            )
        total_ms_amt = sum((Decimal(str(m.amount or 0)) for m in payload.milestones), Decimal("0"))
        if final_budget > 0 and abs(total_ms_amt - final_budget) > Decimal("1.00"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Milestone amounts ({float(total_ms_amt):.2f}) must equal final project budget ({float(final_budget):.2f}).",
            )

    project = Project(
        client_id=client.id,
        name=payload.name.strip(),
        category=payload.category,
        description=payload.description,
        status=payload.status,
        tech_stack=payload.tech_stack.model_dump(),
        currency=payload.currency.upper(),
        payment_type=payload.payment_type,
        template_id=payload.template_id,
        pricing_mode=payload.pricing_mode,
        default_budget=default_budget,
        negotiated_budget=negotiated_budget,
        discount_amount=discount,
        other_charges=other_charges,
        client_agreed_budget=payload.client_agreed_budget,
        total_budget=final_budget,
        start_date=payload.start_date,
        expected_delivery_date=payload.expected_delivery_date,
        allow_client_requests=payload.allow_client_requests,
        allow_client_task_visibility=payload.allow_client_task_visibility,
        enable_payment_tracking=payload.enable_payment_tracking,
        enable_progress_sharing=payload.enable_progress_sharing,
        include_itemized_in_client_view=payload.include_itemized_in_client_view,
    )
    db.add(project)
    db.flush()

    for feat_in, def_price, cust_price, qty, final_price in prepared_features:
        cat = get_category_by_slug(db, feat_in.category_slug)
        feat = ProjectFeature(
            project_id=project.id,
            category_id=cat.id if cat else None,
            group_name=feat_in.group_name,
            title=feat_in.title.strip(),
            description=feat_in.description,
            status=feat_in.status,
            priority=feat_in.priority,
            default_price=def_price,
            custom_price=cust_price,
            quantity=qty,
            estimated_days=feat_in.estimated_days,
            price=final_price,
            is_required=feat_in.is_required,
            is_custom=feat_in.is_custom,
            assignee_name=feat_in.assignee_name or dev_settings.developer_name,
            target_date=feat_in.target_date,
            completed_at=utcnow_naive() if feat_in.status == "completed" else None,
        )
        db.add(feat)
        db.flush()
        if cust_price is not None and cust_price != def_price:
            log_pricing_change(
                db,
                project_id=project.id,
                feature_id=feat.id,
                change_type="initial_negotiation",
                field_name="unit_price",
                old_value=f"{float(def_price):.2f}",
                new_value=f"{float(cust_price):.2f}",
                reason=f"Initial negotiated price for {feat.title}",
            )

    if discount > 0:
        log_pricing_change(
            db,
            project_id=project.id,
            change_type="discount",
            field_name="discount_amount",
            old_value="0.00",
            new_value=f"{float(discount):.2f}",
            reason="Initial client discount applied at project creation",
        )
    if other_charges > 0:
        log_pricing_change(
            db,
            project_id=project.id,
            change_type="other_charges",
            field_name="other_charges",
            old_value="0.00",
            new_value=f"{float(other_charges):.2f}",
            reason="Additional charges applied at project creation",
        )
    log_pricing_change(
        db,
        project_id=project.id,
        change_type="project_budget",
        field_name="total_budget",
        old_value=f"{float(default_budget):.2f}",
        new_value=f"{float(final_budget):.2f}",
        reason=f"Final budget configured ({payload.pricing_mode} mode)",
    )

    for idx, ms_in in enumerate(payload.milestones):
        ms = Milestone(
            project_id=project.id,
            title=ms_in.title.strip(),
            phase_name=ms_in.phase_name,
            description=ms_in.description,
            amount=ms_in.amount,
            percentage=ms_in.percentage,
            progress_percent=ms_in.progress_percent,
            start_date=ms_in.start_date,
            due_date=ms_in.due_date,
            status=ms_in.status,
            sort_order=ms_in.sort_order or idx + 1,
        )
        db.add(ms)
        db.flush()
        if ms_in.amount > 0 and payload.enable_payment_tracking:
            db.add(
                Payment(
                    project_id=project.id,
                    milestone_id=ms.id,
                    title=ms.title,
                    payment_kind="milestone",
                    amount_due=ms_in.amount,
                    amount_paid=Decimal("0"),
                    due_date=ms_in.due_date,
                    status="pending",
                )
            )

    log_activity(
        db,
        project_id=project.id,
        event_type="project",
        title=f"Project created: {project.name}",
        description=f"Client: {client.name} · Budget: {project.currency} {float(final_budget):,.0f}",
        entity_type="project",
        entity_id=project.id,
    )

    created_token = None
    if payload.generate_share_link and project.enable_progress_sharing:
        created_token = create_project_share_token(
            db,
            project,
            label="Primary Client Link",
            expires_in_days=dev_settings.default_token_expiry_days,
        )

    db.commit()
    db.refresh(project)
    return serialize_project_detail(db, project, newly_generated_token=created_token)


@router.get("/projects/{project_id}", response_model=ProjectDetailResponse)
def get_project_detail(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    return serialize_project_detail(db, project)


@router.get("/projects/{project_id}/pricing-history", response_model=list[PricingChangeLogResponse])
def get_project_pricing_history(project_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    logs = (
        db.query(PricingChangeLog)
        .filter(PricingChangeLog.project_id == project_id)
        .order_by(desc(PricingChangeLog.created_at), desc(PricingChangeLog.id))
        .all()
    )
    return [PricingChangeLogResponse.model_validate(row) for row in logs]


@router.patch("/projects/{project_id}", response_model=ProjectDetailResponse)
def update_project(project_id: int, payload: ProjectUpdate, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    data = payload.model_dump(exclude_unset=True)

    client_updates = {}
    for src, dest in [("client_name", "name"), ("client_company", "company"), ("client_email", "email")]:
        if src in data:
            client_updates[dest] = data.pop(src)

    if client_updates and project.client:
        for field, val in client_updates.items():
            if val is not None:
                setattr(project.client, field, val)

    if "tech_stack" in data and data["tech_stack"] is not None:
        project.tech_stack = data.pop("tech_stack")

    for field, val in data.items():
        if field == "currency" and val:
            val = val.upper()
        if field in ("total_budget", "discount_amount", "other_charges", "client_agreed_budget", "pricing_mode"):
            old_val = getattr(project, field)
            if old_val != val:
                log_pricing_change(
                    db,
                    project_id=project.id,
                    change_type="project_budget",
                    field_name=field,
                    old_value=old_val,
                    new_value=val,
                    reason="Updated from project settings",
                )
        setattr(project, field, val)

    log_activity(
        db,
        project_id=project.id,
        event_type="project",
        title=f"Project updated: {project.name}",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    db.refresh(project)
    return serialize_project_detail(db, project)


@router.post("/projects/{project_id}/recalculate-budget", response_model=ProjectDetailResponse)
def recalculate_project_budget(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    old_total, new_total = sync_project_budget_from_features(
        db, project, reason="Manual budget sync with active features"
    )
    log_activity(
        db,
        project_id=project.id,
        event_type="project",
        title=f"Budget synced: {project.name}",
        description=f"{project.currency} {float(old_total):,.0f} → {project.currency} {float(new_total):,.0f}",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    db.refresh(project)
    return serialize_project_detail(db, project)


@router.post("/projects/{project_id}/archive", response_model=ProjectDetailResponse)
def archive_project(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    project.status = "archived"
    project.archived_at = utcnow_naive()
    log_activity(
        db,
        project_id=project.id,
        event_type="project",
        title=f"Project archived: {project.name}",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    db.refresh(project)
    return serialize_project_detail(db, project)


@router.post("/projects/{project_id}/restore", response_model=ProjectDetailResponse)
def restore_project(project_id: int, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    project.status = "active"
    project.archived_at = None
    log_activity(
        db,
        project_id=project.id,
        event_type="project",
        title=f"Project restored: {project.name}",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    db.refresh(project)
    return serialize_project_detail(db, project)


@router.get("/projects/{project_id}/milestones", response_model=list[MilestoneResponse])
@router.get("/projects/{project_id}/timeline", response_model=list[MilestoneResponse])
def list_project_milestones(project_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    milestones = (
        db.query(Milestone)
        .filter(Milestone.project_id == project_id)
        .order_by(Milestone.sort_order, Milestone.id)
        .all()
    )
    return [serialize_milestone(m) for m in milestones]


@router.post(
    "/projects/{project_id}/milestones",
    response_model=MilestoneResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_project_milestone(
    project_id: int, payload: MilestoneCreate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    existing_count = db.query(Milestone).filter(Milestone.project_id == project_id).count()
    ms = Milestone(
        project_id=project_id,
        title=payload.title.strip(),
        phase_name=payload.phase_name,
        description=payload.description,
        amount=payload.amount,
        percentage=payload.percentage,
        progress_percent=100 if payload.status == "completed" else payload.progress_percent,
        start_date=payload.start_date,
        due_date=payload.due_date,
        status=payload.status,
        sort_order=payload.sort_order or existing_count + 1,
    )
    db.add(ms)
    db.flush()
    log_activity(
        db,
        project_id=project.id,
        event_type="milestone",
        title=f"Milestone added: {ms.title}",
        description=f"Status: {ms.status} · Progress: {ms.progress_percent}%",
        entity_type="milestone",
        entity_id=ms.id,
    )
    db.commit()
    db.refresh(ms)
    return serialize_milestone(ms)


@router.patch("/milestones/{milestone_id}", response_model=MilestoneResponse)
def update_milestone(
    milestone_id: int, payload: MilestoneUpdate, db: Session = Depends(get_db)
):
    ms = db.query(Milestone).filter(Milestone.id == milestone_id).first()
    if ms is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")

    data = payload.model_dump(exclude_unset=True)
    for field, val in data.items():
        setattr(ms, field, val)
    if ms.status == "completed":
        ms.progress_percent = 100

    log_activity(
        db,
        project_id=ms.project_id,
        event_type="milestone",
        title=f"Milestone updated: {ms.title}",
        description=f"Status: {ms.status} · Progress: {ms.progress_percent}%",
        entity_type="milestone",
        entity_id=ms.id,
    )
    db.commit()
    db.refresh(ms)
    return serialize_milestone(ms)


@router.delete("/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_milestone(milestone_id: int, db: Session = Depends(get_db)):
    ms = db.query(Milestone).filter(Milestone.id == milestone_id).first()
    if ms is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")
    log_activity(
        db,
        project_id=ms.project_id,
        event_type="milestone",
        title=f"Milestone removed: {ms.title}",
        entity_type="milestone",
        entity_id=ms.id,
    )
    db.delete(ms)
    db.commit()
    return None

