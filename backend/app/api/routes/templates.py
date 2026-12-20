import re
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, selectinload

from app.db.migrations import seed_templates
from app.db.session import get_db
from app.models.template import (
    FeatureTemplate,
    FeatureTemplateGroup,
    FeatureTemplateItem,
)
from app.schemas.buildflow import (
    TemplateCreate,
    TemplateDetailResponse,
    TemplateGroupSchema,
    TemplateItemSchema,
    TemplateSummaryResponse,
    TemplateUpdate,
)

router = APIRouter()


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:80] or "custom-template"


def _serialize_template(tpl: FeatureTemplate, include_groups: bool = False):
    groups = sorted(tpl.groups, key=lambda g: (g.sort_order, g.id))
    feature_count = 0
    default_total = Decimal("0")
    est_days_total = Decimal("0")
    serialized_groups: list[TemplateGroupSchema] = []

    for g in groups:
        items = sorted(g.items, key=lambda i: (i.sort_order, i.id))
        feature_count += len(items)
        serialized_items: list[TemplateItemSchema] = []
        for i in items:
            price = Decimal(str(i.default_price or 0))
            days = Decimal(str(i.estimated_days or 0))
            default_total += price
            est_days_total += days
            if include_groups:
                serialized_items.append(
                    TemplateItemSchema(
                        id=i.id,
                        title=i.title,
                        description=i.description,
                        default_price=price,
                        estimated_days=days,
                        priority=i.priority,
                        is_required=bool(i.is_required),
                        sort_order=i.sort_order,
                    )
                )
        if include_groups:
            serialized_groups.append(
                TemplateGroupSchema(
                    id=g.id,
                    slug=g.slug,
                    name=g.name,
                    description=g.description,
                    is_core=bool(g.is_core),
                    sort_order=g.sort_order,
                    items=serialized_items,
                )
            )

    summary_kwargs = dict(
        id=tpl.id,
        slug=tpl.slug,
        category=tpl.category,
        name=tpl.name,
        description=tpl.description,
        icon=tpl.icon,
        is_system=bool(tpl.is_system),
        group_count=len(groups),
        feature_count=feature_count,
        default_total=float(default_total),
        estimated_days_total=float(est_days_total),
    )
    if include_groups:
        return TemplateDetailResponse(**summary_kwargs, groups=serialized_groups)
    return TemplateSummaryResponse(**summary_kwargs)


def _write_groups(db: Session, template_id: int, groups: list[TemplateGroupSchema]) -> None:
    for g_idx, g_data in enumerate(groups, start=1):
        grp = FeatureTemplateGroup(
            template_id=template_id,
            slug=g_data.slug or _slugify(g_data.name),
            name=g_data.name.strip(),
            description=g_data.description,
            is_core=g_data.is_core,
            sort_order=g_data.sort_order or g_idx,
        )
        db.add(grp)
        db.flush()
        for i_idx, i_data in enumerate(g_data.items, start=1):
            db.add(
                FeatureTemplateItem(
                    group_id=grp.id,
                    title=i_data.title.strip(),
                    description=i_data.description,
                    default_price=i_data.default_price,
                    estimated_days=i_data.estimated_days,
                    priority=i_data.priority,
                    is_required=i_data.is_required,
                    sort_order=i_data.sort_order or i_idx,
                )
            )


@router.get("/templates", response_model=list[TemplateSummaryResponse])
def list_templates(
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    if db.query(FeatureTemplate.id).count() == 0:
        seed_templates(db)
        db.commit()

    query = db.query(FeatureTemplate).options(
        selectinload(FeatureTemplate.groups).selectinload(FeatureTemplateGroup.items)
    )
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            FeatureTemplate.category.ilike(term)
            | FeatureTemplate.name.ilike(term)
            | FeatureTemplate.description.ilike(term)
        )
    rows = query.order_by(FeatureTemplate.sort_order, FeatureTemplate.id).all()
    return [_serialize_template(t, include_groups=False) for t in rows]


@router.get("/templates/{template_id}", response_model=TemplateDetailResponse)
def get_template(template_id: int, db: Session = Depends(get_db)):
    tpl = (
        db.query(FeatureTemplate)
        .options(selectinload(FeatureTemplate.groups).selectinload(FeatureTemplateGroup.items))
        .filter(FeatureTemplate.id == template_id)
        .first()
    )
    if tpl is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    return _serialize_template(tpl, include_groups=True)


@router.post("/templates", response_model=TemplateDetailResponse, status_code=status.HTTP_201_CREATED)
def create_template(payload: TemplateCreate, db: Session = Depends(get_db)):
    base_slug = _slugify(payload.slug or payload.name)
    slug = base_slug
    counter = 1
    while db.query(FeatureTemplate.id).filter(FeatureTemplate.slug == slug).first() is not None:
        counter += 1
        slug = f"{base_slug[:70]}-{counter}"

    next_order = db.query(FeatureTemplate.id).count() + 1
    tpl = FeatureTemplate(
        slug=slug,
        category=payload.category.strip(),
        name=payload.name.strip(),
        description=payload.description,
        icon=payload.icon or "layers",
        is_system=False,
        sort_order=next_order,
    )
    db.add(tpl)
    db.flush()
    _write_groups(db, tpl.id, payload.groups)
    db.commit()
    db.refresh(tpl)
    return _serialize_template(tpl, include_groups=True)


@router.put("/templates/{template_id}", response_model=TemplateDetailResponse)
def update_template(template_id: int, payload: TemplateUpdate, db: Session = Depends(get_db)):
    tpl = db.query(FeatureTemplate).filter(FeatureTemplate.id == template_id).first()
    if tpl is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")

    if payload.category is not None:
        tpl.category = payload.category.strip()
    if payload.name is not None:
        tpl.name = payload.name.strip()
    if payload.description is not None:
        tpl.description = payload.description
    if payload.icon is not None:
        tpl.icon = payload.icon
    if payload.groups is not None:
        for existing_grp in list(tpl.groups):
            db.delete(existing_grp)
        db.flush()
        _write_groups(db, tpl.id, payload.groups)

    db.commit()
    db.refresh(tpl)
    return _serialize_template(tpl, include_groups=True)


@router.delete("/templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: int, db: Session = Depends(get_db)):
    tpl = db.query(FeatureTemplate).filter(FeatureTemplate.id == template_id).first()
    if tpl is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    if tpl.is_system:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="System templates cannot be deleted. Create a custom template copy instead.",
        )
    db.delete(tpl)
    db.commit()
    return None

