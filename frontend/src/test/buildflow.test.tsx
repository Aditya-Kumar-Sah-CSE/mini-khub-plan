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
});

