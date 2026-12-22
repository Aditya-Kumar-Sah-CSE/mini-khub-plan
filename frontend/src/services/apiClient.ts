import type {
  ActivityLogItem,
  BatchApproveClientRequestsResponse,
  ClientBatchRequestResponse,
  ClientRequestItem,
  ClientWorkspaceData,
  DashboardData,
  DeveloperSettings,
  FeatureCategory,
  FeatureTemplateDetail,
  FeatureTemplateSummary,
  IdeaImage,
  InvoiceRecord,
  Milestone,
  PaymentRecord,
  PaymentsListResponse,
  PricingChangeLogItem,
  PricingMode,
  PriorityLevel,
  ProjectDetail,
  ProjectFeature,
  ProjectIdea,
  ProjectSummary,
  ShareTokenCreated,
  ShareTokenSummary,
} from '../types/buildflow';
import type {
  ClientInfraReport,
  InfraCatalogPayload,
  InfraCompareResponse,
  InfraFxRate,
  InfraPricingPlan,
  InfraSyncResponse,
  InfraWorkspaceData,
} from '../types/infrastructure';
import type {
  CreateIncidentTaskResponse,
  GrafanaDashboardsResponse,
  MonitoringAnalyticsResponse,
  MonitoringCapabilitiesPayload,
  MonitoringConnection,
  MonitoringConnectionCreatePayload,
  MonitoringConnectionTestResult,
  MonitoringConnectionUpdatePayload,
  MonitoringDeploymentsResponse,
  MonitoringDiscoverResponse,
  MonitoringIncidentsResponse,
  MonitoringLogsResponse,
  MonitoringOverviewPayload,
  MonitoringSyncResult,
  MonitoringTracesResponse,
  MonitoringVerifyResponse,
  PrometheusQueryResponse,
} from '../types/monitoring';
import type { Task, TaskListResponse, TaskPriority, TaskStatus } from '../types/task';

export type ApiErrorKind = 'network' | 'auth' | 'not_found' | 'server' | 'client';

export class ApiError extends Error {
  readonly status: number;
  readonly kind: ApiErrorKind;
  readonly url: string;

  constructor(message: string, opts: { status: number; kind: ApiErrorKind; url: string }) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status;
    this.kind = opts.kind;
    this.url = opts.url;
  }
}

export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return 'http://localhost:8000/api/v1';
  if (trimmed.endsWith('/api/v1')) return trimmed;
  return `${trimmed}/api/v1`;
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function resolveAssetUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const origin = API_BASE_URL.replace(/\/api\/v1$/, '');
  return `${origin}${url.startsWith('/') ? url : `/${url}`}`;
}

// Lightweight in-flight deduplication + TTL response cache (zero external deps).
// Prevents duplicate concurrent GET calls (e.g. WorkspaceShell + DashboardPage) and
// makes repeat route visits instant until TTL expires or any mutation runs.
interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const inFlightRequests = new Map<string, Promise<unknown>>();
const responseCache = new Map<string, CacheEntry>();

const DEV_TOKEN_STORAGE_KEY = 'buildflow_dev_token';
let onUnauthorizedHandler: (() => void) | null = null;

export function getDevAuthToken(): string | null {
  try {
    return window.localStorage.getItem(DEV_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setDevAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(DEV_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(DEV_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing
  }
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  const fullPrefix = `${API_BASE_URL}${prefix.startsWith('/') ? prefix : `/${prefix}`}`;
  for (const key of responseCache.keys()) {
    if (key.startsWith(fullPrefix)) {
      responseCache.delete(key);
    }
  }
}

function getCacheTtlMs(path: string): number {
  if (import.meta.env.MODE === 'test') return 0;
  if (path.startsWith('/auth/')) return 0;
  if (path.startsWith('/client/')) return 0; // Never cache private client tokens across reloads
  if (path.startsWith('/templates')) return 5 * 60 * 1000; // 5 min (static catalog)
  if (path.startsWith('/feature-categories')) return 5 * 60 * 1000;
  if (path.startsWith('/settings')) return 60 * 1000; // 1 min
  return 15 * 1000; // 15s for dashboard/lists; invalidated immediately on any mutation
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const isGet = method === 'GET';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullUrl = `${API_BASE_URL}${normalizedPath}`;
  const ttlMs = isGet ? getCacheTtlMs(normalizedPath) : 0;

  if (isGet && !init?.signal && ttlMs > 0) {
    const cached = responseCache.get(fullUrl);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = inFlightRequests.get(fullUrl);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!normalizedPath.startsWith('/client/')) {
    const token = getDevAuthToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const runFetch = async (): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(fullUrl, {
        ...init,
        headers,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const origin = typeof window !== 'undefined' ? window.location.origin : 'this origin';
      throw new ApiError(
        `Cannot reach the backend API at ${API_BASE_URL}. Confirm the FastAPI server is running and CORS allows ${origin}.`,
        { status: 0, kind: 'network', url: fullUrl }
      );
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const data = await response.json();
        if (data?.detail) {
          message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
        }
      } catch {
        // Fallback to HTTP status message
      }
      if (response.status === 404 && message === 'Not Found') {
        message = `Not Found (${fullUrl})`;
      }
      if (
        response.status === 401 &&
        !normalizedPath.startsWith('/auth/') &&
        !normalizedPath.startsWith('/client/')
      ) {
        setDevAuthToken(null);
        responseCache.clear();
        onUnauthorizedHandler?.();
      }
      const kind: ApiErrorKind =
        response.status === 401 || response.status === 403
          ? 'auth'
          : response.status === 404
            ? 'not_found'
            : response.status >= 500
              ? 'server'
              : 'client';
      throw new ApiError(message, { status: response.status, kind, url: fullUrl });
    }

    if (!isGet) {
      // Any mutation invalidates cached GET responses so UI always reflects fresh data
      responseCache.clear();
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const json = (await response.json()) as T;
    if (isGet && ttlMs > 0) {
      responseCache.set(fullUrl, { expiresAt: Date.now() + ttlMs, data: json });
    }
    return json;
  };

  if (isGet && !init?.signal) {
    const promise = runFetch().finally(() => {
      inFlightRequests.delete(fullUrl);
    });
    inFlightRequests.set(fullUrl, promise);
    return promise;
  }

  return runFetch();
}

export interface CreateProjectPayload {
  name: string;
  category: string;
  description?: string;
  status?: string;
  client_name: string;
  client_company?: string;
  client_email?: string;
  tech_stack: {
    frontend: string;
    backend: string;
    database: string;
    hosting: string;
    other: string;
  };
  currency: string;
  payment_type: 'fixed' | 'milestone' | 'custom';
  template_id?: number | null;
  pricing_mode?: PricingMode;
  default_budget?: number;
  negotiated_budget?: number;
  discount_amount?: number;
  other_charges?: number;
  client_agreed_budget?: number | null;
  total_budget?: number;
  start_date?: string | null;
  expected_delivery_date?: string | null;
  allow_client_requests: boolean;
  allow_client_task_visibility: boolean;
  enable_payment_tracking: boolean;
  enable_progress_sharing: boolean;
  include_itemized_in_client_view: boolean;
  features: Array<{
    title: string;
    description?: string;
    group_name?: string;
    category_slug: string;
    status?: string;
    priority: PriorityLevel;
    price: number;
    default_price?: number;
    custom_price?: number | null;
    quantity?: number;
    estimated_days?: number;
    is_required?: boolean;
    is_custom?: boolean;
    target_date?: string | null;
  }>;
  milestones: Array<{
    title: string;
    phase_name?: string;
    description?: string;
    amount: number;
    percentage?: number;
    progress_percent?: number;
    start_date?: string | null;
    due_date?: string | null;
    status?: string;
    sort_order?: number;
  }>;
  generate_share_link: boolean;
}

export interface TaskFilters {
  status?: TaskStatus | 'all';
  priority?: TaskPriority | 'all';
  search?: string;
  project_id?: number;
  feature_id?: number;
}

export interface CreateTaskPayload {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  due_date?: string | null;
  project_id?: number | null;
  feature_id?: number | null;
  assignee_name?: string | null;
  is_client_visible?: boolean;
}

export type UpdateTaskPayload = Partial<CreateTaskPayload>;

export const apiClient = {
  getAuthStatus(): Promise<{ auth_required: boolean; authenticated: boolean }> {
    return requestJson('/auth/status');
  },

  loginDeveloper(
    password: string
  ): Promise<{ token: string; expires_at: string | null; auth_required: boolean }> {
    return requestJson('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  logoutDeveloper(): Promise<{ ok: boolean }> {
    return requestJson('/auth/logout', { method: 'POST' });
  },

  getDashboard(): Promise<DashboardData> {
    return requestJson<DashboardData>('/dashboard');
  },

  getProjects(params?: { status?: string; search?: string; include_archived?: boolean }): Promise<{
    items: ProjectSummary[];
    total: number;
  }> {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.append('status', params.status);
    if (params?.search?.trim()) qs.append('search', params.search.trim());
    if (params?.include_archived) qs.append('include_archived', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/projects${suffix}`);
  },

  createProject(payload: CreateProjectPayload): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getProjectDetail(projectId: number): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${projectId}`);
  },

  updateProject(projectId: number, payload: Record<string, unknown>): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  archiveProject(projectId: number): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${projectId}/archive`, { method: 'POST' });
  },

  restoreProject(projectId: number): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${projectId}/restore`, { method: 'POST' });
  },

  recalculateProjectBudget(projectId: number): Promise<ProjectDetail> {
    return requestJson<ProjectDetail>(`/projects/${projectId}/recalculate-budget`, {
      method: 'POST',
    });
  },

  getFeatureCategories(): Promise<FeatureCategory[]> {
    return requestJson<FeatureCategory[]>('/feature-categories');
  },

  getTemplates(search?: string): Promise<FeatureTemplateSummary[]> {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    return requestJson<FeatureTemplateSummary[]>(`/templates${qs}`);
  },

  getTemplate(templateId: number): Promise<FeatureTemplateDetail> {
    return requestJson<FeatureTemplateDetail>(`/templates/${templateId}`);
  },

  createTemplate(payload: {
    category: string;
    name: string;
    description?: string;
    icon?: string;
    groups: FeatureTemplateDetail['groups'];
  }): Promise<FeatureTemplateDetail> {
    return requestJson<FeatureTemplateDetail>('/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getProjectPricingHistory(projectId: number): Promise<PricingChangeLogItem[]> {
    return requestJson<PricingChangeLogItem[]>(`/projects/${projectId}/pricing-history`);
  },

  getFeatures(params?: {
    project_id?: number;
    category?: string;
    status?: string;
    search?: string;
  }): Promise<ProjectFeature[]> {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.append('project_id', String(params.project_id));
    if (params?.category && params.category !== 'all') qs.append('category', params.category);
    if (params?.status && params.status !== 'all') qs.append('status', params.status);
    if (params?.search?.trim()) qs.append('search', params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<ProjectFeature[]>(`/features${suffix}`);
  },

  createFeature(
    projectId: number,
    payload: {
      title: string;
      description?: string;
      group_name?: string;
      category_slug: string;
      status?: string;
      priority: PriorityLevel;
      price: number;
      default_price?: number;
      custom_price?: number | null;
      quantity?: number;
      estimated_days?: number;
      is_custom?: boolean;
      assignee_name?: string;
      target_date?: string | null;
    }
  ): Promise<ProjectFeature> {
    return requestJson<ProjectFeature>(`/projects/${projectId}/features`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createFeaturesBatch(
    projectId: number,
    payload: {
      features: Array<{
        title: string;
        description?: string;
        group_name?: string;
        category_slug: string;
        status?: string;
        priority: PriorityLevel;
        price: number;
        default_price?: number;
        custom_price?: number | null;
        quantity?: number;
        estimated_days?: number;
        is_required?: boolean;
        is_custom?: boolean;
        assignee_name?: string;
        target_date?: string | null;
      }>;
      add_to_project_budget?: boolean;
    }
  ): Promise<ProjectFeature[]> {
    return requestJson<ProjectFeature[]>(`/projects/${projectId}/features/batch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateFeature(featureId: number, payload: Record<string, unknown>): Promise<ProjectFeature> {
    return requestJson<ProjectFeature>(`/features/${featureId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  bulkUpdateFeatures(payload: {
    feature_ids: number[];
    status?: string;
    discount_percent?: number;
    reason?: string;
  }): Promise<ProjectFeature[]> {
    return requestJson<ProjectFeature[]>('/features/bulk', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteFeature(featureId: number): Promise<void> {
    return requestJson<void>(`/features/${featureId}`, { method: 'DELETE' });
  },

  getClientRequests(projectId: number): Promise<ClientRequestItem[]> {
    return requestJson<ClientRequestItem[]>(`/projects/${projectId}/client-requests`);
  },

  approveClientRequest(
    projectId: number,
    requestId: number,
    payload: {
      price: number;
      default_price?: number;
      category_slug?: string;
      target_date?: string | null;
      developer_notes?: string;
    }
  ): Promise<ClientRequestItem> {
    return requestJson<ClientRequestItem>(
      `/projects/${projectId}/client-requests/${requestId}/approve`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  approveClientRequestsBatch(
    projectId: number,
    payload: {
      request_ids: number[];
      discount_percent: number;
      category_slug?: string;
      developer_notes?: string;
    }
  ): Promise<BatchApproveClientRequestsResponse> {
    return requestJson<BatchApproveClientRequestsResponse>(
      `/projects/${projectId}/client-requests/approve-batch`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  rejectClientRequest(
    projectId: number,
    requestId: number,
    developer_notes?: string
  ): Promise<ClientRequestItem> {
    return requestJson<ClientRequestItem>(
      `/projects/${projectId}/client-requests/${requestId}/reject`,
      { method: 'POST', body: JSON.stringify({ developer_notes }) }
    );
  },

  getTasks(filters?: TaskFilters): Promise<TaskListResponse> {
    const qs = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') qs.append('status', filters.status);
    if (filters?.priority && filters.priority !== 'all') qs.append('priority', filters.priority);
    if (filters?.search?.trim()) qs.append('search', filters.search.trim());
    if (filters?.project_id) qs.append('project_id', String(filters.project_id));
    if (filters?.feature_id) qs.append('feature_id', String(filters.feature_id));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<TaskListResponse>(`/tasks${suffix}`);
  },

  createTask(payload: CreateTaskPayload): Promise<Task> {
    return requestJson<Task>('/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTask(taskId: number, payload: UpdateTaskPayload): Promise<Task> {
    return requestJson<Task>(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteTask(taskId: number): Promise<void> {
    return requestJson<void>(`/tasks/${taskId}`, { method: 'DELETE' });
  },

  getTimeline(projectId: number): Promise<Milestone[]> {
    return requestJson<Milestone[]>(`/projects/${projectId}/timeline`);
  },

  createMilestone(
    projectId: number,
    payload: {
      title: string;
      phase_name?: string;
      description?: string;
      amount?: number;
      percentage?: number;
      progress_percent?: number;
      start_date?: string | null;
      due_date?: string | null;
      status?: string;
    }
  ): Promise<Milestone> {
    return requestJson<Milestone>(`/projects/${projectId}/milestones`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMilestone(milestoneId: number, payload: Record<string, unknown>): Promise<Milestone> {
    return requestJson<Milestone>(`/milestones/${milestoneId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteMilestone(milestoneId: number): Promise<void> {
    return requestJson<void>(`/milestones/${milestoneId}`, { method: 'DELETE' });
  },

  getPayments(params?: {
    project_id?: number;
    status?: string;
    search?: string;
  }): Promise<PaymentsListResponse> {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.append('project_id', String(params.project_id));
    if (params?.status && params.status !== 'all') qs.append('status', params.status);
    if (params?.search?.trim()) qs.append('search', params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<PaymentsListResponse>(`/payments${suffix}`);
  },

  createPayment(
    projectId: number,
    payload: {
      title: string;
      payment_kind: string;
      amount_due: number;
      amount_paid?: number;
      due_date?: string | null;
      method?: string | null;
      transaction_ref?: string;
      notes?: string;
      milestone_id?: number | null;
    }
  ): Promise<PaymentRecord> {
    return requestJson<PaymentRecord>(`/projects/${projectId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recordPayment(
    paymentId: number,
    payload: { amount: number; method: string; transaction_ref?: string; notes?: string }
  ): Promise<PaymentRecord> {
    return requestJson<PaymentRecord>(`/payments/${paymentId}/record`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  prepareRazorpayIntent(paymentId: number): Promise<{
    payment_id: number;
    configured: boolean;
    message: string;
    amount_paise: number;
    currency: string;
  }> {
    return requestJson(`/payments/${paymentId}/razorpay-intent`, { method: 'POST' });
  },

  generateInvoice(paymentId: number, notes?: string): Promise<InvoiceRecord> {
    return requestJson<InvoiceRecord>(`/payments/${paymentId}/invoice`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  },

  getInvoices(projectId?: number): Promise<InvoiceRecord[]> {
    const suffix = projectId ? `?project_id=${projectId}` : '';
    return requestJson<InvoiceRecord[]>(`/invoices${suffix}`);
  },

  getShareLinks(projectId: number): Promise<ShareTokenSummary[]> {
    return requestJson<ShareTokenSummary[]>(`/projects/${projectId}/share-links`);
  },

  createShareLink(
    projectId: number,
    payload: { label: string; expires_in_days?: number | null }
  ): Promise<ShareTokenCreated> {
    return requestJson<ShareTokenCreated>(`/projects/${projectId}/share-links`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  revokeShareLink(tokenId: number): Promise<ShareTokenSummary> {
    return requestJson<ShareTokenSummary>(`/share-links/${tokenId}/revoke`, {
      method: 'POST',
    });
  },

  getActivity(params?: {
    project_id?: number;
    event_type?: string;
    search?: string;
  }): Promise<ActivityLogItem[]> {
    const qs = new URLSearchParams();
    if (params?.project_id) qs.append('project_id', String(params.project_id));
    if (params?.event_type && params.event_type !== 'all') {
      qs.append('event_type', params.event_type);
    }
    if (params?.search?.trim()) qs.append('search', params.search.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<ActivityLogItem[]>(`/activity${suffix}`);
  },

  getSettings(): Promise<DeveloperSettings> {
    return requestJson<DeveloperSettings>('/settings');
  },

  updateSettings(payload: Partial<DeveloperSettings>): Promise<DeveloperSettings> {
    return requestJson<DeveloperSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getClientWorkspace(token: string): Promise<ClientWorkspaceData> {
    return requestJson<ClientWorkspaceData>(`/client/${encodeURIComponent(token)}`);
  },

  submitClientRequest(
    token: string,
    payload: {
      title: string;
      description?: string;
      priority: PriorityLevel;
      suggested_deadline?: string | null;
    }
  ): Promise<ClientRequestItem> {
    return requestJson<ClientRequestItem>(`/client/${encodeURIComponent(token)}/requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitClientRequestsBatch(
    token: string,
    items: Array<{
      template_item_id?: number | null;
      title: string;
      priority?: PriorityLevel;
      description?: string | null;
    }>
  ): Promise<ClientBatchRequestResponse> {
    return requestJson<ClientBatchRequestResponse>(
      `/client/${encodeURIComponent(token)}/requests/batch`,
      {
        method: 'POST',
        body: JSON.stringify({ items }),
      }
    );
  },

  saveClientIdea(
    token: string,
    payload: {
      overall_idea: string;
      template_id?: number | null;
      notes: Array<{ id?: number | null; title: string; description: string }>;
      links: Array<{ id?: number | null; title: string; url: string; description?: string | null }>;
      images?: Array<{ id: number; title: string; description?: string | null; sort_order: number }>;
    }
  ): Promise<ProjectIdea> {
    return requestJson<ProjectIdea>(`/client/${encodeURIComponent(token)}/idea`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async uploadClientIdeaImages(token: string, files: File[]): Promise<IdeaImage[]> {
    const formData = new FormData();
    files.forEach((f) => formData.append('files', f));
    const url = `${API_BASE_URL}/client/${encodeURIComponent(token)}/idea/images`;
    const response = await fetch(url, { method: 'POST', body: formData });
    if (!response.ok) {
      let msg = `Upload failed (${response.status})`;
      try {
        const data = await response.json();
        if (data?.detail) msg = String(data.detail);
      } catch {
        // Fallback
      }
      throw new Error(msg);
    }
    responseCache.clear();
    return response.json() as Promise<IdeaImage[]>;
  },

  async replaceClientIdeaImage(token: string, imageId: number, file: File): Promise<IdeaImage> {
    const formData = new FormData();
    formData.append('file', file);
    const url = `${API_BASE_URL}/client/${encodeURIComponent(token)}/idea/images/${imageId}/replace`;
    const response = await fetch(url, { method: 'POST', body: formData });
    if (!response.ok) {
      let msg = `Replace failed (${response.status})`;
      try {
        const data = await response.json();
        if (data?.detail) msg = String(data.detail);
      } catch {
        // Fallback
      }
      throw new Error(msg);
    }
    responseCache.clear();
    return response.json() as Promise<IdeaImage>;
  },

  deleteClientIdeaImage(token: string, imageId: number): Promise<void> {
    return requestJson<void>(
      `/client/${encodeURIComponent(token)}/idea/images/${imageId}`,
      { method: 'DELETE' }
    );
  },

  submitClientFeedback(
    token: string,
    payload: {
      author_name?: string;
      rating?: number;
      category: 'general' | 'design' | 'feature' | 'delivery';
      message: string;
    }
  ) {
    return requestJson(`/client/${encodeURIComponent(token)}/feedback`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // --- Infrastructure & Cost Intelligence ---
  getInfraCatalog(): Promise<InfraCatalogPayload> {
    return requestJson<InfraCatalogPayload>('/infrastructure/catalog');
  },

  createInfraProvider(payload: {
    service_slug: string;
    code: string;
    name: string;
    description?: string;
    official_pricing_url: string;
    adapter_type?: string;
    regions?: string[];
    pros?: string[];
    cons?: string[];
  }): Promise<{ id: number; code: string; name: string }> {
    return requestJson('/infrastructure/providers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createInfraPlan(payload: {
    provider_id: number;
    plan_name: string;
    region?: string;
    currency?: string;
    billing_unit?: string;
    base_price?: number | null;
    source_url?: string;
    is_verified?: boolean;
    notes?: string;
  }): Promise<InfraPricingPlan> {
    return requestJson<InfraPricingPlan>('/infrastructure/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateInfraPlan(
    planId: number,
    payload: {
      base_price?: number | null;
      currency?: string;
      billing_unit?: string;
      source_url?: string;
      is_verified?: boolean;
      notes?: string;
    }
  ): Promise<InfraPricingPlan> {
    return requestJson<InfraPricingPlan>(`/infrastructure/plans/${planId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  syncInfraPricing(): Promise<InfraSyncResponse> {
    return requestJson<InfraSyncResponse>('/infrastructure/sync', { method: 'POST' });
  },

  setManualFxRate(payload: {
    base_currency: string;
    quote_currency: string;
    rate: number;
  }): Promise<InfraFxRate> {
    return requestJson<InfraFxRate>('/infrastructure/fx/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getProjectInfra(projectId: number): Promise<InfraWorkspaceData> {
    return requestJson<InfraWorkspaceData>(`/projects/${projectId}/infrastructure`);
  },

  updateProjectInfraProfile(
    projectId: number,
    payload: Record<string, unknown>
  ): Promise<InfraWorkspaceData> {
    return requestJson<InfraWorkspaceData>(`/projects/${projectId}/infrastructure/profile`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  replaceProjectInfraSelections(
    projectId: number,
    selections: Array<Record<string, unknown>>
  ): Promise<InfraWorkspaceData> {
    return requestJson<InfraWorkspaceData>(`/projects/${projectId}/infrastructure/selections`, {
      method: 'PUT',
      body: JSON.stringify({ selections }),
    });
  },

  updateProjectInfraAssumptions(
    projectId: number,
    payload: Record<string, unknown>
  ): Promise<InfraWorkspaceData> {
    return requestJson<InfraWorkspaceData>(`/projects/${projectId}/infrastructure/assumptions`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  calculateProjectInfra(
    projectId: number,
    payload: {
      label?: string;
      custom_users?: number;
      record_history?: boolean;
      period_label?: string;
    }
  ): Promise<InfraWorkspaceData> {
    return requestJson<InfraWorkspaceData>(`/projects/${projectId}/infrastructure/calculate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  compareInfraProviders(projectId: number, serviceSlug: string): Promise<InfraCompareResponse> {
    return requestJson<InfraCompareResponse>(
      `/projects/${projectId}/infrastructure/compare?service_slug=${encodeURIComponent(serviceSlug)}`
    );
  },

  toggleInfraChecklistItem(
    projectId: number,
    itemId: number,
    isCompleted: boolean
  ): Promise<{ id: number; is_completed: boolean; linked_task_id: number | null }> {
    return requestJson(`/projects/${projectId}/infrastructure/checklist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_completed: isCompleted }),
    });
  },

  createTaskFromInfraChecklist(
    projectId: number,
    itemId: number
  ): Promise<{ task_id: number; title: string; checklist_item_id: number }> {
    return requestJson(`/projects/${projectId}/infrastructure/checklist/${itemId}/create-task`, {
      method: 'POST',
    });
  },

  recordInfraCostHistory(
    projectId: number,
    payload: {
      period_label: string;
      estimated_monthly?: number;
      actual_monthly?: number | null;
      notes?: string;
    }
  ): Promise<{ id: number }> {
    return requestJson(`/projects/${projectId}/infrastructure/history`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createInfraActualExpense(
    projectId: number,
    payload: {
      period_label: string;
      service_slug: string;
      provider_name: string;
      description?: string;
      billing_cycle: 'monthly' | 'annual' | 'one_time';
      native_currency: string;
      native_amount: number;
      invoice_reference?: string;
      expense_date?: string | null;
    }
  ) {
    return requestJson(`/projects/${projectId}/infrastructure/actual-expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteInfraActualExpense(projectId: number, expenseId: number): Promise<void> {
    return requestJson<void>(
      `/projects/${projectId}/infrastructure/actual-expenses/${expenseId}`,
      { method: 'DELETE' }
    );
  },

  async importInfraExpensesCsv(
    projectId: number,
    file: File
  ): Promise<{ imported_count: number; skipped_count: number }> {
    const formData = new FormData();
    formData.append('file', file);
    const token = getDevAuthToken();
    const headers = new Headers();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const resp = await fetch(
      `${API_BASE_URL}/projects/${projectId}/infrastructure/actual-expenses/import-csv`,
      { method: 'POST', body: formData, headers }
    );
    if (!resp.ok) {
      let msg = `CSV import failed (${resp.status})`;
      try {
        const d = await resp.json();
        if (d?.detail) msg = String(d.detail);
      } catch {
        // Fallback
      }
      throw new Error(msg);
    }
    responseCache.clear();
    return resp.json() as Promise<{ imported_count: number; skipped_count: number }>;
  },

  resolveInfraAlert(projectId: number, alertId: number): Promise<{ id: number; is_resolved: boolean }> {
    return requestJson(`/projects/${projectId}/infrastructure/alerts/${alertId}/resolve`, {
      method: 'POST',
    });
  },

  saveInfraIntegrationCredentials(
    providerCode: string,
    credentials: Record<string, string>
  ): Promise<{ provider_code: string; credentials_configured: boolean; secret_storage_note: string }> {
    return requestJson(`/infrastructure/integrations/${encodeURIComponent(providerCode)}/credentials`, {
      method: 'PUT',
      body: JSON.stringify({ credentials }),
    });
  },

  deleteInfraIntegrationCredentials(providerCode: string): Promise<void> {
    return requestJson<void>(
      `/infrastructure/integrations/${encodeURIComponent(providerCode)}/credentials`,
      { method: 'DELETE' }
    );
  },

  async downloadInfraCsv(projectId: number): Promise<void> {
    const token = getDevAuthToken();
    const headers = new Headers();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const resp = await fetch(`${API_BASE_URL}/projects/${projectId}/infrastructure/export.csv`, {
      headers,
    });
    if (!resp.ok) throw new Error(`CSV export failed (${resp.status})`);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `buildflow-infra-project-${projectId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getClientInfraReport(token: string): Promise<ClientInfraReport> {
    return requestJson<ClientInfraReport>(
      `/client/${encodeURIComponent(token)}/infrastructure-report`
    );
  },

  // --- Unified Monitoring & Observability (Phase 1) ---
  getMonitoringCapabilities(): Promise<MonitoringCapabilitiesPayload> {
    return requestJson<MonitoringCapabilitiesPayload>('/monitoring/capabilities');
  },

  listMonitoringConnections(projectId: number): Promise<{ items: MonitoringConnection[]; total: number }> {
    return requestJson<{ items: MonitoringConnection[]; total: number }>(
      `/projects/${projectId}/monitoring/connections`
    );
  },

  createMonitoringConnection(
    projectId: number,
    payload: MonitoringConnectionCreatePayload
  ): Promise<MonitoringConnection> {
    return requestJson<MonitoringConnection>(`/projects/${projectId}/monitoring/connections`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMonitoringConnection(
    projectId: number,
    connId: number,
    payload: MonitoringConnectionUpdatePayload
  ): Promise<MonitoringConnection> {
    return requestJson<MonitoringConnection>(
      `/projects/${projectId}/monitoring/connections/${connId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  discoverMonitoringResources(
    projectId: number,
    payload: {
      provider_code: string;
      connection_id?: number;
      base_url?: string | null;
      external_org?: string | null;
      credentials?: Record<string, string>;
    }
  ): Promise<MonitoringDiscoverResponse> {
    return requestJson<MonitoringDiscoverResponse>(
      `/projects/${projectId}/monitoring/discover`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  verifyMonitoringConnection(
    projectId: number,
    payload: {
      provider_code: string;
      connection_id?: number;
      environment: string;
      display_name: string;
      base_url?: string | null;
      external_org?: string | null;
      external_project_id?: string | null;
      service_name?: string | null;
      credentials?: Record<string, string>;
    }
  ): Promise<MonitoringVerifyResponse> {
    return requestJson<MonitoringVerifyResponse>(
      `/projects/${projectId}/monitoring/verify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteMonitoringConnection(projectId: number, connId: number): Promise<void> {
    return requestJson<void>(`/projects/${projectId}/monitoring/connections/${connId}`, {
      method: 'DELETE',
    });
  },

  rotateOtelIngestToken(projectId: number, connId: number): Promise<MonitoringConnection> {
    return requestJson<MonitoringConnection>(
      `/projects/${projectId}/monitoring/connections/${connId}/rotate-ingest-token`,
      { method: 'POST' }
    );
  },

  revokeOtelIngestToken(projectId: number, connId: number): Promise<MonitoringConnection> {
    return requestJson<MonitoringConnection>(
      `/projects/${projectId}/monitoring/connections/${connId}/revoke-ingest-token`,
      { method: 'POST' }
    );
  },

  testMonitoringConnection(
    projectId: number,
    connId: number
  ): Promise<MonitoringConnectionTestResult> {
    return requestJson<MonitoringConnectionTestResult>(
      `/projects/${projectId}/monitoring/connections/${connId}/test`,
      { method: 'POST' }
    );
  },

  syncMonitoringConnection(
    projectId: number,
    connId: number
  ): Promise<MonitoringSyncResult> {
    return requestJson<MonitoringSyncResult>(
      `/projects/${projectId}/monitoring/connections/${connId}/sync`,
      { method: 'POST' }
    );
  },

  listMonitoringDeployments(
    projectId: number,
    params?: { range?: string; env?: string; provider?: string; limit?: number }
  ): Promise<MonitoringDeploymentsResponse> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    if (params?.provider) qs.set('provider', params.provider);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<MonitoringDeploymentsResponse>(
      `/projects/${projectId}/monitoring/deployments${suffix}`
    );
  },

  listMonitoringIncidents(
    projectId: number,
    params?: { range?: string; env?: string; status?: string; severity?: string; limit?: number }
  ): Promise<MonitoringIncidentsResponse> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    if (params?.status) qs.set('status', params.status);
    if (params?.severity) qs.set('severity', params.severity);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<MonitoringIncidentsResponse>(
      `/projects/${projectId}/monitoring/incidents${suffix}`
    );
  },

  createTaskFromIncident(
    projectId: number,
    incidentId: number
  ): Promise<CreateIncidentTaskResponse> {
    return requestJson<CreateIncidentTaskResponse>(
      `/projects/${projectId}/monitoring/incidents/${incidentId}/create-task`,
      { method: 'POST' }
    );
  },

  listMonitoringLogs(
    projectId: number,
    params?: { range?: string; env?: string; level?: string; trace_id?: string; search?: string; limit?: number }
  ): Promise<MonitoringLogsResponse> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    if (params?.level) qs.set('level', params.level);
    if (params?.trace_id?.trim()) qs.set('trace_id', params.trace_id.trim());
    if (params?.search?.trim()) qs.set('search', params.search.trim());
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<MonitoringLogsResponse>(
      `/projects/${projectId}/monitoring/logs${suffix}`
    );
  },

  listMonitoringTraces(
    projectId: number,
    params?: { range?: string; env?: string; errors_only?: boolean; limit?: number }
  ): Promise<MonitoringTracesResponse> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    if (params?.errors_only) qs.set('errors_only', 'true');
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<MonitoringTracesResponse>(
      `/projects/${projectId}/monitoring/traces${suffix}`
    );
  },

  listGrafanaDashboards(
    projectId: number,
    connId: number
  ): Promise<GrafanaDashboardsResponse> {
    return requestJson<GrafanaDashboardsResponse>(
      `/projects/${projectId}/monitoring/grafana/dashboards?conn_id=${connId}`
    );
  },

  queryPrometheusInstant(
    projectId: number,
    connId: number,
    query: string
  ): Promise<PrometheusQueryResponse> {
    return requestJson<PrometheusQueryResponse>(
      `/projects/${projectId}/monitoring/prometheus/query?conn_id=${connId}&query=${encodeURIComponent(query)}`
    );
  },

  getMonitoringAnalytics(
    projectId: number,
    env?: string
  ): Promise<MonitoringAnalyticsResponse> {
    const suffix = env ? `?env=${encodeURIComponent(env)}` : '';
    return requestJson<MonitoringAnalyticsResponse>(
      `/projects/${projectId}/monitoring/analytics${suffix}`
    );
  },

  runMonitoringCorrelations(
    projectId: number,
    params?: { range?: string; env?: string }
  ): Promise<{ count: number; clock_skew_tolerance_seconds: number; items: unknown[] }> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/projects/${projectId}/monitoring/correlations/run${suffix}`, {
      method: 'POST',
    });
  },

  getMonitoringOverview(
    projectId: number,
    params?: { range?: string; env?: string }
  ): Promise<MonitoringOverviewPayload> {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.env) qs.set('env', params.env);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<MonitoringOverviewPayload>(`/projects/${projectId}/monitoring/overview${suffix}`);
  },
};

