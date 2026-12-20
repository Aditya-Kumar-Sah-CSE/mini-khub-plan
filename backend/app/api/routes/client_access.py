from decimal import Decimal
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.api.routes.templates import resolve_project_template
from app.core.security import enforce_public_rate_limit, require_developer_auth
from app.core.storage import (
    delete_stored_idea_image,
    resolve_local_idea_image,
    store_idea_image,
)
from app.db.session import get_db
from app.models.client_portal import ClientFeedback, ClientRequest, ProjectShareToken
from app.models.feature import ProjectFeature
from app.models.idea import (
    ProjectIdea,
    ProjectIdeaImage,
    ProjectIdeaLink,
    ProjectIdeaNote,
)
from app.models.milestone import Milestone
from app.models.payment import Invoice, Payment
from app.models.task import Task
from app.models.template import FeatureTemplate
from app.schemas.buildflow import (
    ClientBatchRequestCreate,
    ClientBatchRequestResponse,
    ClientFeatureItemResponse,
    ClientFeedbackCreate,
    ClientFeedbackResponse,
    ClientRequestCreate,
    ClientRequestResponse,
    ClientTaskItemResponse,
    ClientTemplateGroupResponse,
    ClientTemplateItemResponse,
    ClientWorkspaceResponse,
    IdeaImageResponse,
    InvoiceResponse,
    ProjectIdeaResponse,
    ProjectIdeaUpdateRequest,
    ShareTokenCreate,
    ShareTokenCreatedResponse,
    ShareTokenSummaryResponse,
)
from app.services.buildflow import (
    compute_project_metrics,
    create_project_share_token,
    ensure_default_categories_and_settings,
    get_project_or_404,
    log_activity,
    resolve_valid_share_token,
    serialize_client_request,
    serialize_invoice,
    serialize_milestone,
    serialize_payment,
    serialize_project_idea,
    serialize_share_token,
    utcnow_naive,
)

router = APIRouter()


@router.get(
    "/projects/{project_id}/share-links",
    response_model=list[ShareTokenSummaryResponse],
    dependencies=[Depends(require_developer_auth)],
)
def list_project_share_links(project_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    tokens = (
        db.query(ProjectShareToken)
        .filter(ProjectShareToken.project_id == project_id)
        .order_by(desc(ProjectShareToken.created_at))
        .all()
    )
    return [serialize_share_token(t) for t in tokens]


@router.post(
    "/projects/{project_id}/share-links",
    response_model=ShareTokenCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_developer_auth)],
)
def generate_project_share_link(
    project_id: int, payload: ShareTokenCreate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    if not project.enable_progress_sharing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enable project progress sharing before generating client links.",
        )
    created = create_project_share_token(
        db, project, label=payload.label, expires_in_days=payload.expires_in_days
    )
    db.commit()
    return created


@router.post(
    "/share-links/{token_id}/revoke",
    response_model=ShareTokenSummaryResponse,
    dependencies=[Depends(require_developer_auth)],
)
def revoke_share_link(token_id: int, db: Session = Depends(get_db)):
    tok = db.query(ProjectShareToken).filter(ProjectShareToken.id == token_id).first()
    if tok is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Share link not found")

    if tok.revoked_at is None:
        tok.revoked_at = utcnow_naive()
        log_activity(
            db,
            project_id=tok.project_id,
            event_type="share_link",
            title=f"Revoked client workspace link ({tok.token_prefix})",
            entity_type="project_share_token",
            entity_id=tok.id,
        )
        db.commit()
        db.refresh(tok)
    return serialize_share_token(tok)


@router.get(
    "/client/{token}",
    response_model=ClientWorkspaceResponse,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def get_client_workspace(token: str, db: Session = Depends(get_db)):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    dev_settings = ensure_default_categories_and_settings(db)
    metrics = compute_project_metrics(db, project)

    features = (
        db.query(ProjectFeature)
        .filter(
            ProjectFeature.project_id == project.id,
            ProjectFeature.status.notin_(["requested", "rejected"]),
        )
        .order_by(ProjectFeature.id)
        .all()
    )

    visible_tasks: list[ClientTaskItemResponse] = []
    if project.allow_client_task_visibility:
        tasks = (
            db.query(Task)
            .filter(Task.project_id == project.id, Task.is_client_visible.is_(True))
            .order_by(Task.id)
            .all()
        )
        visible_tasks = [
            ClientTaskItemResponse(
                id=t.id,
                title=t.title,
                status=t.status,
                priority=t.priority,
                due_date=t.due_date,
                feature_title=t.feature.title if t.feature else None,
            )
            for t in tasks
        ]

    milestones = (
        db.query(Milestone)
        .filter(Milestone.project_id == project.id)
        .order_by(Milestone.sort_order, Milestone.id)
        .all()
    )

    payments = []
    invoices = []
    if project.enable_payment_tracking:
        payment_rows = (
            db.query(Payment)
            .filter(Payment.project_id == project.id)
            .order_by(Payment.id)
            .all()
        )
        payments = [serialize_payment(p) for p in payment_rows]
        invoice_rows = (
            db.query(Invoice)
            .filter(Invoice.project_id == project.id)
            .order_by(desc(Invoice.issued_at))
            .all()
        )
        invoices = [serialize_invoice(inv) for inv in invoice_rows]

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

    # Resolve the project's industry feature template so the client can browse default features & pricing
    tpl = resolve_project_template(db, project)
    existing_titles = {f.title.strip().lower() for f in features}
    requested_titles = {
        r.title.strip().lower() for r in requests if r.status == "requested"
    }
    catalog_groups: list[ClientTemplateGroupResponse] = []
    if tpl is not None:
        for g in sorted(tpl.groups, key=lambda grp: (grp.sort_order, grp.id)):
            items_sorted = sorted(g.items, key=lambda it: (it.sort_order, it.id))
            catalog_groups.append(
                ClientTemplateGroupResponse(
                    slug=g.slug,
                    name=g.name,
                    description=g.description,
                    is_core=bool(g.is_core),
                    items=[
                        ClientTemplateItemResponse(
                            template_item_id=it.id,
                            title=it.title,
                            description=it.description,
                            default_price=(
                                float(it.default_price or 0)
                                if project.include_itemized_in_client_view
                                else None
                            ),
                            estimated_days=float(it.estimated_days or 1),
                            priority=it.priority,
                            is_required=bool(it.is_required),
                            already_added=it.title.strip().lower() in existing_titles,
                            already_requested=it.title.strip().lower() in requested_titles,
                        )
                        for it in items_sorted
                    ],
                )
            )

    db.commit()

    return ClientWorkspaceResponse(
        project_id=project.id,
        project_name=project.name,
        category=project.category,
        description=project.description,
        status=project.status,
        currency=project.currency,
        start_date=project.start_date,
        expected_delivery_date=project.expected_delivery_date,
        client_name=project.client.name if project.client else "Client",
        client_company=project.client.company if project.client else None,
        developer_name=dev_settings.developer_name,
        developer_role=dev_settings.developer_role,
        studio_name=dev_settings.studio_name,
        tech_stack=dict(project.tech_stack or {}),
        progress_percent=metrics.progress_percent,
        features_completed=metrics.features_completed,
        features_total=metrics.features_total,
        allow_client_requests=bool(project.allow_client_requests),
        allow_client_task_visibility=bool(project.allow_client_task_visibility),
        enable_payment_tracking=bool(project.enable_payment_tracking),
        include_itemized_in_client_view=bool(project.include_itemized_in_client_view),
        total_budget=metrics.total_budget if project.enable_payment_tracking else None,
        amount_received=metrics.amount_received if project.enable_payment_tracking else None,
        pending_amount=metrics.pending_amount + metrics.overdue_amount if project.enable_payment_tracking else None,
        features=[
            ClientFeatureItemResponse(
                id=f.id,
                title=f.title,
                description=f.description,
                category_name=f.category.name if f.category else None,
                status=f.status,
                priority=f.priority,
                price=float(f.price or 0) if project.include_itemized_in_client_view else None,
                default_price=(
                    float(f.default_price if f.default_price is not None else (f.price or 0))
                    if project.include_itemized_in_client_view
                    else None
                ),
                custom_price=(
                    float(f.custom_price)
                    if project.include_itemized_in_client_view and f.custom_price is not None
                    else None
                ),
                quantity=int(f.quantity or 1),
                target_date=f.target_date,
            )
            for f in features
        ],
        visible_tasks=visible_tasks,
        milestones=[serialize_milestone(m) for m in milestones],
        payments=payments,
        invoices=invoices,
        client_requests=[serialize_client_request(r) for r in requests],
        feedback_items=[ClientFeedbackResponse.model_validate(fb) for fb in feedback_items],
        template_name=tpl.category if tpl is not None else None,
        default_features_catalog=catalog_groups,
        client_idea=serialize_project_idea(db, project.id, project=project),
    )


DEFAULT_CUSTOM_FEATURE_REQUEST_PRICE = Decimal("2000.00")


@router.post(
    "/client/{token}/requests",
    response_model=ClientRequestResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def submit_client_feature_request(
    token: str, payload: ClientRequestCreate, db: Session = Depends(get_db)
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    if not project.allow_client_requests:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Client feature requests are disabled for this project.",
        )

    req = ClientRequest(
        project_id=project.id,
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
        priority=payload.priority,
        estimated_cost=DEFAULT_CUSTOM_FEATURE_REQUEST_PRICE,
        suggested_deadline=payload.suggested_deadline,
        status="requested",
    )
    db.add(req)
    db.flush()

    log_activity(
        db,
        project_id=project.id,
        event_type="client_request",
        title=f"Client requested feature: {req.title}",
        description=f"Priority: {req.priority}",
        actor=project.client.name if project.client else "Client",
        entity_type="client_request",
        entity_id=req.id,
    )
    db.commit()
    db.refresh(req)
    return serialize_client_request(req)


@router.post(
    "/client/{token}/feedback",
    response_model=ClientFeedbackResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def submit_client_feedback(
    token: str, payload: ClientFeedbackCreate, db: Session = Depends(get_db)
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project

    fb = ClientFeedback(
        project_id=project.id,
        author_name=payload.author_name or (project.client.name if project.client else "Client"),
        rating=payload.rating,
        category=payload.category,
        message=payload.message.strip(),
        created_at=utcnow_naive(),
    )
    db.add(fb)
    db.flush()

    log_activity(
        db,
        project_id=project.id,
        event_type="feedback",
        title=f"Client feedback submitted ({fb.category})",
        description=fb.message[:140],
        actor=fb.author_name or "Client",
        entity_type="client_feedback",
        entity_id=fb.id,
    )
    db.commit()
    db.refresh(fb)
    return ClientFeedbackResponse.model_validate(fb)


@router.get(
    "/client/{token}/invoices/{invoice_id}",
    response_model=InvoiceResponse,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def get_client_scoped_invoice(
    token: str, invoice_id: int, db: Session = Depends(get_db)
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    if not project.enable_payment_tracking:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Payment tracking is disabled for this project.",
        )

    inv = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id, Invoice.project_id == project.id)
        .first()
    )
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    return serialize_invoice(inv)


@router.get(
    "/client/{token}/idea",
    response_model=ProjectIdeaResponse,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def get_client_idea(token: str, db: Session = Depends(get_db)):
    token_row = resolve_valid_share_token(db, token)
    return serialize_project_idea(db, token_row.project.id, project=token_row.project)


@router.put(
    "/client/{token}/idea",
    response_model=ProjectIdeaResponse,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def save_client_idea(
    token: str, payload: ProjectIdeaUpdateRequest, db: Session = Depends(get_db)
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    actor_name = project.client.name if project.client else "Client"

    if payload.template_id is not None and payload.template_id != project.template_id:
        tpl = db.query(FeatureTemplate).filter(FeatureTemplate.id == payload.template_id).first()
        if tpl is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected application category template not found.",
            )
        project.template_id = tpl.id
        project.category = tpl.category

    idea = db.query(ProjectIdea).filter(ProjectIdea.project_id == project.id).first()
    if idea is None:
        idea = ProjectIdea(
            project_id=project.id,
            overall_idea=payload.overall_idea.strip(),
            updated_by=actor_name,
            created_at=utcnow_naive(),
            updated_at=utcnow_naive(),
        )
        db.add(idea)
    else:
        idea.overall_idea = payload.overall_idea.strip()
        idea.updated_by = actor_name
        idea.updated_at = utcnow_naive()

    # Upsert notes (never delete overall project idea)
    existing_notes = {
        n.id: n
        for n in db.query(ProjectIdeaNote).filter(ProjectIdeaNote.project_id == project.id).all()
    }
    kept_note_ids: set[int] = set()
    for note_in in payload.notes:
        if note_in.id and note_in.id in existing_notes:
            row = existing_notes[note_in.id]
            row.title = note_in.title.strip()
            row.description = note_in.description.strip()
            row.updated_at = utcnow_naive()
            kept_note_ids.add(row.id)
        else:
            row = ProjectIdeaNote(
                project_id=project.id,
                title=note_in.title.strip(),
                description=note_in.description.strip(),
                created_at=utcnow_naive(),
                updated_at=utcnow_naive(),
            )
            db.add(row)
    for old_id, old_row in existing_notes.items():
        if old_id not in kept_note_ids:
            db.delete(old_row)

    # Sync reference links (URL validated by Pydantic http/https check)
    existing_links = {
        l.id: l
        for l in db.query(ProjectIdeaLink).filter(ProjectIdeaLink.project_id == project.id).all()
    }
    kept_link_ids: set[int] = set()
    for link_in in payload.links:
        if link_in.id and link_in.id in existing_links:
            row = existing_links[link_in.id]
            row.title = link_in.title.strip()
            row.url = link_in.url.strip()
            row.description = link_in.description.strip() if link_in.description else None
            row.updated_at = utcnow_naive()
            kept_link_ids.add(row.id)
        else:
            row = ProjectIdeaLink(
                project_id=project.id,
                title=link_in.title.strip(),
                url=link_in.url.strip(),
                description=link_in.description.strip() if link_in.description else None,
                created_at=utcnow_naive(),
                updated_at=utcnow_naive(),
            )
            db.add(row)
    for old_id, old_row in existing_links.items():
        if old_id not in kept_link_ids:
            db.delete(old_row)

    # Update screenshot title/description/order metadata (never binary blobs)
    if payload.images is not None:
        existing_imgs = {
            img.id: img
            for img in db.query(ProjectIdeaImage)
            .filter(ProjectIdeaImage.project_id == project.id)
            .all()
        }
        for idx, meta in enumerate(payload.images):
            row = existing_imgs.get(meta.id)
            if row is not None:
                row.title = meta.title.strip() or "Design Reference"
                row.description = meta.description.strip() if meta.description else None
                row.sort_order = meta.sort_order if meta.sort_order else idx
                row.updated_at = utcnow_naive()

    log_activity(
        db,
        project_id=project.id,
        event_type="idea",
        title="Client updated project idea & references",
        description=f"{len(payload.notes)} note(s) · {len(payload.links)} link(s)",
        actor=actor_name,
        entity_type="project_idea",
        entity_id=project.id,
    )
    db.commit()
    db.refresh(project)
    return serialize_project_idea(db, project.id, project=project)


@router.post(
    "/client/{token}/idea/images",
    response_model=list[IdeaImageResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_public_rate_limit)],
)
async def upload_client_idea_images(
    token: str,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No files provided.")
    if len(files) > 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload at most 10 design screenshots at a time.",
        )

    existing_count = (
        db.query(ProjectIdeaImage.id)
        .filter(ProjectIdeaImage.project_id == project.id)
        .count()
    )
    created: list[ProjectIdeaImage] = []
    for offset, upload in enumerate(files):
        provider, storage_key, image_url, mime_type, file_size = await store_idea_image(
            project.id, upload
        )
        stem = (upload.filename or "Design Reference").rsplit(".", 1)[0].strip() or "Design Reference"
        row = ProjectIdeaImage(
            project_id=project.id,
            title=stem[:160],
            storage_provider=provider,
            storage_key=storage_key,
            image_url=image_url,
            mime_type=mime_type,
            file_size=file_size,
            sort_order=existing_count + offset,
            created_at=utcnow_naive(),
            updated_at=utcnow_naive(),
        )
        db.add(row)
        db.flush()
        created.append(row)

    log_activity(
        db,
        project_id=project.id,
        event_type="idea",
        title=f"Client uploaded {len(created)} UI design screenshot(s)",
        actor=project.client.name if project.client else "Client",
        entity_type="project_idea",
        entity_id=project.id,
    )
    db.commit()
    for row in created:
        db.refresh(row)
    return [IdeaImageResponse.model_validate(r) for r in created]


@router.post(
    "/client/{token}/idea/images/{image_id}/replace",
    response_model=IdeaImageResponse,
    dependencies=[Depends(enforce_public_rate_limit)],
)
async def replace_client_idea_image(
    token: str,
    image_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    row = (
        db.query(ProjectIdeaImage)
        .filter(ProjectIdeaImage.id == image_id, ProjectIdeaImage.project_id == project.id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")

    old_provider, old_key = row.storage_provider, row.storage_key
    provider, storage_key, image_url, mime_type, file_size = await store_idea_image(
        project.id, file
    )
    row.storage_provider = provider
    row.storage_key = storage_key
    row.image_url = image_url
    row.mime_type = mime_type
    row.file_size = file_size
    row.updated_at = utcnow_naive()
    db.commit()
    db.refresh(row)
    delete_stored_idea_image(old_provider, old_key)
    return IdeaImageResponse.model_validate(row)


@router.delete(
    "/client/{token}/idea/images/{image_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def delete_client_idea_image(token: str, image_id: int, db: Session = Depends(get_db)):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    row = (
        db.query(ProjectIdeaImage)
        .filter(ProjectIdeaImage.id == image_id, ProjectIdeaImage.project_id == project.id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found")

    old_provider, old_key = row.storage_provider, row.storage_key
    db.delete(row)
    db.commit()
    delete_stored_idea_image(old_provider, old_key)
    return None


@router.get("/uploads/ideas/{project_id}/{filename}")
def serve_local_idea_image(project_id: int, filename: str):
    file_path = resolve_local_idea_image(project_id, filename)
    return FileResponse(
        path=file_path,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400"},
    )


@router.post(
    "/client/{token}/requests/batch",
    response_model=ClientBatchRequestResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_public_rate_limit)],
)
def submit_client_feature_requests_batch(
    token: str, payload: ClientBatchRequestCreate, db: Session = Depends(get_db)
):
    token_row = resolve_valid_share_token(db, token)
    project = token_row.project
    if not project.allow_client_requests:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Client feature requests are disabled for this project.",
        )

    # Resolve authoritative catalog pricing from the project's template (never trust client-sent prices)
    tpl = resolve_project_template(db, project)
    catalog_by_id: dict[int, object] = {}
    catalog_by_title: dict[str, object] = {}
    if tpl is not None:
        for grp in tpl.groups:
            for it in grp.items:
                catalog_by_id[it.id] = it
                catalog_by_title[it.title.strip().lower()] = it

    existing_approved_titles = {
        row[0].strip().lower()
        for row in db.query(ProjectFeature.title)
        .filter(
            ProjectFeature.project_id == project.id,
            ProjectFeature.status.notin_(["requested", "rejected"]),
        )
        .all()
    }
    existing_pending_titles = {
        row[0].strip().lower()
        for row in db.query(ClientRequest.title)
        .filter(
            ClientRequest.project_id == project.id,
            ClientRequest.status == "requested",
        )
        .all()
    }

    seen_in_batch: set[str] = set()
    created: list[ClientRequest] = []
    skipped_titles: list[str] = []
    total_estimated = Decimal("0")

    for req_in in payload.items:
        # Lookup authoritative catalog entry when available
        cat_item = None
        if req_in.template_item_id is not None:
            cat_item = catalog_by_id.get(req_in.template_item_id)
            if cat_item is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid catalog feature ID: {req_in.template_item_id}",
                )
        else:
            cat_item = catalog_by_title.get(req_in.title.strip().lower())

        resolved_title = (cat_item.title if cat_item is not None else req_in.title).strip()
        key = resolved_title.lower()

        if key in seen_in_batch or key in existing_approved_titles or key in existing_pending_titles:
            skipped_titles.append(resolved_title)
            continue
        seen_in_batch.add(key)

        est_cost = Decimal(str(cat_item.default_price or 0)) if cat_item is not None else None
        priority = (
            cat_item.priority
            if cat_item is not None
            else (req_in.priority or "medium")
        )
        description = (
            cat_item.description
            if (cat_item is not None and not req_in.description)
            else req_in.description
        )

        row = ClientRequest(
            project_id=project.id,
            title=resolved_title,
            description=description,
            priority=priority,
            estimated_cost=est_cost,
            status="requested",
        )
        db.add(row)
        db.flush()
        created.append(row)
        if est_cost is not None:
            total_estimated += est_cost

    if not created:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="All selected features are already approved or pending approval.",
        )

    log_activity(
        db,
        project_id=project.id,
        event_type="client_request",
        title=f"Client requested {len(created)} feature(s)",
        description=(
            f"Estimated catalog total: {project.currency} {float(total_estimated):,.0f}"
            if total_estimated > 0
            else "Submitted via Client Portal"
        ),
        actor=project.client.name if project.client else "Client",
        entity_type="client_request",
        entity_id=created[0].id,
    )
    db.commit()
    for row in created:
        db.refresh(row)

    return ClientBatchRequestResponse(
        created=[serialize_client_request(r) for r in created],
        skipped_titles=skipped_titles,
        total_estimated_cost=float(total_estimated),
    )

