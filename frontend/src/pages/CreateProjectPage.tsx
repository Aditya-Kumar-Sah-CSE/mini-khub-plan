import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Layers, Link2 } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { extractErrorMessage } from '../utils/format';

export const CreateProjectPage: React.FC = () => {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('E-Commerce Web App');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [startDate, setStartDate] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [description, setDescription] = useState('');

  const [frontendTech, setFrontendTech] = useState('React 19, TypeScript, Tailwind CSS');
  const [backendTech, setBackendTech] = useState('FastAPI (Python)');
  const [dbTech, setDbTech] = useState('PostgreSQL');
  const [hostingTech, setHostingTech] = useState('Vercel (Web) + Render (API)');
  const [otherTech, setOtherTech] = useState('UPI / Razorpay Ready');

  const [totalBudget, setTotalBudget] = useState('45000');
  const [currency, setCurrency] = useState('INR');
  const [paymentType, setPaymentType] = useState<'fixed' | 'milestone' | 'custom'>('milestone');

  const [allowRequests, setAllowRequests] = useState(true);
  const [allowTaskVis, setAllowTaskVis] = useState(true);
  const [enablePayments, setEnablePayments] = useState(true);
  const [enableSharing, setEnableSharing] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedShareUrl, setGeneratedShareUrl] = useState<string | null>(null);
  const [createdProjectId, setCreatedProjectId] = useState<number | null>(null);

  const submitProject = async (status: 'active' | 'draft') => {
    if (!name.trim()) {
      setError('Application name is required.');
      return;
    }
    if (!clientName.trim()) {
      setError('Client name is required.');
      return;
    }
    const numericBudget = Number(totalBudget.replace(/,/g, '') || 0);
    if (Number.isNaN(numericBudget) || numericBudget < 0) {
      setError('Enter a valid non-negative estimated budget.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const detail = await apiClient.createProject({
        name: name.trim(),
        category,
        description: description.trim() || undefined,
        status,
        client_name: clientName.trim(),
        client_email: clientEmail.trim() || undefined,
        tech_stack: {
          frontend: frontendTech,
          backend: backendTech,
          database: dbTech,
          hosting: hostingTech,
          other: otherTech,
        },
        currency,
        payment_type: paymentType,
        total_budget: numericBudget,
        start_date: startDate || null,
        expected_delivery_date: deliveryDate || null,
        allow_client_requests: allowRequests,
        allow_client_task_visibility: allowTaskVis,
        enable_payment_tracking: enablePayments,
        enable_progress_sharing: enableSharing,
        include_itemized_in_client_view: true,
        features: [
          {
            title: 'Core Setup & Architecture',
            description: description.trim() || 'Initial application architecture & setup',
            category_slug: 'basic',
            status: 'not_started',
            priority: 'high',
            price: numericBudget,
            is_required: true,
          },
        ],
        milestones:
          paymentType === 'milestone' && numericBudget > 0
            ? [
                {
                  title: 'Milestone 1: Advance & Kickoff (40%)',
                  phase_name: 'Planning & UI',
                  amount: Math.round(numericBudget * 0.4),
                  percentage: 40,
                  due_date: startDate || null,
                  status: 'in_progress',
                  sort_order: 1,
                },
                {
                  title: 'Milestone 2: Core Build & Launch (60%)',
                  phase_name: 'Delivery',
                  amount: numericBudget - Math.round(numericBudget * 0.4),
                  percentage: 60,
                  due_date: deliveryDate || null,
                  status: 'planned',
                  sort_order: 2,
                },
              ]
            : numericBudget > 0
            ? [
                {
                  title: 'Project Delivery Payment',
                  phase_name: 'Final Delivery',
                  amount: numericBudget,
                  percentage: 100,
                  due_date: deliveryDate || null,
                  status: 'planned',
                  sort_order: 1,
                },
              ]
            : [],
        generate_share_link: enableSharing,
      });

      setCreatedProjectId(detail.project.id);
      if (detail.newly_generated_token) {
        setGeneratedShareUrl(
          `${window.location.origin}${detail.newly_generated_token.share_path}`
        );
      } else {
        navigate(`/projects/${detail.project.id}`);
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create project.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Task Flow Header */}
      <header className="min-h-14 py-2 bg-surface-container-lowest border-b border-outline-variant px-gutter-md sm:px-gutter-lg lg:px-gutter-xl flex items-center justify-between gap-gutter-sm sm:gap-gutter-lg sticky top-0 z-20">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <Link
            to="/"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm sm:px-gutter-md py-gutter-xs rounded text-label-md font-label text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors duration-state-change shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Back to Dashboard</span>
          </Link>
          <span className="hidden sm:inline text-outline-variant">/</span>
          <div className="hidden md:flex items-center gap-gutter-sm min-w-0">
            <span className="w-6 h-6 rounded bg-primary text-on-primary flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="font-title text-title-sm text-on-surface truncate">
              New Project Workspace
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitProject('draft')}
            className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md sm:px-gutter-lg py-1.5 sm:py-gutter-sm rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-label-md hover:bg-surface-container-low whitespace-nowrap"
          >
            Save as Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitProject('active')}
            className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md sm:px-gutter-lg py-1.5 sm:py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container whitespace-nowrap"
          >
            {submitting ? 'Creating...' : 'Create Project'}
          </button>
        </div>
      </header>

      <main className="flex-1 py-section px-gutter-lg max-w-4xl w-full mx-auto flex flex-col gap-gutter-xl">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">Create New Project</h1>
          <p className="text-body-md text-on-surface-variant mt-1">
            Configure project scope, tech stack, pricing milestones, and client sharing permissions. No client login required.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-gutter-md rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-md"
          >
            {error}
          </div>
        )}

        {generatedShareUrl && createdProjectId && (
          <div className="bg-surface-container-lowest border border-secondary rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-md text-on-surface">
              Project Created &amp; Private Client Link Ready
            </h2>
            <div className="p-gutter-lg rounded-lg bg-surface-container-low border border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md min-w-0">
                <span className="w-9 h-9 rounded bg-surface-container-lowest border border-outline-variant text-secondary flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-label text-label-md text-on-surface">
                    Private Client Workspace Link
                  </p>
                  <p className="font-mono text-mono-md text-secondary truncate">
                    {generatedShareUrl}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(generatedShareUrl).catch(() => {})}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-label-md hover:bg-surface-container"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy Link
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/projects/${createdProjectId}`)}
                  className="inline-flex items-center px-gutter-md py-gutter-xs rounded bg-primary text-on-primary font-label text-label-md"
                >
                  Open Project
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 1. Project Information */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
          <header className="border-b border-outline-variant pb-gutter-md">
            <h2 className="font-title text-title-md text-on-surface">Project Information</h2>
            <p className="text-body-sm text-on-surface-variant">
              Core details displayed in both your workspace and the client&apos;s shared view.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="app-name" className="font-label text-label-md text-on-surface">
                Application Name *
              </label>
              <input
                id="app-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., NovaMart E-Commerce"
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="app-category" className="font-label text-label-md text-on-surface">
                Application Category
              </label>
              <select
                id="app-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              >
                <option>E-Commerce Web App</option>
                <option>SaaS Dashboard</option>
                <option>Mobile Application</option>
                <option>API &amp; Backend Service</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="client-name" className="font-label text-label-md text-on-surface">
                Client Name *
              </label>
              <input
                id="client-name"
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g., Aarav Retail Pvt Ltd"
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="client-email" className="font-label text-label-md text-on-surface">
                Client Email <span className="text-on-surface-variant font-normal">(Optional)</span>
              </label>
              <input
                id="client-email"
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="ops@company.com"
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="start-date" className="font-label text-label-md text-on-surface">
                Project Start Date
              </label>
              <input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface tabular-nums focus:border-secondary focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="delivery-date" className="font-label text-label-md text-on-surface">
                Expected Delivery Date
              </label>
              <input
                id="delivery-date"
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface tabular-nums focus:border-secondary focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="project-desc" className="font-label text-label-md text-on-surface">
                Project Description
              </label>
              <textarea
                id="project-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe application scope, core workflows, and deliverables..."
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 2. Technology Stack */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
          <header className="border-b border-outline-variant pb-gutter-md">
            <h2 className="font-title text-title-md text-on-surface">Technology Stack</h2>
            <p className="text-body-sm text-on-surface-variant">
              Document the architecture for client transparency and future handoff.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="stack-frontend" className="font-label text-label-md text-on-surface">
                Frontend
              </label>
              <input
                id="stack-frontend"
                type="text"
                value={frontendTech}
                onChange={(e) => setFrontendTech(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-md text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="stack-backend" className="font-label text-label-md text-on-surface">
                Backend
              </label>
              <input
                id="stack-backend"
                type="text"
                value={backendTech}
                onChange={(e) => setBackendTech(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-md text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="stack-db" className="font-label text-label-md text-on-surface">
                Database
              </label>
              <input
                id="stack-db"
                type="text"
                value={dbTech}
                onChange={(e) => setDbTech(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-md text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="stack-hosting" className="font-label text-label-md text-on-surface">
                Hosting
              </label>
              <input
                id="stack-hosting"
                type="text"
                value={hostingTech}
                onChange={(e) => setHostingTech(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-md text-on-surface"
              />
            </div>
            <div className="md:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="stack-other" className="font-label text-label-md text-on-surface">
                Other Technologies
              </label>
              <input
                id="stack-other"
                type="text"
                value={otherTech}
                onChange={(e) => setOtherTech(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-md text-on-surface"
              />
            </div>
          </div>
        </section>

        {/* 3. Project Pricing */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
          <header className="border-b border-outline-variant pb-gutter-md">
            <h2 className="font-title text-title-md text-on-surface">Project Pricing</h2>
            <p className="text-body-sm text-on-surface-variant">
              Set total budget and billing structure.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            <div className="md:col-span-2 flex flex-col gap-1.5">
              <label htmlFor="total-budget" className="font-label text-label-md text-on-surface">
                Total Estimated Budget
              </label>
              <input
                id="total-budget"
                type="number"
                min="0"
                value={totalBudget}
                onChange={(e) => setTotalBudget(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="currency" className="font-label text-label-md text-on-surface">
                Currency
              </label>
              <select
                id="currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
              >
                <option value="INR">INR (₹) — Default</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
            {[
              { id: 'fixed', title: 'Fixed Price', desc: 'Single upfront or final invoice' },
              { id: 'milestone', title: 'Milestone Based', desc: 'Split across delivery stages' },
              { id: 'custom', title: 'Custom', desc: 'Flexible retainer or feature billing' },
            ].map((pt) => (
              <label
                key={pt.id}
                className={`flex items-start gap-gutter-sm p-gutter-md rounded cursor-pointer ${
                  paymentType === pt.id
                    ? 'border-2 border-secondary bg-surface-container-low'
                    : 'border border-outline-variant bg-surface'
                }`}
              >
                <input
                  type="radio"
                  name="payment_type"
                  checked={paymentType === pt.id}
                  onChange={() => setPaymentType(pt.id as 'fixed' | 'milestone' | 'custom')}
                  className="mt-1 text-primary"
                />
                <div>
                  <p className="font-title text-title-sm text-on-surface">{pt.title}</p>
                  <p className="text-body-sm text-on-surface-variant">{pt.desc}</p>
                </div>
              </label>
            ))}
          </div>
        </section>

        {/* 4. Project Configuration */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
          <header className="border-b border-outline-variant pb-gutter-md">
            <h2 className="font-title text-title-md text-on-surface">Project Configuration</h2>
            <p className="text-body-sm text-on-surface-variant">
              Control what your client can see and submit via their private link.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
            {[
              [
                'Allow client feature requests',
                'Requests arrive as "Requested" for approval',
                allowRequests,
                setAllowRequests,
              ],
              [
                'Allow client task visibility',
                'Show tasks marked visible to clients',
                allowTaskVis,
                setAllowTaskVis,
              ],
              [
                'Enable payment tracking',
                'Show milestones, invoices, and UPI links',
                enablePayments,
                setEnablePayments,
              ],
              [
                'Enable project progress sharing',
                'Generate a private no-login workspace URL',
                enableSharing,
                setEnableSharing,
              ],
            ].map(([title, desc, checked, setter]) => (
              <label
                key={title as string}
                className="flex items-center justify-between p-gutter-md rounded border border-outline-variant bg-surface cursor-pointer"
              >
                <div>
                  <p className="font-title text-title-sm text-on-surface">{title as string}</p>
                  <p className="text-body-sm text-on-surface-variant">{desc as string}</p>
                </div>
                <input
                  type="checkbox"
                  checked={checked as boolean}
                  onChange={(e) =>
                    (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)
                  }
                  className="rounded border-outline-variant text-primary h-5 w-5"
                />
              </label>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};

