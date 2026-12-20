from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class ActivityLog(Base):
    __tablename__ = "activity_logs"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    event_type = Column(String(40), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    actor = Column(String(120), nullable=False, default="Developer")
    entity_type = Column(String(60), nullable=True)
    entity_id = Column(Integer, nullable=True)
    created_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        server_default=func.current_timestamp(),
        index=True,
    )

    project = relationship("Project", back_populates="activity_logs")

    __table_args__ = (Index("idx_activity_project_created", project_id, created_at),)


class DeveloperSettings(Base):
    __tablename__ = "developer_settings"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    developer_name = Column(String(120), nullable=False, default="Arjun Kapoor")
    developer_role = Column(String(120), nullable=False, default="Full-Stack Dev")
    studio_name = Column(String(150), nullable=False, default="BuildFlow Studio")
    default_currency = Column(String(10), nullable=False, default="INR")
    upi_id = Column(String(120), nullable=True, default="buildflow@upi")
    razorpay_mode = Column(String(20), nullable=False, default="disabled")
    razorpay_key_id = Column(String(120), nullable=True)
    default_token_expiry_days = Column(Integer, nullable=False, default=30)
    include_itemized_default = Column(Boolean, nullable=False, default=True)
    allow_client_requests_default = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

