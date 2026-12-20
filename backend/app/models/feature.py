from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class FeatureCategory(Base):
    __tablename__ = "feature_categories"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    slug = Column(String(60), unique=True, nullable=False, index=True)
    name = Column(String(100), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    features = relationship("ProjectFeature", back_populates="category")


class ProjectFeature(Base):
    __tablename__ = "project_features"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("feature_categories.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    group_name = Column(String(120), nullable=True)
    status = Column(String(30), nullable=False, default="not_started", index=True)
    priority = Column(String(20), nullable=False, default="medium")
    default_price = Column(Numeric(12, 2), nullable=False, default=0)
    custom_price = Column(Numeric(12, 2), nullable=True)
    quantity = Column(Integer, nullable=False, default=1)
    estimated_days = Column(Numeric(6, 2), nullable=True)
    price = Column(Numeric(12, 2), nullable=False, default=0)
    is_required = Column(Boolean, nullable=False, default=False)
    is_custom = Column(Boolean, nullable=False, default=False)
    is_client_requested = Column(Boolean, nullable=False, default=False)
    assignee_name = Column(String(120), nullable=True)
    target_date = Column(Date, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="features")
    category = relationship("FeatureCategory", back_populates="features")
    tasks = relationship("Task", back_populates="feature")

    __table_args__ = (Index("idx_project_features_project_status", project_id, status),)

