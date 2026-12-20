from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.activity import ActivityLog
from app.schemas.buildflow import ActivityLogResponse, SettingsResponse, SettingsUpdate
from app.services.buildflow import (
    ensure_default_categories_and_settings,
    serialize_activity,
    serialize_settings,
)

router = APIRouter()


@router.get("/activity", response_model=list[ActivityLogResponse])
def list_activity(
    project_id: Optional[int] = Query(None),
    event_type: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=300),
    db: Session = Depends(get_db),
):
    query = db.query(ActivityLog)
    if project_id is not None:
        query = query.filter(ActivityLog.project_id == project_id)
    if event_type and event_type != "all":
        query = query.filter(ActivityLog.event_type == event_type)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(ActivityLog.title.ilike(term) | ActivityLog.description.ilike(term))

    rows = query.order_by(desc(ActivityLog.created_at), desc(ActivityLog.id)).limit(limit).all()
    return [serialize_activity(row) for row in rows]


@router.get("/settings", response_model=SettingsResponse)
def get_settings(db: Session = Depends(get_db)):
    row = ensure_default_categories_and_settings(db)
    db.commit()
    db.refresh(row)
    return serialize_settings(row)


@router.put("/settings", response_model=SettingsResponse)
def update_settings(payload: SettingsUpdate, db: Session = Depends(get_db)):
    row = ensure_default_categories_and_settings(db)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(row, field, value)
    db.commit()
    db.refresh(row)
    return serialize_settings(row)

