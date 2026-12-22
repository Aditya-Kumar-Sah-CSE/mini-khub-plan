export type InfraBillingArrangement =
  | 'client_direct'
  | 'developer_managed'
  | 'monthly_maintenance';

export type InfraBillingUnit =
  | 'month'
  | 'year'
  | 'one_time'
  | 'gb_month'
  | 'per_1k_emails'
  | 'per_million_req'
  | 'tx_percent';

export interface InfraService {
  id: number;
  slug: string;
  name: string;
  description?: string | null;
  layer: string;
  default_billing_unit: InfraBillingUnit;
  sort_order: number;
}

export interface InfraPricingPlan {
  id: number;
  provider_id: number;
  service_slug: string;
  plan_name: string;
  sku_code?: string | null;
  region: string;
  currency: string;
  billing_unit: InfraBillingUnit;
  base_price: number | null;
  included_quota_json: Record<string, unknown>;
  overage_price: number | null;
  overage_unit?: string | null;
  cpu_spec?: string | null;
  ram_gb: number | null;
  storage_gb: number | null;
  bandwidth_gb: number | null;
  max_connections: number | null;
  max_requests_month: number | null;
  source_type: 'api' | 'manual';
  source_url: string;
  is_verified: boolean;
  is_stale: boolean;
  last_fetched_at?: string | null;
  last_verified_at?: string | null;
  notes?: string | null;
}

export interface InfraProvider {
  id: number;
  code: string;
  service_slug: string;
  name: string;
  description?: string | null;
  official_pricing_url: string;
  adapter_type: string;
  supports_api: boolean;
  regions: string[];
  pros: string[];
  cons: string[];
  is_active: boolean;
  is_custom: boolean;
  plans: InfraPricingPlan[];
}

export interface InfraIntegrationStatus {
  provider_code: string;
  display_name: string;
  adapter_type: string;
  enabled: boolean;
  requires_api_key: boolean;
  env_var_names: string[];
  refresh_interval_hours: number;
  last_sync_at?: string | null;
  last_sync_status?: string | null;
  last_sync_message?: string | null;
  credentials_configured?: boolean;
  credentials_updated_at?: string | null;
  dedicated_encryption_key?: boolean;
  secret_storage_note?: string;
}

export interface InfraFxRate {
  base_currency: string;
  quote_currency: string;
  rate: number | null;
  source_type: string;
  source_url?: string | null;
  fetched_at?: string | null;
  is_stale?: boolean;
}

export interface InfraCatalogPayload {
  services: InfraService[];
  providers: InfraProvider[];
  integrations: InfraIntegrationStatus[];
  fx_rates: InfraFxRate[];
}

export interface InfraProfile {
  id: number;
  project_id: number;
  billing_arrangement: InfraBillingArrangement;
  currency: string;
  monthly_infra_budget: number | null;
  tax_label: string;
  tax_rate_percent: number;
  contingency_percent: number;
  developer_margin_percent: number;
  management_fee_monthly: number;
  support_fee_monthly: number;
  one_time_setup_fee: number;
  warn_threshold_percent: number;
  scale_threshold_percent: number;
  critical_threshold_percent: number;
  budget_alert_percent?: number;
  expiry_warning_days?: number;
  domain_expiry_date?: string | null;
  ssl_expiry_date?: string | null;
  share_infra_with_client: boolean;
  is_ecommerce: boolean;
  notes?: string | null;
  updated_at?: string | null;
}

export interface InfraUsageAssumptions {
  id: number;
  project_id: number;
  registered_users: number;
  mau: number;
  dau: number;
  peak_concurrent_users: number;
  requests_per_user: number;
  monthly_page_views: number;
  monthly_orders: number;
  avg_order_value: number;
  product_image_storage_gb: number;
  monthly_bandwidth_gb: number;
  emails_per_month: number;
  database_storage_gb: number;
  file_upload_volume_gb: number;
  gateway_percent_fee: number;
  gateway_fixed_fee: number;
  gateway_tax_percent: number;
  payment_method_mix_json: Record<string, unknown>;
  updated_at?: string | null;
}

export interface InfraServiceSelection {
  id?: number;
  project_id?: number;
  service_slug: string;
  provider_id: number | null;
  provider_name?: string | null;
  pricing_snapshot_id: number | null;
  plan_name?: string | null;
  region: string;
  quantity: number;
  is_optional: boolean;
  is_enabled: boolean;
  custom_price_override: number | null;
  custom_currency_override?: string | null;
  custom_billing_unit?: InfraBillingUnit | null;
  notes?: string | null;
  plan?: InfraPricingPlan | null;
}

export interface InfraCostLineItem {
  id: number;
  service_slug: string;
  provider_name: string;
  plan_name: string;
  category_type: string;
  billing_unit: string;
  native_currency: string;
  native_amount: number | null;
  fx_rate: number | null;
  converted_amount: number;
  monthly_equivalent: number;
  annual_equivalent: number;
  formula_explanation?: string | null;
  source_type: string;
  source_url?: string | null;
  is_verified: boolean;
  is_stale: boolean;
  last_verified_at?: string | null;
}

export interface InfraCostEstimate {
  id: number;
  project_id: number;
  label: string;
  currency: string;
  fx_rate_used: number | null;
  fx_source?: string | null;
  fx_timestamp?: string | null;
  one_time_total: number;
  monthly_recurring_total: number;
  annual_recurring_total: number;
  monthly_usage_overage_total: number;
  annualized_domain_total: number;
  contingency_amount: number;
  tax_amount: number;
  internal_monthly_total: number;
  internal_annual_total: number;
  client_one_time_total: number;
  client_monthly_total: number;
  client_annual_total: number;
  developer_monthly_profit: number;
  payment_gmv_monthly: number;
  payment_gateway_monthly_fee: number;
  payment_net_settlement: number;
  cost_per_active_user: number;
  has_unverified_prices: boolean;
  stale_price_count: number;
  summary_json: Record<string, unknown>;
  created_at?: string | null;
  line_items: InfraCostLineItem[];
}

export interface InfraRecommendation {
  current_resource: string;
  recommended_resource: string;
  reason: string;
  expected_additional_cost: number | null;
  expected_performance_benefit: string;
}

export interface InfraScalingScenario {
  id: number;
  user_tier: number;
  label: string;
  monthly_total: number;
  annual_total: number;
  cost_per_user: number;
  recommended_hosting_plan?: string | null;
  recommended_db_plan?: string | null;
  cpu_required?: string | null;
  ram_gb_required: number;
  storage_gb_required: number;
  bandwidth_gb_required: number;
  db_connections_required: number;
  monthly_api_requests: number;
  estimated_utilization_pct: number;
  utilization_level: 'ok' | 'monitor' | 'scale' | 'critical';
  breakdown_json: Record<string, number>;
  recommendations_json: InfraRecommendation[];
  computed_at?: string | null;
}

export interface InfraChecklistItem {
  id: number;
  category: string;
  item_key: string;
  title: string;
  description?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
  linked_task_id: number | null;
  sort_order: number;
}

export interface InfraCostHistoryEntry {
  id: number;
  estimate_id: number | null;
  period_label: string;
  estimated_monthly: number;
  actual_monthly: number | null;
  estimated_annual: number;
  notes?: string | null;
  recorded_at?: string | null;
}

export interface InfraActualExpense {
  id: number;
  period_label: string;
  service_slug: string;
  provider_name: string;
  description?: string | null;
  billing_cycle: 'monthly' | 'annual' | 'one_time';
  native_currency: string;
  native_amount: number;
  fx_rate: number;
  fx_source?: string | null;
  fx_timestamp?: string | null;
  converted_amount: number;
  monthly_equivalent: number;
  source_type: string;
  invoice_reference?: string | null;
  expense_date?: string | null;
  recorded_at?: string | null;
}

export interface InfraVarianceRow {
  period_label: string;
  estimated_monthly: number;
  actual_monthly: number;
  variance_amount: number;
  variance_percent: number | null;
  status: 'over_budget' | 'under_budget' | 'on_target';
}

export interface InfraAlertItem {
  id: number;
  dedupe_key: string;
  alert_type: 'budget' | 'storage' | 'database' | 'expiry' | 'pricing' | 'quota';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  metric_value?: string | null;
  threshold_value?: string | null;
  recommended_action?: string | null;
  is_resolved: boolean;
  resolved_at?: string | null;
  created_at?: string | null;
}

export interface InfraArchFinding {
  kind: 'missing' | 'redundant' | 'alternative' | 'optimization';
  severity: 'info' | 'warning' | 'critical';
  service_slug: string;
  title: string;
  reason: string;
  trade_off: string;
  estimated_monthly_impact: number | null;
}

export interface InfraArchIntelligence {
  total_findings: number;
  missing_count: number;
  redundant_count: number;
  alternative_count: number;
  findings: InfraArchFinding[];
}

export interface InfraWorkspaceData {
  project_id: number;
  project_name: string;
  profile: InfraProfile;
  assumptions: InfraUsageAssumptions;
  selections: InfraServiceSelection[];
  latest_estimate: InfraCostEstimate | null;
  estimates_history: Array<{
    id: number;
    label: string;
    currency: string;
    internal_monthly_total: number;
    internal_annual_total: number;
    client_monthly_total: number;
    client_annual_total: number;
    developer_monthly_profit: number;
    has_unverified_prices: boolean;
    created_at?: string | null;
  }>;
  scaling_scenarios: InfraScalingScenario[];
  checklist: InfraChecklistItem[];
  checklist_completion_percent: number;
  cost_history: InfraCostHistoryEntry[];
  actual_expenses?: InfraActualExpense[];
  variance_comparison?: InfraVarianceRow[];
  alerts?: InfraAlertItem[];
  architecture_intelligence?: InfraArchIntelligence;
  fx_usd: InfraFxRate;
}

export interface InfraCompareProviderRow {
  provider_id: number;
  provider_code: string;
  provider_name: string;
  description?: string | null;
  supports_api: boolean;
  adapter_type: string;
  official_pricing_url: string;
  regions: string[];
  pros: string[];
  cons: string[];
  is_selected: boolean;
  plan_name?: string | null;
  billing_unit?: string | null;
  native_currency?: string | null;
  native_price: number | null;
  monthly_converted: number | null;
  annual_converted: number | null;
  included_quota: Record<string, unknown>;
  overage_price: number | null;
  overage_unit?: string | null;
  source_type: string;
  is_verified: boolean;
  last_verified_at?: string | null;
  is_recommended: boolean;
  recommendation_reason?: string | null;
}

export interface InfraCompareResponse {
  service_slug: string;
  currency: string;
  providers: InfraCompareProviderRow[];
}

export interface InfraSyncResponse {
  fx: InfraFxRate;
  adapters: Array<{
    adapter: string;
    status: string;
    updated_count: number;
    message: string;
  }>;
  synced_at: string;
}

export interface ClientInfraReport {
  project_name: string;
  currency: string;
  billing_arrangement: InfraBillingArrangement;
  tech_stack: Record<string, string>;
  client_one_time_total: number;
  client_monthly_total: number;
  client_annual_total: number;
  annualized_domain_total: number;
  tax_label: string;
  tax_rate_percent: number;
  payment_gmv_monthly: number;
  payment_gateway_monthly_fee: number;
  payment_net_settlement: number;
  pricing_last_updated?: string | null;
  has_unverified_prices: boolean;
  fx_source?: string | null;
  fx_timestamp?: string | null;
  providers: Array<{
    service_slug: string;
    provider_name: string;
    plan_name: string;
    region: string;
    source_type: string;
    last_verified_at?: string | null;
  }>;
  assumptions: {
    mau: number;
    dau: number;
    monthly_page_views: number;
    monthly_bandwidth_gb: number;
    emails_per_month: number;
  };
  scaling_tiers: Array<{
    user_tier: number;
    label: string;
    monthly_total: number;
    annual_total: number;
    cost_per_user: number;
    recommended_hosting_plan?: string | null;
    recommended_db_plan?: string | null;
  }>;
}

