export type ProjectStatus = 'draft' | 'active' | 'in_progress' | 'review' | 'completed' | 'archived';
export type PaymentType = 'fixed' | 'milestone' | 'custom';
export type FeatureStatus =
  | 'not_started'
  | 'in_progress'
  | 'under_review'
  | 'completed'
  | 'requested'
  | 'rejected';
export type PriorityLevel = 'low' | 'medium' | 'high' | 'critical';
export type PaymentMethod = 'upi' | 'bank_transfer' | 'cash' | 'razorpay' | 'upi_link';
export type PaymentKind = 'advance' | 'milestone' | 'partial' | 'final' | 'custom';
export type PaymentStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'cancelled';
export type MilestoneStatus = 'planned' | 'in_progress' | 'completed';
export type PricingMode = 'standard' | 'negotiated';

export interface TemplateItem {
  id?: number | null;
  title: string;
  description?: string | null;
  default_price: number;
  estimated_days: number;
  priority: PriorityLevel;
  is_required: boolean;
  sort_order: number;
}

export interface TemplateGroup {
  id?: number | null;
  slug: string;
  name: string;
  description?: string | null;
  is_core: boolean;
  sort_order: number;
  items: TemplateItem[];
}

export interface FeatureTemplateSummary {
  id: number;
  slug: string;
  category: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  is_system: boolean;
  group_count: number;
  feature_count: number;
  default_total: number;
  estimated_days_total: number;
}

export interface FeatureTemplateDetail extends FeatureTemplateSummary {
  groups: TemplateGroup[];
}

export interface PricingChangeLogItem {
  id: number;
  project_id: number;
  feature_id?: number | null;
  change_type: string;
  field_name: string;
  old_value?: string | null;
  new_value?: string | null;
  reason?: string | null;
  actor: string;
  created_at: string;
}

export interface TechStack {
  frontend: string;
  backend: string;
  database: string;
  hosting: string;
  other: string;
}

export interface Client {
  id: number;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeatureCategory {
  id: number;
  slug: string;
  name: string;
  sort_order: number;
}

export interface ProjectFeature {
  id: number;
  project_id: number;
  project_name?: string | null;
  category_id?: number | null;
  category_slug?: string | null;
  category_name?: string | null;
  group_name?: string | null;
  title: string;
  description?: string | null;
  status: FeatureStatus;
  priority: PriorityLevel;
  default_price: number;
  custom_price?: number | null;
  quantity: number;
  estimated_days?: number | null;
  price: number;
  is_required: boolean;
  is_custom: boolean;
  is_client_requested: boolean;
  assignee_name?: string | null;
  target_date?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: number;
  project_id: number;
  title: string;
  phase_name?: string | null;
  description?: string | null;
  amount: number;
  percentage?: number | null;
  progress_percent: number;
  start_date?: string | null;
  due_date?: string | null;
  status: MilestoneStatus;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentRecord {
  id: number;
  project_id: number;
  project_name?: string | null;
  milestone_id?: number | null;
  title: string;
  payment_kind: PaymentKind;
  amount_due: number;
  amount_paid: number;
  due_date?: string | null;
  paid_at?: string | null;
  method?: PaymentMethod | null;
  provider: string;
  transaction_ref?: string | null;
  provider_order_id?: string | null;
  provider_payment_id?: string | null;
  provider_signature_verified: boolean;
  status: PaymentStatus;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceRecord {
  id: number;
  project_id: number;
  project_name?: string | null;
  client_name?: string | null;
  payment_id?: number | null;
  invoice_number: string;
  amount: number;
  currency: string;
  status: string;
  issued_at: string;
  due_date?: string | null;
  paid_at?: string | null;
  line_items: Array<{
    description: string;
    kind: string;
    amount_due: number;
    amount_paid: number;
    transaction_ref?: string | null;
  }>;
  notes?: string | null;
  created_at: string;
}

export interface ClientRequestItem {
  id: number;
  project_id: number;
  title: string;
  description?: string | null;
  priority: PriorityLevel;
  estimated_cost?: number | null;
  suggested_deadline?: string | null;
  status: 'requested' | 'approved' | 'rejected';
  converted_feature_id?: number | null;
  developer_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientFeedbackItem {
  id: number;
  project_id: number;
  author_name?: string | null;
  rating?: number | null;
  category: 'general' | 'design' | 'feature' | 'delivery';
  message: string;
  created_at: string;
}

export interface ShareTokenSummary {
  id: number;
  project_id: number;
  token_prefix: string;
  label: string;
  expires_at?: string | null;
  revoked_at?: string | null;
  last_accessed_at?: string | null;
  created_at: string;
  is_active: boolean;
}

export interface ShareTokenCreated extends ShareTokenSummary {
  raw_token: string;
  share_path: string;
}

export interface ActivityLogItem {
  id: number;
  project_id?: number | null;
  project_name?: string | null;
  event_type: string;
  title: string;
  description?: string | null;
  actor: string;
  entity_type?: string | null;
  entity_id?: number | null;
  created_at: string;
}

export interface ProjectSummary {
  id: number;
  name: string;
  category: string;
  description?: string | null;
  status: ProjectStatus;
  currency: string;
  payment_type: PaymentType;
  template_id?: number | null;
  pricing_mode?: PricingMode;
  default_budget?: number;
  negotiated_budget?: number;
  discount_amount?: number;
  other_charges?: number;
  client_agreed_budget?: number | null;
  total_budget: number;
  start_date?: string | null;
  expected_delivery_date?: string | null;
  client_id: number;
  client_name: string;
  client_company?: string | null;
  tech_stack: TechStack;
  progress_percent: number;
  features_total: number;
  features_completed: number;
  tasks_total: number;
  tasks_completed: number;
  amount_received: number;
  pending_amount: number;
  overdue_amount: number;
  pending_requests_count: number;
  active_share_token_prefix?: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMetrics {
  progress_percent: number;
  features_total: number;
  features_completed: number;
  features_in_progress: number;
  features_pending: number;
  pending_requests_count: number;
  tasks_total: number;
  tasks_completed: number;
  total_budget: number;
  features_budget_total?: number;
  amount_received: number;
  pending_amount: number;
  overdue_amount: number;
  remaining_budget: number;
}

export interface ProjectDetail {
  project: ProjectSummary;
  client: Client;
  metrics: ProjectMetrics;
  allow_client_requests: boolean;
  allow_client_task_visibility: boolean;
  enable_payment_tracking: boolean;
  enable_progress_sharing: boolean;
  include_itemized_in_client_view: boolean;
  features: ProjectFeature[];
  milestones: Milestone[];
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
  client_requests: ClientRequestItem[];
  feedback_items: ClientFeedbackItem[];
  share_links: ShareTokenSummary[];
  activity_logs: ActivityLogItem[];
  pricing_history?: PricingChangeLogItem[];
  client_idea?: ProjectIdea | null;
  newly_generated_token?: ShareTokenCreated | null;
}

export interface IdeaNote {
  id: number;
  project_id: number;
  title: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface IdeaLink {
  id: number;
  project_id: number;
  title: string;
  url: string;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

export interface IdeaImage {
  id: number;
  project_id: number;
  title: string;
  description?: string | null;
  storage_provider: string;
  image_url: string;
  mime_type: string;
  file_size: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectIdea {
  project_id: number;
  template_id?: number | null;
  category?: string | null;
  overall_idea: string;
  updated_by: string;
  updated_at?: string | null;
  notes: IdeaNote[];
  links: IdeaLink[];
  images: IdeaImage[];
}

export interface ClientBatchRequestResponse {
  created: ClientRequestItem[];
  skipped_titles: string[];
  total_estimated_cost: number;
}

export interface BatchApproveClientRequestsResponse {
  approved: ClientRequestItem[];
  skipped_ids: number[];
  original_total: number;
  discount_percent: number;
  discount_amount: number;
  final_total: number;
}

export interface DashboardData {
  total_projects: number;
  active_projects: number;
  total_revenue: number;
  pending_payments: number;
  overdue_payments: number;
  pending_tasks_count: number;
  pending_client_requests_count: number;
  active_share_links_count: number;
  projects: ProjectSummary[];
  recent_activity: ActivityLogItem[];
}

export interface PaymentsListResponse {
  items: PaymentRecord[];
  total: number;
  summary: {
    total_value: number;
    amount_received: number;
    pending_amount: number;
    overdue_amount: number;
  };
}

export interface DeveloperSettings {
  id: number;
  developer_name: string;
  developer_role: string;
  studio_name: string;
  default_currency: string;
  upi_id?: string | null;
  razorpay_mode: 'disabled' | 'test' | 'live';
  razorpay_key_id?: string | null;
  default_token_expiry_days: number;
  include_itemized_default: boolean;
  allow_client_requests_default: boolean;
  razorpay_configured_on_server: boolean;
}

export interface ClientTemplateItem {
  template_item_id?: number | null;
  title: string;
  description?: string | null;
  default_price?: number | null;
  estimated_days: number;
  priority: PriorityLevel;
  is_required: boolean;
  already_added: boolean;
  already_requested: boolean;
}

export interface ClientTemplateGroup {
  slug: string;
  name: string;
  description?: string | null;
  is_core: boolean;
  items: ClientTemplateItem[];
}

export interface ClientWorkspaceData {
  project_id: number;
  project_name: string;
  category: string;
  description?: string | null;
  status: ProjectStatus;
  currency: string;
  start_date?: string | null;
  expected_delivery_date?: string | null;
  client_name: string;
  client_company?: string | null;
  developer_name: string;
  developer_role: string;
  studio_name: string;
  tech_stack: TechStack;
  progress_percent: number;
  features_completed: number;
  features_total: number;
  allow_client_requests: boolean;
  allow_client_task_visibility: boolean;
  enable_payment_tracking: boolean;
  include_itemized_in_client_view: boolean;
  total_budget?: number | null;
  amount_received?: number | null;
  pending_amount?: number | null;
  features: Array<{
    id: number;
    title: string;
    description?: string | null;
    category_name?: string | null;
    status: FeatureStatus;
    priority: PriorityLevel;
    price?: number | null;
    default_price?: number | null;
    custom_price?: number | null;
    quantity?: number;
    target_date?: string | null;
  }>;
  visible_tasks: Array<{
    id: number;
    title: string;
    status: string;
    priority: PriorityLevel;
    due_date?: string | null;
    feature_title?: string | null;
  }>;
  milestones: Milestone[];
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
  client_requests: ClientRequestItem[];
  feedback_items: ClientFeedbackItem[];
  template_name?: string | null;
  default_features_catalog?: ClientTemplateGroup[];
  client_idea?: ProjectIdea | null;
}

