from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.security import verify_razorpay_signature
from app.db.session import get_db
from app.models.milestone import Milestone
from app.models.payment import Invoice, Payment
from app.schemas.buildflow import (
    InvoiceCreateRequest,
    InvoiceResponse,
    PaymentCreate,
    PaymentResponse,
    RazorpayIntentResponse,
    RazorpayVerifyRequest,
    RecordPaymentRequest,
)
from app.services.buildflow import (
    effective_payment_status,
    generate_invoice_number,
    get_project_or_404,
    log_activity,
    serialize_invoice,
    serialize_payment,
    utcnow_naive,
)

router = APIRouter()


@router.get("/payments")
def list_payments(
    project_id: Optional[int] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    limit: Optional[int] = Query(None, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(Payment).options(joinedload(Payment.project))
    if project_id is not None:
        query = query.filter(Payment.project_id == project_id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            Payment.title.ilike(term) | Payment.transaction_ref.ilike(term)
        )

    rows = query.order_by(desc(Payment.created_at), desc(Payment.id)).all()
    items = [serialize_payment(p) for p in rows]
    if status_filter and status_filter != "all":
        items = [item for item in items if item.status == status_filter]

    total = len(items)
    total_value = sum(item.amount_due for item in items if item.status != "cancelled")
    received_amount = sum(item.amount_paid for item in items if item.status != "cancelled")
    overdue_amount = sum(
        max(0.0, item.amount_due - item.amount_paid)
        for item in items
        if item.status == "overdue"
    )
    pending_amount = sum(
        max(0.0, item.amount_due - item.amount_paid)
        for item in items
        if item.status in ("pending", "partial")
    )

    page_items = items[offset : offset + limit] if limit is not None else items[offset:]
    return {
        "items": page_items,
        "total": total,
        "summary": {
            "total_value": round(total_value, 2),
            "amount_received": round(received_amount, 2),
            "pending_amount": round(pending_amount, 2),
            "overdue_amount": round(overdue_amount, 2),
        },
    }


@router.post(
    "/projects/{project_id}/payments",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_payment_entry(
    project_id: int, payload: PaymentCreate, db: Session = Depends(get_db)
):
    project = get_project_or_404(db, project_id)
    if payload.milestone_id is not None:
        ms = (
            db.query(Milestone)
            .filter(Milestone.id == payload.milestone_id, Milestone.project_id == project_id)
            .first()
        )
        if ms is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")

    if payload.amount_paid > payload.amount_due:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="amount_paid cannot exceed amount_due.",
        )

    payment = Payment(
        project_id=project.id,
        milestone_id=payload.milestone_id,
        title=payload.title.strip(),
        payment_kind=payload.payment_kind,
        amount_due=payload.amount_due,
        amount_paid=payload.amount_paid,
        due_date=payload.due_date,
        paid_at=utcnow_naive() if payload.amount_paid > 0 else None,
        method=payload.method,
        provider="manual",
        transaction_ref=payload.transaction_ref,
        notes=payload.notes,
        status="pending",
    )
    payment.status = effective_payment_status(payment)
    db.add(payment)
    db.flush()

    log_activity(
        db,
        project_id=project.id,
        event_type="payment",
        title=f"Payment schedule added: {payment.title}",
        description=f"Amount due: {project.currency} {float(payment.amount_due):,.0f}",
        entity_type="payment",
        entity_id=payment.id,
    )
    db.commit()
    db.refresh(payment)
    return serialize_payment(payment)


@router.post("/payments/{payment_id}/record", response_model=PaymentResponse)
def record_manual_payment(
    payment_id: int, payload: RecordPaymentRequest, db: Session = Depends(get_db)
):
    payment = db.query(Payment).filter(Payment.id == payment_id).first()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment record not found")

    if payload.method == "razorpay":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Online Razorpay payments require verified provider confirmation via /razorpay-verify.",
        )

    new_paid = Decimal(str(payment.amount_paid or 0)) + Decimal(str(payload.amount))
    due = Decimal(str(payment.amount_due))
    if new_paid > due:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Recorded amount exceeds remaining balance ({float(due - Decimal(str(payment.amount_paid or 0))):.2f}).",
        )

    payment.amount_paid = new_paid
    payment.method = payload.method
    payment.provider = "manual"
    if payload.transaction_ref:
        payment.transaction_ref = payload.transaction_ref
    if payload.notes:
        payment.notes = payload.notes
    payment.paid_at = payload.paid_at or utcnow_naive()
    payment.status = effective_payment_status(payment)

    log_activity(
        db,
        project_id=payment.project_id,
        event_type="payment",
        title=f"Payment recorded: {payment.project.currency if payment.project else 'INR'} {float(payload.amount):,.0f} ({payment.title})",
        description=f"Method: {payment.method} · Ref: {payment.transaction_ref or 'N/A'}",
        entity_type="payment",
        entity_id=payment.id,
    )
    db.commit()
    db.refresh(payment)
    return serialize_payment(payment)


@router.post("/payments/{payment_id}/razorpay-intent", response_model=RazorpayIntentResponse)
def prepare_razorpay_intent(payment_id: int, db: Session = Depends(get_db)):
    payment = db.query(Payment).filter(Payment.id == payment_id).first()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment record not found")

    remaining = max(Decimal("0"), Decimal(str(payment.amount_due)) - Decimal(str(payment.amount_paid or 0)))
    amount_paise = int(remaining * 100)
    currency = payment.project.currency if payment.project else "INR"
    configured = bool(settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET)

    if not configured:
        return RazorpayIntentResponse(
            payment_id=payment.id,
            configured=False,
            provider="razorpay",
            order_id=None,
            amount_paise=amount_paise,
            currency=currency,
            key_id=None,
            message="Razorpay credentials are not configured on the server. Record UPI/bank transfer manually or configure Razorpay keys to verify online payments.",
        )

    return RazorpayIntentResponse(
        payment_id=payment.id,
        configured=True,
        provider="razorpay",
        order_id=payment.provider_order_id,
        amount_paise=amount_paise,
        currency=currency,
        key_id=settings.RAZORPAY_KEY_ID,
        message="Razorpay provider configured. Submit verified payment signature to /razorpay-verify to mark paid.",
    )


@router.post("/payments/{payment_id}/razorpay-verify", response_model=PaymentResponse)
def verify_razorpay_payment(
    payment_id: int, payload: RazorpayVerifyRequest, db: Session = Depends(get_db)
):
    payment = db.query(Payment).filter(Payment.id == payment_id).first()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment record not found")

    if not settings.RAZORPAY_KEY_SECRET:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Razorpay verification secret is not configured; online payment cannot be confirmed.",
        )

    is_valid = verify_razorpay_signature(
        payload.provider_order_id,
        payload.provider_payment_id,
        payload.provider_signature,
        settings.RAZORPAY_KEY_SECRET,
    )
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Razorpay payment signature. Payment remains unpaid.",
        )

    new_paid = Decimal(str(payment.amount_paid or 0)) + Decimal(str(payload.amount))
    if new_paid > Decimal(str(payment.amount_due)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Verified amount exceeds remaining payment balance.",
        )

    payment.amount_paid = new_paid
    payment.method = "razorpay"
    payment.provider = "razorpay"
    payment.provider_order_id = payload.provider_order_id
    payment.provider_payment_id = payload.provider_payment_id
    payment.transaction_ref = payload.provider_payment_id
    payment.provider_signature_verified = True
    payment.paid_at = utcnow_naive()
    payment.status = effective_payment_status(payment)

    log_activity(
        db,
        project_id=payment.project_id,
        event_type="payment",
        title=f"Verified Razorpay payment: {float(payload.amount):,.0f} ({payment.title})",
        description=f"Payment ID: {payload.provider_payment_id}",
        entity_type="payment",
        entity_id=payment.id,
    )
    db.commit()
    db.refresh(payment)
    return serialize_payment(payment)


@router.post(
    "/payments/{payment_id}/invoice",
    response_model=InvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_invoice_for_payment(
    payment_id: int,
    payload: Optional[InvoiceCreateRequest] = None,
    db: Session = Depends(get_db),
):
    payment = db.query(Payment).filter(Payment.id == payment_id).first()
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment record not found")

    project = payment.project
    computed_status = effective_payment_status(payment)
    inv_status = "paid" if computed_status == "paid" else "issued"
    inv_amount = payment.amount_paid if computed_status == "paid" else payment.amount_due

    invoice = Invoice(
        project_id=payment.project_id,
        payment_id=payment.id,
        invoice_number=generate_invoice_number(db),
        amount=inv_amount,
        currency=project.currency if project else "INR",
        status=inv_status,
        issued_at=utcnow_naive(),
        due_date=payment.due_date,
        paid_at=payment.paid_at if inv_status == "paid" else None,
        line_items=[
            {
                "description": payment.title,
                "kind": payment.payment_kind,
                "amount_due": float(payment.amount_due),
                "amount_paid": float(payment.amount_paid or 0),
                "transaction_ref": payment.transaction_ref,
            }
        ],
        notes=payload.notes if payload else payment.notes,
    )
    db.add(invoice)
    db.flush()

    log_activity(
        db,
        project_id=payment.project_id,
        event_type="invoice",
        title=f"Invoice generated: {invoice.invoice_number}",
        description=f"Amount: {invoice.currency} {float(invoice.amount):,.0f} · Status: {invoice.status}",
        entity_type="invoice",
        entity_id=invoice.id,
    )
    db.commit()
    db.refresh(invoice)
    return serialize_invoice(invoice)


@router.get("/invoices", response_model=list[InvoiceResponse])
def list_invoices(project_id: Optional[int] = Query(None), db: Session = Depends(get_db)):
    query = db.query(Invoice)
    if project_id is not None:
        query = query.filter(Invoice.project_id == project_id)
    rows = query.order_by(desc(Invoice.issued_at), desc(Invoice.id)).all()
    return [serialize_invoice(inv) for inv in rows]


@router.get("/invoices/{invoice_id}", response_model=InvoiceResponse)
def get_invoice(invoice_id: int, db: Session = Depends(get_db)):
    inv = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found")
    return serialize_invoice(inv)

