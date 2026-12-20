from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class FeatureTemplate(Base):
    __tablename__ = "feature_templates"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    slug = Column(String(80), unique=True, nullable=False, index=True)
    category = Column(String(120), nullable=False)
    name = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    icon = Column(String(60), nullable=True, default="layers")
    is_system = Column(Boolean, nullable=False, default=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    groups = relationship(
        "FeatureTemplateGroup",
        back_populates="template",
        cascade="all, delete-orphan",
        order_by="FeatureTemplateGroup.sort_order, FeatureTemplateGroup.id",
    )


class FeatureTemplateGroup(Base):
    __tablename__ = "feature_template_groups"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    template_id = Column(Integer, ForeignKey("feature_templates.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = Column(String(80), nullable=False)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    is_core = Column(Boolean, nullable=False, default=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    template = relationship("FeatureTemplate", back_populates="groups")
    items = relationship(
        "FeatureTemplateItem",
        back_populates="group",
        cascade="all, delete-orphan",
        order_by="FeatureTemplateItem.sort_order, FeatureTemplateItem.id",
    )

    __table_args__ = (Index("idx_template_groups_template_order", template_id, sort_order),)


class FeatureTemplateItem(Base):
    __tablename__ = "feature_template_items"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    group_id = Column(Integer, ForeignKey("feature_template_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    default_price = Column(Numeric(12, 2), nullable=False, default=0)
    estimated_days = Column(Numeric(6, 2), nullable=False, default=1)
    priority = Column(String(20), nullable=False, default="medium")
    is_required = Column(Boolean, nullable=False, default=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    group = relationship("FeatureTemplateGroup", back_populates="items")

    __table_args__ = (Index("idx_template_items_group_order", group_id, sort_order),)


class PricingChangeLog(Base):
    __tablename__ = "pricing_change_logs"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_id = Column(Integer, ForeignKey("project_features.id", ondelete="SET NULL"), nullable=True, index=True)
    change_type = Column(String(40), nullable=False, default="feature_price")
    field_name = Column(String(60), nullable=False)
    old_value = Column(String(120), nullable=True)
    new_value = Column(String(120), nullable=True)
    reason = Column(Text, nullable=True)
    actor = Column(String(120), nullable=False, default="Developer")
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    __table_args__ = (Index("idx_pricing_logs_project_created", project_id, created_at),)

