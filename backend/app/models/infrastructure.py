from datetime import datetime, timezone
from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class InfrastructureServiceCatalog(Base):
    __tablename__ = "infrastructure_service_catalog"

    id = Column(Integer, primary_key=True, autoincrement=True)
    slug = Column(String(60), nullable=False, unique=True, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    layer = Column(String(40), nullable=False, default="backend")
    default_billing_unit = Column(String(30), nullable=False, default="month")
    sort_order = Column(Integer, nullable=False, default=0)

    providers = relationship(
        "InfrastructureProviderCatalog",
        back_populates="service",
        cascade="all, delete-orphan",
    )


class InfrastructureProviderCatalog(Base):
    __tablename__ = "infrastructure_provider_catalog"

    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String(80), nullable=False, unique=True, index=True)
    service_id = Column(
        Integer,
        ForeignKey("infrastructure_service_catalog.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    service_slug = Column(String(60), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    official_pricing_url = Column(String(500), nullable=False)
    adapter_type = Column(String(40), nullable=False, default="manual")
    supports_api = Column(Boolean, nullable=False, default=False)
    regions_json = Column(JSON, nullable=False, default=list)
    pros_json = Column(JSON, nullable=False, default=list)
    cons_json = Column(JSON, nullable=False, default=list)
    is_active = Column(Boolean, nullable=False, default=True)
    is_custom = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    service = relationship("InfrastructureServiceCatalog", back_populates="providers")
    pricing_snapshots = relationship(
        "InfrastructurePricingSnapshot",
        back_populates="provider",
        cascade="all, delete-orphan",
    )


class InfrastructurePricingSnapshot(Base):
    __tablename__ = "infrastructure_pricing_snapshots"

    id = Column(Integer, primary_key=True, autoincrement=True)
    provider_id = Column(
        Integer,
        ForeignKey("infrastructure_provider_catalog.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    service_slug = Column(String(60), nullable=False, index=True)
    plan_name = Column(String(160), nullable=False)
    sku_code = Column(String(120), nullable=True, index=True)
    region = Column(String(80), nullable=False, default="global")
    currency = Column(String(10), nullable=False, default="USD")
    billing_unit = Column(String(30), nullable=False, default="month")
    base_price = Column(Numeric(14, 4), nullable=True)
    included_quota_json = Column(JSON, nullable=False, default=dict)
    overage_price = Column(Numeric(14, 6), nullable=True)
    overage_unit = Column(String(40), nullable=True)
    cpu_spec = Column(String(80), nullable=True)
    ram_gb = Column(Numeric(10, 2), nullable=True)
    storage_gb = Column(Numeric(12, 2), nullable=True)
    bandwidth_gb = Column(Numeric(12, 2), nullable=True)
    max_connections = Column(Integer, nullable=True)
    max_requests_month = Column(Integer, nullable=True)
    source_type = Column(String(20), nullable=False, default="manual")
    source_url = Column(String(500), nullable=False)
    is_verified = Column(Boolean, nullable=False, default=False)
    last_fetched_at = Column(DateTime, nullable=True)
    last_verified_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    provider = relationship("InfrastructureProviderCatalog", back_populates="pricing_snapshots")

    __table_args__ = (
        Index("idx_infra_price_provider_service", provider_id, service_slug),
        Index("idx_infra_price_plan_region", provider_id, plan_name, region),
    )


class InfrastructureFxRate(Base):
    __tablename__ = "infrastructure_fx_rates"

    id = Column(Integer, primary_key=True, autoincrement=True)
    base_currency = Column(String(10), nullable=False, index=True)
    quote_currency = Column(String(10), nullable=False, index=True)
    rate = Column(Numeric(14, 6), nullable=False)
    source_type = Column(String(20), nullable=False, default="api")
    source_url = Column(String(500), nullable=True)
    fetched_at = Column(DateTime, nullable=False, default=_utcnow)

    __table_args__ = (
        UniqueConstraint("base_currency", "quote_currency", name="uq_infra_fx_pair"),
    )


class ProviderIntegration(Base):
    __tablename__ = "provider_integrations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    provider_code = Column(String(60), nullable=False, unique=True, index=True)
    display_name = Column(String(120), nullable=False)
    adapter_type = Column(String(40), nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)
    requires_api_key = Column(Boolean, nullable=False, default=False)
    env_var_names_json = Column(JSON, nullable=False, default=list)
    refresh_interval_hours = Column(Integer, nullable=False, default=24)
    rate_limit_per_hour = Column(Integer, nullable=False, default=12)
    last_sync_at = Column(DateTime, nullable=True)
    last_sync_status = Column(String(30), nullable=True)
    last_sync_message = Column(Text, nullable=True)
    encrypted_credentials = Column(Text, nullable=True)
    credentials_configured = Column(Boolean, nullable=False, default=False)
    credentials_updated_at = Column(DateTime, nullable=True)
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )


class ProjectInfrastructureProfile(Base):
    __tablename__ = "project_infrastructure_profiles"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    billing_arrangement = Column(String(40), nullable=False, default="client_direct")
    currency = Column(String(10), nullable=False, default="INR")
    monthly_infra_budget = Column(Numeric(14, 2), nullable=True)
    tax_label = Column(String(40), nullable=False, default="GST")
    tax_rate_percent = Column(Numeric(6, 2), nullable=False, default=18)
    contingency_percent = Column(Numeric(6, 2), nullable=False, default=10)
    developer_margin_percent = Column(Numeric(6, 2), nullable=False, default=0)
    management_fee_monthly = Column(Numeric(14, 2), nullable=False, default=0)
    support_fee_monthly = Column(Numeric(14, 2), nullable=False, default=0)
    one_time_setup_fee = Column(Numeric(14, 2), nullable=False, default=0)
    warn_threshold_percent = Column(Integer, nullable=False, default=70)
    scale_threshold_percent = Column(Integer, nullable=False, default=85)
    critical_threshold_percent = Column(Integer, nullable=False, default=95)
    budget_alert_percent = Column(Integer, nullable=False, default=80)
    expiry_warning_days = Column(Integer, nullable=False, default=30)
    domain_expiry_date = Column(Date, nullable=True)
    ssl_expiry_date = Column(Date, nullable=True)
    share_infra_with_client = Column(Boolean, nullable=False, default=False)
    is_ecommerce = Column(Boolean, nullable=False, default=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )


class ProjectServiceSelection(Base):
    __tablename__ = "project_service_selections"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    service_slug = Column(String(60), nullable=False, index=True)
    provider_id = Column(
        Integer,
        ForeignKey("infrastructure_provider_catalog.id", ondelete="SET NULL"),
        nullable=True,
    )
    pricing_snapshot_id = Column(
        Integer,
        ForeignKey("infrastructure_pricing_snapshots.id", ondelete="SET NULL"),
        nullable=True,
    )
    region = Column(String(80), nullable=False, default="global")
    quantity = Column(Numeric(10, 2), nullable=False, default=1)
    is_optional = Column(Boolean, nullable=False, default=False)
    is_enabled = Column(Boolean, nullable=False, default=True)
    custom_price_override = Column(Numeric(14, 4), nullable=True)
    custom_currency_override = Column(String(10), nullable=True)
    custom_billing_unit = Column(String(30), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )

    provider = relationship("InfrastructureProviderCatalog")
    pricing_snapshot = relationship("InfrastructurePricingSnapshot")

    __table_args__ = (
        Index("idx_proj_svc_sel_project", project_id, service_slug),
    )


class InfrastructureUsageAssumptions(Base):
    __tablename__ = "infrastructure_usage_assumptions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    registered_users = Column(Integer, nullable=False, default=500)
    mau = Column(Integer, nullable=False, default=200)
    dau = Column(Integer, nullable=False, default=40)
    peak_concurrent_users = Column(Integer, nullable=False, default=15)
    requests_per_user = Column(Integer, nullable=False, default=40)
    monthly_page_views = Column(Integer, nullable=False, default=15000)
    monthly_orders = Column(Integer, nullable=False, default=0)
    avg_order_value = Column(Numeric(14, 2), nullable=False, default=0)
    product_image_storage_gb = Column(Numeric(12, 2), nullable=False, default=2)
    monthly_bandwidth_gb = Column(Numeric(12, 2), nullable=False, default=20)
    emails_per_month = Column(Integer, nullable=False, default=1000)
    database_storage_gb = Column(Numeric(12, 2), nullable=False, default=1)
    file_upload_volume_gb = Column(Numeric(12, 2), nullable=False, default=1)
    gateway_percent_fee = Column(Numeric(6, 3), nullable=False, default=2)
    gateway_fixed_fee = Column(Numeric(10, 2), nullable=False, default=0)
    gateway_tax_percent = Column(Numeric(6, 2), nullable=False, default=18)
    payment_method_mix_json = Column(JSON, nullable=False, default=dict)
    updated_at = Column(
        DateTime,
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
        server_default=func.current_timestamp(),
    )


class InfrastructureCostEstimate(Base):
    __tablename__ = "infrastructure_cost_estimates"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    label = Column(String(160), nullable=False, default="Current Estimate")
    currency = Column(String(10), nullable=False, default="INR")
    fx_rate_used = Column(Numeric(14, 6), nullable=True)
    fx_source = Column(String(200), nullable=True)
    fx_timestamp = Column(DateTime, nullable=True)
    one_time_total = Column(Numeric(14, 2), nullable=False, default=0)
    monthly_recurring_total = Column(Numeric(14, 2), nullable=False, default=0)
    annual_recurring_total = Column(Numeric(14, 2), nullable=False, default=0)
    monthly_usage_overage_total = Column(Numeric(14, 2), nullable=False, default=0)
    annualized_domain_total = Column(Numeric(14, 2), nullable=False, default=0)
    contingency_amount = Column(Numeric(14, 2), nullable=False, default=0)
    tax_amount = Column(Numeric(14, 2), nullable=False, default=0)
    internal_monthly_total = Column(Numeric(14, 2), nullable=False, default=0)
    internal_annual_total = Column(Numeric(14, 2), nullable=False, default=0)
    client_one_time_total = Column(Numeric(14, 2), nullable=False, default=0)
    client_monthly_total = Column(Numeric(14, 2), nullable=False, default=0)
    client_annual_total = Column(Numeric(14, 2), nullable=False, default=0)
    developer_monthly_profit = Column(Numeric(14, 2), nullable=False, default=0)
    payment_gmv_monthly = Column(Numeric(16, 2), nullable=False, default=0)
    payment_gateway_monthly_fee = Column(Numeric(14, 2), nullable=False, default=0)
    payment_net_settlement = Column(Numeric(16, 2), nullable=False, default=0)
    cost_per_active_user = Column(Numeric(14, 4), nullable=False, default=0)
    has_unverified_prices = Column(Boolean, nullable=False, default=False)
    stale_price_count = Column(Integer, nullable=False, default=0)
    summary_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    line_items = relationship(
        "InfrastructureCostLineItem",
        back_populates="estimate",
        cascade="all, delete-orphan",
    )


class InfrastructureCostLineItem(Base):
    __tablename__ = "infrastructure_cost_line_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    estimate_id = Column(
        Integer,
        ForeignKey("infrastructure_cost_estimates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    service_slug = Column(String(60), nullable=False)
    provider_name = Column(String(120), nullable=False)
    plan_name = Column(String(160), nullable=False)
    category_type = Column(String(30), nullable=False, default="monthly")
    billing_unit = Column(String(30), nullable=False, default="month")
    native_currency = Column(String(10), nullable=False, default="USD")
    native_amount = Column(Numeric(14, 4), nullable=True)
    fx_rate = Column(Numeric(14, 6), nullable=True)
    converted_amount = Column(Numeric(14, 2), nullable=False, default=0)
    monthly_equivalent = Column(Numeric(14, 2), nullable=False, default=0)
    annual_equivalent = Column(Numeric(14, 2), nullable=False, default=0)
    formula_explanation = Column(Text, nullable=True)
    source_type = Column(String(20), nullable=False, default="manual")
    source_url = Column(String(500), nullable=True)
    is_verified = Column(Boolean, nullable=False, default=False)
    is_stale = Column(Boolean, nullable=False, default=False)
    last_verified_at = Column(DateTime, nullable=True)

    estimate = relationship("InfrastructureCostEstimate", back_populates="line_items")


class InfrastructureScalingScenario(Base):
    __tablename__ = "infrastructure_scaling_scenarios"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_tier = Column(Integer, nullable=False)
    label = Column(String(80), nullable=False)
    monthly_total = Column(Numeric(14, 2), nullable=False, default=0)
    annual_total = Column(Numeric(14, 2), nullable=False, default=0)
    cost_per_user = Column(Numeric(14, 4), nullable=False, default=0)
    recommended_hosting_plan = Column(String(160), nullable=True)
    recommended_db_plan = Column(String(160), nullable=True)
    cpu_required = Column(String(60), nullable=True)
    ram_gb_required = Column(Numeric(10, 2), nullable=False, default=0)
    storage_gb_required = Column(Numeric(12, 2), nullable=False, default=0)
    bandwidth_gb_required = Column(Numeric(12, 2), nullable=False, default=0)
    db_connections_required = Column(Integer, nullable=False, default=0)
    monthly_api_requests = Column(Integer, nullable=False, default=0)
    estimated_utilization_pct = Column(Numeric(6, 2), nullable=False, default=0)
    utilization_level = Column(String(20), nullable=False, default="ok")
    breakdown_json = Column(JSON, nullable=False, default=dict)
    recommendations_json = Column(JSON, nullable=False, default=list)
    computed_at = Column(DateTime, nullable=False, default=_utcnow)


class InfrastructureDeploymentChecklist(Base):
    __tablename__ = "infrastructure_deployment_checklists"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category = Column(String(40), nullable=False, index=True)
    item_key = Column(String(80), nullable=False)
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    is_completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime, nullable=True)
    linked_task_id = Column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
    )
    sort_order = Column(Integer, nullable=False, default=0)

    __table_args__ = (
        UniqueConstraint("project_id", "item_key", name="uq_infra_checklist_proj_key"),
    )


class InfrastructureCostHistory(Base):
    __tablename__ = "infrastructure_cost_history"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    estimate_id = Column(
        Integer,
        ForeignKey("infrastructure_cost_estimates.id", ondelete="SET NULL"),
        nullable=True,
    )
    period_label = Column(String(60), nullable=False)
    estimated_monthly = Column(Numeric(14, 2), nullable=False, default=0)
    actual_monthly = Column(Numeric(14, 2), nullable=True)
    estimated_annual = Column(Numeric(14, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)
    recorded_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    __table_args__ = (
        Index("idx_infra_history_proj_recorded", project_id, recorded_at),
    )


class InfrastructureActualExpense(Base):
    __tablename__ = "infrastructure_actual_expenses"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    period_label = Column(String(60), nullable=False)
    service_slug = Column(String(60), nullable=False)
    provider_name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    billing_cycle = Column(String(20), nullable=False, default="monthly")
    native_currency = Column(String(10), nullable=False, default="INR")
    native_amount = Column(Numeric(14, 4), nullable=False)
    fx_rate = Column(Numeric(14, 6), nullable=False, default=1)
    fx_source = Column(String(200), nullable=True)
    fx_timestamp = Column(DateTime, nullable=True)
    converted_amount = Column(Numeric(14, 2), nullable=False)
    monthly_equivalent = Column(Numeric(14, 2), nullable=False)
    source_type = Column(String(20), nullable=False, default="manual")
    invoice_reference = Column(String(120), nullable=True)
    expense_date = Column(Date, nullable=True)
    recorded_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    __table_args__ = (
        Index("idx_infra_actual_proj_period", project_id, period_label),
    )


class InfrastructureAlert(Base):
    __tablename__ = "infrastructure_alerts"

    id = Column(Integer, primary_key=True, autoincrement=True)
    project_id = Column(
        Integer,
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    dedupe_key = Column(String(120), nullable=False)
    alert_type = Column(String(30), nullable=False)
    severity = Column(String(20), nullable=False, default="warning")
    title = Column(String(180), nullable=False)
    message = Column(Text, nullable=False)
    metric_value = Column(String(80), nullable=True)
    threshold_value = Column(String(80), nullable=True)
    recommended_action = Column(Text, nullable=True)
    is_resolved = Column(Boolean, nullable=False, default=False)
    resolved_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utcnow, server_default=func.current_timestamp())

    __table_args__ = (
        UniqueConstraint("project_id", "dedupe_key", name="uq_infra_alert_proj_key"),
        Index("idx_infra_alerts_proj_resolved", project_id, is_resolved),
    )

