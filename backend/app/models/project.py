from datetime import datetime, timezone
from sqlalchemy import JSON, Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="RESTRICT"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    category = Column(String(80), nullable=False, default="Web Application")
    description = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, default="active", index=True)
    tech_stack = Column(JSON, nullable=False, default=dict)
    currency = Column(String(10), nullable=False, default="INR")
    payment_type = Column(String(30), nullable=False, default="milestone")
    template_id = Column(Integer, ForeignKey("feature_templates.id", ondelete="SET NULL"), nullable=True, index=True)
    pricing_mode = Column(String(20), nullable=False, default="standard")
    default_budget = Column(Numeric(12, 2), nullable=False, default=0)
    negotiated_budget = Column(Numeric(12, 2), nullable=False, default=0)
    discount_amount = Column(Numeric(12, 2), nullable=False, default=0)
    other_charges = Column(Numeric(12, 2), nullable=False, default=0)
    client_agreed_budget = Column(Numeric(12, 2), nullable=True)
    total_budget = Column(Numeric(12, 2), nullable=False, default=0)
    start_date = Column(Date, nullable=True)
    expected_delivery_date = Column(Date, nullable=True)
    allow_client_requests = Column(Boolean, nullable=False, default=True)
    allow_client_task_visibility = Column(Boolean, nullable=False, default=True)
    enable_payment_tracking = Column(Boolean, nullable=False, default=True)
    enable_progress_sharing = Column(Boolean, nullable=False, default=True)
    include_itemized_in_client_view = Column(Boolean, nullable=False, default=True)
    archived_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    client = relationship("Client", back_populates="projects")
    features = relationship("ProjectFeature", back_populates="project", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="project", cascade="all, delete-orphan")
    milestones = relationship("Milestone", back_populates="project", cascade="all, delete-orphan")
    payments = relationship("Payment", back_populates="project", cascade="all, delete-orphan")
    invoices = relationship("Invoice", back_populates="project", cascade="all, delete-orphan")
    client_requests = relationship("ClientRequest", back_populates="project", cascade="all, delete-orphan")
    feedback_items = relationship("ClientFeedback", back_populates="project", cascade="all, delete-orphan")
    share_tokens = relationship("ProjectShareToken", back_populates="project", cascade="all, delete-orphan")
    activity_logs = relationship("ActivityLog", back_populates="project", cascade="all, delete-orphan")
    idea = relationship("ProjectIdea", back_populates="project", uselist=False, cascade="all, delete-orphan")
    idea_notes = relationship("ProjectIdeaNote", back_populates="project", cascade="all, delete-orphan")
    idea_links = relationship("ProjectIdeaLink", back_populates="project", cascade="all, delete-orphan")
    idea_images = relationship("ProjectIdeaImage", back_populates="project", cascade="all, delete-orphan")

    __table_args__ = (Index("idx_projects_created_at", created_at),)

