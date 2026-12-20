import enum
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class TaskStatus(str, enum.Enum):
    TODO = "todo"
    IN_PROGRESS = "in_progress"
    REVIEW = "review"
    DONE = "done"


class TaskPriority(str, enum.Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    feature_id = Column(
        Integer,
        ForeignKey("project_features.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(
        String(20), nullable=False, default=TaskStatus.TODO.value
    )
    priority = Column(
        String(10), nullable=False, default=TaskPriority.MEDIUM.value
    )
    due_date = Column(Date, nullable=True)
    assignee_name = Column(String(120), nullable=True)
    is_client_visible = Column(Boolean, nullable=False, default=False, server_default="false")
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(
        DateTime,
        nullable=False,
        default=utcnow_naive,
        server_default=func.current_timestamp(),
    )
    updated_at = Column(
        DateTime,
        nullable=False,
        default=utcnow_naive,
        onupdate=utcnow_naive,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="tasks")
    feature = relationship("ProjectFeature", back_populates="tasks")

    __table_args__ = (
        Index("idx_tasks_status", status),
        Index("idx_tasks_priority", priority),
        Index("idx_tasks_created_at", created_at),
    )
