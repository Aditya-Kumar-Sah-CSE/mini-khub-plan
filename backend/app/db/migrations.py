from sqlalchemy import Engine, inspect, text
from sqlalchemy.orm import Session

import app.models  # noqa: F401 - register all ORM tables with Base.metadata
from app.data.template_seed import FEATURE_TEMPLATES_SEED
from app.db.session import Base, engine
from app.models.activity import DeveloperSettings
from app.models.feature import FeatureCategory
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


def seed_defaults(db: Session) -> None:
    existing_slugs = {row.slug for row in db.query(FeatureCategory).all()}
    for slug, name, sort_order in DEFAULT_CATEGORIES:
        if slug not in existing_slugs:
            db.add(FeatureCategory(slug=slug, name=name, sort_order=sort_order))

    if db.query(DeveloperSettings).first() is None:
        db.add(DeveloperSettings())

    seed_templates(db)
    db.commit()


def run_migrations(target_engine: Engine | None = None) -> None:
    active_engine = target_engine or engine
    Base.metadata.create_all(bind=active_engine)
    _ensure_task_columns(active_engine)
    _ensure_pricing_columns(active_engine)
    with Session(active_engine) as db:
        seed_defaults(db)


if __name__ == "__main__":
    run_migrations()
    print("BuildFlow migrations, pricing columns, and 13 templates applied.")
