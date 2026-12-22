from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


BillingArrangementType = Literal["client_direct", "developer_managed", "monthly_maintenance"]
BillingUnitType = Literal["month", "year", "one_time", "gb_month", "per_1k_emails", "per_million_req", "tx_percent"]


class ProviderCreate(BaseModel):
    service_slug: str = Field(..., min_length=1, max_length=60)
    code: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=1000)
    official_pricing_url: str = Field(..., min_length=8, max_length=500)
    adapter_type: str = Field(default="manual", max_length=40)
    regions: list[str] = Field(default_factory=list)
    pros: list[str] = Field(default_factory=list)
    cons: list[str] = Field(default_factory=list)


class PricingPlanCreate(BaseModel):
    provider_id: int
    plan_name: str = Field(..., min_length=1, max_length=160)
    sku_code: Optional[str] = Field(None, max_length=120)
    region: str = Field(default="global", max_length=80)
    currency: str = Field(default="USD", max_length=10)
    billing_unit: BillingUnitType = "month"
    base_price: Optional[Decimal] = Field(None, ge=0)
    included_quota_json: dict[str, Any] = Field(default_factory=dict)
    overage_price: Optional[Decimal] = Field(None, ge=0)
    overage_unit: Optional[str] = Field(None, max_length=40)
    cpu_spec: Optional[str] = Field(None, max_length=80)
    ram_gb: Optional[Decimal] = Field(None, ge=0)
    storage_gb: Optional[Decimal] = Field(None, ge=0)
    bandwidth_gb: Optional[Decimal] = Field(None, ge=0)
    max_connections: Optional[int] = Field(None, ge=0)
    max_requests_month: Optional[int] = Field(None, ge=0)
    source_url: Optional[str] = Field(None, max_length=500)
    is_verified: bool = True
    notes: Optional[str] = Field(None, max_length=1000)


class PricingPlanUpdate(BaseModel):
    plan_name: Optional[str] = Field(None, min_length=1, max_length=160)
    region: Optional[str] = Field(None, max_length=80)
    currency: Optional[str] = Field(None, max_length=10)
    billing_unit: Optional[BillingUnitType] = None
    base_price: Optional[Decimal] = Field(None, ge=0)
    overage_price: Optional[Decimal] = Field(None, ge=0)
    overage_unit: Optional[str] = Field(None, max_length=40)
    source_url: Optional[str] = Field(None, max_length=500)
    is_verified: Optional[bool] = None
    notes: Optional[str] = Field(None, max_length=1000)


class ManualFxRatePayload(BaseModel):
    base_currency: str = Field(default="USD", min_length=3, max_length=10)
    quote_currency: str = Field(default="INR", min_length=3, max_length=10)
    rate: Decimal = Field(..., gt=0)


class InfraProfileUpdate(BaseModel):
    billing_arrangement: Optional[BillingArrangementType] = None
    currency: Optional[str] = Field(None, min_length=3, max_length=10)
    monthly_infra_budget: Optional[Decimal] = Field(None, ge=0)
    tax_label: Optional[str] = Field(None, max_length=40)
    tax_rate_percent: Optional[Decimal] = Field(None, ge=0, le=100)
    contingency_percent: Optional[Decimal] = Field(None, ge=0, le=100)
    developer_margin_percent: Optional[Decimal] = Field(None, ge=0, le=500)
    management_fee_monthly: Optional[Decimal] = Field(None, ge=0)
    support_fee_monthly: Optional[Decimal] = Field(None, ge=0)
    one_time_setup_fee: Optional[Decimal] = Field(None, ge=0)
    warn_threshold_percent: Optional[int] = Field(None, ge=1, le=99)
    scale_threshold_percent: Optional[int] = Field(None, ge=1, le=99)
    critical_threshold_percent: Optional[int] = Field(None, ge=1, le=100)
    budget_alert_percent: Optional[int] = Field(None, ge=1, le=100)
    expiry_warning_days: Optional[int] = Field(None, ge=1, le=365)
    domain_expiry_date: Optional[date] = None
    ssl_expiry_date: Optional[date] = None
    share_infra_with_client: Optional[bool] = None
    is_ecommerce: Optional[bool] = None
    notes: Optional[str] = Field(None, max_length=2000)


class ServiceSelectionInput(BaseModel):
    service_slug: str = Field(..., min_length=1, max_length=60)
    provider_id: Optional[int] = None
    pricing_snapshot_id: Optional[int] = None
    region: str = Field(default="global", max_length=80)
    quantity: Decimal = Field(default=Decimal("1"), ge=0, le=10000)
    is_optional: bool = False
    is_enabled: bool = True
    custom_price_override: Optional[Decimal] = Field(None, ge=0)
    custom_currency_override: Optional[str] = Field(None, max_length=10)
    custom_billing_unit: Optional[BillingUnitType] = None
    notes: Optional[str] = Field(None, max_length=500)


class ServiceSelectionsReplacePayload(BaseModel):
    selections: list[ServiceSelectionInput] = Field(default_factory=list, max_length=50)


class UsageAssumptionsUpdate(BaseModel):
    registered_users: Optional[int] = Field(None, ge=0)
    mau: Optional[int] = Field(None, ge=0)
    dau: Optional[int] = Field(None, ge=0)
    peak_concurrent_users: Optional[int] = Field(None, ge=0)
    requests_per_user: Optional[int] = Field(None, ge=0)
    monthly_page_views: Optional[int] = Field(None, ge=0)
    monthly_orders: Optional[int] = Field(None, ge=0)
    avg_order_value: Optional[Decimal] = Field(None, ge=0)
    product_image_storage_gb: Optional[Decimal] = Field(None, ge=0)
    monthly_bandwidth_gb: Optional[Decimal] = Field(None, ge=0)
    emails_per_month: Optional[int] = Field(None, ge=0)
    database_storage_gb: Optional[Decimal] = Field(None, ge=0)
    file_upload_volume_gb: Optional[Decimal] = Field(None, ge=0)
    gateway_percent_fee: Optional[Decimal] = Field(None, ge=0, le=20)
    gateway_fixed_fee: Optional[Decimal] = Field(None, ge=0)
    gateway_tax_percent: Optional[Decimal] = Field(None, ge=0, le=50)
    payment_method_mix_json: Optional[dict[str, Any]] = None


class CalculateEstimatePayload(BaseModel):
    label: str = Field(default="Current Estimate", min_length=1, max_length=160)
    custom_users: Optional[int] = Field(None, ge=1, le=5000000)
    record_history: bool = False
    period_label: Optional[str] = Field(None, max_length=60)


class ChecklistTogglePayload(BaseModel):
    is_completed: bool


class CostHistoryCreatePayload(BaseModel):
    period_label: str = Field(..., min_length=1, max_length=60)
    estimated_monthly: Optional[Decimal] = Field(None, ge=0)
    actual_monthly: Optional[Decimal] = Field(None, ge=0)
    estimated_annual: Optional[Decimal] = Field(None, ge=0)
    notes: Optional[str] = Field(None, max_length=1000)


class ActualExpenseCreatePayload(BaseModel):
    period_label: str = Field(..., min_length=1, max_length=60)
    service_slug: str = Field(..., min_length=1, max_length=60)
    provider_name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=500)
    billing_cycle: Literal["monthly", "annual", "one_time"] = "monthly"
    native_currency: str = Field(default="INR", min_length=3, max_length=10)
    native_amount: Decimal = Field(..., ge=0)
    invoice_reference: Optional[str] = Field(None, max_length=120)
    expense_date: Optional[date] = None


class IntegrationCredentialsPayload(BaseModel):
    credentials: dict[str, str] = Field(..., min_length=1)


class PricingSnapshotOut(BaseModel):
    id: int
    provider_id: int
    service_slug: str
    plan_name: str
    sku_code: Optional[str] = None
    region: str
    currency: str
    billing_unit: str
    base_price: Optional[float] = None
    included_quota_json: dict[str, Any]
    overage_price: Optional[float] = None
    overage_unit: Optional[str] = None
    cpu_spec: Optional[str] = None
    ram_gb: Optional[float] = None
    storage_gb: Optional[float] = None
    bandwidth_gb: Optional[float] = None
    max_connections: Optional[int] = None
    max_requests_month: Optional[int] = None
    source_type: str
    source_url: str
    is_verified: bool
    is_stale: bool = False
    last_fetched_at: Optional[datetime] = None
    last_verified_at: Optional[datetime] = None
    notes: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

