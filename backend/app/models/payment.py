from datetime import datetime, timezone
from sqlalchemy import JSON, Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Payment(Base):
    __tablename__ = "payments"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    milestone_id = Column(Integer, ForeignKey("milestones.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(160), nullable=False)
    payment_kind = Column(String(30), nullable=False, default="milestone")
    amount_due = Column(Numeric(12, 2), nullable=False)
    amount_paid = Column(Numeric(12, 2), nullable=False, default=0)
    due_date = Column(Date, nullable=True)
    paid_at = Column(DateTime, nullable=True)
    method = Column(String(40), nullable=True)
    provider = Column(String(40), nullable=False, default="manual")
    transaction_ref = Column(String(120), nullable=True)
    provider_order_id = Column(String(120), nullable=True)
    provider_payment_id = Column(String(120), nullable=True)
    provider_signature_verified = Column(Boolean, nullable=False, default=False)
    status = Column(String(30), nullable=False, default="pending", index=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="payments")
    milestone = relationship("Milestone", back_populates="payments")
    invoices = relationship("Invoice", back_populates="payment")

    __table_args__ = (Index("idx_payments_project_status", project_id, status),)


class Invoice(Base):
    __tablename__ = "invoices"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    payment_id = Column(Integer, ForeignKey("payments.id", ondelete="SET NULL"), nullable=True, index=True)
    invoice_number = Column(String(60), unique=True, nullable=False, index=True)
    amount = Column(Numeric(12, 2), nullable=False)
    currency = Column(String(10), nullable=False, default="INR")
    status = Column(String(30), nullable=False, default="issued")
    issued_at = Column(DateTime, nullable=False, default=_utcnow)
    due_date = Column(Date, nullable=True)
    paid_at = Column(DateTime, nullable=True)
    line_items = Column(JSON, nullable=False, default=list)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    project = relationship("Project", back_populates="invoices")
    payment = relationship("Payment", back_populates="invoices")

