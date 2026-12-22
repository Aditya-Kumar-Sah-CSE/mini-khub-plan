import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeveloperAuthGate } from '../components/auth/DeveloperAuthGate';
import { FeatureFormModal } from '../components/features/FeatureFormModal';
import { CreateProjectModal } from '../components/projects/CreateProjectModal';
import { ClientWorkspacePage } from '../pages/ClientWorkspacePage';
import { DashboardPage } from '../pages/DashboardPage';
import { FeaturesPage } from '../pages/FeaturesPage';
import { InfrastructurePage } from '../pages/InfrastructurePage';
import { MonitoringPage } from '../pages/MonitoringPage';
import { PaymentsPage } from '../pages/PaymentsPage';
import { SettingsPage } from '../pages/SettingsPage';
import { TasksPage } from '../pages/TasksPage';
import { apiClient, normalizeApiBaseUrl } from '../services/apiClient';
import type {
  ClientWorkspaceData,
  DashboardData,
  DeveloperSettings,
  FeatureTemplateDetail,
  FeatureTemplateSummary,
  PaymentsListResponse,
  ProjectDetail,
  ProjectFeature,
  ProjectSummary,
} from '../types/buildflow';

const sampleProject: ProjectSummary = {
  id: 1,
  name: 'NovaMart E-Commerce',
  category: 'E-Commerce Web App',
  description: 'Storefront',
  status: 'in_progress',
  currency: 'INR',
  payment_type: 'milestone',
  total_budget: 60000,
  start_date: '2026-11-10',
  expected_delivery_date: '2027-01-15',
  client_id: 1,
  client_name: 'Aarav Retail',
  client_company: 'Aarav Retail Pvt Ltd',
  tech_stack: {
    frontend: 'React 19',
    backend: 'FastAPI',
    database: 'PostgreSQL',
    hosting: 'Vercel + Render',
    other: 'UPI',
  },
  progress_percent: 50,
  features_total: 2,
  features_completed: 1,
  tasks_total: 2,
  tasks_completed: 1,
  amount_received: 18000,
  pending_amount: 42000,
  overdue_amount: 0,
  pending_requests_count: 1,
  active_share_token_prefix: 'bf_demo...',
  archived_at: null,
  created_at: '2026-12-01T10:00:00',
  updated_at: '2026-12-20T10:00:00',
};

const sampleFeature: ProjectFeature = {
  id: 10,
  project_id: 1,
  project_name: 'NovaMart E-Commerce',
  category_id: 1,
  category_slug: 'basic',
  category_name: 'Basic Features',
  group_name: 'Core Setup',
  title: 'Homepage & Hero',
  description: 'Responsive landing page',
  status: 'not_started',
  priority: 'high',
  default_price: 25000,
  custom_price: null,
  quantity: 1,
  estimated_days: 3,
  price: 25000,
  is_required: true,
  is_custom: false,
  is_client_requested: false,
  assignee_name: 'Arjun Kapoor',
  target_date: '2026-12-28',
  completed_at: null,
  created_at: '2026-12-01T10:00:00',
  updated_at: '2026-12-01T10:00:00',
};

const sampleTemplateSummaries: FeatureTemplateSummary[] = [
  {
    id: 1,
    slug: 'ecommerce-platform',
    category: 'E-Commerce Platform',
    name: 'E-Commerce Storefront Template',
    description: 'Full e-commerce quotation blueprint',
    icon: 'shopping-bag',
    is_system: true,
    group_count: 2,
    feature_count: 3,
    default_total: 38500,
    estimated_days_total: 9,
  },
  {
    id: 13,
    slug: 'custom-application',
    category: 'Custom Application',
    name: 'Custom Application Blueprint',
    description: 'Blank canvas',
    icon: 'sparkles',
    is_system: true,
    group_count: 0,
    feature_count: 0,
    default_total: 0,
    estimated_days_total: 0,
  },
];

const sampleEcommerceDetail: FeatureTemplateDetail = {
  ...sampleTemplateSummaries[0],
  groups: [
    {
      id: 101,
      slug: 'core_setup',
      name: 'Core Setup',
      description: 'Required architecture & auth',
      is_core: true,
      sort_order: 0,
      items: [
        {
          id: 1001,
          title: 'Project Architecture',
          description: 'Layout & schema setup',
          default_price: 25000,
          estimated_days: 4,
          priority: 'high',
          is_required: true,
          sort_order: 0,
        },
      ],
    },
    {
      id: 102,
      slug: 'shopping_experience',
      name: 'Shopping Experience',
      description: 'Cart, wishlist & reviews',
      is_core: false,
      sort_order: 1,
      items: [
        {
          id: 1002,
          title: 'Payment Integration',
          description: 'Razorpay & UPI verification',
          default_price: 10000,
          estimated_days: 3,
          priority: 'critical',
          is_required: false,
          sort_order: 0,
        },
        {
          id: 1003,
          title: 'Wishlist',
          description: 'Save items for later',
          default_price: 3500,
          estimated_days: 2,
          priority: 'medium',
          is_required: false,
          sort_order: 1,
        },
      ],
    },
  ],
};

const sampleCustomDetail: FeatureTemplateDetail = {
  ...sampleTemplateSummaries[1],
  groups: [],
};

const sampleSettings: DeveloperSettings = {
  id: 1,
  developer_name: 'Arjun Kapoor',
  developer_role: 'Full-Stack Dev',
  studio_name: 'BuildFlow Studio',
  default_currency: 'INR',
  upi_id: 'arjun@upi',
  razorpay_mode: 'disabled',
  razorpay_key_id: null,
  default_token_expiry_days: 30,
  include_itemized_default: true,
  allow_client_requests_default: true,
  razorpay_configured_on_server: false,
};

const sampleDashboard: DashboardData = {
  total_projects: 1,
  active_projects: 1,
  total_revenue: 18000,
  pending_payments: 42000,
  overdue_payments: 0,
  pending_tasks_count: 1,
  pending_client_requests_count: 1,
  active_share_links_count: 1,
  projects: [sampleProject],
  recent_activity: [],
};

const sampleProjectDetail: ProjectDetail = {
  project: sampleProject,
  client: {
    id: 1,
    name: 'Aarav Retail',
    company: 'Aarav Retail Pvt Ltd',
    email: 'ops@aaravretail.in',
    phone: null,
    notes: null,
    created_at: '2026-12-01T10:00:00',
    updated_at: '2026-12-01T10:00:00',
  },
  metrics: {
    progress_percent: 50,
    features_total: 2,
    features_completed: 1,
    features_in_progress: 1,
    features_pending: 0,
    pending_requests_count: 1,
    tasks_total: 2,
    tasks_completed: 1,
    total_budget: 60000,
    amount_received: 18000,
    pending_amount: 42000,
    overdue_amount: 0,
    remaining_budget: 42000,
  },
  allow_client_requests: true,
  allow_client_task_visibility: true,
  enable_payment_tracking: true,
  enable_progress_sharing: true,
  include_itemized_in_client_view: true,
  features: [sampleFeature],
  milestones: [],
  payments: [],
  invoices: [],
  client_requests: [],
  feedback_items: [],
  share_links: [],
  activity_logs: [],
  newly_generated_token: null,
};

describe('BuildFlow Component & API Integration Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, 'getSettings').mockResolvedValue(sampleSettings);
    vi.spyOn(apiClient, 'getDashboard').mockResolvedValue(sampleDashboard);
    vi.spyOn(apiClient, 'getTemplates').mockResolvedValue(sampleTemplateSummaries);
    vi.spyOn(apiClient, 'getTemplate').mockImplementation(async (id: number) =>
      id === 13 ? sampleCustomDetail : sampleEcommerceDetail
    );
  });

  it('Dashboard renders live API KPIs and projects list', async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Good morning, Developer')).toBeInTheDocument();
    expect(await screen.findAllByText('NovaMart E-Commerce')).not.toHaveLength(0);
    expect(screen.getByText('₹18,000')).toBeInTheDocument();
    expect(screen.getByText('₹42,000')).toBeInTheDocument();
  });

  it('CreateProjectModal supports template loading, negotiated pricing, custom features, agreed budget warning, and milestones', async () => {
    const user = userEvent.setup();
    const createSpy = vi
      .spyOn(apiClient, 'createProject')
      .mockResolvedValue(sampleProjectDetail);
    const onCreated = vi.fn();

    render(
      <CreateProjectModal isOpen onClose={vi.fn()} onCreated={onCreated} />
    );

    // Wait for E-Commerce template to hydrate (all groups closed by default, Core Setup preselected = ₹25,000)
    const coreSetupBtn = await screen.findByRole('button', { name: /^Core Setup/i });
    expect(coreSetupBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();
    expect(screen.getAllByText('₹25,000').length).toBeGreaterThan(0);

    // Expanding Core Setup reveals its features
    await user.click(coreSetupBtn);
    expect(coreSetupBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Project Architecture')).toBeInTheDocument();

    // Validation rejects missing name
    await user.click(screen.getByRole('button', { name: /Create Project ·/i }));
    expect(screen.getByText('Application name is required.')).toBeInTheDocument();

    // Expand Shopping Experience accordion -> auto-closes Core Setup
    await user.click(screen.getByRole('button', { name: 'Shopping Experience' }));
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();

    // Select Payment Integration (10,000) and Wishlist (3,500) -> 38,500
    await user.click(screen.getByRole('checkbox', { name: /Payment Integration/i }));
    await user.click(screen.getByRole('checkbox', { name: /Wishlist/i }));
    expect(screen.getAllByText('₹38,500').length).toBeGreaterThan(0);

    // Edit Payment Integration custom price to 7,500 -> saves ₹2,500 (total 36,000)
    const paymentPriceInput = screen.getByLabelText('Price for Payment Integration');
    await user.clear(paymentPriceInput);
    await user.type(paymentPriceInput, '7500');
    expect(screen.getByText(/Save ₹2,500/i)).toBeInTheDocument();
    expect(screen.getAllByText('₹36,000').length).toBeGreaterThan(0);

    // Restore default price brings Payment Integration back to 10,000 (total 38,500)
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getAllByText('₹38,500').length).toBeGreaterThan(0);

    // Edit again to 7,500 + discount 2,000 + other charges 1,000 -> final 35,000
    const paymentPriceInput2 = screen.getByLabelText('Price for Payment Integration');
    await user.clear(paymentPriceInput2);
    await user.type(paymentPriceInput2, '7500');
    const discountInput = screen.getByLabelText('Client Discount');
    await user.clear(discountInput);
    await user.type(discountInput, '2000');
    const otherInput = screen.getByLabelText('Other Charges');
    await user.clear(otherInput);
    await user.type(otherInput, '1000');
    expect(screen.getAllByText('₹35,000').length).toBeGreaterThan(0);

    // Client Agreed Budget mismatch warns without overwriting calculated budget
    const agreedInput = screen.getByLabelText('Client Agreed Budget');
    await user.type(agreedInput, '30000');
    expect(
      screen.getByText(/differs from Client Agreed Budget/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText('₹35,000').length).toBeGreaterThan(0);

    // Add Custom Group & Custom Feature (+5,000 -> final 40,000)
    await user.click(screen.getByRole('button', { name: /Add Custom Group/i }));
    await user.type(screen.getByPlaceholderText(/AI Integration/i), 'AI Integration');
    await user.click(screen.getByRole('button', { name: 'Create Group' }));

    await user.click(screen.getByRole('button', { name: /Add Custom Feature/i }));
    await user.type(screen.getByPlaceholderText(/AI Chatbot/i), 'AI Chatbot');
    const customPriceFields = screen.getAllByDisplayValue('2500');
    await user.clear(customPriceFields[0]);
    await user.type(customPriceFields[0], '5000');
    await user.click(screen.getByRole('button', { name: 'Add to Scope' }));
    expect(screen.getAllByText('₹40,000').length).toBeGreaterThan(0);

    // Enter required metadata and submit
    await user.type(screen.getByPlaceholderText(/NovaMart E-Commerce/i), 'PulseCRM');
    await user.type(screen.getByPlaceholderText(/Aarav Retail/i), 'Kiran Logistics');
    await user.click(screen.getByRole('button', { name: /Create Project ·/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    const submitted = createSpy.mock.calls[0][0];
    expect(submitted.template_id).toBe(1);
    expect(submitted.pricing_mode).toBe('negotiated');
    expect(submitted.discount_amount).toBe(2000);
    expect(submitted.other_charges).toBe(1000);
    expect(submitted.client_agreed_budget).toBe(30000);
    expect(submitted.total_budget).toBe(40000);
    expect(submitted.features.some((f) => f.title === 'AI Chatbot' && f.is_custom)).toBe(true);
    expect(submitted.milestones).toHaveLength(4);
    expect(submitted.milestones.reduce((acc, m) => acc + (m.amount || 0), 0)).toBe(40000);
    expect(onCreated).toHaveBeenCalledWith(sampleProjectDetail);
  }, 25000);

  it('CreateProjectModal searches and switches to Custom Application category', async () => {
    const user = userEvent.setup();
    render(
      <CreateProjectModal isOpen onClose={vi.fn()} onCreated={vi.fn()} />
    );

    expect(await screen.findByRole('button', { name: /^Core Setup/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Select application category' }));
    await user.type(screen.getByPlaceholderText(/Search 13 categories/i), 'Custom');
    await user.click(screen.getByRole('button', { name: /Custom Application/i }));

    expect(await screen.findByText('Custom Application Blueprint')).toBeInTheDocument();
  });

  it('FeaturesPage approves client request and toggles feature completion', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue([sampleFeature]);
    vi.spyOn(apiClient, 'getClientRequests').mockResolvedValue([
      {
        id: 5,
        project_id: 1,
        title: 'Coupon System',
        description: 'Promo codes',
        priority: 'high',
        estimated_cost: 4500,
        suggested_deadline: null,
        status: 'requested',
        converted_feature_id: null,
        developer_notes: null,
        created_at: '2026-12-20T10:00:00',
        updated_at: '2026-12-20T10:00:00',
      },
    ]);
    const approveSpy = vi.spyOn(apiClient, 'approveClientRequest').mockResolvedValue({
      id: 5,
      project_id: 1,
      title: 'Coupon System',
      description: 'Promo codes',
      priority: 'high',
      estimated_cost: 4500,
      suggested_deadline: null,
      status: 'approved',
      converted_feature_id: 11,
      developer_notes: null,
      created_at: '2026-12-20T10:00:00',
      updated_at: '2026-12-20T10:00:00',
    });
    const bulkSpy = vi
      .spyOn(apiClient, 'bulkUpdateFeatures')
      .mockResolvedValue([{ ...sampleFeature, status: 'completed' }]);

    render(
      <MemoryRouter>
        <FeaturesPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Coupon System')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve & Price/i }));
    await user.click(screen.getByRole('button', { name: 'Approve Feature' }));
    await waitFor(() => expect(approveSpy).toHaveBeenCalledTimes(1));

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Select feature Homepage & Hero',
    });
    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: 'Mark Completed' }));
    await waitFor(() =>
      expect(bulkSpy).toHaveBeenCalledWith({
        feature_ids: [10],
        status: 'completed',
      })
    );
  });

  it('FeaturesPage supports Select All for bulk status updates and % discount', async () => {
    const user = userEvent.setup();
    const secondFeature: ProjectFeature = {
      ...sampleFeature,
      id: 11,
      title: 'Wishlist Module',
      default_price: 2000,
      custom_price: null,
      price: 2000,
    };
    const firstFeature: ProjectFeature = {
      ...sampleFeature,
      default_price: 3000,
      custom_price: null,
      price: 3000,
    };
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue([firstFeature, secondFeature]);
    vi.spyOn(apiClient, 'getClientRequests').mockResolvedValue([]);
    const bulkSpy = vi
      .spyOn(apiClient, 'bulkUpdateFeatures')
      .mockResolvedValue([firstFeature, secondFeature]);

    render(
      <MemoryRouter>
        <FeaturesPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Homepage & Hero')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Compact Table/i }));
    await user.click(screen.getByRole('checkbox', { name: 'Select all features' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mark In Progress' }));
    await waitFor(() =>
      expect(bulkSpy).toHaveBeenCalledWith({
        feature_ids: [10, 11],
        status: 'in_progress',
      })
    );

    // Re-select all and apply 50% discount
    const selectAllAgain = await screen.findByRole('checkbox', {
      name: 'Select all features',
    });
    await user.click(selectAllAgain);
    const discInput = screen.getByLabelText('Feature discount percentage');
    await user.type(discInput, '50');
    expect(screen.getByText(/Save ₹2,500 \(50% off\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apply %' }));
    await waitFor(() =>
      expect(bulkSpy).toHaveBeenCalledWith({
        feature_ids: [10, 11],
        discount_percent: 50,
      })
    );
  });

  it('FeaturesPage paginates features on desktop (10 per page) and switches pages', async () => {
    const user = userEvent.setup();
    const manyFeatures: ProjectFeature[] = Array.from({ length: 12 }, (_, idx) => ({
      ...sampleFeature,
      id: 100 + idx,
      title: `Feature Item ${idx + 1}`,
    }));
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue(manyFeatures);
    vi.spyOn(apiClient, 'getClientRequests').mockResolvedValue([]);

    render(
      <MemoryRouter>
        <FeaturesPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Feature Item 1')).toBeInTheDocument();
    expect(screen.getByText('Feature Item 10')).toBeInTheDocument();
    expect(screen.queryByText('Feature Item 11')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Next page/i }));
    expect(screen.getByText('Feature Item 11')).toBeInTheDocument();
    expect(screen.getByText('Feature Item 12')).toBeInTheDocument();
    expect(screen.queryByText('Feature Item 1')).not.toBeInTheDocument();
  });

  it('ClientWorkspacePage shows only 5 features on mobile with See all toggle', async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('639px'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const wsMobile: ClientWorkspaceData = {
        project_id: 1,
        project_name: 'Mobile Portal',
        category: 'E-Commerce Platform',
        description: 'Storefront',
        status: 'active',
        currency: 'INR',
        start_date: null,
        expected_delivery_date: null,
        client_name: 'Sumit',
        client_company: null,
        developer_name: 'Arjun Kapoor',
        developer_role: 'Full-Stack Dev',
        studio_name: 'BuildFlow Studio',
        tech_stack: sampleProject.tech_stack,
        progress_percent: 0,
        features_completed: 0,
        features_total: 7,
        allow_client_requests: true,
        allow_client_task_visibility: true,
        enable_payment_tracking: true,
        include_itemized_in_client_view: true,
        total_budget: 7000,
        amount_received: 0,
        pending_amount: 7000,
        features: Array.from({ length: 7 }, (_, idx) => ({
          id: 200 + idx,
          title: `Approved Item ${idx + 1}`,
          description: null,
          category_name: 'Basic',
          status: 'not_started',
          priority: 'medium',
          price: 1000,
          default_price: 1000,
          custom_price: null,
          quantity: 1,
          target_date: null,
        })),
        visible_tasks: [],
        milestones: [],
        payments: [],
        invoices: [],
        client_requests: [],
        feedback_items: [],
      };
      vi.spyOn(apiClient, 'getClientWorkspace').mockResolvedValue(wsMobile);

      render(
        <MemoryRouter initialEntries={['/client/project/bf_mobile_test']}>
          <Routes>
            <Route path="/client/project/:token" element={<ClientWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      );

      expect(await screen.findByText('Approved Item 1')).toBeInTheDocument();
      expect(screen.getByText('Approved Item 5')).toBeInTheDocument();
      expect(screen.queryByText('Approved Item 6')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'See all (7 features)' }));
      expect(screen.getByText('Approved Item 6')).toBeInTheDocument();
      expect(screen.getByText('Approved Item 7')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Show less (first 5)' }));
      expect(screen.queryByText('Approved Item 6')).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('FeaturesPage supports Select All and batch approval with percentage discount', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue([sampleFeature]);
    vi.spyOn(apiClient, 'getClientRequests').mockResolvedValue([
      {
        id: 5,
        project_id: 1,
        title: 'Login / Logout',
        description: 'Auth flow',
        priority: 'high',
        estimated_cost: 1500,
        suggested_deadline: null,
        status: 'requested',
        converted_feature_id: null,
        developer_notes: null,
        created_at: '2026-12-20T10:00:00',
        updated_at: '2026-12-20T10:00:00',
      },
      {
        id: 6,
        project_id: 1,
        title: 'User Authentication',
        description: 'Protected routes',
        priority: 'critical',
        estimated_cost: 3000,
        suggested_deadline: null,
        status: 'requested',
        converted_feature_id: null,
        developer_notes: null,
        created_at: '2026-12-20T10:01:00',
        updated_at: '2026-12-20T10:01:00',
      },
    ]);
    const batchSpy = vi.spyOn(apiClient, 'approveClientRequestsBatch').mockResolvedValue({
      approved: [],
      skipped_ids: [],
      original_total: 4500,
      discount_percent: 10,
      discount_amount: 450,
      final_total: 4050,
    });

    render(
      <MemoryRouter>
        <FeaturesPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Login / Logout')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Select all client requests' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByText('₹4,500')).toBeInTheDocument();

    const pctInput = screen.getByLabelText('Discount percentage');
    await user.clear(pctInput);
    await user.type(pctInput, '10');
    expect(screen.getByText('₹4,050')).toBeInTheDocument();
    expect(screen.getByText(/Save ₹450 \(10% off\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Approve Selected (2)' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve Selected Client Requests' });
    await user.click(within(dialog).getByRole('button', { name: 'Confirm & Approve (2)' }));

    await waitFor(() => expect(batchSpy).toHaveBeenCalledTimes(1));
    expect(batchSpy).toHaveBeenCalledWith(1, {
      request_ids: [5, 6],
      discount_percent: 10,
      category_slug: 'client_requested',
      developer_notes: undefined,
    });
    expect(
      await screen.findByText('Approved 2 client requests with 10% discount.')
    ).toBeInTheDocument();
  });

  it('TasksPage renders Kanban/List/Calendar views and switches cleanly', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue([sampleFeature]);
    vi.spyOn(apiClient, 'getTasks').mockResolvedValue({
      total: 1,
      items: [
        {
          id: 9,
          title: 'Build webhook handler',
          description: 'Verify signatures',
          status: 'in_progress',
          priority: 'critical',
          due_date: '2026-12-24',
          project_id: 1,
          feature_id: 10,
          assignee_name: 'Arjun',
          is_client_visible: true,
          completed_at: null,
          created_at: '2026-12-20T10:00:00',
          updated_at: '2026-12-20T10:00:00',
          project_name: 'NovaMart E-Commerce',
          feature_title: 'Homepage & Hero',
        },
      ],
    });

    render(
      <MemoryRouter>
        <TasksPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Build webhook handler')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /List View/i }));
    expect(screen.getByText('Task Title')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Calendar View/i }));
    expect(screen.getByText('Dec 24, 2026')).toBeInTheDocument();
  });

  it('PaymentsPage records manual UPI payment and displays totals', async () => {
    const user = userEvent.setup();
    const paymentsPayload: PaymentsListResponse = {
      total: 1,
      summary: {
        total_value: 25000,
        amount_received: 5000,
        pending_amount: 20000,
        overdue_amount: 0,
      },
      items: [
        {
          id: 3,
          project_id: 1,
          project_name: 'NovaMart E-Commerce',
          milestone_id: null,
          title: 'Milestone 1: Advance',
          payment_kind: 'milestone',
          amount_due: 25000,
          amount_paid: 5000,
          due_date: '2026-12-28',
          paid_at: null,
          method: 'upi',
          provider: 'manual',
          transaction_ref: 'UPI-01',
          provider_order_id: null,
          provider_payment_id: null,
          provider_signature_verified: false,
          status: 'partial',
          notes: null,
          created_at: '2026-12-01T10:00:00',
          updated_at: '2026-12-01T10:00:00',
        },
      ],
    };
    vi.spyOn(apiClient, 'getProjects').mockResolvedValue({ items: [sampleProject], total: 1 });
    vi.spyOn(apiClient, 'getPayments').mockResolvedValue(paymentsPayload);
    vi.spyOn(apiClient, 'getInvoices').mockResolvedValue([]);
    const recordSpy = vi.spyOn(apiClient, 'recordPayment').mockResolvedValue({
      ...paymentsPayload.items[0],
      amount_paid: 25000,
      status: 'paid',
    });

    render(
      <MemoryRouter>
        <PaymentsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Milestone 1: Advance')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record Payment' }));
    const dialog = screen.getByRole('dialog', { name: 'Record Manual Payment' });
    await user.click(within(dialog).getByRole('button', { name: 'Record Payment' }));
    await waitFor(() =>
      expect(recordSpy).toHaveBeenCalledWith(
        3,
        expect.objectContaining({ amount: 20000, method: 'upi' })
      )
    );
  });

  it('ClientWorkspacePage loads via token without login and submits feature requests & feedback', async () => {
    const user = userEvent.setup();
    const wsData: ClientWorkspaceData = {
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      category: 'E-Commerce',
      description: 'Storefront',
      status: 'in_progress',
      currency: 'INR',
      start_date: '2026-11-10',
      expected_delivery_date: '2027-01-15',
      client_name: 'Aarav Retail',
      client_company: 'Aarav Retail Pvt Ltd',
      developer_name: 'Arjun Kapoor',
      developer_role: 'Full-Stack Dev',
      studio_name: 'BuildFlow Studio',
      tech_stack: sampleProject.tech_stack,
      progress_percent: 78,
      features_completed: 7,
      features_total: 9,
      allow_client_requests: true,
      allow_client_task_visibility: true,
      enable_payment_tracking: true,
      include_itemized_in_client_view: true,
      total_budget: 60000,
      amount_received: 36000,
      pending_amount: 24000,
      features: [
        {
          id: 10,
          title: 'Core Setup',
          description: 'Storefront core',
          category_name: 'Basic Features',
          status: 'completed',
          priority: 'high',
          price: 25000,
          default_price: 30000,
          custom_price: 25000,
          quantity: 1,
          target_date: null,
        },
        {
          id: 11,
          title: 'Custom Integration',
          description: 'Extra API work',
          category_name: 'Additional Features',
          status: 'in_progress',
          priority: 'medium',
          price: 6000,
          default_price: 4000,
          custom_price: 6000,
          quantity: 1,
          target_date: null,
        },
      ],
      visible_tasks: [],
      milestones: [],
      payments: [],
      invoices: [],
      client_requests: [],
      feedback_items: [],
    };
    vi.spyOn(apiClient, 'getClientWorkspace').mockResolvedValue(wsData);
    const saveIdeaSpy = vi.spyOn(apiClient, 'saveClientIdea').mockResolvedValue({
      project_id: 1,
      overall_idea: 'Custom storefront with UPI',
      updated_by: 'Aarav Retail',
      updated_at: '2026-12-20T12:00:00',
      notes: [
        {
          id: 1,
          project_id: 1,
          title: 'Launch Goal',
          description: 'Ship MVP fast',
          created_at: '2026-12-20T12:00:00',
          updated_at: '2026-12-20T12:00:00',
        },
      ],
      links: [
        {
          id: 1,
          project_id: 1,
          title: 'Figma',
          url: 'https://www.figma.com/file/abc',
          description: null,
          created_at: '2026-12-20T12:00:00',
          updated_at: '2026-12-20T12:00:00',
        },
      ],
      images: [],
    });

    render(
      <MemoryRouter initialEntries={['/client/project/bf_test_token']}>
        <Routes>
          <Route path="/client/project/:token" element={<ClientWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('NovaMart E-Commerce')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    // Discounted feature shows original strikethrough price + Save badge with % off; markup is not exposed
    expect(screen.getAllByText('₹30,000').length).toBeGreaterThan(0);
    expect(screen.getByText('Save ₹5,000 (16.7% off)')).toBeInTheDocument();
    expect(screen.getByText('Save ₹5,000 (13.9% off)')).toBeInTheDocument();
    expect(screen.queryByText(/\+₹2,000/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem('buildflow_client_pwa_path')).toBe(
      '/client/project/bf_test_token'
    );
    expect(screen.getByRole('button', { name: /Install App/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /IDEA/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /FEATURES/i })).toBeInTheDocument();

    // Switch to IDEA section, change Application Category (Feature Template), edit idea + add note + link + save
    await user.click(screen.getByRole('tab', { name: /IDEA/i }));
    await user.click(
      screen.getByRole('button', { name: 'Application Category (Feature Template)' })
    );
    await user.type(screen.getByPlaceholderText(/Search 2 categories/i), 'Custom');
    await user.click(screen.getByRole('button', { name: /Custom Application/i }));

    await user.type(screen.getByLabelText('Overall Project Idea'), 'Custom storefront with UPI');
    expect(screen.queryByRole('button', { name: /Delete Idea/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add Note/i }));
    await user.type(screen.getByPlaceholderText(/Note title/i), 'Launch Goal');
    await user.type(screen.getByPlaceholderText(/Write details/i), 'Ship MVP fast');
    await user.click(within(screen.getByRole('region', { name: 'Project Idea' })).getAllByRole('button', { name: 'Add Note' })[1]);

    await user.click(screen.getByRole('button', { name: /Add Reference Link/i }));
    await user.type(screen.getByPlaceholderText(/Link Title/i), 'Figma');
    await user.type(screen.getByPlaceholderText(/https:\/\/www.figma.com/i), 'https://www.figma.com/file/abc');
    await user.click(screen.getByRole('button', { name: 'Add Link' }));

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(saveIdeaSpy).toHaveBeenCalledTimes(1));
    expect(saveIdeaSpy.mock.calls[0][1].template_id).toBe(13);
    expect(saveIdeaSpy.mock.calls[0][1].overall_idea).toBe('Custom storefront with UPI');
    expect(saveIdeaSpy.mock.calls[0][1].links).toHaveLength(1);
    expect(saveIdeaSpy.mock.calls[0][1].notes).toHaveLength(1);
  });

  it('SettingsPage updates developer preferences and apiClient formats requests properly', async () => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(apiClient, 'updateSettings').mockResolvedValue({
      ...sampleSettings,
      upi_id: 'studio@okicici',
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    const upiInput = await screen.findByPlaceholderText('name@upi');
    await user.clear(upiInput);
    await user.type(upiInput, 'studio@okicici');
    await user.click(screen.getByRole('button', { name: 'Save Settings' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));

    // Direct fetch API integration test (without GET Content-Type header)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const res = await apiClient.getTasks({ status: 'todo', search: 'API' });
    expect(res.total).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toContain('/tasks?status=todo&search=API');
    expect((init?.headers as Headers).has('Content-Type')).toBe(false);

    // normalizeApiBaseUrl protects production builds from missing /api/v1 or trailing slashes
    expect(normalizeApiBaseUrl('https://api.example.com')).toBe('https://api.example.com/api/v1');
    expect(normalizeApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com/api/v1');
    expect(normalizeApiBaseUrl('https://api.example.com/api/v1/')).toBe('https://api.example.com/api/v1');
    expect(normalizeApiBaseUrl('https://api.example.com/api/v1')).toBe('https://api.example.com/api/v1');
    expect(normalizeApiBaseUrl('')).toBe('http://localhost:8000/api/v1');
  });

  it('ClientWorkspacePage supports multi-select catalog submission in one batch request', async () => {
    const user = userEvent.setup();
    const wsData: ClientWorkspaceData = {
      project_id: 1,
      project_name: 'E-Com',
      category: 'E-Commerce Platform',
      description: 'Storefront',
      status: 'active',
      currency: 'INR',
      start_date: null,
      expected_delivery_date: null,
      client_name: 'Sumit',
      client_company: null,
      developer_name: 'Arjun Kapoor',
      developer_role: 'Full-Stack Dev',
      studio_name: 'BuildFlow Studio',
      tech_stack: sampleProject.tech_stack,
      progress_percent: 0,
      features_completed: 0,
      features_total: 0,
      allow_client_requests: true,
      allow_client_task_visibility: true,
      enable_payment_tracking: true,
      include_itemized_in_client_view: true,
      total_budget: 0,
      amount_received: 0,
      pending_amount: 0,
      features: [],
      visible_tasks: [],
      milestones: [],
      payments: [],
      invoices: [],
      client_requests: [],
      feedback_items: [],
      template_name: 'E-Commerce Platform',
      default_features_catalog: [
        {
          slug: 'core_setup',
          name: 'Core Setup',
          is_core: true,
          items: [
            {
              template_item_id: 101,
              title: 'Project Architecture',
              description: 'Initial architecture setup',
              default_price: 4000,
              estimated_days: 2,
              priority: 'high',
              is_required: true,
              already_added: false,
              already_requested: false,
            },
            {
              template_item_id: 102,
              title: 'Responsive Layout',
              description: 'Mobile-first layout',
              default_price: 3000,
              estimated_days: 1.5,
              priority: 'high',
              is_required: true,
              already_added: false,
              already_requested: false,
            },
          ],
        },
      ],
    };
    vi.spyOn(apiClient, 'getClientWorkspace').mockResolvedValue(wsData);
    const batchSpy = vi.spyOn(apiClient, 'submitClientRequestsBatch').mockResolvedValue({
      created: [],
      skipped_titles: [],
      total_estimated_cost: 7000,
    });

    render(
      <MemoryRouter initialEntries={['/client/project/bf_ecom_token']}>
        <Routes>
          <Route path="/client/project/:token" element={<ClientWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('No approved features yet.')).toBeInTheDocument();
    expect(screen.getByText('Default Feature Catalog & Pricing')).toBeInTheDocument();
    // All catalog groups start closed by default
    expect(screen.getByRole('button', { name: /Core Setup/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();

    // Select entire category -> 2 selected (₹7,000) -> open confirmation modal -> submit once
    await user.click(screen.getByRole('checkbox', { name: 'Select category Core Setup' }));
    expect(screen.getByText(/Estimated Total:/i)).toBeInTheDocument();
    expect(screen.getAllByText('₹7,000').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Submit Selected Features' }));
    const confirmDialog = screen.getByRole('dialog', { name: 'Confirm Feature Requests' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirm & Submit' }));

    await waitFor(() => expect(batchSpy).toHaveBeenCalledTimes(1));
    expect(batchSpy.mock.calls[0][1].map((i) => i.title)).toEqual([
      'Project Architecture',
      'Responsive Layout',
    ]);
    expect(
      await screen.findByText('Your feature requests have been submitted successfully.')
    ).toBeInTheDocument();

    // Client can also request a custom feature (Name + Description only, default ₹2,000)
    const customSpy = vi.spyOn(apiClient, 'submitClientRequest').mockResolvedValue({
      id: 99,
      project_id: 1,
      title: 'AI Search',
      description: 'Smart semantic product search',
      priority: 'medium',
      estimated_cost: 2000,
      suggested_deadline: null,
      status: 'requested',
      converted_feature_id: null,
      developer_notes: null,
      created_at: '2026-12-20T12:00:00',
      updated_at: '2026-12-20T12:00:00',
    });

    await user.click(screen.getByRole('button', { name: 'Add Custom Feature' }));
    const customDialog = screen.getByRole('dialog', { name: 'Add Custom Feature' });
    expect(within(customDialog).getByText('₹2,000')).toBeInTheDocument();
    await user.type(within(customDialog).getByLabelText(/Feature Name/i), 'AI Search');
    await user.type(
      within(customDialog).getByLabelText(/Description/i),
      'Smart semantic product search'
    );
    await user.click(within(customDialog).getByRole('button', { name: 'Submit Custom Feature' }));

    await waitFor(() =>
      expect(customSpy).toHaveBeenCalledWith('bf_ecom_token', {
        title: 'AI Search',
        description: 'Smart semantic product search',
        priority: 'medium',
      })
    );
    expect(
      await screen.findByText('Your custom feature request has been submitted successfully.')
    ).toBeInTheDocument();
  });

  it('FeatureFormModal displays Feature Template Checklist by default and batch-adds selected features', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getFeatures').mockResolvedValue([sampleFeature]);
    const batchSpy = vi.spyOn(apiClient, 'createFeaturesBatch').mockResolvedValue([sampleFeature]);
    const onSaved = vi.fn();

    render(
      <FeatureFormModal
        isOpen
        projects={[sampleProject]}
        defaultProjectId={1}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    );

    const coreSetupBtn = await screen.findByRole('button', { name: /Core Setup/i });
    expect(coreSetupBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Feature Template Checklist/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // Expanding Core Setup reveals its items, then expanding Shopping Experience auto-closes Core Setup
    await user.click(coreSetupBtn);
    expect(screen.getByText('Project Architecture')).toBeInTheDocument();

    // Expand Shopping Experience accordion -> auto-closes Core Setup, select Wishlist (₹3,500) -> 2 selected (₹28,500)
    await user.click(screen.getByRole('button', { name: /Shopping Experience/i }));
    expect(screen.queryByText('Project Architecture')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Wishlist/i }));

    // Apply 20% discount to both selected features BEFORE adding them (28,500 -> 22,800, save 5,700)
    const discInput = screen.getByLabelText('Checklist discount percentage');
    await user.type(discInput, '20');
    await user.click(screen.getByRole('button', { name: 'Apply %' }));
    expect(screen.getByText('Save ₹5,700 (20% off)')).toBeInTheDocument();
    expect(screen.getByText('Save ₹700 (20% off)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add Selected \(2\)/i }));

    await waitFor(() => expect(batchSpy).toHaveBeenCalledTimes(1));
    expect(batchSpy.mock.calls[0][0]).toBe(1);
    expect(batchSpy.mock.calls[0][1].add_to_project_budget).toBe(true);
    expect(batchSpy.mock.calls[0][1].features.map((f) => f.title)).toEqual([
      'Project Architecture',
      'Wishlist',
    ]);
    expect(batchSpy.mock.calls[0][1].features[0]).toMatchObject({
      default_price: 25000,
      custom_price: 20000,
      price: 20000,
    });
    expect(batchSpy.mock.calls[0][1].features[1]).toMatchObject({
      default_price: 3500,
      custom_price: 2800,
      price: 2800,
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('DeveloperAuthGate unlocks workspace via backend login API without hardcoded password', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getAuthStatus').mockResolvedValue({
      auth_required: true,
      authenticated: false,
    });
    const loginSpy = vi.spyOn(apiClient, 'loginDeveloper').mockResolvedValue({
      token: 'signed_test_token',
      expires_at: '2026-12-27T00:00:00Z',
      auth_required: true,
    });

    render(
      <DeveloperAuthGate>
        <div>Secret Developer Content</div>
      </DeveloperAuthGate>
    );

    expect(await screen.findByText('Developer Workspace — Password Protected')).toBeInTheDocument();
    expect(screen.queryByText('Secret Developer Content')).not.toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Enter password'), 'my-env-pass');
    await user.click(screen.getByRole('button', { name: 'Unlock Workspace' }));

    await waitFor(() => expect(loginSpy).toHaveBeenCalledWith('my-env-pass'));
    expect(await screen.findByText('Secret Developer Content')).toBeInTheDocument();
    window.localStorage.removeItem('buildflow_dev_token');
  });

  it('InfrastructurePage renders 6 KPIs, dynamic architecture diagram, and switches tabs', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getInfraCatalog').mockResolvedValue({
      services: [
        {
          id: 1,
          slug: 'backend_hosting',
          name: 'Backend Hosting',
          layer: 'backend',
          default_billing_unit: 'month',
          sort_order: 1,
        },
      ],
      providers: [
        {
          id: 10,
          code: 'render',
          service_slug: 'backend_hosting',
          name: 'Render',
          official_pricing_url: 'https://render.com/pricing',
          adapter_type: 'manual',
          supports_api: false,
          regions: ['singapore'],
          pros: ['Simple'],
          cons: ['No API'],
          is_active: true,
          is_custom: false,
          plans: [
            {
              id: 100,
              provider_id: 10,
              service_slug: 'backend_hosting',
              plan_name: 'Starter',
              region: 'singapore',
              currency: 'USD',
              billing_unit: 'month',
              base_price: 7,
              included_quota_json: {},
              overage_price: null,
              ram_gb: 0.5,
              storage_gb: null,
              bandwidth_gb: null,
              max_connections: null,
              max_requests_month: 500000,
              source_type: 'manual',
              source_url: 'https://render.com/pricing',
              is_verified: true,
              is_stale: false,
            },
          ],
        },
      ],
      integrations: [],
      fx_rates: [],
    });
    vi.spyOn(apiClient, 'getProjectInfra').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      profile: {
        id: 1,
        project_id: 1,
        billing_arrangement: 'developer_managed',
        currency: 'INR',
        monthly_infra_budget: 5000,
        tax_label: 'GST',
        tax_rate_percent: 18,
        contingency_percent: 10,
        developer_margin_percent: 20,
        management_fee_monthly: 500,
        support_fee_monthly: 0,
        one_time_setup_fee: 1000,
        warn_threshold_percent: 70,
        scale_threshold_percent: 85,
        critical_threshold_percent: 95,
        share_infra_with_client: false,
        is_ecommerce: true,
      },
      assumptions: {
        id: 1,
        project_id: 1,
        registered_users: 500,
        mau: 200,
        dau: 40,
        peak_concurrent_users: 15,
        requests_per_user: 40,
        monthly_page_views: 15000,
        monthly_orders: 100,
        avg_order_value: 1000,
        product_image_storage_gb: 2,
        monthly_bandwidth_gb: 20,
        emails_per_month: 1000,
        database_storage_gb: 1,
        file_upload_volume_gb: 1,
        gateway_percent_fee: 2,
        gateway_fixed_fee: 0,
        gateway_tax_percent: 18,
        payment_method_mix_json: {},
      },
      selections: [
        {
          id: 1,
          project_id: 1,
          service_slug: 'backend_hosting',
          provider_id: 10,
          provider_name: 'Render',
          pricing_snapshot_id: 100,
          plan_name: 'Starter',
          region: 'singapore',
          quantity: 1,
          is_optional: false,
          is_enabled: true,
          custom_price_override: null,
        },
      ],
      latest_estimate: {
        id: 1,
        project_id: 1,
        label: 'Initial',
        currency: 'INR',
        fx_rate_used: 85,
        fx_source: 'manual',
        one_time_total: 0,
        monthly_recurring_total: 595,
        annual_recurring_total: 1000,
        monthly_usage_overage_total: 0,
        annualized_domain_total: 1000,
        contingency_amount: 59.5,
        tax_amount: 117.81,
        internal_monthly_total: 772.31,
        internal_annual_total: 10447.72,
        client_one_time_total: 1000,
        client_monthly_total: 1516.77,
        client_annual_total: 19617.24,
        developer_monthly_profit: 630.9,
        payment_gmv_monthly: 100000,
        payment_gateway_monthly_fee: 2360,
        payment_net_settlement: 97640,
        cost_per_active_user: 3.8616,
        has_unverified_prices: false,
        stale_price_count: 0,
        summary_json: {},
        line_items: [],
      },
      estimates_history: [],
      scaling_scenarios: [
        {
          id: 1,
          user_tier: 1000,
          label: '1,000 Users',
          monthly_total: 1500,
          annual_total: 18000,
          cost_per_user: 1.5,
          recommended_hosting_plan: 'Starter',
          recommended_db_plan: 'Free',
          cpu_required: '1 vCPU',
          ram_gb_required: 1,
          storage_gb_required: 5,
          bandwidth_gb_required: 40,
          db_connections_required: 75,
          monthly_api_requests: 40000,
          estimated_utilization_pct: 45,
          utilization_level: 'ok',
          breakdown_json: { backend_hosting: 1500 },
          recommendations_json: [],
        },
      ],
      checklist: [
        {
          id: 50,
          category: 'Domain',
          item_key: 'domain_purchased',
          title: 'Domain purchased',
          description: 'Register domain',
          is_completed: false,
          linked_task_id: null,
          sort_order: 1,
        },
      ],
      checklist_completion_percent: 0,
      cost_history: [],
      fx_usd: {
        base_currency: 'USD',
        quote_currency: 'INR',
        rate: 85,
        source_type: 'manual',
      },
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/infrastructure']}>
        <Routes>
          <Route path="/projects/:projectId/infrastructure" element={<InfrastructurePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Infrastructure & Cost Intelligence')).toBeInTheDocument();
    expect(screen.getByText('Estimated Monthly Infra Cost')).toBeInTheDocument();
    expect(screen.getByText('Current Infrastructure Architecture')).toBeInTheDocument();
    expect(screen.getAllByText('Render').length).toBeGreaterThan(0);

    // Switch to Scaling Calculator and Checklist tabs
    await user.click(screen.getByRole('tab', { name: 'Scaling Calculator' }));
    expect(screen.getByText('Smart User-Scaling Cost Matrix')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Checklist/i }));
    expect(screen.getByText('Domain purchased')).toBeInTheDocument();
  });

  it('MonitoringPage shows honest no_sources state, capabilities matrix, and one-time OTLP token', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getMonitoringCapabilities').mockResolvedValue({
      groups: [
        { id: 'source_deploy', label: 'Source Control & Deployment', description: '', order: 1 },
        { id: 'observability', label: 'Observability', description: '', order: 3 },
      ],
      providers: [
        {
          provider_code: 'github',
          name: 'GitHub',
          category: 'deployments',
          group_id: 'source_deploy',
          group_label: 'Source Control & Deployment',
          short_description: 'Repository deployments, commits, and workflow runs.',
          requires_base_url: false,
          auth_method: 'Fine-grained PAT',
          required_permissions: ['deployments:read', 'contents:read'],
          rate_limit: '5,000 req/hr',
          available_metrics: ['deployments', 'commits'],
          unavailable_metrics: ['cpu_ram'],
          docs_url: 'https://docs.github.com/en/rest',
          notes: 'Read-only.',
          wizard: {
            group_id: 'source_deploy',
            short_description: 'Repository deployments, commits, and workflow runs.',
            token_create_url: 'https://github.com/settings/personal-access-tokens/new',
            token_button_label: 'Generate GitHub Token',
            setup_guide_url: 'https://docs.github.com/en/rest',
            setup_steps: ['Click Generate GitHub Token.'],
            security_warning: 'Use read-only scope.',
            supports_discovery: true,
            supports_live_verification: true,
            requires_credentials: true,
            fields: [
              { key: 'display_name', label: 'Connection Name', target: 'display_name', type: 'text', required: true, placeholder: 'Main Repo', help_text: '' },
              { key: 'api_token', label: 'Fine-Grained Personal Access Token', target: 'credentials.api_token', type: 'password', required: true, placeholder: 'github_pat_...', help_text: '' },
              { key: 'external_project_id', label: 'Repository (owner/repo)', target: 'external_project_id', type: 'resource_picker', required: true, placeholder: 'owner/repo', help_text: '', discover_kind: 'repos' },
            ],
          },
        },
        {
          provider_code: 'opentelemetry',
          name: 'OpenTelemetry (OTLP)',
          category: 'traces',
          group_id: 'observability',
          group_label: 'Observability',
          short_description: 'Native OTLP/HTTP JSON receiver.',
          requires_base_url: false,
          auth_method: 'Per-project SHA-256 hashed ingest token',
          required_permissions: ['ingest_only'],
          rate_limit: 'Shared DB-backed rate limiter',
          available_metrics: ['api_latency_p95_ms', 'db_latency_ms'],
          unavailable_metrics: ['historical_pull_without_tempo_prometheus'],
          docs_url: 'https://opentelemetry.io/docs/specs/otlp/',
          notes: 'OTLP/HTTP JSON supported natively.',
          wizard: {
            group_id: 'observability',
            short_description: 'Native OTLP/HTTP JSON receiver.',
            token_create_url: null,
            token_button_label: null,
            setup_guide_url: 'https://opentelemetry.io/docs/specs/otlp/',
            setup_steps: ['Generate an ingest token inside BuildFlow.'],
            security_warning: 'Stored as SHA-256 hash.',
            supports_discovery: false,
            supports_live_verification: true,
            requires_credentials: false,
            fields: [
              { key: 'display_name', label: 'Connection Name', target: 'display_name', type: 'text', required: true, placeholder: 'Backend OTel', help_text: '' },
              { key: 'environment', label: 'Environment', target: 'environment', type: 'select', required: true, default: 'prod', placeholder: '', help_text: '', options: [{ value: 'prod', label: 'Production' }] },
            ],
          },
        },
        {
          provider_code: 'grafana_cloud',
          name: 'Grafana',
          category: 'dashboards',
          group_id: 'observability',
          group_label: 'Observability',
          short_description: 'Server-side proxied Grafana dashboards.',
          requires_base_url: true,
          auth_method: 'Service Account Token',
          required_permissions: ['dashboards:read'],
          rate_limit: 'Self-hosted',
          available_metrics: ['dashboards'],
          unavailable_metrics: ['direct_browser_token_embed'],
          docs_url: 'https://grafana.com/docs/grafana/latest/developers/http_api/',
          notes: 'Server-side proxy ONLY.',
          wizard: {
            group_id: 'observability',
            short_description: 'Server-side proxied Grafana dashboards.',
            token_create_url: null,
            token_button_label: null,
            setup_guide_url: 'https://grafana.com/docs/grafana/latest/developers/http_api/',
            setup_steps: ['Create a Viewer service account token.'],
            security_warning: 'Never exposed to browser.',
            supports_discovery: true,
            supports_live_verification: true,
            requires_credentials: true,
            fields: [
              { key: 'display_name', label: 'Connection Name', target: 'display_name', type: 'text', required: true, placeholder: 'Grafana', help_text: '' },
              { key: 'base_url', label: 'Grafana Instance URL', target: 'base_url', type: 'url', required: true, placeholder: 'https://grafana.example.com', help_text: '' },
              { key: 'api_token', label: 'Service Account Token', target: 'credentials.api_token', type: 'password', required: true, placeholder: 'glsa_...', help_text: '' },
            ],
          },
        },
      ],
      otlp_protocols: {
        otlp_http_json: {
          supported: true,
          content_type: 'application/json',
          notes: 'Native receiver in Phase 4.',
        },
        otlp_http_protobuf: {
          supported: false,
          content_type: 'application/x-protobuf',
          notes: 'Optional protobuf packages not installed.',
        },
        otlp_grpc: {
          supported: false,
          content_type: 'application/grpc',
          notes: 'Not supported on standard HTTP PaaS.',
        },
      },
      retention_policy: {
        max_log_entries_per_project: 500,
        max_traces_per_project: 200,
        max_metric_points_per_series: 1000,
        retention_days_default: 30,
        clock_skew_tolerance_seconds: 120,
      },
      security: {
        rate_limiter: 'shared_db_sliding_window',
        grafana_access_mode: 'server_side_proxy_only',
        dedicated_encryption_key: true,
        secret_storage_note: 'Encrypted at rest via Fernet.',
      },
    });
    vi.spyOn(apiClient, 'listMonitoringConnections').mockResolvedValue({ items: [], total: 0 });
    vi.spyOn(apiClient, 'listMonitoringDeployments').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
      provider: 'all',
      connected_deploy_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringIncidents').mockResolvedValue({
      items: [],
      total: 0,
      open_count: 0,
      time_range: '24h',
      environment: 'all',
      status_filter: 'all',
      severity_filter: 'all',
      connected_incident_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringLogs').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'listMonitoringTraces').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'getMonitoringAnalytics').mockResolvedValue({
      latest: null,
      history: [],
      connected_analytics_sources: [],
    });
    vi.spyOn(apiClient, 'getMonitoringOverview').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      time_range: '24h',
      environment: 'all',
      health_status: 'no_sources',
      connected_count: 0,
      connections: [],
      metrics: {},
      latest_deployment: null,
      open_incidents_count: 0,
      recent_correlations: [],
      clock_skew_tolerance_seconds: 120,
      retention_policy: {
        max_logs: 500,
        max_traces: 200,
        max_metric_points_per_series: 1000,
        retention_days: 30,
      },
    });
    const createSpy = vi.spyOn(apiClient, 'createMonitoringConnection').mockResolvedValue({
      id: 42,
      project_id: 1,
      provider_id: 10,
      provider_code: 'opentelemetry',
      provider_name: 'OpenTelemetry (OTLP)',
      category: 'traces',
      environment: 'prod',
      display_name: 'Prod API OTel',
      base_url: null,
      external_org: null,
      external_project_id: null,
      service_name: 'api',
      credentials_configured: false,
      credentials_updated_at: null,
      has_active_ingest_token: true,
      ingest_token_prefix: 'bf_otel_abcd12...',
      status: 'connected',
      poll_interval_minutes: 15,
      last_sync_at: null,
      last_error: null,
      capabilities: {},
      enabled: true,
      created_at: '2026-12-22T10:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
      newly_generated_ingest_token: 'bf_otel_once_only_token_value',
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/monitoring']}>
        <Routes>
          <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Unified Monitoring & Observability')).toBeInTheDocument();
    expect(screen.getByText('No connected sources')).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(8);

    await user.click(screen.getByRole('tab', { name: /Integrations/i }));
    expect(screen.getByText('Connect a Service')).toBeInTheDocument();
    expect(screen.getByText('OpenTelemetry (OTLP)')).toBeInTheDocument();
    expect(screen.getByText('Grafana')).toBeInTheDocument();

    // Expand Security & OTLP summary
    await user.click(screen.getByText(/Security, Proxy & OTLP Protocol Guarantees/i));
    expect(screen.getByText(/server_side_proxy_only/i)).toBeInTheDocument();
    expect(screen.getByText('OTLP/HTTP JSON')).toBeInTheDocument();
    expect(screen.getByText('OTLP/gRPC')).toBeInTheDocument();

    // Connect OpenTelemetry via 3-step guided wizard
    const otelCard = screen.getByRole('heading', { name: 'OpenTelemetry (OTLP)' }).closest('div.bg-surface-container-lowest') as HTMLElement;
    await user.click(within(otelCard).getByRole('button', { name: 'Connect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect OpenTelemetry (OTLP)' });
    await user.click(within(dialog).getByRole('button', { name: /Continue to Credentials/i }));
    const nameInput = within(dialog).getByLabelText(/Connection Name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Prod API OTel');
    await user.click(within(dialog).getByRole('button', { name: /Continue to Verify/i }));
    await user.click(within(dialog).getByRole('button', { name: /Generate Ingest Token & Connect/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('bf_otel_once_only_token_value')).toBeInTheDocument();
    expect(screen.getByText(/OTEL_EXPORTER_OTLP_PROTOCOL=http\/json/i)).toBeInTheDocument();
  });

  it('MonitoringPage Connection Wizard hides irrelevant fields for GitHub, discovers repos, and verifies before saving', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getMonitoringCapabilities').mockResolvedValue({
      groups: [{ id: 'source_deploy', label: 'Source Control & Deployment', description: '', order: 1 }],
      providers: [
        {
          provider_code: 'github',
          name: 'GitHub',
          category: 'deployments',
          group_id: 'source_deploy',
          group_label: 'Source Control & Deployment',
          short_description: 'Repository deployments, commits, and workflow runs.',
          requires_base_url: false,
          auth_method: 'Fine-grained PAT',
          required_permissions: ['deployments:read', 'contents:read'],
          rate_limit: '5,000 req/hr',
          available_metrics: ['deployments', 'commits'],
          unavailable_metrics: ['cpu_ram'],
          docs_url: 'https://docs.github.com/en/rest',
          notes: 'Read-only.',
          wizard: {
            group_id: 'source_deploy',
            short_description: 'Repository deployments, commits, and workflow runs.',
            token_create_url: 'https://github.com/settings/personal-access-tokens/new',
            token_button_label: 'Generate GitHub Token',
            setup_guide_url: 'https://docs.github.com/en/rest',
            setup_steps: ['Generate a read-only fine-grained token.'],
            security_warning: 'Never grant write permissions.',
            supports_discovery: true,
            supports_live_verification: true,
            requires_credentials: true,
            fields: [
              { key: 'display_name', label: 'Connection Name', target: 'display_name', type: 'text', required: true, placeholder: 'Main Repo', help_text: '' },
              { key: 'api_token', label: 'Fine-Grained Personal Access Token', target: 'credentials.api_token', type: 'password', required: true, placeholder: 'github_pat_...', help_text: '' },
              { key: 'external_project_id', label: 'Repository (owner/repo)', target: 'external_project_id', type: 'resource_picker', required: true, placeholder: 'owner/repo', help_text: '', discover_kind: 'repos' },
            ],
          },
        },
      ],
      otlp_protocols: {
        otlp_http_json: { supported: true, content_type: 'application/json', notes: '' },
        otlp_http_protobuf: { supported: false, content_type: 'application/x-protobuf', notes: '' },
        otlp_grpc: { supported: false, content_type: 'application/grpc', notes: '' },
      },
      retention_policy: {
        max_log_entries_per_project: 500,
        max_traces_per_project: 200,
        max_metric_points_per_series: 1000,
        retention_days_default: 30,
        clock_skew_tolerance_seconds: 120,
      },
      security: {
        rate_limiter: 'shared_db_sliding_window',
        grafana_access_mode: 'server_side_proxy_only',
        dedicated_encryption_key: true,
        secret_storage_note: 'Encrypted.',
      },
    });
    vi.spyOn(apiClient, 'listMonitoringConnections').mockResolvedValue({ items: [], total: 0 });
    vi.spyOn(apiClient, 'listMonitoringDeployments').mockResolvedValue({ items: [], total: 0, time_range: '24h', environment: 'all', provider: 'all', connected_deploy_sources: [] });
    vi.spyOn(apiClient, 'listMonitoringIncidents').mockResolvedValue({ items: [], total: 0, open_count: 0, time_range: '24h', environment: 'all', status_filter: 'all', severity_filter: 'all', connected_incident_sources: [] });
    vi.spyOn(apiClient, 'listMonitoringLogs').mockResolvedValue({ items: [], total: 0, time_range: '24h', environment: 'all' });
    vi.spyOn(apiClient, 'listMonitoringTraces').mockResolvedValue({ items: [], total: 0, time_range: '24h', environment: 'all' });
    vi.spyOn(apiClient, 'getMonitoringAnalytics').mockResolvedValue({ latest: null, history: [], connected_analytics_sources: [] });
    vi.spyOn(apiClient, 'getMonitoringOverview').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      time_range: '24h',
      environment: 'all',
      health_status: 'no_sources',
      connected_count: 0,
      connections: [],
      metrics: {},
      latest_deployment: null,
      open_incidents_count: 0,
      recent_correlations: [],
      clock_skew_tolerance_seconds: 120,
      retention_policy: { max_logs: 500, max_traces: 200, max_metric_points_per_series: 1000, retention_days: 30 },
    });

    const discSpy = vi.spyOn(apiClient, 'discoverMonitoringResources').mockResolvedValue({
      ok: true,
      error_code: 'success',
      account_label: 'octocat',
      resources: { repos: [{ value: 'octocat/web', label: 'octocat/web', meta: 'Private' }] },
      message: 'Found 1 accessible GitHub repository.',
    });
    const verifySpy = vi.spyOn(apiClient, 'verifyMonitoringConnection').mockResolvedValue({
      ok: true,
      status: 'connected',
      error_code: 'success',
      message: 'Connected to GitHub repository octocat/web (read-only).',
      details: {},
    });
    const createSpy = vi.spyOn(apiClient, 'createMonitoringConnection').mockResolvedValue({
      id: 99,
      project_id: 1,
      provider_id: 1,
      provider_code: 'github',
      provider_name: 'GitHub',
      category: 'deployments',
      environment: 'prod',
      display_name: 'GitHub (Prod)',
      base_url: null,
      external_org: null,
      external_project_id: 'octocat/web',
      service_name: null,
      credentials_configured: true,
      credentials_updated_at: null,
      has_active_ingest_token: false,
      ingest_token_prefix: null,
      status: 'connected',
      poll_interval_minutes: 15,
      last_sync_at: '2026-12-22T12:00:00Z',
      last_error: null,
      capabilities: {},
      enabled: true,
      created_at: '2026-12-22T12:00:00Z',
      updated_at: '2026-12-22T12:00:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/monitoring']}>
        <Routes>
          <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole('tab', { name: /Integrations/i }));
    await user.click(screen.getByRole('button', { name: 'Connect' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect GitHub' });

    // Step 1: Official Generate Token link
    const genLink = within(dialog).getByRole('link', { name: /Generate GitHub Token/i });
    expect(genLink).toHaveAttribute('href', 'https://github.com/settings/personal-access-tokens/new');
    expect(genLink).toHaveAttribute('target', '_blank');
    await user.click(within(dialog).getByRole('button', { name: /Continue to Credentials/i }));

    // Step 2: Irrelevant fields (Base URL, Service Name, External Org) are NOT rendered!
    expect(within(dialog).queryByLabelText(/Base URL/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Service Name/i)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Fine-Grained Personal Access Token/i), 'github_pat_test');
    await user.click(within(dialog).getByRole('button', { name: /Load Resources/i }));
    await waitFor(() => expect(discSpy).toHaveBeenCalledTimes(1));

    await user.selectOptions(within(dialog).getByLabelText(/Repository/i), 'octocat/web');
    await user.click(within(dialog).getByRole('button', { name: /Continue to Verify/i }));

    // Step 3: Real verification + verify_on_save
    await user.click(within(dialog).getByRole('button', { name: /Test Connection/i }));
    await waitFor(() => expect(verifySpy).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByText('Verified')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Verify & Connect/i }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0][1]).toMatchObject({
      provider_code: 'github',
      external_project_id: 'octocat/web',
      verify_on_save: true,
      save_as_pending: false,
    });
  });

  it('MonitoringPage Deployments tab displays real synced deployments and triggers Sync', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getMonitoringCapabilities').mockResolvedValue({
      providers: [
        {
          provider_code: 'render',
          name: 'Render',
          category: 'deployments',
          phase: 2,
          requires_base_url: false,
          auth_method: 'Bearer API Key',
          required_permissions: ['read_deploys'],
          rate_limit: '~400 req/min',
          available_metrics: ['deployments'],
          unavailable_metrics: ['granular_apm_spans'],
          docs_url: 'https://api-docs.render.com/',
          notes: 'Read-only.',
        },
      ],
      otlp_protocols: {
        otlp_http_json: { supported: true, content_type: 'application/json', notes: '' },
        otlp_http_protobuf: { supported: false, content_type: 'application/x-protobuf', notes: '' },
        otlp_grpc: { supported: false, content_type: 'application/grpc', notes: '' },
      },
      retention_policy: {
        max_log_entries_per_project: 500,
        max_traces_per_project: 200,
        max_metric_points_per_series: 1000,
        retention_days_default: 30,
        clock_skew_tolerance_seconds: 120,
      },
      security: {
        rate_limiter: 'shared_db_sliding_window',
        grafana_access_mode: 'server_side_proxy_only',
        dedicated_encryption_key: true,
        secret_storage_note: 'Encrypted.',
      },
    });
    const renderConn = {
      id: 7,
      project_id: 1,
      provider_id: 10,
      provider_code: 'render',
      provider_name: 'Render',
      category: 'deployments',
      environment: 'prod' as const,
      display_name: 'Render API',
      base_url: null,
      external_org: null,
      external_project_id: 'srv-123',
      service_name: 'api',
      credentials_configured: true,
      credentials_updated_at: null,
      has_active_ingest_token: false,
      ingest_token_prefix: null,
      status: 'connected',
      poll_interval_minutes: 15,
      last_sync_at: '2026-12-22T10:00:00Z',
      last_error: null,
      capabilities: {},
      enabled: true,
      created_at: '2026-12-22T10:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
    };
    vi.spyOn(apiClient, 'listMonitoringConnections').mockResolvedValue({ items: [renderConn], total: 1 });
    vi.spyOn(apiClient, 'listMonitoringDeployments').mockResolvedValue({
      items: [
        {
          id: 1,
          connection_id: 7,
          provider_code: 'render',
          provider_name: 'Render',
          environment: 'prod',
          service_name: 'api',
          external_deploy_id: 'rnd:dep-1',
          commit_sha: 'abcdef123456',
          commit_message: 'fix(cors): outermost middleware',
          branch: 'main',
          release_tag: 'v2.0.1',
          status: 'ready',
          url: 'https://dashboard.render.com/web/srv-123/deploys/dep-1',
          raw_source_url: null,
          duration_seconds: 125,
          deployed_at: '2026-12-22T10:00:00Z',
        },
      ],
      total: 1,
      time_range: '24h',
      environment: 'all',
      provider: 'all',
      connected_deploy_sources: [renderConn],
    });
    vi.spyOn(apiClient, 'listMonitoringIncidents').mockResolvedValue({
      items: [],
      total: 0,
      open_count: 0,
      time_range: '24h',
      environment: 'all',
      status_filter: 'all',
      severity_filter: 'all',
      connected_incident_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringLogs').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'listMonitoringTraces').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'getMonitoringAnalytics').mockResolvedValue({
      latest: null,
      history: [],
      connected_analytics_sources: [],
    });
    vi.spyOn(apiClient, 'getMonitoringOverview').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      time_range: '24h',
      environment: 'all',
      health_status: 'healthy',
      connected_count: 1,
      connections: [renderConn],
      metrics: {},
      latest_deployment: {
        id: 1,
        provider_code: 'render',
        status: 'ready',
        commit_sha: 'abcdef123456',
        branch: 'main',
        release_tag: 'v2.0.1',
        deployed_at: '2026-12-22T10:00:00Z',
        url: null,
      },
      open_incidents_count: 0,
      deployments_count: 1,
      recent_correlations: [],
      clock_skew_tolerance_seconds: 120,
      retention_policy: {
        max_logs: 500,
        max_traces: 200,
        max_metric_points_per_series: 1000,
        retention_days: 30,
      },
    });
    const syncSpy = vi.spyOn(apiClient, 'syncMonitoringConnection').mockResolvedValue({
      ok: true,
      status: 'connected',
      message: 'Synced 1 Render deployments for service srv-123.',
      deployments_saved: 1,
      metrics_saved: 0,
      unavailable_reasons: ['Granular APM spans unavailable.'],
      synced_at: '2026-12-22T10:05:00Z',
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/monitoring']}>
        <Routes>
          <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole('tab', { name: /Deployments \(1\)/i }));
    expect(screen.getByText('abcdef1')).toBeInTheDocument();
    expect(screen.getByText('v2.0.1')).toBeInTheDocument();
    expect(screen.getByText('2m 5s')).toBeInTheDocument();
    expect(screen.getByText('fix(cors): outermost middleware')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sync Render/i }));
    await waitFor(() => expect(syncSpy).toHaveBeenCalledWith(1, 7));
  });

  it('MonitoringPage Incidents tab displays Sentry issues and creates a linked Task', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getMonitoringCapabilities').mockResolvedValue({
      providers: [
        {
          provider_code: 'sentry',
          name: 'Sentry',
          category: 'errors',
          phase: 3,
          requires_base_url: false,
          auth_method: 'Bearer Auth Token',
          required_permissions: ['project:read', 'event:read'],
          rate_limit: '~40 req/sec',
          available_metrics: ['errors', 'affected_users'],
          unavailable_metrics: ['raw_cpu_ram'],
          docs_url: 'https://docs.sentry.io/api/',
          notes: 'Read-only.',
        },
      ],
      otlp_protocols: {
        otlp_http_json: { supported: true, content_type: 'application/json', notes: '' },
        otlp_http_protobuf: { supported: false, content_type: 'application/x-protobuf', notes: '' },
        otlp_grpc: { supported: false, content_type: 'application/grpc', notes: '' },
      },
      retention_policy: {
        max_log_entries_per_project: 500,
        max_traces_per_project: 200,
        max_metric_points_per_series: 1000,
        retention_days_default: 30,
        clock_skew_tolerance_seconds: 120,
      },
      security: {
        rate_limiter: 'shared_db_sliding_window',
        grafana_access_mode: 'server_side_proxy_only',
        dedicated_encryption_key: true,
        secret_storage_note: 'Encrypted.',
      },
    });
    const sentryConn = {
      id: 9,
      project_id: 1,
      provider_id: 11,
      provider_code: 'sentry',
      provider_name: 'Sentry',
      category: 'errors',
      environment: 'prod' as const,
      display_name: 'Sentry Prod',
      base_url: null,
      external_org: 'acme',
      external_project_id: 'web',
      service_name: 'web',
      credentials_configured: true,
      credentials_updated_at: null,
      has_active_ingest_token: false,
      ingest_token_prefix: null,
      status: 'connected',
      poll_interval_minutes: 15,
      last_sync_at: '2026-12-22T10:00:00Z',
      last_error: null,
      capabilities: {},
      enabled: true,
      created_at: '2026-12-22T10:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
    };
    vi.spyOn(apiClient, 'listMonitoringConnections').mockResolvedValue({ items: [sentryConn], total: 1 });
    vi.spyOn(apiClient, 'listMonitoringDeployments').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
      provider: 'all',
      connected_deploy_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringIncidents').mockResolvedValue({
      items: [
        {
          id: 33,
          connection_id: 9,
          provider_code: 'sentry',
          provider_name: 'Sentry',
          environment: 'prod',
          service_name: 'web',
          external_id: 'snt:55',
          incident_type: 'error',
          severity: 'critical',
          status: 'open',
          title: 'TypeError: Cannot read properties of null',
          message: 'checkout submit crash',
          affected_users: 12,
          event_count: 88,
          release_tag: 'v3.0.0',
          first_seen_at: '2026-12-22T09:00:00Z',
          last_seen_at: '2026-12-22T10:00:00Z',
          resolved_at: null,
          linked_task_id: null,
          source_url: 'https://sentry.io/organizations/acme/issues/55/',
        },
      ],
      total: 1,
      open_count: 1,
      time_range: '24h',
      environment: 'all',
      status_filter: 'all',
      severity_filter: 'all',
      connected_incident_sources: [sentryConn],
    });
    vi.spyOn(apiClient, 'listMonitoringLogs').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'listMonitoringTraces').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'getMonitoringAnalytics').mockResolvedValue({
      latest: null,
      history: [],
      connected_analytics_sources: [],
    });
    vi.spyOn(apiClient, 'getMonitoringOverview').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      time_range: '24h',
      environment: 'all',
      health_status: 'critical',
      connected_count: 1,
      connections: [sentryConn],
      metrics: {},
      latest_deployment: null,
      open_incidents_count: 1,
      recent_correlations: [],
      clock_skew_tolerance_seconds: 120,
      retention_policy: {
        max_logs: 500,
        max_traces: 200,
        max_metric_points_per_series: 1000,
        retention_days: 30,
      },
    });
    const taskSpy = vi.spyOn(apiClient, 'createTaskFromIncident').mockResolvedValue({
      already_exists: false,
      incident_id: 33,
      task_id: 101,
      title: '[SENTRY] TypeError: Cannot read properties of null',
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/monitoring']}>
        <Routes>
          <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole('tab', { name: /Incidents \(1\)/i }));
    expect(screen.getByText('TypeError: Cannot read properties of null')).toBeInTheDocument();
    expect(screen.getByText('Events: 88')).toBeInTheDocument();
    expect(screen.getByText('Affected users: 12')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Create Task/i }));
    await waitFor(() => expect(taskSpy).toHaveBeenCalledWith(1, 33));
  });

  it('MonitoringPage Logs & Traces tab expands span waterfall and filters logs by trace ID', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getProjectDetail').mockResolvedValue(sampleProjectDetail);
    vi.spyOn(apiClient, 'getMonitoringCapabilities').mockResolvedValue({
      providers: [],
      otlp_protocols: {
        otlp_http_json: { supported: true, content_type: 'application/json', notes: '' },
        otlp_http_protobuf: { supported: false, content_type: 'application/x-protobuf', notes: '' },
        otlp_grpc: { supported: false, content_type: 'application/grpc', notes: '' },
      },
      retention_policy: {
        max_log_entries_per_project: 500,
        max_traces_per_project: 200,
        max_metric_points_per_series: 1000,
        retention_days_default: 30,
        clock_skew_tolerance_seconds: 120,
      },
      security: {
        rate_limiter: 'shared_db_sliding_window',
        grafana_access_mode: 'server_side_proxy_only',
        dedicated_encryption_key: true,
        secret_storage_note: 'Encrypted.',
      },
    });
    vi.spyOn(apiClient, 'listMonitoringConnections').mockResolvedValue({ items: [], total: 0 });
    vi.spyOn(apiClient, 'listMonitoringDeployments').mockResolvedValue({
      items: [],
      total: 0,
      time_range: '24h',
      environment: 'all',
      provider: 'all',
      connected_deploy_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringIncidents').mockResolvedValue({
      items: [],
      total: 0,
      open_count: 0,
      time_range: '24h',
      environment: 'all',
      status_filter: 'all',
      severity_filter: 'all',
      connected_incident_sources: [],
    });
    vi.spyOn(apiClient, 'listMonitoringTraces').mockResolvedValue({
      items: [
        {
          id: 5,
          provider_code: 'opentelemetry',
          environment: 'prod',
          service_name: 'alpha-api',
          trace_id: '4bf92f3577b34da6a3ce929d0e0e4736',
          root_span_name: 'GET /api/v1/orders',
          http_method: 'GET',
          http_route: '/api/v1/orders',
          http_status: 500,
          duration_ms: 180,
          db_duration_ms: 55,
          span_count: 2,
          is_error: true,
          is_sampled: true,
          sample_rate: 0.25,
          spans: [
            {
              span_id: 's1',
              parent_span_id: null,
              name: 'GET /api/v1/orders',
              duration_ms: 180,
              is_error: true,
              is_db: false,
              attributes: {},
            },
            {
              span_id: 's2',
              parent_span_id: 's1',
              name: 'SELECT orders',
              duration_ms: 55,
              is_error: false,
              is_db: true,
              attributes: {},
            },
          ],
          started_at: '2026-12-22T10:00:00Z',
        },
      ],
      total: 1,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'listMonitoringLogs').mockResolvedValue({
      items: [
        {
          id: 1,
          provider_code: 'opentelemetry',
          environment: 'prod',
          service_name: 'alpha-api',
          level: 'error',
          message: 'Auth failed for Bearer [REDACTED]',
          trace_id: '4bf92f3577b34da6a3ce929d0e0e4736',
          attributes: {},
          logged_at: '2026-12-22T10:00:01Z',
        },
      ],
      total: 1,
      time_range: '24h',
      environment: 'all',
    });
    vi.spyOn(apiClient, 'getMonitoringAnalytics').mockResolvedValue({
      latest: null,
      history: [],
      connected_analytics_sources: [],
    });
    vi.spyOn(apiClient, 'getMonitoringOverview').mockResolvedValue({
      project_id: 1,
      project_name: 'NovaMart E-Commerce',
      time_range: '24h',
      environment: 'all',
      health_status: 'healthy',
      connected_count: 0,
      connections: [],
      metrics: {},
      latest_deployment: null,
      open_incidents_count: 0,
      recent_correlations: [],
      clock_skew_tolerance_seconds: 120,
      retention_policy: {
        max_logs: 500,
        max_traces: 200,
        max_metric_points_per_series: 1000,
        retention_days: 30,
      },
    });

    render(
      <MemoryRouter initialEntries={['/projects/1/monitoring']}>
        <Routes>
          <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.click(await screen.findByRole('tab', { name: /Logs & Traces \(2\)/i }));
    expect(screen.getByText(/GET \/api\/v1\/orders/)).toBeInTheDocument();
    expect(screen.getByText('sampled 25%')).toBeInTheDocument();
    await user.click(screen.getByText(/GET \/api\/v1\/orders/));
    expect(screen.getByText('[DB] SELECT orders')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View logs' }));
    expect(await screen.findByText('Auth failed for Bearer [REDACTED]')).toBeInTheDocument();
  });
});

