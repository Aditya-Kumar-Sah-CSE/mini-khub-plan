import enum
from sqlalchemy import Column, Date, Index, Integer, String, Text, TIMESTAMP
from sqlalchemy.sql import func
from app.db.session import Base


class TaskStatus(str, enum.Enum):
    TODO = "todo"
    IN_PROGRESS = "in_progress"
    DONE = "done"


class TaskPriority(str, enum.Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    title = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(
        String(20), nullable=False, default=TaskStatus.TODO.value
    )
    priority = Column(
        String(10), nullable=False, default=TaskPriority.MEDIUM.value
    )
    due_date = Column(Date, nullable=True)
    created_at = Column(
        TIMESTAMP,
        nullable=False,
        server_default=func.current_timestamp(),
    )
    updated_at = Column(
        TIMESTAMP,
        nullable=False,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    __table_args__ = (
        Index("idx_tasks_status", status),
        Index("idx_tasks_priority", priority),
        Index("idx_tasks_created_at", created_at),
    )