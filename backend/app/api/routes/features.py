from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.client_portal import ClientRequest
from app.models.feature import FeatureCategory, ProjectFeature
from app.models.project import Project
from app.schemas.buildflow import (
    ApproveClientRequestPayload,
    BatchApproveClientRequestsPayload,
    BatchApproveClientRequestsResponse,
    ClientRequestResponse,
    FeatureBatchCreate,
    FeatureBulkUpdate,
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
    old_total = Decimal(str(project.total_budget or 0))
    added_default_total = (def_price * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    added_final_total = final_price.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    project.default_budget = (
        Decimal(str(project.default_budget or 0)) + added_default_total
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    project.negotiated_budget = (
        Decimal(str(project.negotiated_budget or 0)) + added_final_total
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    project.total_budget = (old_total + added_final_total).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    log_pricing_change(
        db,
        project_id=project.id,
        feature_id=feature.id,
        change_type="feature_added",
        field_name="price",
        old_value="0.00",
        new_value=f"{float(added_final_total):.2f}",
        reason=f"Added feature: {feature.title}",
    )
    if added_final_total != 0:
        log_pricing_change(
            db,
            project_id=project.id,
            feature_id=feature.id,
            change_type="budget_updated",
            field_name="total_budget",
            old_value=f"{float(old_total):.2f}",
            new_value=f"{float(project.total_budget):.2f}",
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


@router.patch("/features/bulk", response_model=list[FeatureResponse])
def bulk_update_features(payload: FeatureBulkUpdate, db: Session = Depends(get_db)):
    if payload.status is None and payload.discount_percent is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide status or discount_percent to update features.",
        )

    unique_ids = list(dict.fromkeys(payload.feature_ids))
    features = (
        db.query(ProjectFeature)
        .filter(ProjectFeature.id.in_(unique_ids))
        .all()
    )
    if not features:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No matching features found",
        )

    by_project: dict[int, list[ProjectFeature]] = {}
    budget_deltas: dict[int, Decimal] = {}
    discount_pct = (
        Decimal(str(payload.discount_percent))
        if payload.discount_percent is not None
        else None
    )
    multiplier = (
        (Decimal("100") - discount_pct) / Decimal("100")
        if discount_pct is not None
        else None
    )

    for feature in features:
        by_project.setdefault(feature.project_id, []).append(feature)

        if payload.status is not None:
            feature.status = payload.status
            feature.completed_at = utcnow_naive() if payload.status == "completed" else None

        if discount_pct is not None and multiplier is not None:
            qty = int(feature.quantity or 1)
            old_price = Decimal(str(feature.price or 0)).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            raw_default = (
                Decimal(str(feature.default_price))
                if feature.default_price is not None and Decimal(str(feature.default_price)) > 0
                else (old_price / qty if qty > 0 else old_price)
            )
            orig_unit = raw_default.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            new_unit = (orig_unit * multiplier).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            new_price = (new_unit * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            has_discount = discount_pct > 0 and orig_unit > 0 and new_unit != orig_unit

            feature.default_price = orig_unit
            feature.custom_price = new_unit if has_discount else None
            feature.price = new_price

            budget_deltas[feature.project_id] = (
                budget_deltas.get(feature.project_id, Decimal("0.00"))
                + (new_price - old_price)
            )

    for pid, proj_features in by_project.items():
        project = db.query(Project).filter(Project.id == pid).first()
        if project is None:
            continue
        delta = budget_deltas.get(pid, Decimal("0.00"))
        if discount_pct is not None and delta != 0:
            old_total = Decimal(str(project.total_budget or 0))
            project.negotiated_budget = max(
                Decimal("0.00"),
                (Decimal(str(project.negotiated_budget or 0)) + delta).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
            )
            project.total_budget = max(
                Decimal("0.00"),
                (old_total + delta).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            )
            pct_label = (
                f"{float(discount_pct):g}% discount"
                if discount_pct > 0
                else "restored default pricing"
            )
            log_pricing_change(
                db,
                project_id=pid,
                change_type="feature_bulk_discount",
                field_name="total_budget",
                old_value=f"{float(old_total):.2f}",
                new_value=f"{float(project.total_budget):.2f}",
                reason=payload.reason
                or f"Bulk updated {len(proj_features)} features ({pct_label})",
            )

        summary_parts: list[str] = []
        if payload.status is not None:
            summary_parts.append(f"status → {payload.status.replace('_', ' ')}")
        if discount_pct is not None:
            summary_parts.append(
                f"{float(discount_pct):g}% discount"
                if discount_pct > 0
                else "default pricing restored"
            )
        log_activity(
            db,
            project_id=pid,
            event_type="feature",
            title=f"Bulk updated {len(proj_features)} feature{'s' if len(proj_features) != 1 else ''}",
            description=", ".join(summary_parts),
            entity_type="project",
            entity_id=pid,
        )

    db.commit()
    for f in features:
        db.refresh(f)
    return [serialize_feature(f) for f in features]


@router.patch("/features/{feature_id}", response_model=FeatureResponse)
def update_feature(feature_id: int, payload: FeatureUpdate, db: Session = Depends(get_db)):
    feature = db.query(ProjectFeature).filter(ProjectFeature.id == feature_id).first()
    if feature is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feature not found")

    data = payload.model_dump(exclude_unset=True)
    reason = data.pop("reason", None)
    old_qty = int(feature.quantity or 1)
    old_price = Decimal(str(feature.price or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    old_def_unit = (
        Decimal(str(feature.default_price))
        if feature.default_price is not None and Decimal(str(feature.default_price)) > 0
        else (old_price / old_qty if old_qty > 0 else old_price)
    )
    old_default_total = (old_def_unit * old_qty).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    old_custom = feature.custom_price

    if "category_slug" in data:
        slug = data.pop("category_slug")
        cat = get_category_by_slug(db, slug)
        feature.category_id = cat.id if cat else None

    for field, val in data.items():
        setattr(feature, field, val)

    # Recompute final price and sync project budget only when pricing fields were explicitly edited
    if any(k in data for k in ("custom_price", "default_price", "quantity", "price")):
        qty = int(feature.quantity or 1)
        if "price" in data and "custom_price" not in data:
            unit_price = Decimal(str(data["price"]))
            feature.custom_price = unit_price
            feature.price = (unit_price * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        else:
            unit = (
                Decimal(str(feature.custom_price))
                if feature.custom_price is not None
                else Decimal(str(feature.default_price or 0))
            )
            feature.price = (unit * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        new_price = Decimal(str(feature.price or 0)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        new_def_unit = (
            Decimal(str(feature.default_price))
            if feature.default_price is not None and Decimal(str(feature.default_price)) > 0
            else (new_price / qty if qty > 0 else new_price)
        )
        new_default_total = (new_def_unit * qty).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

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

        if feature.status not in ("requested", "rejected"):
            price_delta = new_price - old_price
            default_delta = new_default_total - old_default_total
            if price_delta != 0 or default_delta != 0:
                project = db.query(Project).filter(Project.id == feature.project_id).first()
                if project is not None:
                    old_total = Decimal(str(project.total_budget or 0))
                    project.default_budget = max(
                        Decimal("0.00"),
                        (Decimal(str(project.default_budget or 0)) + default_delta).quantize(
                            Decimal("0.01"), rounding=ROUND_HALF_UP
                        ),
                    )
                    project.negotiated_budget = max(
                        Decimal("0.00"),
                        (Decimal(str(project.negotiated_budget or 0)) + price_delta).quantize(
                            Decimal("0.01"), rounding=ROUND_HALF_UP
                        ),
                    )
                    project.total_budget = max(
                        Decimal("0.00"),
                        (old_total + price_delta).quantize(
                            Decimal("0.01"), rounding=ROUND_HALF_UP
                        ),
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

    if feature.status not in ("requested", "rejected"):
        project = db.query(Project).filter(Project.id == feature.project_id).first()
        if project is not None:
            qty = int(feature.quantity or 1)
            old_price = Decimal(str(feature.price or 0)).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            def_unit = (
                Decimal(str(feature.default_price))
                if feature.default_price is not None and Decimal(str(feature.default_price)) > 0
                else (old_price / qty if qty > 0 else old_price)
            )
            old_default_total = (def_unit * qty).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            old_total = Decimal(str(project.total_budget or 0))
            project.default_budget = max(
                Decimal("0.00"),
                (Decimal(str(project.default_budget or 0)) - old_default_total).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
            )
            project.negotiated_budget = max(
                Decimal("0.00"),
                (Decimal(str(project.negotiated_budget or 0)) - old_price).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
            )
            project.total_budget = max(
                Decimal("0.00"),
                (old_total - old_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            )
            if old_price != 0:
                log_pricing_change(
                    db,
                    project_id=project.id,
                    feature_id=None,
                    change_type="feature_removed",
                    field_name="total_budget",
                    old_value=f"{float(old_total):.2f}",
                    new_value=f"{float(project.total_budget):.2f}",
                    reason=f"Removed feature: {feature.title}",
                )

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
    "/projects/{project_id}/client-requests/approve-batch",
    response_model=BatchApproveClientRequestsResponse,
)
def approve_client_requests_batch(
    project_id: int,
    payload: BatchApproveClientRequestsPayload,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    unique_ids = list(dict.fromkeys(payload.request_ids))
    rows = (
        db.query(ClientRequest)
        .filter(
            ClientRequest.project_id == project_id,
            ClientRequest.id.in_(unique_ids),
        )
        .all()
    )
    row_by_id = {r.id: r for r in rows}
    if not row_by_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No matching client requests found",
        )

    cat = get_category_by_slug(db, payload.category_slug)
    discount_pct = Decimal(str(payload.discount_percent or 0))
    multiplier = (Decimal("100") - discount_pct) / Decimal("100")

    approved_rows: list[ClientRequest] = []
    skipped_ids: list[int] = []
    original_total = Decimal("0.00")
    final_total = Decimal("0.00")

    for req_id in unique_ids:
        req = row_by_id.get(req_id)
        if req is None or req.status == "approved":
            skipped_ids.append(req_id)
            continue

        orig_price = Decimal(str(req.estimated_cost or 0)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        final_price = (orig_price * multiplier).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        has_discount = discount_pct > 0 and orig_price > 0 and final_price != orig_price

        feature = ProjectFeature(
            project_id=project.id,
            category_id=cat.id if cat else None,
            group_name="Client Requested",
            title=req.title,
            description=req.description,
            status="not_started",
            priority=req.priority,
            default_price=orig_price,
            custom_price=final_price if has_discount else None,
            quantity=1,
            estimated_days=Decimal("1"),
            price=final_price,
            is_client_requested=True,
            target_date=req.suggested_deadline,
        )
        db.add(feature)
        db.flush()

        req.status = "approved"
        req.estimated_cost = final_price
        req.converted_feature_id = feature.id
        if payload.developer_notes:
            req.developer_notes = payload.developer_notes

        approved_rows.append(req)
        original_total += orig_price
        final_total += final_price

    if not approved_rows:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="All selected requests are already approved or missing",
        )

    old_total = Decimal(str(project.total_budget or 0))
    discount_amount = (original_total - final_total).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    project.default_budget = Decimal(str(project.default_budget or 0)) + original_total
    project.negotiated_budget = Decimal(str(project.negotiated_budget or 0)) + final_total
    project.total_budget = old_total + final_total

    pct_label = f"{float(discount_pct):g}% discount" if discount_pct > 0 else "standard price"
    log_pricing_change(
        db,
        project_id=project.id,
        change_type="client_request_batch_approved",
        field_name="total_budget",
        old_value=f"{float(old_total):.2f}",
        new_value=f"{float(project.total_budget):.2f}",
        reason=f"Batch approved {len(approved_rows)} client requests ({pct_label})",
    )
    log_activity(
        db,
        project_id=project.id,
        event_type="client_request",
        title=f"Approved {len(approved_rows)} client requests",
        description=(
            f"Added to project features at {project.currency} {float(final_total):,.0f}"
            + (
                f" (was {project.currency} {float(original_total):,.0f}, {float(discount_pct):g}% off)"
                if discount_pct > 0 and discount_amount > 0
                else ""
            )
        ),
        entity_type="project",
        entity_id=project.id,
    )
    db.commit()
    for r in approved_rows:
        db.refresh(r)

    return BatchApproveClientRequestsResponse(
        approved=[serialize_client_request(r) for r in approved_rows],
        skipped_ids=skipped_ids,
        original_total=float(original_total),
        discount_percent=float(discount_pct),
        discount_amount=float(discount_amount),
        final_total=float(final_total),
    )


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
    approved_price = Decimal(str(payload.price)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    if payload.default_price is not None:
        original_price = Decimal(str(payload.default_price)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    elif req.estimated_cost is not None and Decimal(str(req.estimated_cost)) > 0:
        original_price = Decimal(str(req.estimated_cost)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    else:
        original_price = approved_price
    has_custom_price = approved_price != original_price

    feature = ProjectFeature(
        project_id=project.id,
        category_id=cat.id if cat else None,
        group_name="Client Requested",
        title=req.title,
        description=req.description,
        status="not_started",
        priority=req.priority,
        default_price=original_price,
        custom_price=approved_price if has_custom_price else None,
        quantity=1,
        estimated_days=Decimal("1"),
        price=approved_price,
        is_client_requested=True,
        target_date=payload.target_date or req.suggested_deadline,
    )
    db.add(feature)
    db.flush()

    req.status = "approved"
    req.estimated_cost = approved_price
    req.converted_feature_id = feature.id
    req.developer_notes = payload.developer_notes

    old_total = Decimal(str(project.total_budget or 0))
    project.default_budget = Decimal(str(project.default_budget or 0)) + original_price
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

