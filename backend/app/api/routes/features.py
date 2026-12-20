from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.client_portal import ClientRequest
from app.models.feature import FeatureCategory, ProjectFeature
from app.schemas.buildflow import (
    ApproveClientRequestPayload,
    ClientRequestResponse,
    FeatureBatchCreate,
    FeatureCategoryResponse,
    FeatureCreate,
    FeatureResponse,
    FeatureUpdate,
    RejectClientRequestPayload,
)
from app.services.buildflow import (
    ensure_default_categories_and_settings,
    get_category_by_slug,
    get_project_or_404,
    log_activity,
    log_pricing_change,
    serialize_client_request,
    serialize_feature,
    utcnow_naive,
)

router = APIRouter()


@router.get("/feature-categories", response_model=list[FeatureCategoryResponse])
def list_feature_categories(db: Session = Depends(get_db)):
    ensure_default_categories_and_settings(db)
    db.commit()
    cats = db.query(FeatureCategory).order_by(FeatureCategory.sort_order).all()
    return [FeatureCategoryResponse.model_validate(c) for c in cats]


@router.get("/features", response_model=list[FeatureResponse])
def list_features(
    project_id: Optional[int] = Query(None),
    category: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    limit: Optional[int] = Query(None, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(ProjectFeature).options(
        joinedload(ProjectFeature.project),
        joinedload(ProjectFeature.category),
    )
    if project_id is not None:
        query = query.filter(ProjectFeature.project_id == project_id)
    if category and category != "all":
        query = query.join(FeatureCategory).filter(FeatureCategory.slug == category)
    if status_filter and status_filter != "all":
        query = query.filter(ProjectFeature.status == status_filter)
    if search and search.strip():
        query = query.filter(ProjectFeature.title.ilike(f"%{search.strip()}%"))

    ordered = query.order_by(ProjectFeature.id)
    if offset:
        ordered = ordered.offset(offset)
    if limit is not None:
        ordered = ordered.limit(limit)
    rows = ordered.all()
    return [serialize_feature(f) for f in rows]


@router.post(
    "/projects/{project_id}/features",
    response_model=FeatureResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_feature(project_id: int, payload: FeatureCreate, db: Session = Depends(get_db)):
    project = get_project_or_404(db, project_id)
    cat = get_category_by_slug(db, payload.category_slug)
    qty = int(payload.quantity or 1)
    def_price = (
        Decimal(str(payload.default_price))
        if payload.default_price is not None
        else Decimal(str(payload.price))
    )
    cust_price = Decimal(str(payload.custom_price)) if payload.custom_price is not None else None
    unit_price = cust_price if cust_price is not None else def_price
    final_price = unit_price * qty

    feature = ProjectFeature(
        project_id=project.id,
        category_id=cat.id if cat else None,
        group_name=payload.group_name,
        title=payload.title.strip(),
        description=payload.description,
        status=payload.status,
        priority=payload.priority,
        default_price=def_price,
        custom_price=cust_price,
        quantity=qty,
        estimated_days=payload.estimated_days,
        price=final_price,
        is_required=payload.is_required,
        is_custom=payload.is_custom,
        assignee_name=payload.assignee_name,
        target_date=payload.target_date,
        completed_at=utcnow_naive() if payload.status == "completed" else None,
    )
    db.add(feature)
    db.flush()
    log_pricing_change(
        db,
        project_id=project.id,
        feature_id=feature.id,
        change_type="feature_added",
        field_name="price",
        old_value="0.00",
        new_value=f"{float(final_price):.2f}",
        reason=f"Added feature: {feature.title}",
    )
    log_activity(
        db,
        project_id=project.id,
        event_type="feature",
        title=f"Feature added: {feature.title}",
        description=f"Category: {cat.name if cat else 'Custom'} · Price: {project.currency} {float(feature.price):,.0f}",
        entity_type="project_feature",
        entity_id=feature.id,
    )
    db.commit()
    db.refresh(feature)
    return serialize_feature(feature)


@router.post(
    "/projects/{project_id}/features/batch",
    response_model=list[FeatureResponse],
    status_code=status.HTTP_201_CREATED,
)
def create_features_batch(
    project_id: int, payload: FeatureBatchCreate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    created: list[ProjectFeature] = []
    added_default_total = Decimal("0")
    added_final_total = Decimal("0")

    for item in payload.features:
        cat = get_category_by_slug(db, item.category_slug)
        qty = int(item.quantity or 1)
        def_price = (
            Decimal(str(item.default_price))
            if item.default_price is not None
            else Decimal(str(item.price))
        )
        cust_price = Decimal(str(item.custom_price)) if item.custom_price is not None else None
        unit_price = cust_price if cust_price is not None else def_price
        final_price = unit_price * qty

        feature = ProjectFeature(
            project_id=project.id,
            category_id=cat.id if cat else None,
            group_name=item.group_name,
            title=item.title.strip(),
            description=item.description,
            status=item.status,
            priority=item.priority,
            default_price=def_price,
            custom_price=cust_price,
            quantity=qty,
            estimated_days=item.estimated_days,
            price=final_price,
            is_required=item.is_required,
            is_custom=item.is_custom,
            assignee_name=item.assignee_name,
            target_date=item.target_date,
            completed_at=utcnow_naive() if item.status == "completed" else None,
        )
        db.add(feature)
        db.flush()
        created.append(feature)
        added_default_total += def_price * qty
        added_final_total += final_price

        log_pricing_change(
            db,
            project_id=project.id,
            feature_id=feature.id,
            change_type="feature_added",
            field_name="price",
            old_value="0.00",
            new_value=f"{float(final_price):.2f}",
            reason=f"Added from template checklist: {feature.title}",
        )

    if payload.add_to_project_budget and (added_final_total != 0 or added_default_total != 0):
        old_total = Decimal(str(project.total_budget or 0))
        project.default_budget = Decimal(str(project.default_budget or 0)) + added_default_total
        project.negotiated_budget = Decimal(str(project.negotiated_budget or 0)) + added_final_total
        project.total_budget = old_total + added_final_total
        if added_final_total != 0:
            log_pricing_change(
                db,
                project_id=project.id,
                feature_id=None,
                change_type="budget_updated",
                field_name="total_budget",
                old_value=f"{float(old_total):.2f}",
                new_value=f"{float(project.total_budget):.2f}",
                reason=f"Added {len(created)} features from template checklist",
            )

    log_activity(
        db,
        project_id=project.id,
        event_type="feature",
        title=f"Added {len(created)} feature{'s' if len(created) != 1 else ''} from checklist",
        description=f"Total added value: {project.currency} {float(added_final_total):,.0f}",
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    for f in created:
        db.refresh(f)
    return [serialize_feature(f) for f in created]


@router.patch("/features/{feature_id}", response_model=FeatureResponse)
def update_feature(feature_id: int, payload: FeatureUpdate, db: Session = Depends(get_db)):
    feature = db.query(ProjectFeature).filter(ProjectFeature.id == feature_id).first()
    if feature is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feature not found")

    data = payload.model_dump(exclude_unset=True)
    reason = data.pop("reason", None)
    old_price = Decimal(str(feature.price or 0))
    old_custom = feature.custom_price

    if "category_slug" in data:
        slug = data.pop("category_slug")
        cat = get_category_by_slug(db, slug)
        feature.category_id = cat.id if cat else None

    for field, val in data.items():
        setattr(feature, field, val)

    # Recompute final price only when pricing fields were explicitly edited (never on status completion!)
    if any(k in data for k in ("custom_price", "default_price", "quantity", "price")):
        qty = int(feature.quantity or 1)
        if "price" in data and "custom_price" not in data:
            unit_price = Decimal(str(data["price"]))
            feature.custom_price = unit_price
            feature.price = unit_price * qty
        else:
            unit = (
                Decimal(str(feature.custom_price))
                if feature.custom_price is not None
                else Decimal(str(feature.default_price or 0))
            )
            feature.price = unit * qty

        new_price = Decimal(str(feature.price or 0))
        if new_price != old_price or feature.custom_price != old_custom:
            log_pricing_change(
                db,
                project_id=feature.project_id,
                feature_id=feature.id,
                change_type="feature_price",
                field_name="price",
                old_value=f"{float(old_price):.2f}",
                new_value=f"{float(new_price):.2f}",
                reason=reason or f"Updated pricing for {feature.title}",
            )

    if "status" in data:
        feature.completed_at = utcnow_naive() if feature.status == "completed" else None

    log_activity(
        db,
        project_id=feature.project_id,
        event_type="feature",
        title=f"Feature {feature.status.replace('_', ' ')}: {feature.title}",
        entity_type="project_feature",
        entity_id=feature.id,
    )
    db.commit()
    db.refresh(feature)
    return serialize_feature(feature)


@router.delete("/features/{feature_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_feature(feature_id: int, db: Session = Depends(get_db)):
    feature = db.query(ProjectFeature).filter(ProjectFeature.id == feature_id).first()
    if feature is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feature not found")

    log_activity(
        db,
        project_id=feature.project_id,
        event_type="feature",
        title=f"Feature removed: {feature.title}",
        entity_type="project_feature",
        entity_id=feature.id,
    )
    db.delete(feature)
    db.commit()
    return None


@router.get("/projects/{project_id}/client-requests", response_model=list[ClientRequestResponse])
def list_client_requests(project_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    rows = (
        db.query(ClientRequest)
        .filter(ClientRequest.project_id == project_id)
        .order_by(desc(ClientRequest.created_at))
        .all()
    )
    return [serialize_client_request(r) for r in rows]


@router.post(
    "/projects/{project_id}/client-requests/{request_id}/approve",
    response_model=ClientRequestResponse,
)
def approve_client_request(
    project_id: int,
    request_id: int,
    payload: ApproveClientRequestPayload,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    req = (
        db.query(ClientRequest)
        .filter(ClientRequest.id == request_id, ClientRequest.project_id == project_id)
        .first()
    )
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client request not found")
    if req.status == "approved":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Request already approved")

    cat = get_category_by_slug(db, payload.category_slug)
    feature = ProjectFeature(
        project_id=project.id,
        category_id=cat.id if cat else None,
        group_name="Client Requested",
        title=req.title,
        description=req.description,
        status="not_started",
        priority=req.priority,
        default_price=payload.price,
        custom_price=payload.price,
        quantity=1,
        estimated_days=Decimal("1"),
        price=payload.price,
        is_client_requested=True,
        target_date=payload.target_date or req.suggested_deadline,
    )
    db.add(feature)
    db.flush()

    req.status = "approved"
    req.estimated_cost = payload.price
    req.converted_feature_id = feature.id
    req.developer_notes = payload.developer_notes

    old_total = Decimal(str(project.total_budget or 0))
    approved_price = Decimal(str(payload.price))
    project.default_budget = Decimal(str(project.default_budget or 0)) + approved_price
    project.negotiated_budget = Decimal(str(project.negotiated_budget or 0)) + approved_price
    project.total_budget = old_total + approved_price
    log_pricing_change(
        db,
        project_id=project.id,
        feature_id=feature.id,
        change_type="client_request_approved",
        field_name="total_budget",
        old_value=f"{float(old_total):.2f}",
        new_value=f"{float(project.total_budget):.2f}",
        reason=f"Approved client request: {req.title}",
    )

    log_activity(
        db,
        project_id=project.id,
        event_type="client_request",
        title=f"Approved client request: {req.title}",
        description=f"Added to project features at {project.currency} {float(payload.price):,.0f}",
        entity_type="client_request",
        entity_id=req.id,
    )
    db.commit()
    db.refresh(req)
    return serialize_client_request(req)


@router.post(
    "/projects/{project_id}/client-requests/{request_id}/reject",
    response_model=ClientRequestResponse,
)
def reject_client_request(
    project_id: int,
    request_id: int,
    payload: RejectClientRequestPayload,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    req = (
        db.query(ClientRequest)
        .filter(ClientRequest.id == request_id, ClientRequest.project_id == project_id)
        .first()
    )
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client request not found")

    req.status = "rejected"
    req.developer_notes = payload.developer_notes

    log_activity(
        db,
        project_id=project.id,
        event_type="client_request",
        title=f"Rejected client request: {req.title}",
        description=payload.developer_notes,
        entity_type="client_request",
        entity_id=req.id,
    )
    db.commit()
    db.refresh(req)
    return serialize_client_request(req)

