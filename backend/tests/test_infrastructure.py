from datetime import datetime, timezone
from unittest.mock import patch

from app.core.config import settings


def _create_project(client, name: str, category: str = "E-Commerce Platform", total_budget: float = 50000.0):
    resp = client.post(
        "/api/v1/projects",
        json={
            "name": name,
            "category": category,
            "client_name": f"{name} Client",
            "currency": "INR",
            "total_budget": total_budget,
            "features": [
                {
                    "title": "Core Setup",
                    "category_slug": "basic",
                    "default_price": total_budget,
                    "price": total_budget,
                }
            ],
            "generate_share_link": True,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_catalog_seed_is_honest_and_supports_custom_providers(client):
    cat = client.get("/api/v1/infrastructure/catalog")
    assert cat.status_code == 200, cat.text
    data = cat.json()
    assert len(data["services"]) == 10
    assert len(data["providers"]) >= 30

    # Zero invented API prices in seed: every seeded plan is manual until synced via real API
    for prov in data["providers"]:
        assert prov["official_pricing_url"].startswith("https://")
        for plan in prov["plans"]:
            assert plan["source_type"] == "manual"
            if plan["base_price"] is not None:
                assert plan["base_price"] == 0.0

    # Admin can add a custom provider & verified plan without code changes
    cp = client.post(
        "/api/v1/infrastructure/providers",
        json={
            "service_slug": "backend_hosting",
            "code": "fly_io_custom",
            "name": "Fly.io",
            "official_pricing_url": "https://fly.io/docs/about/pricing/",
            "adapter_type": "manual",
            "regions": ["bom", "sin"],
            "pros": ["Edge microVMs"],
            "cons": ["Manual pricing updates"],
        },
    )
    assert cp.status_code == 201, cp.text
    prov_id = cp.json()["id"]

    pl = client.post(
        "/api/v1/infrastructure/plans",
        json={
            "provider_id": prov_id,
            "plan_name": "Shared 1x CPU",
            "currency": "USD",
            "billing_unit": "month",
            "base_price": 5.0,
            "source_url": "https://fly.io/docs/about/pricing/",
            "is_verified": True,
        },
    )
    assert pl.status_code == 201, pl.text
    assert pl.json()["source_type"] == "manual"
    assert pl.json()["is_verified"] is True
    assert pl.json()["last_verified_at"] is not None


def test_mocked_azure_gcp_and_fx_pricing_adapters(client, monkeypatch):
    # Ensure Azure & FX sync hit mocked official endpoints (no live internet in tests)
    def fake_get_json(url, params=None):
        if "frankfurter.app" in url:
            return {"rates": {"INR": 84.0}}
        if "prices.azure.com" in url:
            return {
                "Items": [
                    {
                        "productName": "Azure App Service Basic Plan - Linux",
                        "retailPrice": 0.018,
                        "currencyCode": "USD",
                    }
                ]
            }
        if "cloudbilling.googleapis.com" in url:
            return {"services": [{"name": "services/123"}]}
        raise AssertionError(f"Unexpected URL: {url}")

    monkeypatch.delenv("AWS_ACCESS_KEY_ID", raising=False)
    monkeypatch.delenv("AWS_SECRET_ACCESS_KEY", raising=False)
    monkeypatch.delenv("GCP_BILLING_API_KEY", raising=False)

    with patch("app.services.infra_adapters._http_get_json", side_effect=fake_get_json):
        sync = client.post("/api/v1/infrastructure/sync")
    assert sync.status_code == 200, sync.text
    body = sync.json()
    assert body["fx"]["rate"] == 84.0
    assert body["fx"]["source_type"] == "api"

    by_adapter = {a["adapter"]: a for a in body["adapters"]}
    assert by_adapter["azure"]["status"] == "success"
    assert by_adapter["azure"]["updated_count"] == 2
    assert by_adapter["aws"]["status"] == "not_configured"
    assert by_adapter["gcp"]["status"] == "not_configured"

    # Verify Azure plans saved as live API source (0.018 * 730 = 13.14 USD/mo)
    cat = client.get("/api/v1/infrastructure/catalog").json()
    azure = next(p for p in cat["providers"] if p["code"] == "azure_app_service")
    assert all(pl["source_type"] == "api" for pl in azure["plans"])
    assert azure["plans"][0]["base_price"] == 13.14

    # When GCP_BILLING_API_KEY is configured, adapter connects honestly
    monkeypatch.setenv("GCP_BILLING_API_KEY", "test-key")
    with patch("app.services.infra_adapters._http_get_json", side_effect=fake_get_json):
        sync2 = client.post("/api/v1/infrastructure/sync").json()
    by_adapter2 = {a["adapter"]: a for a in sync2["adapters"]}
    assert by_adapter2["gcp"]["status"] == "connected"


def test_cost_calculation_fx_tax_no_domain_double_count_and_gateway_separation(client):
    proj = _create_project(client, "E-Shop FinOps", total_budget=50000.0)
    pid = proj["project"]["id"]

    # Manual FX: 1 USD = 85 INR
    assert (
        client.post(
            "/api/v1/infrastructure/fx/manual",
            json={"base_currency": "USD", "quote_currency": "INR", "rate": 85},
        ).status_code
        == 200
    )

    cat = client.get("/api/v1/infrastructure/catalog").json()
    render = next(p for p in cat["providers"] if p["code"] == "render")
    render_starter = next(pl for pl in render["plans"] if pl["plan_name"] == "Starter")
    domain_com = next(p for p in cat["providers"] if p["code"] == "domain_com")
    domain_plan = domain_com["plans"][0]
    razorpay = next(p for p in cat["providers"] if p["code"] == "razorpay")

    # Configure verified prices: Render Starter = $10/mo, .com Domain = ₹1,000/yr
    client.patch(
        f"/api/v1/infrastructure/plans/{render_starter['id']}",
        json={"base_price": 10, "is_verified": True},
    )
    client.patch(
        f"/api/v1/infrastructure/plans/{domain_plan['id']}",
        json={"base_price": 1000, "is_verified": True},
    )

    # Profile: developer_managed, 18% GST, 10% contingency, 20% margin, ₹500 mgmt, ₹1000 setup
    prof = client.put(
        f"/api/v1/projects/{pid}/infrastructure/profile",
        json={
            "billing_arrangement": "developer_managed",
            "currency": "INR",
            "tax_rate_percent": 18,
            "contingency_percent": 10,
            "developer_margin_percent": 20,
            "management_fee_monthly": 500,
            "support_fee_monthly": 0,
            "one_time_setup_fee": 1000,
            "monthly_infra_budget": 5000,
            "is_ecommerce": True,
            "share_infra_with_client": False,
        },
    )
    assert prof.status_code == 200, prof.text

    # Usage + E-Commerce gateway: 100 orders × ₹1,000 AOV = ₹100,000 GMV; 2% fee + 18% GST = ₹2,360
    client.put(
        f"/api/v1/projects/{pid}/infrastructure/assumptions",
        json={
            "mau": 1000,
            "requests_per_user": 50,
            "monthly_orders": 100,
            "avg_order_value": 1000,
            "gateway_percent_fee": 2,
            "gateway_fixed_fee": 0,
            "gateway_tax_percent": 18,
        },
    )

    # Select Render Starter ($10/mo), Domain .com (₹1,000/yr), and Razorpay (gateway)
    ws = client.put(
        f"/api/v1/projects/{pid}/infrastructure/selections",
        json={
            "selections": [
                {
                    "service_slug": "backend_hosting",
                    "provider_id": render["id"],
                    "pricing_snapshot_id": render_starter["id"],
                    "quantity": 1,
                },
                {
                    "service_slug": "domain",
                    "provider_id": domain_com["id"],
                    "pricing_snapshot_id": domain_plan["id"],
                    "quantity": 1,
                },
                {
                    "service_slug": "payment_gateway",
                    "provider_id": razorpay["id"],
                    "pricing_snapshot_id": razorpay["plans"][0]["id"],
                    "quantity": 1,
                },
            ]
        },
    )
    assert ws.status_code == 200, ws.text
    est = ws.json()["latest_estimate"]

    # Monthly recurring = $10 × 85 = ₹850 (annual ₹1,000 domain MUST NOT be inside monthly_recurring_total!)
    assert est["monthly_recurring_total"] == 850.0
    assert est["annual_recurring_total"] == 1000.0
    assert est["annualized_domain_total"] == 1000.0

    # Internal pre-tax monthly: 850 + 10% (85) = 935; + 18% GST (168.30) = 1103.30
    assert est["contingency_amount"] == 85.0
    assert est["tax_amount"] == 168.3
    assert est["internal_monthly_total"] == 1103.3

    # Internal annual: 1103.30 × 12 + (1000 × 1.18) = 13239.60 + 1180.00 = 14419.60
    assert est["internal_annual_total"] == 14419.6

    # Client managed: 935 × 1.20 = 1122 + 500 mgmt = 1622 pre-tax; + 18% GST = 1913.96
    assert est["client_monthly_total"] == 1913.96
    assert est["client_one_time_total"] == 1000.0
    assert est["developer_monthly_profit"] == 687.0

    # Payment gateway tracked separately from server hosting!
    assert est["payment_gmv_monthly"] == 100000.0
    assert est["payment_gateway_monthly_fee"] == 2360.0
    assert est["payment_net_settlement"] == 97640.0

    # Existing development project budget MUST stay untouched!
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == 50000.0

    # Scaling calculator generates 100, 500, 1000, 5000, 10000 + custom 2500
    calc = client.post(
        f"/api/v1/projects/{pid}/infrastructure/calculate",
        json={"label": "Custom 2.5k Tier", "custom_users": 2500, "record_history": True, "period_label": "Dec 2026"},
    ).json()
    tiers = [s["user_tier"] for s in calc["scaling_scenarios"]]
    assert tiers == [100, 500, 1000, 2500, 5000, 10000]
    assert len(calc["cost_history"]) == 1

    # CSV export works
    csv_resp = client.get(f"/api/v1/projects/{pid}/infrastructure/export.csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "Internal Monthly Total" in csv_resp.text


def test_project_isolation_duplicate_safe_checklist_auth_and_client_redaction(client, monkeypatch):
    p1 = _create_project(client, "Project One")
    p2 = _create_project(client, "Project Two")
    id1, id2 = p1["project"]["id"], p2["project"]["id"]
    token1 = p1["newly_generated_token"]["raw_token"]

    # Independent profiles per project
    client.put(
        f"/api/v1/projects/{id1}/infrastructure/profile",
        json={"monthly_infra_budget": 12000, "developer_margin_percent": 35, "share_infra_with_client": False},
    )
    client.put(
        f"/api/v1/projects/{id2}/infrastructure/profile",
        json={"monthly_infra_budget": 3000, "developer_margin_percent": 5},
    )
    ws1 = client.get(f"/api/v1/projects/{id1}/infrastructure").json()
    ws2 = client.get(f"/api/v1/projects/{id2}/infrastructure").json()
    assert ws1["profile"]["monthly_infra_budget"] == 12000.0
    assert ws2["profile"]["monthly_infra_budget"] == 3000.0

    # Checklist task creation is duplicate-safe
    item = ws1["checklist"][0]
    t1 = client.post(f"/api/v1/projects/{id1}/infrastructure/checklist/{item['id']}/create-task")
    assert t1.status_code == 201, t1.text
    t2 = client.post(f"/api/v1/projects/{id1}/infrastructure/checklist/{item['id']}/create-task")
    assert t2.status_code == 409

    # Cross-project checklist access rejected
    assert (
        client.patch(
            f"/api/v1/projects/{id2}/infrastructure/checklist/{item['id']}",
            json={"is_completed": True},
        ).status_code
        == 404
    )

    # Client report blocked when sharing is disabled
    assert client.get(f"/api/v1/client/{token1}/infrastructure-report").status_code == 403

    # Enable sharing -> client report strictly redacts internal margins & developer profit
    client.put(
        f"/api/v1/projects/{id1}/infrastructure/profile",
        json={"share_infra_with_client": True},
    )
    rep = client.get(f"/api/v1/client/{token1}/infrastructure-report")
    assert rep.status_code == 200, rep.text
    rep_json = rep.json()
    assert rep_json["project_name"] == "Project One"
    for secret_key in (
        "developer_margin_percent",
        "developer_monthly_profit",
        "internal_monthly_total",
        "internal_annual_total",
        "contingency_percent",
        "contingency_amount",
        "management_fee_monthly",
    ):
        assert secret_key not in rep_json

    # Developer infra endpoints require auth when ADMIN_PASSWORD is enabled
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "infra-secret-check")
    monkeypatch.setattr(settings, "AUTH_SECRET", "infra-signing-key")
    assert client.get(f"/api/v1/projects/{id1}/infrastructure").status_code == 401
    assert client.get("/api/v1/infrastructure/catalog").status_code == 401
    # Shared client report remains login-free
    assert client.get(f"/api/v1/client/{token1}/infrastructure-report").status_code == 200


def test_encrypted_credentials_actual_expenses_csv_variance_alerts_and_arch_intel(client, monkeypatch):
    from datetime import timedelta
    from app.core.secrets import decrypt_credentials, encrypt_credentials

    # 1. Credential encryption at rest (Fernet AES-128-CBC + HMAC-SHA256)
    monkeypatch.setenv("INFRA_ENCRYPTION_KEY", "test-dedicated-master-passphrase-123")
    token = encrypt_credentials({"AWS_ACCESS_KEY_ID": "AKIA_FAKE", "AWS_SECRET_ACCESS_KEY": "SECRET_XYZ"})
    assert "AKIA_FAKE" not in token and "SECRET_XYZ" not in token
    assert decrypt_credentials(token) == {
        "AWS_ACCESS_KEY_ID": "AKIA_FAKE",
        "AWS_SECRET_ACCESS_KEY": "SECRET_XYZ",
    }

    # Ensure catalog initializes provider_integrations
    client.get("/api/v1/infrastructure/catalog")
    saved_cred = client.put(
        "/api/v1/infrastructure/integrations/aws_pricelist/credentials",
        json={"credentials": {"AWS_ACCESS_KEY_ID": "AKIA_TEST", "AWS_SECRET_ACCESS_KEY": "SEC_TEST"}},
    )
    assert saved_cred.status_code == 200, saved_cred.text
    assert saved_cred.json()["credentials_configured"] is True
    assert "AKIA_TEST" not in saved_cred.text and "encrypted_credentials" not in saved_cred.json()

    cat = client.get("/api/v1/infrastructure/catalog").json()
    aws_int = next(i for i in cat["integrations"] if i["provider_code"] == "aws_pricelist")
    assert aws_int["credentials_configured"] is True
    assert "encrypted_credentials" not in aws_int
    assert client.delete("/api/v1/infrastructure/integrations/aws_pricelist/credentials").status_code == 204

    # 2. Setup project with budget cap, near-expiry domain/SSL, Redis under 200 MAU, and overloaded DB/email
    proj = _create_project(client, "FinOps Alerts Shop", total_budget=60000.0)
    pid = proj["project"]["id"]

    client.post(
        "/api/v1/infrastructure/fx/manual",
        json={"base_currency": "USD", "quote_currency": "INR", "rate": 85},
    )
    render = next(p for p in cat["providers"] if p["code"] == "render")
    render_starter = next(pl for pl in render["plans"] if pl["plan_name"] == "Starter")
    client.patch(f"/api/v1/infrastructure/plans/{render_starter['id']}", json={"base_price": 20, "is_verified": True})
    railway = next(p for p in cat["providers"] if p["code"] == "railway")
    railway_hobby = railway["plans"][0]
    client.patch(f"/api/v1/infrastructure/plans/{railway_hobby['id']}", json={"base_price": 5, "is_verified": True})

    supabase = next(p for p in cat["providers"] if p["code"] == "supabase_pg")
    supa_free = next(pl for pl in supabase["plans"] if pl["plan_name"] == "Free")
    resend = next(p for p in cat["providers"] if p["code"] == "resend")
    resend_free = next(pl for pl in resend["plans"] if "Free" in pl["plan_name"])
    upstash = next(p for p in cat["providers"] if p["code"] == "upstash_redis")
    upstash_free = next(pl for pl in upstash["plans"] if "Free" in pl["plan_name"])
    obj = next(p for p in cat["providers"] if p["code"] == "supabase_storage")
    obj_free = next(pl for pl in obj["plans"] if "Free" in pl["plan_name"])

    exp_soon = (datetime.now(timezone.utc).date() + timedelta(days=5)).isoformat()
    client.put(
        f"/api/v1/projects/{pid}/infrastructure/profile",
        json={
            "monthly_infra_budget": 1000,
            "budget_alert_percent": 80,
            "expiry_warning_days": 30,
            "domain_expiry_date": exp_soon,
            "ssl_expiry_date": exp_soon,
            "is_ecommerce": True,
        },
    )
    client.put(
        f"/api/v1/projects/{pid}/infrastructure/assumptions",
        json={
            "mau": 120,
            "requests_per_user": 100,
            "peak_concurrent_users": 50,
            "database_storage_gb": 0.45,
            "product_image_storage_gb": 0.9,
            "file_upload_volume_gb": 0.2,
            "emails_per_month": 2800,
        },
    )
    ws = client.put(
        f"/api/v1/projects/{pid}/infrastructure/selections",
        json={
            "selections": [
                {"service_slug": "backend_hosting", "provider_id": render["id"], "pricing_snapshot_id": render_starter["id"], "quantity": 1},
                {"service_slug": "database", "provider_id": supabase["id"], "pricing_snapshot_id": supa_free["id"], "quantity": 1},
                {"service_slug": "email_service", "provider_id": resend["id"], "pricing_snapshot_id": resend_free["id"], "quantity": 1},
                {"service_slug": "caching", "provider_id": upstash["id"], "pricing_snapshot_id": upstash_free["id"], "quantity": 1},
                {"service_slug": "object_storage", "provider_id": obj["id"], "pricing_snapshot_id": obj_free["id"], "quantity": 1},
            ]
        },
    ).json()

    alert_types = {a["alert_type"] for a in ws["alerts"] if not a["is_resolved"]}
    assert {"budget", "storage", "database", "expiry", "quota"}.issubset(alert_types)

    # Resolve one alert
    first_alert = ws["alerts"][0]
    res_alert = client.post(f"/api/v1/projects/{pid}/infrastructure/alerts/{first_alert['id']}/resolve")
    assert res_alert.status_code == 200 and res_alert.json()["is_resolved"] is True

    # 3. Architecture Intelligence identifies missing, redundant Redis < 200 MAU, and cheaper verified alternative
    intel = ws["architecture_intelligence"]
    kinds = {f["kind"] for f in intel["findings"]}
    assert "missing" in kinds
    assert "redundant" in kinds
    assert "alternative" in kinds  # Render Free ($0) cheaper than Render Starter ($20) or other verified free backend

    # 4. Actual vs Estimated expense ledger + CSV billing import + monthly variance
    exp_resp = client.post(
        f"/api/v1/projects/{pid}/infrastructure/actual-expenses",
        json={
            "period_label": "Dec 2026",
            "service_slug": "backend_hosting",
            "provider_name": "Render",
            "billing_cycle": "monthly",
            "native_currency": "USD",
            "native_amount": 15,
            "invoice_reference": "INV-R-01",
        },
    )
    assert exp_resp.status_code == 201, exp_resp.text
    assert exp_resp.json()["converted_amount"] == 1275.0
    assert exp_resp.json()["fx_rate"] == 85.0

    csv_body = (
        "date,service,provider,amount,currency,billing_cycle,period,reference,notes\n"
        "2026-12-01,domain,Cloudflare Registrar,1200,INR,annual,Dec 2026,CF-99,Annual .com\n"
        "2026-12-05,database,Supabase,500,INR,monthly,Dec 2026,SB-10,Compute add-on\n"
        "invalid,missing_amt,,abc,INR,monthly,Dec 2026,,bad row\n"
    )
    imp = client.post(
        f"/api/v1/projects/{pid}/infrastructure/actual-expenses/import-csv",
        files={"file": ("billing.csv", csv_body.encode("utf-8"), "text/csv")},
    )
    assert imp.status_code == 200, imp.text
    assert imp.json() == {"imported_count": 2, "skipped_count": 1}

    # Monthly variance: Dec 2026 actual = 1275 + (1200/12 = 100) + 500 = 1875.00
    var = client.get(f"/api/v1/projects/{pid}/infrastructure/variance").json()["comparisons"]
    dec_row = next(r for r in var if r["period_label"] == "Dec 2026")
    assert dec_row["actual_monthly"] == 1875.0
    assert dec_row["variance_amount"] == round(1875.0 - dec_row["estimated_monthly"], 2)

    # Delete actual expense cleanly
    assert (
        client.delete(
            f"/api/v1/projects/{pid}/infrastructure/actual-expenses/{exp_resp.json()['id']}"
        ).status_code
        == 204
    )

    # Development project budget stays 100% untouched
    assert client.get(f"/api/v1/projects/{pid}").json()["project"]["total_budget"] == 60000.0


