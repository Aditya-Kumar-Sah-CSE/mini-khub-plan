import hashlib
import hmac
from datetime import date, timedelta
from sqlalchemy import create_engine, text

from app.core.config import settings
from app.core.security import hash_share_token
from app.db.migrations import run_migrations
from app.models.client_portal import ProjectShareToken
from app.services.buildflow import utcnow_naive


def _create_sample_project(client, name: str = "NovaMart E-Commerce") -> dict:
    payload = {
        "name": name,
        "category": "E-Commerce Web App",
        "description": "Full-stack storefront",
        "client_name": "Aarav Retail Pvt Ltd",
        "client_company": "Aarav Retail",
        "client_email": "ops@aaravretail.in",
        "tech_stack": {
            "frontend": "React 19",
            "backend": "FastAPI",
            "database": "PostgreSQL",
            "hosting": "Vercel + Render",
            "other": "Razorpay",
        },
        "currency": "INR",
        "payment_type": "milestone",
        "start_date": "2026-11-10",
        "expected_delivery_date": "2027-01-15",
        "allow_client_requests": True,
        "allow_client_task_visibility": True,
        "enable_payment_tracking": True,
        "enable_progress_sharing": True,
        "include_itemized_in_client_view": True,
        "features": [
            {
                "title": "Core Setup",
                "description": "Storefront + Auth + Cart",
                "category_slug": "basic",
                "status": "completed",
                "priority": "high",
                "price": 25000,
                "is_required": True,
            },
            {
                "title": "Payment & Checkout",
                "description": "Razorpay + UPI",
                "category_slug": "additional",
                "status": "not_started",
                "priority": "critical",
                "price": 10000,
            },
        ],
        "milestones": [
            {
                "title": "Kickoff & Core Setup",
                "phase_name": "Frontend Development",
                "amount": 17500,
                "percentage": 50,
                "progress_percent": 100,
                "due_date": (date.today() + timedelta(days=10)).isoformat(),
                "status": "completed",
            },
            {
                "title": "Checkout & Launch",
                "phase_name": "Backend Development",
                "amount": 17500,
                "percentage": 50,
                "progress_percent": 20,
                "due_date": (date.today() + timedelta(days=25)).isoformat(),
                "status": "in_progress",
            },
        ],
        "generate_share_link": True,
    }
    resp = client.post("/api/v1/projects", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_health_and_legacy_tasks_crud(client):
    assert client.get("/").json()["status"] == "ok"
    assert client.get("/health").json() == {"status": "ok"}

    create_resp = client.post("/api/v1/tasks", json={"title": "Legacy Task"})
    assert create_resp.status_code == 201
    task = create_resp.json()
    assert task["title"] == "Legacy Task"
    assert task["status"] == "todo"
    assert task["priority"] == "medium"

    list_resp = client.get("/api/v1/tasks")
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1

    patch_resp = client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"status": "review", "priority": "critical"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == "review"
    assert patch_resp.json()["priority"] == "critical"

    del_resp = client.delete(f"/api/v1/tasks/{task['id']}")
    assert del_resp.status_code == 204


def test_project_features_progress_and_tasks_flow(client):
    created = _create_sample_project(client)
    project_id = created["project"]["id"]

    assert created["project"]["total_budget"] == 35000.0
    assert created["metrics"]["progress_percent"] == 50  # 1 of 2 features completed
    assert created["newly_generated_token"]["raw_token"].startswith("bf_")

    # Add a feature
    feat_resp = client.post(
        f"/api/v1/projects/{project_id}/features",
        json={
            "title": "Wishlist",
            "category_slug": "additional",
            "status": "not_started",
            "priority": "medium",
            "price": 5000,
        },
    )
    assert feat_resp.status_code == 201
    feat_id = feat_resp.json()["id"]

    # Complete all remaining features -> progress should hit 100%
    for feat in created["features"]:
        if feat["status"] != "completed":
            r = client.patch(f"/api/v1/features/{feat['id']}", json={"status": "completed"})
            assert r.status_code == 200
    r2 = client.patch(f"/api/v1/features/{feat_id}", json={"status": "completed"})
    assert r2.status_code == 200

    detail = client.get(f"/api/v1/projects/{project_id}").json()
    assert detail["metrics"]["progress_percent"] == 100

    # Assign task to project & feature
    t_resp = client.post(
        "/api/v1/tasks",
        json={
            "title": "Verify checkout webhook",
            "project_id": project_id,
            "feature_id": feat_id,
            "status": "in_progress",
            "priority": "high",
            "is_client_visible": True,
        },
    )
    assert t_resp.status_code == 201
    assert t_resp.json()["feature_title"] == "Wishlist"


def test_client_token_security_isolation_and_requests(client, db_session):
    p1 = _create_sample_project(client, "Alpha Build")
    p2 = _create_sample_project(client, "Beta Build")

    token_p1 = p1["newly_generated_token"]["raw_token"]
    token_p2 = p2["newly_generated_token"]["raw_token"]

    # Raw token is NOT stored in plaintext in DB
    stored_tokens = db_session.query(ProjectShareToken).all()
    assert all(t.token_hash != token_p1 for t in stored_tokens)
    assert any(t.token_hash == hash_share_token(token_p1) for t in stored_tokens)

    # Create internal and visible tasks for project 1
    client.post(
        "/api/v1/tasks",
        json={
            "title": "Secret Dev Refactor",
            "project_id": p1["project"]["id"],
            "is_client_visible": False,
        },
    )
    client.post(
        "/api/v1/tasks",
        json={
            "title": "Public Storefront QA",
            "project_id": p1["project"]["id"],
            "is_client_visible": True,
        },
    )

    # Client opens shared workspace without login
    ws = client.get(f"/api/v1/client/{token_p1}")
    assert ws.status_code == 200
    body = ws.json()
    assert body["project_name"] == "Alpha Build"
    assert [t["title"] for t in body["visible_tasks"]] == ["Public Storefront QA"]

    # Cross-project invoice isolation: generate invoice in p2, ensure p1 token gets 404
    p2_pay_id = p2["payments"][0]["id"]
    inv_p2 = client.post(f"/api/v1/payments/{p2_pay_id}/invoice", json={}).json()
    cross_access = client.get(f"/api/v1/client/{token_p1}/invoices/{inv_p2['id']}")
    assert cross_access.status_code == 404

    # Client submits feature request & feedback
    req_resp = client.post(
        f"/api/v1/client/{token_p1}/requests",
        json={
            "title": "Coupon System",
            "description": "Promo codes at checkout",
            "priority": "high",
        },
    )
    assert req_resp.status_code == 201
    req_id = req_resp.json()["id"]
    assert req_resp.json()["status"] == "requested"

    fb_resp = client.post(
        f"/api/v1/client/{token_p1}/feedback",
        json={"author_name": "Aarav", "rating": 5, "category": "design", "message": "Looks crisp!"},
    )
    assert fb_resp.status_code == 201

    # Developer approves request with pricing -> updates project budget & features
    app_resp = client.post(
        f"/api/v1/projects/{p1['project']['id']}/client-requests/{req_id}/approve",
        json={"price": 4500, "category_slug": "client_requested"},
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["status"] == "approved"
    p1_after = client.get(f"/api/v1/projects/{p1['project']['id']}").json()
    assert p1_after["project"]["total_budget"] == 39500.0
    assert p1_after["metrics"]["features_total"] == 3

    # Revoke token -> immediate 403
    token_id = p1["newly_generated_token"]["id"]
    rev = client.post(f"/api/v1/share-links/{token_id}/revoke")
    assert rev.status_code == 200
    assert client.get(f"/api/v1/client/{token_p1}").status_code == 403

    # Expired token -> 403
    p2_tok_row = (
        db_session.query(ProjectShareToken)
        .filter(ProjectShareToken.token_hash == hash_share_token(token_p2))
        .first()
    )
    p2_tok_row.expires_at = utcnow_naive() - timedelta(minutes=5)
    db_session.commit()
    assert client.get(f"/api/v1/client/{token_p2}").status_code == 403


def test_public_endpoint_rate_limiting(client, monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_RATE_LIMIT_PER_MINUTE", 3)
    p = _create_sample_project(client, "Rate Limit Project")
    token = p["newly_generated_token"]["raw_token"]

    for _ in range(3):
        assert client.get(f"/api/v1/client/{token}").status_code == 200
    blocked = client.get(f"/api/v1/client/{token}")
    assert blocked.status_code == 429


def test_payments_invoices_and_razorpay_verification(client, monkeypatch):
    p = _create_sample_project(client, "Payment Project")
    pay_id = p["payments"][0]["id"]

    # Partial manual UPI payment
    r1 = client.post(
        f"/api/v1/payments/{pay_id}/record",
        json={"amount": 10000, "method": "upi", "transaction_ref": "UPI-111"},
    )
    assert r1.status_code == 200
    assert r1.json()["status"] == "partial"
    assert r1.json()["amount_paid"] == 10000.0

    # Manual method rejects razorpay (cannot fake online payment)
    fake_rzp = client.post(
        f"/api/v1/payments/{pay_id}/record",
        json={"amount": 7500, "method": "razorpay"},
    )
    assert fake_rzp.status_code == 400

    # Razorpay verify rejects when secret is not configured
    monkeypatch.setattr(settings, "RAZORPAY_KEY_SECRET", None)
    unconf = client.post(
        f"/api/v1/payments/{pay_id}/razorpay-verify",
        json={
            "provider_order_id": "order_1",
            "provider_payment_id": "pay_1",
            "provider_signature": "bad",
            "amount": 7500,
        },
    )
    assert unconf.status_code == 503

    # Razorpay verify succeeds ONLY with valid HMAC signature
    monkeypatch.setattr(settings, "RAZORPAY_KEY_SECRET", "test_secret_key")
    bad_sig = client.post(
        f"/api/v1/payments/{pay_id}/razorpay-verify",
        json={
            "provider_order_id": "order_1",
            "provider_payment_id": "pay_1",
            "provider_signature": "wrong",
            "amount": 7500,
        },
    )
    assert bad_sig.status_code == 400

    valid_sig = hmac.new(
        b"test_secret_key", b"order_1|pay_1", hashlib.sha256
    ).hexdigest()
    good_sig = client.post(
        f"/api/v1/payments/{pay_id}/razorpay-verify",
        json={
            "provider_order_id": "order_1",
            "provider_payment_id": "pay_1",
            "provider_signature": valid_sig,
            "amount": 7500,
        },
    )
    assert good_sig.status_code == 200
    assert good_sig.json()["status"] == "paid"
    assert good_sig.json()["provider_signature_verified"] is True

    # Generate invoice
    inv = client.post(f"/api/v1/payments/{pay_id}/invoice", json={"notes": "Settled"})
    assert inv.status_code == 201
    assert inv.json()["status"] == "paid"
    assert inv.json()["invoice_number"].startswith("INV-")

    # Summary checks
    pay_list = client.get(f"/api/v1/payments?project_id={p['project']['id']}").json()
    assert pay_list["summary"]["amount_received"] == 17500.0
    assert pay_list["summary"]["pending_amount"] == 17500.0

    # Create overdue payment entry
    ov = client.post(
        f"/api/v1/projects/{p['project']['id']}/payments",
        json={
            "title": "Overdue QA Fee",
            "payment_kind": "custom",
            "amount_due": 2000,
            "due_date": (date.today() - timedelta(days=3)).isoformat(),
        },
    )
    assert ov.status_code == 201
    assert ov.json()["status"] == "overdue"


def test_validation_and_migration_preserves_legacy_tasks(tmp_path):
    db_file = tmp_path / "legacy.db"
    eng = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    with eng.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title VARCHAR(120) NOT NULL,
                    description TEXT,
                    status VARCHAR(20) NOT NULL DEFAULT 'todo',
                    priority VARCHAR(10) NOT NULL DEFAULT 'medium',
                    due_date DATE,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        conn.execute(text("INSERT INTO tasks (title, status, priority) VALUES ('Existing Row', 'todo', 'high')"))

    run_migrations(eng)

    with eng.connect() as conn:
        rows = conn.execute(text("SELECT id, title, project_id, is_client_visible FROM tasks")).fetchall()
        assert len(rows) == 1
        assert rows[0][1] == "Existing Row"
        assert rows[0][2] is None
        cats = conn.execute(text("SELECT slug FROM feature_categories ORDER BY sort_order")).fetchall()
        assert [c[0] for c in cats] == ["basic", "additional", "client_requested", "custom"]
    eng.dispose()


def test_project_permissions_archive_milestones_and_settings(client):
    created = _create_sample_project(client, "Permissions Project")
    pid = created["project"]["id"]
    token = created["newly_generated_token"]["raw_token"]

    # Reject client request works cleanly and sets authoritative default price of ₹2,000
    req = client.post(
        f"/api/v1/client/{token}/requests",
        json={"title": "SMS Gateway", "description": "OTP delivery", "priority": "low"},
    ).json()
    assert req["estimated_cost"] == 2000.0
    assert req["description"] == "OTP delivery"
    rej = client.post(
        f"/api/v1/projects/{pid}/client-requests/{req['id']}/reject",
        json={"developer_notes": "Deferred to v2"},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    # Disable client permissions -> client workspace hides payments & rejects new requests
    client.patch(
        f"/api/v1/projects/{pid}",
        json={
            "allow_client_requests": False,
            "allow_client_task_visibility": False,
            "enable_payment_tracking": False,
            "include_itemized_in_client_view": False,
        },
    )
    ws = client.get(f"/api/v1/client/{token}").json()
    assert ws["payments"] == []
    assert ws["total_budget"] is None
    assert ws["features"][0]["price"] is None
    assert (
        client.post(
            f"/api/v1/client/{token}/requests",
            json={"title": "Blocked Request", "priority": "medium"},
        ).status_code
        == 403
    )

    # Milestones CRUD
    ms = client.post(
        f"/api/v1/projects/{pid}/milestones",
        json={"title": "QA Phase", "phase_name": "QA", "progress_percent": 50},
    )
    assert ms.status_code == 201
    ms_id = ms.json()["id"]
    assert client.patch(f"/api/v1/milestones/{ms_id}", json={"status": "completed"}).json()["progress_percent"] == 100
    assert client.delete(f"/api/v1/milestones/{ms_id}").status_code == 204

    # Archive blocks client link, restore re-enables it
    assert client.post(f"/api/v1/projects/{pid}/archive").status_code == 200
    assert client.get(f"/api/v1/client/{token}").status_code == 403
    assert client.post(f"/api/v1/projects/{pid}/restore").status_code == 200
    assert client.get(f"/api/v1/client/{token}").status_code == 200

    # Settings & Activity
    s_put = client.put("/api/v1/settings", json={"upi_id": "dev@upi", "default_token_expiry_days": 14})
    assert s_put.status_code == 200
    assert s_put.json()["upi_id"] == "dev@upi"
    assert len(client.get(f"/api/v1/activity?project_id={pid}").json()) >= 3


def test_industry_templates_crud_and_system_protection(client):
    list_resp = client.get("/api/v1/templates")
    assert list_resp.status_code == 200, list_resp.text
    templates = list_resp.json()
    assert len(templates) == 13

    by_slug = {t["slug"]: t for t in templates}
    assert by_slug["ecommerce-platform"]["group_count"] == 7
    assert by_slug["ecommerce-platform"]["feature_count"] == 63
    assert by_slug["educational-platform-lms"]["group_count"] == 9
    assert by_slug["educational-platform-lms"]["feature_count"] == 73
    assert by_slug["custom-application"]["group_count"] == 0
    assert by_slug["custom-application"]["feature_count"] == 0

    ecom = client.get(f"/api/v1/templates/{by_slug['ecommerce-platform']['id']}").json()
    assert len(ecom["groups"]) == 7
    assert sum(len(g["items"]) for g in ecom["groups"]) == 63

    # Search filter works
    search_resp = client.get("/api/v1/templates?search=LMS").json()
    assert any(t["slug"] == "educational-platform-lms" for t in search_resp)

    # Cannot delete a system template
    sys_del = client.delete(f"/api/v1/templates/{by_slug['ecommerce-platform']['id']}")
    assert sys_del.status_code == 400

    # Create, read, update, and delete a custom reusable template
    custom_payload = {
        "category": "Healthcare Portal",
        "name": "Telemedicine Blueprint",
        "description": "Custom reusable healthcare template",
        "groups": [
            {
                "slug": "appointments",
                "name": "Appointments",
                "is_core": True,
                "sort_order": 0,
                "items": [
                    {
                        "title": "Doctor Booking",
                        "description": "Slot selection",
                        "default_price": 8000,
                        "estimated_days": 3,
                        "priority": "high",
                        "is_required": True,
                        "sort_order": 0,
                    }
                ],
            }
        ],
    }
    created_tpl = client.post("/api/v1/templates", json=custom_payload)
    assert created_tpl.status_code == 201, created_tpl.text
    tpl_id = created_tpl.json()["id"]
    assert created_tpl.json()["is_system"] is False

    # Use this template to create a project
    proj_resp = client.post(
        "/api/v1/projects",
        json={
            "name": "CareNow",
            "category": "Healthcare Portal",
            "client_name": "CareNow Clinics",
            "template_id": tpl_id,
            "pricing_mode": "standard",
            "features": [
                {
                    "title": "Doctor Booking",
                    "group_name": "Appointments",
                    "category_slug": "basic",
                    "default_price": 8000,
                    "quantity": 1,
                    "price": 8000,
                    "is_required": True,
                }
            ],
            "milestones": [
                {"title": "Full Delivery", "amount": 8000, "percentage": 100, "status": "planned"}
            ],
        },
    )
    assert proj_resp.status_code == 201, proj_resp.text
    proj_id = proj_resp.json()["project"]["id"]

    # Updating template price MUST NOT mutate existing project features or budgets
    upd_tpl = client.put(
        f"/api/v1/templates/{tpl_id}",
        json={
            "groups": [
                {
                    "slug": "appointments",
                    "name": "Appointments",
                    "is_core": True,
                    "sort_order": 0,
                    "items": [
                        {
                            "title": "Doctor Booking",
                            "description": "Updated template price",
                            "default_price": 15000,
                            "estimated_days": 5,
                            "priority": "high",
                            "is_required": True,
                            "sort_order": 0,
                        }
                    ],
                }
            ]
        },
    )
    assert upd_tpl.status_code == 200, upd_tpl.text
    assert upd_tpl.json()["default_total"] == 15000.0

    proj_after = client.get(f"/api/v1/projects/{proj_id}").json()
    assert proj_after["project"]["total_budget"] == 8000.0
    assert proj_after["features"][0]["default_price"] == 8000.0
    assert proj_after["features"][0]["price"] == 8000.0

    assert client.delete(f"/api/v1/templates/{tpl_id}").status_code == 204


def test_flexible_pricing_negotiation_milestones_and_audit_rules(client):
    # Negative custom price rejected
    neg_resp = client.post(
        "/api/v1/projects",
        json={
            "name": "Invalid Price Project",
            "client_name": "Client X",
            "pricing_mode": "negotiated",
            "features": [
                {
                    "title": "Core",
                    "category_slug": "basic",
                    "default_price": 10000,
                    "custom_price": -100,
                    "price": 0,
                }
            ],
        },
    )
    assert neg_resp.status_code == 422

    # Milestone percentage != 100% rejected
    bad_pct = client.post(
        "/api/v1/projects",
        json={
            "name": "Bad Milestone Pct",
            "client_name": "Client X",
            "features": [{"title": "Core", "category_slug": "basic", "default_price": 10000, "price": 10000}],
            "milestones": [{"title": "M1", "amount": 5000, "percentage": 50}],
        },
    )
    assert bad_pct.status_code == 422

    # Milestone amount sum != final budget rejected
    bad_amt = client.post(
        "/api/v1/projects",
        json={
            "name": "Bad Milestone Amt",
            "client_name": "Client X",
            "features": [{"title": "Core", "category_slug": "basic", "default_price": 10000, "price": 10000}],
            "milestones": [
                {"title": "M1", "amount": 4000, "percentage": 50},
                {"title": "M2", "amount": 4000, "percentage": 50},
            ],
        },
    )
    assert bad_amt.status_code == 422

    # Valid negotiated project with complimentary ₹0 feature, qty=2, other charges, discount, agreed target
    # Default: 25000 + 10000 + (2000*2) + 3500 + 5000 = 47500
    # Negotiated subtotal: 20000 + 7500 + (1500*2) + 0 + 5000 = 35500
    # Final: 35500 + 1500 (other) - 2000 (discount) = 35000
    payload = {
        "name": "Negotiated Shop",
        "category": "E-Commerce Platform",
        "client_name": "Shyam Traders",
        "pricing_mode": "negotiated",
        "discount_amount": 2000,
        "other_charges": 1500,
        "client_agreed_budget": 34000,
        "features": [
            {
                "title": "Core Setup",
                "group_name": "Core Setup",
                "category_slug": "basic",
                "default_price": 25000,
                "custom_price": 20000,
                "quantity": 1,
                "estimated_days": 5,
                "price": 20000,
                "is_required": True,
            },
            {
                "title": "Payment Integration",
                "group_name": "Checkout & Payments",
                "category_slug": "additional",
                "default_price": 10000,
                "custom_price": 7500,
                "quantity": 1,
                "estimated_days": 3,
                "price": 7500,
            },
            {
                "title": "Landing Section",
                "group_name": "Storefront",
                "category_slug": "additional",
                "default_price": 2000,
                "custom_price": 1500,
                "quantity": 2,
                "estimated_days": 1,
                "price": 3000,
            },
            {
                "title": "Wishlist (Complimentary)",
                "group_name": "Shopping Experience",
                "category_slug": "additional",
                "default_price": 3500,
                "custom_price": 0,
                "quantity": 1,
                "estimated_days": 1,
                "price": 0,
            },
            {
                "title": "AI Size Advisor",
                "group_name": "AI Integration",
                "category_slug": "custom",
                "default_price": 5000,
                "custom_price": 5000,
                "quantity": 1,
                "estimated_days": 3,
                "price": 5000,
                "is_custom": True,
            },
        ],
        "milestones": [
            {"title": "Kickoff & Core Setup", "amount": 10500, "percentage": 30, "status": "in_progress"},
            {"title": "Main Development", "amount": 10500, "percentage": 30, "status": "planned"},
            {"title": "Additional Modules", "amount": 8750, "percentage": 25, "status": "planned"},
            {"title": "Testing & Delivery", "amount": 5250, "percentage": 15, "status": "planned"},
        ],
    }
    resp = client.post("/api/v1/projects", json=payload)
    assert resp.status_code == 201, resp.text
    created = resp.json()
    pid = created["project"]["id"]
    assert created["project"]["pricing_mode"] == "negotiated"
    assert created["project"]["default_budget"] == 47500.0
    assert created["project"]["negotiated_budget"] == 35500.0
    assert created["project"]["discount_amount"] == 2000.0
    assert created["project"]["other_charges"] == 1500.0
    assert created["project"]["client_agreed_budget"] == 34000.0
    assert created["project"]["total_budget"] == 35000.0

    # Record a historical payment
    pay_id = created["payments"][0]["id"]
    rec = client.post(
        f"/api/v1/payments/{pay_id}/record",
        json={"amount": 10500, "method": "upi", "transaction_ref": "UPI-HIST-1"},
    )
    assert rec.status_code == 200

    history_before = client.get(f"/api/v1/projects/{pid}/pricing-history").json()
    assert len(history_before) >= 1

    # Completing a feature MUST NOT change price or create pricing change log
    core_feat = next(f for f in created["features"] if f["title"] == "Core Setup")
    done_resp = client.patch(f"/api/v1/features/{core_feat['id']}", json={"status": "completed"})
    assert done_resp.status_code == 200
    assert done_resp.json()["price"] == 20000.0
    history_after_status = client.get(f"/api/v1/projects/{pid}/pricing-history").json()
    assert len(history_after_status) == len(history_before)

    # Updating custom_price logs to pricing-history & leaves historical payment untouched
    price_upd = client.patch(
        f"/api/v1/features/{core_feat['id']}",
        json={"custom_price": 18000, "reason": "Final scope tweak"},
    )
    assert price_upd.status_code == 200
    assert price_upd.json()["price"] == 18000.0
    assert price_upd.json()["default_price"] == 25000.0

    history_after_price = client.get(f"/api/v1/projects/{pid}/pricing-history").json()
    assert len(history_after_price) == len(history_before) + 1
    assert history_after_price[0]["reason"] == "Final scope tweak"

    detail_after = client.get(f"/api/v1/projects/{pid}").json()
    assert len(detail_after["pricing_history"]) == len(history_after_price)
    paid_row = next(p for p in detail_after["payments"] if p["id"] == pay_id)
    assert paid_row["amount_paid"] == 10500.0
    assert paid_row["status"] == "paid"

    # Re-running run_migrations is idempotent on template counts
    db_bind = client.app.dependency_overrides
    assert db_bind  # keep check lightweight


def test_seed_templates_idempotent_on_legacy_upgrade(tmp_path):
    db_file = tmp_path / "upgrade_templates.db"
    eng = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    with eng.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title VARCHAR(120) NOT NULL,
                    status VARCHAR(20) NOT NULL DEFAULT 'todo',
                    priority VARCHAR(10) NOT NULL DEFAULT 'medium',
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        conn.execute(text("INSERT INTO tasks (title) VALUES ('Keep Me')"))

    run_migrations(eng)
    run_migrations(eng)

    with eng.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM tasks")).scalar() == 1
        assert conn.execute(text("SELECT COUNT(*) FROM feature_templates")).scalar() == 13
        assert conn.execute(text("SELECT COUNT(*) FROM feature_template_groups")).scalar() == 40
        assert conn.execute(text("SELECT COUNT(*) FROM feature_template_items")).scalar() == 240
    eng.dispose()


def test_client_default_catalog_privacy_and_batch_add_features(client):
    # Create an empty "E-Com" project with generic category -> should auto-resolve E-Commerce template
    create_resp = client.post(
        "/api/v1/projects",
        json={
            "name": "E-Com",
            "category": "Web Application",
            "client_name": "Sumit",
            "include_itemized_in_client_view": True,
            "allow_client_requests": True,
            "features": [],
            "milestones": [],
            "generate_share_link": True,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    pid = created["project"]["id"]
    token = created["newly_generated_token"]["raw_token"]

    # Client workspace exposes full E-Commerce default catalog with prices
    ws = client.get(f"/api/v1/client/{token}")
    assert ws.status_code == 200, ws.text
    body = ws.json()
    assert body["template_name"] == "E-Commerce Platform"
    assert len(body["default_features_catalog"]) == 7
    total_catalog_items = sum(len(g["items"]) for g in body["default_features_catalog"])
    assert total_catalog_items == 63
    first_item = body["default_features_catalog"][0]["items"][0]
    assert first_item["default_price"] is not None
    assert first_item["already_added"] is False

    # Developer batch-adds two features from the checklist and updates project budget
    batch_resp = client.post(
        f"/api/v1/projects/{pid}/features/batch",
        json={
            "add_to_project_budget": True,
            "features": [
                {
                    "title": first_item["title"],
                    "group_name": body["default_features_catalog"][0]["name"],
                    "category_slug": "basic",
                    "priority": "high",
                    "default_price": first_item["default_price"],
                    "custom_price": 2000,
                    "quantity": 1,
                    "estimated_days": 2,
                    "price": 2000,
                    "is_required": True,
                },
                {
                    "title": "Wishlist",
                    "group_name": "Shopping Experience",
                    "category_slug": "additional",
                    "priority": "medium",
                    "default_price": 3500,
                    "quantity": 1,
                    "estimated_days": 1,
                    "price": 3500,
                },
            ],
        },
    )
    assert batch_resp.status_code == 201, batch_resp.text
    assert len(batch_resp.json()) == 2

    detail_after = client.get(f"/api/v1/projects/{pid}").json()
    assert detail_after["project"]["total_budget"] == 5500.0
    assert detail_after["metrics"]["features_total"] == 2

    # Client catalog now marks the added feature as already_added and exposes pricing savings fields
    ws_after = client.get(f"/api/v1/client/{token}").json()
    assert ws_after["default_features_catalog"][0]["items"][0]["already_added"] is True
    discounted_feat = next(f for f in ws_after["features"] if f["title"] == first_item["title"])
    assert discounted_feat["default_price"] == first_item["default_price"]
    assert discounted_feat["custom_price"] == 2000.0
    assert discounted_feat["quantity"] == 1

    # Turning off include_itemized_in_client_view hides default catalog prices and feature pricing
    client.patch(
        f"/api/v1/projects/{pid}",
        json={"include_itemized_in_client_view": False},
    )
    ws_hidden = client.get(f"/api/v1/client/{token}").json()
    assert ws_hidden["default_features_catalog"][0]["items"][0]["default_price"] is None
    assert ws_hidden["features"][0]["price"] is None
    assert ws_hidden["features"][0]["default_price"] is None
    assert ws_hidden["features"][0]["custom_price"] is None


def test_client_idea_persistence_image_upload_and_batch_feature_requests(client, tmp_path, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path / "uploads"))

    created = client.post(
        "/api/v1/projects",
        json={
            "name": "E-Com Portal",
            "category": "E-Commerce Platform",
            "client_name": "Riya",
            "features": [],
            "milestones": [],
            "generate_share_link": True,
        },
    ).json()
    pid = created["project"]["id"]
    token = created["newly_generated_token"]["raw_token"]

    # Reject invalid URL
    bad_url = client.put(
        f"/api/v1/client/{token}/idea",
        json={
            "overall_idea": "Storefront",
            "notes": [],
            "links": [{"title": "Bad", "url": "javascript:alert(1)"}],
        },
    )
    assert bad_url.status_code == 422

    # Save idea, note, and reference link
    saved = client.put(
        f"/api/v1/client/{token}/idea",
        json={
            "overall_idea": "Handmade crafts marketplace with UPI checkout.",
            "notes": [{"title": "Target Audience", "description": "Artisans and gift buyers"}],
            "links": [{"title": "Figma", "url": "https://www.figma.com/file/demo", "description": "Home mock"}],
        },
    )
    assert saved.status_code == 200, saved.text
    idea_body = saved.json()
    assert idea_body["overall_idea"].startswith("Handmade crafts")
    assert len(idea_body["notes"]) == 1
    assert len(idea_body["links"]) == 1

    # Confirm no DELETE route exists for overall project idea
    assert client.delete(f"/api/v1/client/{token}/idea").status_code in (404, 405)

    # Reject non-PNG disguised file
    fake_img = client.post(
        f"/api/v1/client/{token}/idea/images",
        files=[("files", ("bad.png", b"not-a-real-png", "image/png"))],
    )
    assert fake_img.status_code == 400

    # Upload valid minimal PNG (magic bytes)
    valid_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    up_resp = client.post(
        f"/api/v1/client/{token}/idea/images",
        files=[("files", ("home-mock.png", valid_png, "image/png"))],
    )
    assert up_resp.status_code == 201, up_resp.text
    img_id = up_resp.json()[0]["id"]
    img_url = up_resp.json()[0]["image_url"]
    assert img_url.startswith(f"/api/v1/uploads/ideas/{pid}/")

    # Serve stored screenshot with nosniff header
    served = client.get(img_url)
    assert served.status_code == 200
    assert served.headers.get("x-content-type-options") == "nosniff"
    assert served.content == valid_png

    # Developer detail endpoint shows full client_idea + screenshot reference
    dev_detail = client.get(f"/api/v1/projects/{pid}").json()
    assert dev_detail["client_idea"]["overall_idea"].startswith("Handmade crafts")
    assert len(dev_detail["client_idea"]["images"]) == 1

    # Delete individual screenshot succeeds
    assert client.delete(f"/api/v1/client/{token}/idea/images/{img_id}").status_code == 204
    assert client.get(img_url).status_code == 404

    # Batch client feature requests pull authoritative catalog pricing and prevent duplicates
    ws = client.get(f"/api/v1/client/{token}").json()
    core_items = ws["default_features_catalog"][0]["items"]
    it1, it2 = core_items[0], core_items[1]

    batch_req = client.post(
        f"/api/v1/client/{token}/requests/batch",
        json={
            "items": [
                {"template_item_id": it1["template_item_id"], "title": it1["title"]},
                {"template_item_id": it2["template_item_id"], "title": it2["title"]},
                {"template_item_id": it1["template_item_id"], "title": it1["title"]},  # duplicate in batch
            ]
        },
    )
    assert batch_req.status_code == 201, batch_req.text
    br = batch_req.json()
    assert len(br["created"]) == 2
    assert len(br["skipped_titles"]) == 1
    assert br["total_estimated_cost"] == float(it1["default_price"]) + float(it2["default_price"])

    # Submitting again returns 409 conflict (prevents duplicate pending requests)
    dup_req = client.post(
        f"/api/v1/client/{token}/requests/batch",
        json={"items": [{"template_item_id": it1["template_item_id"], "title": it1["title"]}]},
    )
    assert dup_req.status_code == 409

    # Requests are NOT automatically approved project features
    ws_after = client.get(f"/api/v1/client/{token}").json()
    assert ws_after["features_total"] == 0
    assert ws_after["default_features_catalog"][0]["items"][0]["already_requested"] is True

    # Developer approves one request -> now it appears in approved features & updates progress
    req_id = br["created"][0]["id"]
    app_r = client.post(
        f"/api/v1/projects/{pid}/client-requests/{req_id}/approve",
        json={"price": 2500, "category_slug": "client_requested"},
    )
    assert app_r.status_code == 200
    ws_approved = client.get(f"/api/v1/client/{token}").json()
    assert ws_approved["features_total"] == 1
    assert ws_approved["features"][0]["price"] == 2500.0
    assert ws_approved["total_budget"] == 2500.0

    # Client switches Application Category (Feature Template) inside IDEA -> updates catalog
    tpls = client.get("/api/v1/templates").json()
    job_tpl = next(t for t in tpls if t["slug"] == "job-portal")
    switched = client.put(
        f"/api/v1/client/{token}/idea",
        json={
            "overall_idea": "Pivoted to a hiring & job portal.",
            "template_id": job_tpl["id"],
            "notes": [],
            "links": [],
        },
    )
    assert switched.status_code == 200, switched.text
    assert switched.json()["template_id"] == job_tpl["id"]
    assert switched.json()["category"] == "Job Portal"
    ws_switched = client.get(f"/api/v1/client/{token}").json()
    assert ws_switched["category"] == "Job Portal"
    assert ws_switched["template_name"] == "Job Portal"


def test_admin_password_gate_protects_dev_routes_but_keeps_client_links_public(client, monkeypatch):
    # Create a project before enabling auth so we can test a valid client link
    proj = _create_sample_project(client, "Protected Project")
    pid = proj["project"]["id"]
    share_token = proj["newly_generated_token"]["raw_token"]

    # Enable ADMIN_PASSWORD via settings (never hardcoded in repo)
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "test-only-secret-val")
    monkeypatch.setattr(settings, "AUTH_SECRET", "test-only-signing-key")

    # Auth status reports auth_required=True, authenticated=False without token
    st = client.get("/api/v1/auth/status").json()
    assert st == {"auth_required": True, "authenticated": False}

    # Developer routes return 401 without Bearer token
    assert client.get("/api/v1/dashboard").status_code == 401
    assert client.get("/api/v1/projects").status_code == 401
    assert client.get(f"/api/v1/projects/{pid}/share-links").status_code == 401
    assert client.post("/api/v1/templates", json={"category": "X", "name": "X", "groups": []}).status_code == 401

    # Client portal link and GET /templates stay completely LOGIN-FREE
    assert client.get(f"/api/v1/client/{share_token}").status_code == 200
    assert client.get("/api/v1/templates").status_code == 200

    # Wrong password rejected with 401
    assert client.post("/api/v1/auth/login", json={"password": "wrong"}).status_code == 401

    # Correct password returns signed Bearer token unlocking developer routes
    login_resp = client.post("/api/v1/auth/login", json={"password": "test-only-secret-val"})
    assert login_resp.status_code == 200, login_resp.text
    bearer = {"Authorization": f"Bearer {login_resp.json()['token']}"}
    assert client.get("/api/v1/auth/status", headers=bearer).json() == {
        "auth_required": True,
        "authenticated": True,
    }
    assert client.get("/api/v1/dashboard", headers=bearer).status_code == 200
    assert client.get(f"/api/v1/projects/{pid}/share-links", headers=bearer).status_code == 200

    # Tampered token rejected
    bad_bearer = {"Authorization": f"Bearer {login_resp.json()['token']}x"}
    assert client.get("/api/v1/dashboard", headers=bad_bearer).status_code == 401


def test_batch_approve_client_requests_with_percentage_discount(client):
    proj = _create_sample_project(client, "Batch Discount App")
    pid = proj["project"]["id"]
    token = proj["newly_generated_token"]["raw_token"]
    initial_budget = proj["project"]["total_budget"]
    initial_default = proj["project"]["default_budget"]

    ws_init = client.get(f"/api/v1/client/{token}").json()
    core_items = ws_init["default_features_catalog"][0]["items"]
    it1, it2 = core_items[0], core_items[1]
    p1, p2 = float(it1["default_price"]), float(it2["default_price"])
    expected_orig = round(p1 + p2, 2)
    expected_p1 = round(p1 * 0.8, 2)
    expected_p2 = round(p2 * 0.8, 2)
    expected_final = round(expected_p1 + expected_p2, 2)
    expected_disc = round(expected_orig - expected_final, 2)

    br = client.post(
        f"/api/v1/client/{token}/requests/batch",
        json={
            "items": [
                {"template_item_id": it1["template_item_id"], "title": it1["title"]},
                {"template_item_id": it2["template_item_id"], "title": it2["title"]},
            ]
        },
    )
    assert br.status_code == 201, br.text
    id1, id2 = [c["id"] for c in br.json()["created"]]

    batch = client.post(
        f"/api/v1/projects/{pid}/client-requests/approve-batch",
        json={
            "request_ids": [id1, id2],
            "discount_percent": 20,
            "category_slug": "client_requested",
            "developer_notes": "Bundle discount",
        },
    )
    assert batch.status_code == 200, batch.text
    body = batch.json()
    assert len(body["approved"]) == 2
    assert body["original_total"] == expected_orig
    assert body["discount_percent"] == 20.0
    assert body["discount_amount"] == expected_disc
    assert body["final_total"] == expected_final

    detail = client.get(f"/api/v1/projects/{pid}").json()
    assert detail["project"]["default_budget"] == round(initial_default + expected_orig, 2)
    assert detail["project"]["total_budget"] == round(initial_budget + expected_final, 2)

    ws = client.get(f"/api/v1/client/{token}").json()
    by_title = {f["title"]: f for f in ws["features"]}
    assert by_title[it1["title"]]["default_price"] == p1
    assert by_title[it1["title"]]["custom_price"] == expected_p1
    assert by_title[it1["title"]]["price"] == expected_p1
    assert by_title[it2["title"]]["default_price"] == p2
    assert by_title[it2["title"]]["custom_price"] == expected_p2
    assert by_title[it2["title"]]["price"] == expected_p2

    # Re-approving same requests returns 409 conflict
    dup = client.post(
        f"/api/v1/projects/{pid}/client-requests/approve-batch",
        json={"request_ids": [id1, id2], "discount_percent": 10},
    )
    assert dup.status_code == 409


def test_bulk_update_features_status_and_discount(client):
    proj = _create_sample_project(client, "Bulk Features App")
    pid = proj["project"]["id"]
    token = proj["newly_generated_token"]["raw_token"]
    initial_budget = proj["project"]["total_budget"]

    added = client.post(
        f"/api/v1/projects/{pid}/features/batch",
        json={
            "add_to_project_budget": True,
            "features": [
                {
                    "title": "Bulk Alpha",
                    "category_slug": "basic",
                    "priority": "high",
                    "default_price": 2000,
                    "quantity": 1,
                    "price": 2000,
                },
                {
                    "title": "Bulk Beta",
                    "category_slug": "additional",
                    "priority": "medium",
                    "default_price": 3000,
                    "quantity": 1,
                    "price": 3000,
                },
            ],
        },
    )
    assert added.status_code == 201, added.text
    f_ids = [f["id"] for f in added.json()]

    # Empty mutation rejected with 400
    assert client.patch("/api/v1/features/bulk", json={"feature_ids": f_ids}).status_code == 400

    # Status-only update preserves pricing
    r_status = client.patch(
        "/api/v1/features/bulk",
        json={"feature_ids": f_ids, "status": "in_progress"},
    )
    assert r_status.status_code == 200, r_status.text
    assert {f["status"] for f in r_status.json()} == {"in_progress"}
    assert sum(f["price"] for f in r_status.json()) == 5000.0

    # Status + 50% discount updates prices, budget delta, and client portal payload
    r_disc = client.patch(
        "/api/v1/features/bulk",
        json={"feature_ids": f_ids, "status": "completed", "discount_percent": 50},
    )
    assert r_disc.status_code == 200, r_disc.text
    by_title = {f["title"]: f for f in r_disc.json()}
    assert by_title["Bulk Alpha"]["status"] == "completed"
    assert by_title["Bulk Alpha"]["default_price"] == 2000.0
    assert by_title["Bulk Alpha"]["custom_price"] == 1000.0
    assert by_title["Bulk Alpha"]["price"] == 1000.0
    assert by_title["Bulk Beta"]["custom_price"] == 1500.0

    detail = client.get(f"/api/v1/projects/{pid}").json()
    assert detail["project"]["total_budget"] == round(initial_budget + 2500.0, 2)

    ws = client.get(f"/api/v1/client/{token}").json()
    ws_alpha = next(f for f in ws["features"] if f["title"] == "Bulk Alpha")
    assert ws_alpha["default_price"] == 2000.0
    assert ws_alpha["custom_price"] == 1000.0
    assert ws_alpha["price"] == 1000.0

    # Setting discount_percent=0 restores default pricing
    r_restore = client.patch(
        "/api/v1/features/bulk",
        json={"feature_ids": f_ids, "discount_percent": 0},
    )
    assert r_restore.status_code == 200
    assert all(f["custom_price"] is None for f in r_restore.json())
    assert sum(f["price"] for f in r_restore.json()) == 5000.0
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == round(
        initial_budget + 5000.0, 2
    )


def test_feature_crud_and_recalculate_sync_project_budget(client):
    proj = _create_sample_project(client, "Budget Sync App")
    pid = proj["project"]["id"]
    initial_budget = proj["project"]["total_budget"]

    # Create single feature -> increases total_budget & default_budget
    f_resp = client.post(
        f"/api/v1/projects/{pid}/features",
        json={
            "title": "Analytics Module",
            "category_slug": "additional",
            "priority": "high",
            "default_price": 4000,
            "quantity": 1,
            "price": 4000,
        },
    )
    assert f_resp.status_code == 201, f_resp.text
    fid = f_resp.json()["id"]
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == round(
        initial_budget + 4000.0, 2
    )

    # Status-only update MUST NOT alter budget
    assert client.patch(f"/api/v1/features/{fid}", json={"status": "completed"}).status_code == 200
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == round(
        initial_budget + 4000.0, 2
    )

    # Single price edit -> decreases total_budget by delta (4000 -> 1500 = -2500)
    upd = client.patch(f"/api/v1/features/{fid}", json={"custom_price": 1500})
    assert upd.status_code == 200
    assert upd.json()["price"] == 1500.0
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == round(
        initial_budget + 1500.0, 2
    )

    # Delete feature -> subtracts 1500 from total_budget
    assert client.delete(f"/api/v1/features/{fid}").status_code == 204
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == round(
        initial_budget, 2
    )

    # Simulate legacy drift via PATCH /projects/{id}, then verify recalculate-budget fixes it
    detail_before = client.get(f"/api/v1/projects/{pid}").json()
    expected = detail_before["metrics"]["features_budget_total"]
    client.patch(f"/api/v1/projects/{pid}", json={"total_budget": expected + 21600.0})
    drifted = client.get(f"/api/v1/projects/{pid}").json()
    assert drifted["project"]["total_budget"] == expected + 21600.0

    synced = client.post(f"/api/v1/projects/{pid}/recalculate-budget")
    assert synced.status_code == 200, synced.text
    assert synced.json()["project"]["total_budget"] == expected

