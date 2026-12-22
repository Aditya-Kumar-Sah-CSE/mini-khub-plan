from sqlalchemy import Engine, inspect, text
from sqlalchemy.orm import Session

import app.models  # noqa: F401 - register all ORM tables with Base.metadata
from app.data.infrastructure_seed import (
    INFRA_PROVIDERS_SEED,
    INFRA_SERVICES_SEED,
    PROVIDER_INTEGRATIONS_SEED,
)
from app.data.template_seed import FEATURE_TEMPLATES_SEED
from app.db.session import Base, engine
from app.models.activity import DeveloperSettings
from app.models.feature import FeatureCategory
from app.models.infrastructure import (
    InfrastructurePricingSnapshot,
    InfrastructureProviderCatalog,
    InfrastructureServiceCatalog,
    ProviderIntegration,
)
from app.models.template import (
    FeatureTemplate,
    FeatureTemplateGroup,
    FeatureTemplateItem,
)

DEFAULT_CATEGORIES = [
    ("basic", "Basic Features", 1),
    ("additional", "Additional Features", 2),
    ("client_requested", "Client Requested", 3),
    ("custom", "Custom Features", 4),
]


def _ensure_task_columns(target_engine: Engine) -> None:
    inspector = inspect(target_engine)
    if "tasks" not in inspector.get_table_names():
        return

    existing_cols = {col["name"] for col in inspector.get_columns("tasks")}
    dialect = target_engine.dialect.name
    bool_default = "0" if dialect == "sqlite" else "FALSE"

    additions = [
        ("project_id", "INTEGER NULL"),
        ("feature_id", "INTEGER NULL"),
        ("assignee_name", "VARCHAR(120) NULL"),
        ("is_client_visible", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
        ("completed_at", "TIMESTAMP NULL"),
    ]
    with target_engine.begin() as conn:
        for col_name, col_def in additions:
            if col_name not in existing_cols:
                conn.execute(text(f"ALTER TABLE tasks ADD COLUMN {col_name} {col_def}"))


def _ensure_pricing_columns(target_engine: Engine) -> None:
    inspector = inspect(target_engine)
    tables = set(inspector.get_table_names())

    with target_engine.begin() as conn:
        if "projects" in tables:
            existing_proj_cols = {col["name"] for col in inspector.get_columns("projects")}
            proj_additions = [
                ("template_id", "INTEGER NULL"),
                ("pricing_mode", "VARCHAR(20) NOT NULL DEFAULT 'standard'"),
                ("default_budget", "NUMERIC(12, 2) NOT NULL DEFAULT 0"),
                ("negotiated_budget", "NUMERIC(12, 2) NOT NULL DEFAULT 0"),
                ("discount_amount", "NUMERIC(12, 2) NOT NULL DEFAULT 0"),
                ("other_charges", "NUMERIC(12, 2) NOT NULL DEFAULT 0"),
                ("client_agreed_budget", "NUMERIC(12, 2) NULL"),
            ]
            for col_name, col_def in proj_additions:
                if col_name not in existing_proj_cols:
                    conn.execute(text(f"ALTER TABLE projects ADD COLUMN {col_name} {col_def}"))
            conn.execute(
                text(
                    "UPDATE projects SET default_budget = total_budget WHERE default_budget = 0 AND total_budget > 0"
                )
            )
            conn.execute(
                text(
                    "UPDATE projects SET negotiated_budget = total_budget WHERE negotiated_budget = 0 AND total_budget > 0"
                )
            )

        if "project_features" in tables:
            existing_feat_cols = {col["name"] for col in inspector.get_columns("project_features")}
            bool_default = "0" if target_engine.dialect.name == "sqlite" else "FALSE"
            feat_additions = [
                ("group_name", "VARCHAR(120) NULL"),
                ("default_price", "NUMERIC(12, 2) NOT NULL DEFAULT 0"),
                ("custom_price", "NUMERIC(12, 2) NULL"),
                ("quantity", "INTEGER NOT NULL DEFAULT 1"),
                ("estimated_days", "NUMERIC(6, 2) NULL"),
                ("is_custom", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
            ]
            for col_name, col_def in feat_additions:
                if col_name not in existing_feat_cols:
                    conn.execute(
                        text(f"ALTER TABLE project_features ADD COLUMN {col_name} {col_def}")
                    )
            conn.execute(
                text(
                    "UPDATE project_features SET default_price = price WHERE default_price = 0 AND price > 0"
                )
            )


def seed_templates(db: Session) -> None:
    existing_slugs = {row.slug for row in db.query(FeatureTemplate.slug).all()}
    for tpl_idx, tpl_data in enumerate(FEATURE_TEMPLATES_SEED, start=1):
        if tpl_data["slug"] in existing_slugs:
            continue
        tpl = FeatureTemplate(
            slug=tpl_data["slug"],
            category=tpl_data["category"],
            name=tpl_data["name"],
            description=tpl_data["description"],
            icon=tpl_data["icon"],
            is_system=True,
            sort_order=tpl_idx,
        )
        db.add(tpl)
        db.flush()

        for grp_idx, grp_data in enumerate(tpl_data["groups"], start=1):
            grp = FeatureTemplateGroup(
                template_id=tpl.id,
                slug=grp_data["slug"],
                name=grp_data["name"],
                description=grp_data["description"],
                is_core=grp_data.get("is_core", False),
                sort_order=grp_idx,
            )
            db.add(grp)
            db.flush()

            for item_idx, item_data in enumerate(grp_data["items"], start=1):
                db.add(
                    FeatureTemplateItem(
                        group_id=grp.id,
                        title=item_data["title"],
                        description=item_data["description"],
                        default_price=item_data["default_price"],
                        estimated_days=item_data["estimated_days"],
                        priority=item_data["priority"],
                        is_required=item_data["is_required"],
                        sort_order=item_idx,
                    )
                )


def seed_infrastructure(db: Session) -> None:
    existing_services = {
        s.slug: s for s in db.query(InfrastructureServiceCatalog).all()
    }
    for slug, name, desc, layer, billing_unit, sort_order in INFRA_SERVICES_SEED:
        if slug not in existing_services:
            svc = InfrastructureServiceCatalog(
                slug=slug,
                name=name,
                description=desc,
                layer=layer,
                default_billing_unit=billing_unit,
                sort_order=sort_order,
            )
            db.add(svc)
            db.flush()
            existing_services[slug] = svc

    existing_providers = {
        p.code: p for p in db.query(InfrastructureProviderCatalog).all()
    }
    for p_data in INFRA_PROVIDERS_SEED:
        provider = existing_providers.get(p_data["code"])
        if provider is None:
            svc = existing_services[p_data["service_slug"]]
            provider = InfrastructureProviderCatalog(
                code=p_data["code"],
                service_id=svc.id,
                service_slug=p_data["service_slug"],
                name=p_data["name"],
                description=p_data["description"],
                official_pricing_url=p_data["official_pricing_url"],
                adapter_type=p_data["adapter_type"],
                supports_api=p_data["supports_api"],
                regions_json=p_data.get("regions", []),
                pros_json=p_data.get("pros", []),
                cons_json=p_data.get("cons", []),
                is_active=True,
                is_custom=False,
            )
            db.add(provider)
            db.flush()
            existing_providers[provider.code] = provider

        existing_plans = {
            (s.plan_name, s.region)
            for s in db.query(InfrastructurePricingSnapshot)
            .filter(InfrastructurePricingSnapshot.provider_id == provider.id)
            .all()
        }
        for plan in p_data.get("plans", []):
            key = (plan["plan_name"], plan.get("region", "global"))
            if key in existing_plans:
                continue
            db.add(
                InfrastructurePricingSnapshot(
                    provider_id=provider.id,
                    service_slug=p_data["service_slug"],
                    plan_name=plan["plan_name"],
                    sku_code=plan.get("sku_code"),
                    region=plan.get("region", "global"),
                    currency=plan.get("currency", "USD"),
                    billing_unit=plan.get("billing_unit", "month"),
                    base_price=plan.get("base_price"),
                    included_quota_json=plan.get("included_quota", {}),
                    overage_price=plan.get("overage_price"),
                    overage_unit=plan.get("overage_unit"),
                    cpu_spec=plan.get("cpu_spec"),
                    ram_gb=plan.get("ram_gb"),
                    storage_gb=plan.get("storage_gb"),
                    bandwidth_gb=plan.get("bandwidth_gb"),
                    max_connections=plan.get("max_connections"),
                    max_requests_month=plan.get("max_requests_month"),
                    source_type="manual",
                    source_url=p_data["official_pricing_url"],
                    is_verified=bool(plan.get("is_verified", False)),
                    notes=plan.get("notes"),
                )
            )

    existing_integrations = {
        i.provider_code for i in db.query(ProviderIntegration).all()
    }
    for integ in PROVIDER_INTEGRATIONS_SEED:
        if integ["provider_code"] not in existing_integrations:
            db.add(
                ProviderIntegration(
                    provider_code=integ["provider_code"],
                    display_name=integ["display_name"],
                    adapter_type=integ["adapter_type"],
                    enabled=integ["enabled"],
                    requires_api_key=integ["requires_api_key"],
                    env_var_names_json=integ["env_var_names"],
                    refresh_interval_hours=integ["refresh_interval_hours"],
                    rate_limit_per_hour=integ["rate_limit_per_hour"],
                )
            )


def seed_defaults(db: Session) -> None:
    existing_slugs = {row.slug for row in db.query(FeatureCategory).all()}
    for slug, name, sort_order in DEFAULT_CATEGORIES:
        if slug not in existing_slugs:
            db.add(FeatureCategory(slug=slug, name=name, sort_order=sort_order))

    if db.query(DeveloperSettings).first() is None:
        db.add(DeveloperSettings())

    seed_templates(db)
    seed_infrastructure(db)
    db.commit()


def _ensure_infra_columns(target_engine: Engine) -> None:
    inspector = inspect(target_engine)
    tables = set(inspector.get_table_names())
    bool_default = "0" if target_engine.dialect.name == "sqlite" else "FALSE"

    with target_engine.begin() as conn:
        if "provider_integrations" in tables:
            cols = {c["name"] for c in inspector.get_columns("provider_integrations")}
            for name, col_def in [
                ("encrypted_credentials", "TEXT NULL"),
                ("credentials_configured", f"BOOLEAN NOT NULL DEFAULT {bool_default}"),
                ("credentials_updated_at", "TIMESTAMP NULL"),
            ]:
                if name not in cols:
                    conn.execute(text(f"ALTER TABLE provider_integrations ADD COLUMN {name} {col_def}"))

        if "project_infrastructure_profiles" in tables:
            cols = {c["name"] for c in inspector.get_columns("project_infrastructure_profiles")}
            for name, col_def in [
                ("budget_alert_percent", "INTEGER NOT NULL DEFAULT 80"),
                ("expiry_warning_days", "INTEGER NOT NULL DEFAULT 30"),
                ("domain_expiry_date", "DATE NULL"),
                ("ssl_expiry_date", "DATE NULL"),
            ]:
                if name not in cols:
                    conn.execute(
                        text(f"ALTER TABLE project_infrastructure_profiles ADD COLUMN {name} {col_def}")
                    )


def run_migrations(target_engine: Engine | None = None) -> None:
    active_engine = target_engine or engine
    Base.metadata.create_all(bind=active_engine)
    _ensure_task_columns(active_engine)
    _ensure_pricing_columns(active_engine)
    _ensure_infra_columns(active_engine)
    with Session(active_engine) as db:
        seed_defaults(db)


if __name__ == "__main__":
    run_migrations()
    print("BuildFlow migrations, pricing columns, and 13 templates applied.")
