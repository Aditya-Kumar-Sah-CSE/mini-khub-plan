import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Disc,
  Layers,
  Link2,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { InvoiceModal } from '../components/payments/PaymentModals';
import { apiClient } from '../services/apiClient';
import type {
  ClientTemplateItem,
  ClientWorkspaceData,
  InvoiceRecord,
  PriorityLevel,
} from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../utils/format';

export const ClientWorkspacePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();

  const [data, setData] = useState<ClientWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqTitle, setReqTitle] = useState('');
  const [reqPriority, setReqPriority] = useState<PriorityLevel>('medium');
  const [reqDesc, setReqDesc] = useState('');
  const [reqSubmitting, setReqSubmitting] = useState(false);

  const [fbAuthor, setFbAuthor] = useState('');
  const [fbCategory, setFbCategory] = useState<'general' | 'design' | 'feature' | 'delivery'>('general');
  const [fbRating, setFbRating] = useState('5');
  const [fbMessage, setFbMessage] = useState('');
  const [fbSubmitting, setFbSubmitting] = useState(false);

  const [viewingInvoice, setViewingInvoice] = useState<InvoiceRecord | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const requestSectionRef = useRef<HTMLElement>(null);

  const loadWorkspace = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const ws = await apiClient.getClientWorkspace(token);
      setData(ws);
      setFbAuthor(ws.client_name || '');
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to access this client project workspace.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiClient
      .getClientWorkspace(token)
      .then((ws) => {
        if (!active) return;
        setData(ws);
        setFbAuthor(ws.client_name || '');
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to access this client project workspace.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !reqTitle.trim()) return;
    setReqSubmitting(true);
    try {
      await apiClient.submitClientRequest(token, {
        title: reqTitle.trim(),
        description: reqDesc.trim() || undefined,
        priority: reqPriority,
      });
      setToast('Feature request sent to the developer for approval.');
      setReqTitle('');
      setReqDesc('');
      setShowRequestForm(false);
      loadWorkspace();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to submit feature request.'));
    } finally {
      setReqSubmitting(false);
    }
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !fbMessage.trim()) return;
    setFbSubmitting(true);
    try {
      await apiClient.submitClientFeedback(token, {
        author_name: fbAuthor.trim() || undefined,
        rating: Number(fbRating || 5),
        category: fbCategory,
        message: fbMessage.trim(),
      });
      setToast('Thank you! Your feedback has been recorded.');
      setFbMessage('');
      loadWorkspace();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to submit feedback.'));
    } finally {
      setFbSubmitting(false);
    }
  };

  const catalogGroups = useMemo(
    () => data?.default_features_catalog ?? [],
    [data?.default_features_catalog]
  );

  const catalogTotals = useMemo(() => {
    let featureCount = 0;
    let totalPrice = 0;
    for (const g of catalogGroups) {
      featureCount += g.items.length;
      for (const item of g.items) {
        totalPrice += Number(item.default_price ?? 0);
      }
    }
    return { featureCount, totalPrice };
  }, [catalogGroups]);

  const handleRequestCatalogItem = (item: ClientTemplateItem) => {
    setReqTitle(item.title);
    setReqPriority(item.priority === 'critical' ? 'high' : item.priority);
    setReqDesc(item.description ?? '');
    setShowRequestForm(true);
    requestSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };

  const clientInitials = (data?.client_name || 'CL')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Client Workspace Header (No Login Required) */}
      <header className="h-14 bg-surface-container-lowest border-b border-outline-variant px-gutter-lg lg:px-section flex items-center justify-between gap-gutter-lg sticky top-0 z-20">
        <div className="flex items-center gap-gutter-md">
          <span className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-title-lg text-on-surface">BuildFlow</span>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Private Client Workspace
          </span>
        </div>

        <div className="flex items-center gap-gutter-md">
          <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-mono-sm text-on-surface-variant bg-surface-container-low px-gutter-md py-1 rounded border border-outline-variant">
            <Link2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            /client/project/{token?.slice(0, 10)}...
          </span>
          {data && (
            <span className="inline-flex items-center gap-1.5 text-body-sm text-on-surface-variant">
              <span className="w-6 h-6 rounded-full bg-surface-container text-primary flex items-center justify-center font-label text-label-sm">
                {clientInitials || 'CL'}
              </span>
              <span className="hidden sm:inline">{data.client_company || data.client_name}</span>
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 py-section px-gutter-lg max-w-6xl w-full mx-auto flex flex-col gap-gutter-xl">
        <ToastBanner message={toast} onDismiss={() => setToast(null)} />

        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : error || !data ? (
          <ErrorBanner message={error || 'Invalid or expired workspace link.'} onRetry={loadWorkspace} />
        ) : (
          <>
            {/* Welcome & Application Summary */}
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-lg">
                <div>
                  <p className="font-label text-label-md text-secondary">
                    Welcome to your project workspace
                  </p>
                  <h1 className="font-headline text-headline-lg text-on-surface mt-0.5">
                    {data.project_name}
                  </h1>
                  <p className="text-body-sm text-on-surface-variant mt-1">
                    Managed by {data.developer_name} · {data.developer_role} · Direct private project portal
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <StatusBadge value={data.status} />
                  <span className="inline-flex items-center gap-1.5 px-gutter-md py-1 rounded bg-surface-container-low border border-outline-variant text-label-md font-label text-on-surface tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
                    Expected Delivery: {formatShortDate(data.expected_delivery_date)}
                  </span>
                </div>
              </div>

              <div className="pt-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-on-surface">
                    Overall Development Progress ({data.features_completed} / {data.features_total} features)
                  </span>
                  <span className="font-title text-title-md text-secondary tabular-nums">
                    {data.progress_percent}%
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-surface-container-low overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      data.progress_percent === 100 ? 'bg-success' : 'bg-secondary'
                    }`}
                    style={{ width: `${data.progress_percent}%` }}
                  />
                </div>
              </div>
            </section>

            {/* Approved Features & Status */}
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
              <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
                <div>
                  <h2 className="font-title text-title-lg text-on-surface">
                    Approved Features &amp; Status
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Live feature build status across your project scope
                  </p>
                </div>
                <div className="flex items-center gap-gutter-md">
                  <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                    {data.features.length} modules
                  </span>
                  {data.enable_payment_tracking && data.total_budget !== null && data.total_budget !== undefined && (
                    <span className="font-title text-title-md text-primary tabular-nums">
                      {formatCurrency(data.total_budget, data.currency)} Total
                    </span>
                  )}
                </div>
              </header>

              <ul className="divide-y divide-outline-variant">
                {data.features.length === 0 ? (
                  <li className="px-gutter-xl py-gutter-lg text-body-sm text-on-surface-variant">
                    No approved modules added yet. Browse the default feature catalog below to request features for your project.
                  </li>
                ) : (
                  data.features.map((feat) => (
                    <li
                      key={feat.id}
                      className="px-gutter-xl py-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
                    >
                      <div className="flex items-center gap-gutter-md min-w-0">
                        {feat.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                        ) : feat.status === 'in_progress' || feat.status === 'under_review' ? (
                          <Disc className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <p className="font-title text-title-sm text-on-surface">{feat.title}</p>
                          {feat.description && (
                            <p className="text-body-sm text-on-surface-variant">{feat.description}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-gutter-lg shrink-0">
                        {data.include_itemized_in_client_view && feat.price !== null && feat.price !== undefined && (
                          <span className="font-title text-title-sm text-on-surface tabular-nums">
                            {formatCurrency(feat.price, data.currency)}
                          </span>
                        )}
                        <StatusBadge value={feat.status} />
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </section>

            {/* Default Feature Catalog & Pricing */}
            {catalogGroups.length > 0 && (
              <section
                aria-label="Default Feature Catalog"
                className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex flex-col"
              >
                <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
                  <div>
                    <div className="flex items-center gap-gutter-sm flex-wrap">
                      <Sparkles className="w-4 h-4 text-secondary" aria-hidden="true" />
                      <h2 className="font-title text-title-lg text-on-surface">
                        Default Feature Catalog &amp; Pricing
                      </h2>
                      {data.template_name && (
                        <span className="px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
                          {data.template_name}
                        </span>
                      )}
                    </div>
                    <p className="text-body-sm text-on-surface-variant mt-0.5">
                      Explore all available standard modules{data.include_itemized_in_client_view ? ' with suggested pricing' : ''}. Request any feature to add it to your project scope.
                    </p>
                  </div>
                  <div className="flex items-center gap-gutter-md shrink-0 tabular-nums">
                    <span className="font-label text-label-sm text-on-surface-variant">
                      {catalogTotals.featureCount} features
                    </span>
                    {data.include_itemized_in_client_view && (
                      <span className="font-title text-title-sm text-primary">
                        {formatCurrency(catalogTotals.totalPrice, data.currency)} Full Catalog
                      </span>
                    )}
                  </div>
                </header>

                <div className="px-gutter-xl py-gutter-md border-b border-outline-variant bg-surface-container-low/40 flex flex-wrap items-center justify-between gap-gutter-sm">
                  <div className="relative flex-1 min-w-[200px] max-w-md">
                    <Search
                      className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Search default features..."
                      className="w-full pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm focus:border-secondary focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-gutter-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        for (const g of catalogGroups) next[g.slug] = true;
                        setExpandedGroups(next);
                      }}
                      className="px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
                    >
                      Expand All
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, boolean> = {};
                        for (const g of catalogGroups) next[g.slug] = false;
                        setExpandedGroups(next);
                      }}
                      className="px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
                    >
                      Collapse All
                    </button>
                  </div>
                </div>

                <div className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-sm">
                  {catalogGroups.map((group, idx) => {
                    const term = catalogSearch.trim().toLowerCase();
                    const visibleItems = term
                      ? group.items.filter(
                          (it) =>
                            it.title.toLowerCase().includes(term) ||
                            (it.description ?? '').toLowerCase().includes(term)
                        )
                      : group.items;
                    if (term && visibleItems.length === 0) return null;

                    const isExpanded = term
                      ? true
                      : expandedGroups[group.slug] !== undefined
                      ? expandedGroups[group.slug]
                      : group.is_core || idx === 0;
                    const groupTotal = group.items.reduce(
                      (acc, it) => acc + Number(it.default_price ?? 0),
                      0
                    );
                    const groupDays = group.items.reduce(
                      (acc, it) => acc + Number(it.estimated_days ?? 0),
                      0
                    );
                    const includedCount = group.items.filter((it) => it.already_added).length;

                    return (
                      <div
                        key={group.slug}
                        className="border border-outline-variant rounded-lg bg-surface-container-lowest overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [group.slug]: !isExpanded,
                            }))
                          }
                          className="w-full px-gutter-md py-gutter-sm bg-surface-container-low/60 flex items-center justify-between gap-gutter-sm text-left hover:bg-surface-container-low"
                        >
                          <div className="flex items-center gap-gutter-sm min-w-0">
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                            )}
                            <span className="font-title text-title-sm text-on-surface truncate">
                              {group.name}
                            </span>
                            {group.is_core && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-surface-container text-primary font-label text-label-sm shrink-0">
                                Core
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-gutter-md shrink-0 tabular-nums text-body-sm">
                            <span className="hidden sm:inline text-on-surface-variant">
                              {includedCount > 0 ? `${includedCount}/${group.items.length} included` : `${group.items.length} features`} · {groupDays}d
                            </span>
                            {data.include_itemized_in_client_view && (
                              <span className="font-title text-title-sm text-on-surface">
                                {formatCurrency(groupTotal, data.currency)}
                              </span>
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <ul className="divide-y divide-outline-variant">
                            {visibleItems.map((item) => (
                              <li
                                key={`${group.slug}-${item.title}`}
                                className="px-gutter-md py-gutter-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-gutter-xs flex-wrap">
                                    <span className="font-title text-title-sm text-on-surface">
                                      {item.title}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded-sm font-label text-label-sm ${
                                        item.is_required
                                          ? 'bg-surface-container text-primary'
                                          : 'bg-surface-variant/60 text-on-surface-variant'
                                      }`}
                                    >
                                      {item.is_required ? 'Required' : 'Optional'}
                                    </span>
                                    <StatusBadge value={item.priority} />
                                    <span className="text-body-sm text-on-surface-variant tabular-nums">
                                      {item.estimated_days}d
                                    </span>
                                  </div>
                                  {item.description && (
                                    <p className="text-body-sm text-on-surface-variant mt-0.5">
                                      {item.description}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-gutter-md shrink-0 tabular-nums">
                                  {data.include_itemized_in_client_view &&
                                    item.default_price !== null &&
                                    item.default_price !== undefined && (
                                      <span className="font-title text-title-sm text-on-surface">
                                        {formatCurrency(item.default_price, data.currency)}
                                      </span>
                                    )}
                                  {item.already_added ? (
                                    <span className="px-gutter-sm py-0.5 rounded bg-success-container text-on-success-container font-label text-label-sm">
                                      Included
                                    </span>
                                  ) : item.already_requested ? (
                                    <span className="px-gutter-sm py-0.5 rounded bg-warning-container text-on-warning-container font-label text-label-sm">
                                      Requested
                                    </span>
                                  ) : data.allow_client_requests ? (
                                    <button
                                      type="button"
                                      onClick={() => handleRequestCatalogItem(item)}
                                      className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-secondary hover:bg-surface-container-low"
                                    >
                                      <Plus className="w-3 h-3" aria-hidden="true" />
                                      Request
                                    </button>
                                  ) : null}
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Client-Visible Tasks */}
            {data.allow_client_task_visibility && data.visible_tasks.length > 0 && (
              <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
                <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant">
                  <h2 className="font-title text-title-lg text-on-surface">Current Sprint Tasks</h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Client-visible deliverables and scheduled target dates
                  </p>
                </header>
                <ul className="divide-y divide-outline-variant">
                  {data.visible_tasks.map((task) => (
                    <li
                      key={task.id}
                      className="px-gutter-xl py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
                    >
                      <div>
                        <p className="font-title text-title-sm text-on-surface">{task.title}</p>
                        <p className="text-body-sm text-on-surface-variant tabular-nums">
                          {task.feature_title ? `${task.feature_title} · ` : ''}
                          Due {formatShortDate(task.due_date)}
                        </p>
                      </div>
                      <StatusBadge value={task.status} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Payment Milestones & Invoices */}
            {data.enable_payment_tracking && (
              <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
                <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
                  <div>
                    <h2 className="font-title text-title-lg text-on-surface">Payment Overview</h2>
                    <p className="text-body-sm text-on-surface-variant">
                      Scheduled stages across your{' '}
                      {formatCurrency(data.total_budget ?? 0, data.currency)} project total
                    </p>
                  </div>
                  <div className="flex items-center gap-gutter-md tabular-nums">
                    <span className="font-label text-label-md text-success">
                      {formatCurrency(data.amount_received ?? 0, data.currency)} Paid
                    </span>
                    <span className="font-label text-label-md text-warning">
                      {formatCurrency(data.pending_amount ?? 0, data.currency)} Pending
                    </span>
                  </div>
                </header>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-outline-variant bg-surface">
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant">
                          Payment Stage
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Amount Due
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Paid
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant">
                          Status
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Reference
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {data.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-gutter-xl py-gutter-md font-title text-title-sm text-on-surface">
                            {p.title}
                          </td>
                          <td className="px-gutter-xl py-gutter-md text-right tabular-nums">
                            {formatCurrency(p.amount_due, data.currency)}
                          </td>
                          <td className="px-gutter-xl py-gutter-md text-right text-success tabular-nums">
                            {formatCurrency(p.amount_paid, data.currency)}
                          </td>
                          <td className="px-gutter-xl py-gutter-md">
                            <StatusBadge value={p.status} />
                          </td>
                          <td className="px-gutter-xl py-gutter-md text-right font-mono text-mono-sm text-on-surface-variant">
                            {p.transaction_ref || (p.due_date ? `Due ${formatShortDate(p.due_date)}` : 'Awaiting settlement')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data.invoices.length > 0 && (
                  <div className="border-t border-outline-variant px-gutter-xl py-gutter-lg bg-surface-container-low/40">
                    <h3 className="font-title text-title-sm text-on-surface mb-gutter-sm">
                      Invoices
                    </h3>
                    <div className="flex flex-wrap gap-gutter-sm">
                      {data.invoices.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => setViewingInvoice(inv)}
                          className="inline-flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-mono text-mono-sm text-secondary hover:bg-surface-container-low"
                        >
                          <span>{inv.invoice_number}</span>
                          <span className="tabular-nums">
                            ({formatCurrency(inv.amount, inv.currency)})
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Additional Feature Requests */}
            {data.allow_client_requests && (
              <section
                ref={requestSectionRef}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
                  <div>
                    <h2 className="font-title text-title-md text-on-surface">
                      Need an additional feature?
                    </h2>
                    <p className="text-body-sm text-on-surface-variant">
                      Submit a change request for developer cost and timeline approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRequestForm((prev) => !prev)}
                    className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container shrink-0"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Request New Feature
                  </button>
                </div>

                {showRequestForm && (
                  <form
                    onSubmit={handleRequestSubmit}
                    className="pt-gutter-lg border-t border-outline-variant grid grid-cols-1 sm:grid-cols-12 gap-gutter-md"
                  >
                    <label className="sm:col-span-8 flex flex-col gap-1">
                      <span className="font-label text-label-sm text-on-surface-variant">
                        Feature Title *
                      </span>
                      <input
                        type="text"
                        required
                        value={reqTitle}
                        onChange={(e) => setReqTitle(e.target.value)}
                        placeholder="e.g., Gift Wrapping & Personalized Message"
                        className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                      />
                    </label>
                    <label className="sm:col-span-4 flex flex-col gap-1">
                      <span className="font-label text-label-sm text-on-surface-variant">
                        Priority
                      </span>
                      <select
                        value={reqPriority}
                        onChange={(e) => setReqPriority(e.target.value as PriorityLevel)}
                        className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </label>
                    <label className="sm:col-span-12 flex flex-col gap-1">
                      <span className="font-label text-label-sm text-on-surface-variant">
                        Short Description
                      </span>
                      <textarea
                        rows={2}
                        value={reqDesc}
                        onChange={(e) => setReqDesc(e.target.value)}
                        placeholder="Briefly describe what you need..."
                        className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                      />
                    </label>
                    <div className="sm:col-span-12 flex items-center justify-end gap-gutter-md">
                      <button
                        type="button"
                        onClick={() => setShowRequestForm(false)}
                        className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={reqSubmitting}
                        className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md"
                      >
                        {reqSubmitting ? 'Sending...' : 'Submit Request'}
                      </button>
                    </div>
                  </form>
                )}

                {data.client_requests.length > 0 && (
                  <div className="border-t border-outline-variant pt-gutter-md flex flex-col gap-gutter-sm">
                    <h3 className="font-title text-title-sm text-on-surface">
                      Submitted Requests
                    </h3>
                    {data.client_requests.map((r) => (
                      <div
                        key={r.id}
                        className="p-gutter-md rounded border border-outline-variant bg-surface-container-low/40 flex flex-wrap items-center justify-between gap-gutter-sm"
                      >
                        <div>
                          <p className="font-title text-title-sm text-on-surface">{r.title}</p>
                          {r.description && (
                            <p className="text-body-sm text-on-surface-variant">{r.description}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-gutter-sm">
                          {r.estimated_cost !== null && r.estimated_cost !== undefined && (
                            <span className="font-label text-label-sm tabular-nums">
                              {formatCurrency(r.estimated_cost, data.currency)}
                            </span>
                          )}
                          <StatusBadge value={r.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Client Feedback */}
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <div className="flex items-center gap-gutter-sm">
                <MessageSquare className="w-4 h-4 text-secondary" aria-hidden="true" />
                <h2 className="font-title text-title-md text-on-surface">Feedback &amp; Notes</h2>
              </div>

              <form onSubmit={handleFeedbackSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-gutter-md">
                <label className="sm:col-span-5 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Your Name</span>
                  <input
                    type="text"
                    value={fbAuthor}
                    onChange={(e) => setFbAuthor(e.target.value)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  />
                </label>
                <label className="sm:col-span-4 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Category</span>
                  <select
                    value={fbCategory}
                    onChange={(e) =>
                      setFbCategory(e.target.value as 'general' | 'design' | 'feature' | 'delivery')
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  >
                    <option value="general">General</option>
                    <option value="design">Design &amp; UI</option>
                    <option value="feature">Features</option>
                    <option value="delivery">Delivery &amp; Timeline</option>
                  </select>
                </label>
                <label className="sm:col-span-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Rating</span>
                  <select
                    value={fbRating}
                    onChange={(e) => setFbRating(e.target.value)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  >
                    <option value="5">5 / 5</option>
                    <option value="4">4 / 5</option>
                    <option value="3">3 / 5</option>
                    <option value="2">2 / 5</option>
                    <option value="1">1 / 5</option>
                  </select>
                </label>
                <label className="sm:col-span-12 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Feedback Message *
                  </span>
                  <textarea
                    rows={2}
                    required
                    value={fbMessage}
                    onChange={(e) => setFbMessage(e.target.value)}
                    placeholder="Share design feedback, QA notes, or approval confirmation..."
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  />
                </label>
                <div className="sm:col-span-12 flex justify-end">
                  <button
                    type="submit"
                    disabled={fbSubmitting}
                    className="px-gutter-lg py-gutter-sm rounded bg-secondary text-on-secondary font-label text-label-md hover:bg-secondary-container"
                  >
                    {fbSubmitting ? 'Submitting...' : 'Submit Feedback'}
                  </button>
                </div>
              </form>

              {data.feedback_items.length > 0 && (
                <div className="border-t border-outline-variant pt-gutter-md divide-y divide-outline-variant">
                  {data.feedback_items.map((fb) => (
                    <div key={fb.id} className="py-gutter-sm">
                      <div className="flex items-center justify-between text-body-sm">
                        <strong className="text-on-surface">
                          {fb.author_name || data.client_name} · {fb.category}
                        </strong>
                        <span className="text-on-surface-variant tabular-nums">
                          {fb.rating ? `${fb.rating}/5 · ` : ''}
                          {formatShortDate(fb.created_at)}
                        </span>
                      </div>
                      <p className="text-body-sm text-on-surface-variant mt-0.5">{fb.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <InvoiceModal invoice={viewingInvoice} onClose={() => setViewingInvoice(null)} />
    </div>
  );
};

