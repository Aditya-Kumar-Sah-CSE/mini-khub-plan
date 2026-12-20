from datetime import datetime, timezone
from sqlalchemy import Column, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class ClientRequest(Base):
    __tablename__ = "client_requests"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    priority = Column(String(20), nullable=False, default="medium")
    estimated_cost = Column(Numeric(12, 2), nullable=True)
    suggested_deadline = Column(Date, nullable=True)
    status = Column(String(30), nullable=False, default="requested", index=True)
    converted_feature_id = Column(
        Integer, ForeignKey("project_features.id", ondelete="SET NULL"), nullable=True
    )
    developer_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="client_requests")


class ClientFeedback(Base):
    __tablename__ = "client_feedback"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    author_name = Column(String(120), nullable=True)
    rating = Column(Integer, nullable=True)
    category = Column(String(40), nullable=False, default="general")
    message = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    project = relationship("Project", back_populates="feedback_items")


class ProjectShareToken(Base):
    __tablename__ = "project_share_tokens"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False, index=True)
    token_prefix = Column(String(16), nullable=False)
    label = Column(String(100), nullable=False, default="Primary Client Link")
    expires_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    last_accessed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="share_tokens")

    __table_args__ = (Index("idx_share_tokens_project_revoked", project_id, revoked_at),)

