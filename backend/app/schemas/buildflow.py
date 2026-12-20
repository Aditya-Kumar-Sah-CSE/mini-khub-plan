from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


ProjectStatusType = Literal["draft", "active", "in_progress", "review", "completed", "archived"]
PaymentType = Literal["fixed", "milestone", "custom"]
FeatureStatusType = Literal["not_started", "in_progress", "under_review", "completed", "requested", "rejected"]
PriorityType = Literal["low", "medium", "high", "critical"]
PaymentMethodType = Literal["upi", "bank_transfer", "cash", "razorpay", "upi_link"]
PaymentKindType = Literal["advance", "milestone", "partial", "final", "custom"]
PaymentStatusType = Literal["pending", "partial", "paid", "overdue", "cancelled"]
MilestoneStatusType = Literal["planned", "in_progress", "completed"]


class TechStackSchema(BaseModel):
    frontend: str = ""
    backend: str = ""
    database: str = ""
    hosting: str = ""
    other: str = ""


class ClientCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    company: Optional[str] = Field(None, max_length=150)
    email: Optional[str] = Field(None, max_length=255)
    phone: Optional[str] = Field(None, max_length=40)
    notes: Optional[str] = Field(None, max_length=1000)


class ClientResponse(ClientCreate):
    id: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FeatureCategoryResponse(BaseModel):
    id: int
    slug: str
    name: str
    sort_order: int

    model_config = ConfigDict(from_attributes=True)


PricingModeType = Literal["standard", "negotiated"]


class ProjectFeatureInput(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    group_name: Optional[str] = Field(None, max_length=120)
    category_slug: str = Field(default="basic", max_length=60)
    status: FeatureStatusType = Field(default="not_started")
    priority: PriorityType = Field(default="medium")
    price: Decimal = Field(default=Decimal("0"), ge=0)
    default_price: Optional[Decimal] = Field(None, ge=0)
    custom_price: Optional[Decimal] = Field(None, ge=0)
    quantity: int = Field(default=1, ge=1, le=999)
    estimated_days: Optional[Decimal] = Field(default=Decimal("1"), ge=0)
    is_required: bool = False
    is_custom: bool = False
    assignee_name: Optional[str] = Field(None, max_length=120)
    target_date: Optional[date] = None


class FeatureCreate(ProjectFeatureInput):
    pass


class FeatureUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    group_name: Optional[str] = Field(None, max_length=120)
    category_slug: Optional[str] = Field(None, max_length=60)
    status: Optional[FeatureStatusType] = None
    priority: Optional[PriorityType] = None
    price: Optional[Decimal] = Field(None, ge=0)
    default_price: Optional[Decimal] = Field(None, ge=0)
    custom_price: Optional[Decimal] = Field(None, ge=0)
    quantity: Optional[int] = Field(None, ge=1, le=999)
    estimated_days: Optional[Decimal] = Field(None, ge=0)
    is_required: Optional[bool] = None
    is_custom: Optional[bool] = None
    assignee_name: Optional[str] = Field(None, max_length=120)
    target_date: Optional[date] = None
    reason: Optional[str] = Field(None, max_length=500)


class FeatureResponse(BaseModel):
    id: int
    project_id: int
    project_name: Optional[str] = None
    category_id: Optional[int] = None
    category_slug: Optional[str] = None
    category_name: Optional[str] = None
    group_name: Optional[str] = None
    title: str
    description: Optional[str] = None
    status: str
    priority: str
    default_price: float
    custom_price: Optional[float] = None
    quantity: int
    estimated_days: Optional[float] = None
    price: float
    is_required: bool
    is_custom: bool
    is_client_requested: bool
    assignee_name: Optional[str] = None
    target_date: Optional[date] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class MilestoneInput(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    phase_name: Optional[str] = Field(None, max_length=100)
    description: Optional[str] = Field(None, max_length=1000)
    amount: Decimal = Field(default=Decimal("0"), ge=0)
    percentage: Optional[Decimal] = Field(None, ge=0, le=100)
    progress_percent: int = Field(default=0, ge=0, le=100)
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    status: MilestoneStatusType = Field(default="planned")
    sort_order: int = Field(default=0)


class MilestoneCreate(MilestoneInput):
    pass


class MilestoneUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    phase_name: Optional[str] = Field(None, max_length=100)
    description: Optional[str] = Field(None, max_length=1000)
    amount: Optional[Decimal] = Field(None, ge=0)
    percentage: Optional[Decimal] = Field(None, ge=0, le=100)
    progress_percent: Optional[int] = Field(None, ge=0, le=100)
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    status: Optional[MilestoneStatusType] = None
    sort_order: Optional[int] = None


class MilestoneResponse(BaseModel):
    id: int
    project_id: int
    title: str
    phase_name: Optional[str] = None
    description: Optional[str] = None
    amount: float
    percentage: Optional[float] = None
    progress_percent: int
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    status: str
    sort_order: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    category: str = Field(default="Web Application", max_length=80)
    description: Optional[str] = Field(None, max_length=4000)
    status: ProjectStatusType = Field(default="active")
    client_id: Optional[int] = None
    client_name: Optional[str] = Field(None, max_length=150)
    client_company: Optional[str] = Field(None, max_length=150)
    client_email: Optional[str] = Field(None, max_length=255)
    tech_stack: TechStackSchema = Field(default_factory=TechStackSchema)
    currency: str = Field(default="INR", max_length=10)
    payment_type: PaymentType = Field(default="milestone")
    template_id: Optional[int] = None
    pricing_mode: PricingModeType = Field(default="standard")
    default_budget: Optional[Decimal] = Field(None, ge=0)
    negotiated_budget: Optional[Decimal] = Field(None, ge=0)
    discount_amount: Decimal = Field(default=Decimal("0"), ge=0)
    other_charges: Decimal = Field(default=Decimal("0"), ge=0)
    client_agreed_budget: Optional[Decimal] = Field(None, ge=0)
    total_budget: Optional[Decimal] = Field(None, ge=0)
    start_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    allow_client_requests: bool = True
    allow_client_task_visibility: bool = True
    enable_payment_tracking: bool = True
    enable_progress_sharing: bool = True
    include_itemized_in_client_view: bool = True
    features: list[ProjectFeatureInput] = Field(default_factory=list)
    milestones: list[MilestoneInput] = Field(default_factory=list)
    generate_share_link: bool = True


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=160)
    category: Optional[str] = Field(None, max_length=80)
    description: Optional[str] = Field(None, max_length=4000)
    status: Optional[ProjectStatusType] = None
    client_name: Optional[str] = Field(None, max_length=150)
    client_company: Optional[str] = Field(None, max_length=150)
    client_email: Optional[str] = Field(None, max_length=255)
    tech_stack: Optional[TechStackSchema] = None
    currency: Optional[str] = Field(None, max_length=10)
    payment_type: Optional[PaymentType] = None
    pricing_mode: Optional[PricingModeType] = None
    discount_amount: Optional[Decimal] = Field(None, ge=0)
    other_charges: Optional[Decimal] = Field(None, ge=0)
    client_agreed_budget: Optional[Decimal] = Field(None, ge=0)
    total_budget: Optional[Decimal] = Field(None, ge=0)
    start_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    allow_client_requests: Optional[bool] = None
    allow_client_task_visibility: Optional[bool] = None
    enable_payment_tracking: Optional[bool] = None
    enable_progress_sharing: Optional[bool] = None
    include_itemized_in_client_view: Optional[bool] = None


class ProjectMetrics(BaseModel):
    progress_percent: int
    features_total: int
    features_completed: int
    features_in_progress: int
    features_pending: int
    pending_requests_count: int
    tasks_total: int
    tasks_completed: int
    total_budget: float
    features_budget_total: float = 0.0
    amount_received: float
    pending_amount: float
    overdue_amount: float
    remaining_budget: float


class ShareTokenSummaryResponse(BaseModel):
    id: int
    project_id: int
    token_prefix: str
    label: str
    expires_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None
    last_accessed_at: Optional[datetime] = None
    created_at: datetime
    is_active: bool


class ShareTokenCreatedResponse(ShareTokenSummaryResponse):
    raw_token: str
    share_path: str


class ShareTokenCreate(BaseModel):
    label: str = Field(default="Client Workspace Link", min_length=1, max_length=100)
    expires_in_days: Optional[int] = Field(default=30, ge=1, le=365)


class ProjectSummaryResponse(BaseModel):
    id: int
    name: str
    category: str
    description: Optional[str] = None
    status: str
    currency: str
    payment_type: str
    template_id: Optional[int] = None
    pricing_mode: str = "standard"
    default_budget: float = 0.0
    negotiated_budget: float = 0.0
    discount_amount: float = 0.0
    other_charges: float = 0.0
    client_agreed_budget: Optional[float] = None
    total_budget: float
    start_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    client_id: int
    client_name: str
    client_company: Optional[str] = None
    tech_stack: dict
    progress_percent: int
    features_total: int
    features_completed: int
    tasks_total: int
    tasks_completed: int
    amount_received: float
    pending_amount: float
    overdue_amount: float
    pending_requests_count: int
    active_share_token_prefix: Optional[str] = None
    archived_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class PaymentCreate(BaseModel):
    milestone_id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=160)
    payment_kind: PaymentKindType = Field(default="milestone")
    amount_due: Decimal = Field(..., gt=0)
    amount_paid: Decimal = Field(default=Decimal("0"), ge=0)
    due_date: Optional[date] = None
    method: Optional[PaymentMethodType] = None
    transaction_ref: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=1000)


class RecordPaymentRequest(BaseModel):
    amount: Decimal = Field(..., gt=0)
    method: PaymentMethodType = Field(default="upi")
    transaction_ref: Optional[str] = Field(None, max_length=120)
    paid_at: Optional[datetime] = None
    notes: Optional[str] = Field(None, max_length=1000)


class PaymentResponse(BaseModel):
    id: int
    project_id: int
    project_name: Optional[str] = None
    milestone_id: Optional[int] = None
    title: str
    payment_kind: str
    amount_due: float
    amount_paid: float
    due_date: Optional[date] = None
    paid_at: Optional[datetime] = None
    method: Optional[str] = None
    provider: str
    transaction_ref: Optional[str] = None
    provider_order_id: Optional[str] = None
    provider_payment_id: Optional[str] = None
    provider_signature_verified: bool
    status: str
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class RazorpayIntentResponse(BaseModel):
    payment_id: int
    configured: bool
    provider: str
    order_id: Optional[str] = None
    amount_paise: int
    currency: str
    key_id: Optional[str] = None
    message: str


class RazorpayVerifyRequest(BaseModel):
    provider_order_id: str = Field(..., min_length=1, max_length=120)
    provider_payment_id: str = Field(..., min_length=1, max_length=120)
    provider_signature: str = Field(..., min_length=1, max_length=256)
    amount: Decimal = Field(..., gt=0)


class InvoiceCreateRequest(BaseModel):
    notes: Optional[str] = Field(None, max_length=1000)


class InvoiceResponse(BaseModel):
    id: int
    project_id: int
    project_name: Optional[str] = None
    client_name: Optional[str] = None
    payment_id: Optional[int] = None
    invoice_number: str
    amount: float
    currency: str
    status: str
    issued_at: datetime
    due_date: Optional[date] = None
    paid_at: Optional[datetime] = None
    line_items: list[dict] = Field(default_factory=list)
    notes: Optional[str] = None
    created_at: datetime


class ClientRequestCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    priority: PriorityType = Field(default="medium")
    suggested_deadline: Optional[date] = None


class ApproveClientRequestPayload(BaseModel):
    price: Decimal = Field(default=Decimal("0"), ge=0)
    default_price: Optional[Decimal] = Field(default=None, ge=0)
    category_slug: str = Field(default="client_requested", max_length=60)
    target_date: Optional[date] = None
    developer_notes: Optional[str] = Field(None, max_length=1000)


class BatchApproveClientRequestsPayload(BaseModel):
    request_ids: list[int] = Field(..., min_length=1, max_length=200)
    discount_percent: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    category_slug: str = Field(default="client_requested", max_length=60)
    developer_notes: Optional[str] = Field(None, max_length=1000)


class BatchApproveClientRequestsResponse(BaseModel):
    approved: list[ClientRequestResponse] = Field(default_factory=list)
    skipped_ids: list[int] = Field(default_factory=list)
    original_total: float = 0.0
    discount_percent: float = 0.0
    discount_amount: float = 0.0
    final_total: float = 0.0


class RejectClientRequestPayload(BaseModel):
    developer_notes: Optional[str] = Field(None, max_length=1000)


class ClientRequestResponse(BaseModel):
    id: int
    project_id: int
    title: str
    description: Optional[str] = None
    priority: str
    estimated_cost: Optional[float] = None
    suggested_deadline: Optional[date] = None
    status: str
    converted_feature_id: Optional[int] = None
    developer_notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ClientFeedbackCreate(BaseModel):
    author_name: Optional[str] = Field(None, max_length=120)
    rating: Optional[int] = Field(None, ge=1, le=5)
    category: Literal["general", "design", "feature", "delivery"] = Field(default="general")
    message: str = Field(..., min_length=2, max_length=2000)


class ClientFeedbackResponse(BaseModel):
    id: int
    project_id: int
    author_name: Optional[str] = None
    rating: Optional[int] = None
    category: str
    message: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ActivityLogResponse(BaseModel):
    id: int
    project_id: Optional[int] = None
    project_name: Optional[str] = None
    event_type: str
    title: str
    description: Optional[str] = None
    actor: str
    entity_type: Optional[str] = None
    entity_id: Optional[int] = None
    created_at: datetime


class TemplateItemSchema(BaseModel):
    id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    default_price: Decimal = Field(default=Decimal("0"), ge=0)
    estimated_days: Decimal = Field(default=Decimal("1"), ge=0)
    priority: PriorityType = Field(default="medium")
    is_required: bool = False
    sort_order: int = 0


class TemplateGroupSchema(BaseModel):
    id: Optional[int] = None
    slug: str = Field(..., min_length=1, max_length=80)
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=1000)
    is_core: bool = False
    sort_order: int = 0
    items: list[TemplateItemSchema] = Field(default_factory=list)


class TemplateSummaryResponse(BaseModel):
    id: int
    slug: str
    category: str
    name: str
    description: Optional[str] = None
    icon: Optional[str] = None
    is_system: bool
    group_count: int
    feature_count: int
    default_total: float
    estimated_days_total: float


class TemplateDetailResponse(TemplateSummaryResponse):
    groups: list[TemplateGroupSchema] = Field(default_factory=list)


class TemplateCreate(BaseModel):
    slug: Optional[str] = Field(None, max_length=80)
    category: str = Field(..., min_length=1, max_length=120)
    name: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    icon: Optional[str] = Field(default="layers", max_length=60)
    groups: list[TemplateGroupSchema] = Field(default_factory=list)


class TemplateUpdate(BaseModel):
    category: Optional[str] = Field(None, min_length=1, max_length=120)
    name: Optional[str] = Field(None, min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=2000)
    icon: Optional[str] = Field(None, max_length=60)
    groups: Optional[list[TemplateGroupSchema]] = None


class PricingChangeLogResponse(BaseModel):
    id: int
    project_id: int
    feature_id: Optional[int] = None
    change_type: str
    field_name: str
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    reason: Optional[str] = None
    actor: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProjectDetailResponse(BaseModel):
    project: ProjectSummaryResponse
    client: ClientResponse
    metrics: ProjectMetrics
    allow_client_requests: bool
    allow_client_task_visibility: bool
    enable_payment_tracking: bool
    enable_progress_sharing: bool
    include_itemized_in_client_view: bool
    features: list[FeatureResponse]
    milestones: list[MilestoneResponse]
    payments: list[PaymentResponse]
    invoices: list[InvoiceResponse]
    client_requests: list[ClientRequestResponse]
    feedback_items: list[ClientFeedbackResponse]
    share_links: list[ShareTokenSummaryResponse]
    activity_logs: list[ActivityLogResponse]
    pricing_history: list[PricingChangeLogResponse] = Field(default_factory=list)
    client_idea: Optional[ProjectIdeaResponse] = None
    newly_generated_token: Optional[ShareTokenCreatedResponse] = None


class ProjectListResponse(BaseModel):
    items: list[ProjectSummaryResponse]
    total: int


class DashboardResponse(BaseModel):
    total_projects: int
    active_projects: int
    total_revenue: float
    pending_payments: float
    overdue_payments: float
    pending_tasks_count: int
    pending_client_requests_count: int
    active_share_links_count: int
    projects: list[ProjectSummaryResponse]
    recent_activity: list[ActivityLogResponse]


class SettingsResponse(BaseModel):
    id: int
    developer_name: str
    developer_role: str
    studio_name: str
    default_currency: str
    upi_id: Optional[str] = None
    razorpay_mode: str
    razorpay_key_id: Optional[str] = None
    default_token_expiry_days: int
    include_itemized_default: bool
    allow_client_requests_default: bool
    razorpay_configured_on_server: bool = False


class SettingsUpdate(BaseModel):
    developer_name: Optional[str] = Field(None, min_length=1, max_length=120)
    developer_role: Optional[str] = Field(None, min_length=1, max_length=120)
    studio_name: Optional[str] = Field(None, min_length=1, max_length=150)
    default_currency: Optional[str] = Field(None, min_length=1, max_length=10)
    upi_id: Optional[str] = Field(None, max_length=120)
    razorpay_mode: Optional[Literal["disabled", "test", "live"]] = None
    razorpay_key_id: Optional[str] = Field(None, max_length=120)
    default_token_expiry_days: Optional[int] = Field(None, ge=1, le=365)
    include_itemized_default: Optional[bool] = None
    allow_client_requests_default: Optional[bool] = None

    @field_validator("default_currency")
    @classmethod
    def normalize_currency(cls, value: Optional[str]) -> Optional[str]:
        return value.upper() if value else value


class FeatureBatchCreate(BaseModel):
    features: list[FeatureCreate] = Field(..., min_length=1, max_length=200)
    add_to_project_budget: bool = True


class FeatureBulkUpdate(BaseModel):
    feature_ids: list[int] = Field(..., min_length=1, max_length=200)
    status: Optional[FeatureStatusType] = None
    discount_percent: Optional[Decimal] = Field(default=None, ge=0, le=100)
    reason: Optional[str] = Field(default=None, max_length=500)


class ClientFeatureItemResponse(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    category_name: Optional[str] = None
    status: str
    priority: str
    price: Optional[float] = None
    default_price: Optional[float] = None
    custom_price: Optional[float] = None
    quantity: int = 1
    target_date: Optional[date] = None


class IdeaNoteInput(BaseModel):
    id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=160)
    description: str = Field(default="", max_length=4000)


class IdeaNoteResponse(BaseModel):
    id: int
    project_id: int
    title: str
    description: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class IdeaLinkInput(BaseModel):
    id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=160)
    url: str = Field(..., min_length=1, max_length=500)
    description: Optional[str] = Field(None, max_length=1000)

    @field_validator("url")
    @classmethod
    def validate_http_url(cls, value: str) -> str:
        trimmed = value.strip()
        if not (trimmed.startswith("https://") or trimmed.startswith("http://")):
            raise ValueError("Reference URL must start with http:// or https://")
        return trimmed


class IdeaLinkResponse(BaseModel):
    id: int
    project_id: int
    title: str
    url: str
    description: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class IdeaImageMetaInput(BaseModel):
    id: int
    title: str = Field(default="Design Reference", min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=1000)
    sort_order: int = 0


class IdeaImageResponse(BaseModel):
    id: int
    project_id: int
    title: str
    description: Optional[str] = None
    storage_provider: str
    image_url: str
    mime_type: str
    file_size: int
    sort_order: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProjectIdeaUpdateRequest(BaseModel):
    overall_idea: str = Field(default="", max_length=20000)
    template_id: Optional[int] = None
    notes: list[IdeaNoteInput] = Field(default_factory=list, max_length=100)
    links: list[IdeaLinkInput] = Field(default_factory=list, max_length=100)
    images: Optional[list[IdeaImageMetaInput]] = None


class ProjectIdeaResponse(BaseModel):
    project_id: int
    template_id: Optional[int] = None
    category: Optional[str] = None
    overall_idea: str = ""
    updated_by: str = "Client"
    updated_at: Optional[datetime] = None
    notes: list[IdeaNoteResponse] = Field(default_factory=list)
    links: list[IdeaLinkResponse] = Field(default_factory=list)
    images: list[IdeaImageResponse] = Field(default_factory=list)


class ClientBatchRequestItem(BaseModel):
    template_item_id: Optional[int] = None
    title: str = Field(..., min_length=1, max_length=160)
    priority: Optional[PriorityType] = None
    description: Optional[str] = Field(None, max_length=2000)


class ClientBatchRequestCreate(BaseModel):
    items: list[ClientBatchRequestItem] = Field(..., min_length=1, max_length=200)


class ClientBatchRequestResponse(BaseModel):
    created: list[ClientRequestResponse] = Field(default_factory=list)
    skipped_titles: list[str] = Field(default_factory=list)
    total_estimated_cost: float = 0.0


class ClientTemplateItemResponse(BaseModel):
    template_item_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    default_price: Optional[float] = None
    estimated_days: float = 1
    priority: str = "medium"
    is_required: bool = False
    already_added: bool = False
    already_requested: bool = False


class ClientTemplateGroupResponse(BaseModel):
    slug: str
    name: str
    description: Optional[str] = None
    is_core: bool = False
    items: list[ClientTemplateItemResponse] = Field(default_factory=list)


class ClientTaskItemResponse(BaseModel):
    id: int
    title: str
    status: str
    priority: str
    due_date: Optional[date] = None
    feature_title: Optional[str] = None


class ClientWorkspaceResponse(BaseModel):
    project_id: int
    project_name: str
    category: str
    description: Optional[str] = None
    status: str
    currency: str
    start_date: Optional[date] = None
    expected_delivery_date: Optional[date] = None
    client_name: str
    client_company: Optional[str] = None
    developer_name: str
    developer_role: str
    studio_name: str
    tech_stack: dict
    progress_percent: int
    features_completed: int
    features_total: int
    allow_client_requests: bool
    allow_client_task_visibility: bool
    enable_payment_tracking: bool
    include_itemized_in_client_view: bool
    total_budget: Optional[float] = None
    amount_received: Optional[float] = None
    pending_amount: Optional[float] = None
    features: list[ClientFeatureItemResponse]
    visible_tasks: list[ClientTaskItemResponse]
    milestones: list[MilestoneResponse]
    payments: list[PaymentResponse]
    invoices: list[InvoiceResponse]
    client_requests: list[ClientRequestResponse]
    feedback_items: list[ClientFeedbackResponse]
    template_name: Optional[str] = None
    default_features_catalog: list[ClientTemplateGroupResponse] = Field(default_factory=list)
    client_idea: Optional[ProjectIdeaResponse] = None

