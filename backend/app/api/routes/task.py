from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.models.feature import ProjectFeature
from app.models.project import Project
from app.models.task import Task, TaskStatus
from app.schemas.task import TaskCreate, TaskListResponse, TaskResponse, TaskUpdate
from app.services.buildflow import log_activity, utcnow_naive

router = APIRouter()

StatusEnum = Literal["todo", "in_progress", "review", "done"]
PriorityEnum = Literal["low", "medium", "high", "critical"]


def _serialize_task(task: Task) -> TaskResponse:
    return TaskResponse(
        id=task.id,
        title=task.title,
        description=task.description,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        project_id=task.project_id,
        feature_id=task.feature_id,
        assignee_name=task.assignee_name,
        is_client_visible=bool(task.is_client_visible),
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
        project_name=task.project.name if task.project else None,
        feature_title=task.feature.title if task.feature else None,
    )


def _validate_project_and_feature(
    db: Session, project_id: Optional[int], feature_id: Optional[int]
) -> Optional[int]:
    if project_id is not None:
        proj = db.query(Project).filter(Project.id == project_id).first()
        if proj is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    if feature_id is not None:
        feat = db.query(ProjectFeature).filter(ProjectFeature.id == feature_id).first()
        if feat is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feature not found")
        if project_id is not None and feat.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Feature does not belong to the specified project.",
            )
        if project_id is None:
            project_id = feat.project_id
    return project_id


@router.get("", response_model=TaskListResponse)
def list_tasks(
    status_filter: Optional[StatusEnum] = Query(
        None, alias="status", description="Filter by status (todo, in_progress, review, done)"
    ),
    priority: Optional[PriorityEnum] = Query(
        None, description="Filter by priority (low, medium, high, critical)"
    ),
    search: Optional[str] = Query(None, description="Case-insensitive search by title"),
    project_id: Optional[int] = Query(None, description="Filter by project ID"),
    feature_id: Optional[int] = Query(None, description="Filter by feature ID"),
    limit: Optional[int] = Query(None, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(Task).options(joinedload(Task.project), joinedload(Task.feature))

    if status_filter is not None:
        query = query.filter(Task.status == status_filter)
    if priority is not None:
        query = query.filter(Task.priority == priority)
    if project_id is not None:
        query = query.filter(Task.project_id == project_id)
    if feature_id is not None:
        query = query.filter(Task.feature_id == feature_id)
    if search:
        query = query.filter(Task.title.ilike(f"%{search.strip()}%"))

    ordered = query.order_by(desc(Task.created_at), desc(Task.id))
    if offset:
        ordered = ordered.offset(offset)
    if limit is not None:
        total = query.count()
        ordered = ordered.limit(limit)
        tasks = ordered.all()
    else:
        tasks = ordered.all()
        total = len(tasks) if offset == 0 else query.count()
    items = [_serialize_task(task) for task in tasks]
    return TaskListResponse(items=items, total=total)


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(task_in: TaskCreate, db: Session = Depends(get_db)):
    resolved_project_id = _validate_project_and_feature(db, task_in.project_id, task_in.feature_id)
    completed_at = utcnow_naive() if task_in.status == TaskStatus.DONE else None
    new_task = Task(
        project_id=resolved_project_id,
        feature_id=task_in.feature_id,
        title=task_in.title,
        description=task_in.description,
        status=task_in.status.value,
        priority=task_in.priority.value,
        due_date=task_in.due_date,
        assignee_name=task_in.assignee_name,
        is_client_visible=task_in.is_client_visible,
        completed_at=completed_at,
    )
    db.add(new_task)
    db.flush()
    log_activity(
        db,
        project_id=resolved_project_id,
        event_type="task",
        title=f"Task created: {new_task.title}",
        description=f"Priority: {new_task.priority} · Status: {new_task.status}",
        entity_type="task",
        entity_id=new_task.id,
    )
    db.commit()
    db.refresh(new_task)
    return _serialize_task(new_task)


@router.get("/{task_id}", response_model=TaskResponse)
def get_task(task_id: int, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return _serialize_task(task)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(task_id: int, task_in: TaskUpdate, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    update_data = task_in.model_dump(exclude_unset=True)
    next_project_id = update_data.get("project_id", task.project_id)
    next_feature_id = update_data.get("feature_id", task.feature_id)
    resolved_project_id = _validate_project_and_feature(db, next_project_id, next_feature_id)
    if "feature_id" in update_data or "project_id" in update_data:
        update_data["project_id"] = resolved_project_id

    for field, value in update_data.items():
        if hasattr(value, "value"):
            value = value.value
        setattr(task, field, value)

    if "status" in update_data:
        task.completed_at = utcnow_naive() if task.status == TaskStatus.DONE.value else None

    log_activity(
        db,
        project_id=task.project_id,
        event_type="task",
        title=f"Task updated: {task.title}",
        description=f"Status: {task.status} · Priority: {task.priority}",
        entity_type="task",
        entity_id=task.id,
    )
    db.commit()
    db.refresh(task)
    return _serialize_task(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    log_activity(
        db,
        project_id=task.project_id,
        event_type="task",
        title=f"Task deleted: {task.title}",
        entity_type="task",
        entity_id=task.id,
    )
    db.delete(task)
    db.commit()
    return None
