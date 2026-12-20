import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Inbox, LayoutGrid, Pencil, Table2, Trash2 } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { FeatureListPagination } from '../components/common/FeatureListPagination';
import { Modal } from '../components/common/Modal';
import { StatusBadge } from '../components/common/StatusBadge';
import { FeatureFormModal } from '../components/features/FeatureFormModal';
import { useIsMobile } from '../hooks/useIsMobile';
import { sliceVisibleItems } from '../utils/pagination';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { apiClient } from '../services/apiClient';
import type {
  ClientRequestItem,
  ProjectDetail,
  ProjectFeature,
  ProjectSummary,
} from '../types/buildflow';
import {
  extractErrorMessage,
  formatCurrency,
  formatPercent,
  formatShortDate,
} from '../utils/format';

export const FeaturesPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const scopedProjectId = projectId ? Number(projectId) : null;

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [features, setFeatures] = useState<ProjectFeature[]>([]);
  const [requests, setRequests] = useState<ClientRequestItem[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(
    scopedProjectId ? String(scopedProjectId) : 'all'
  );
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [featureModalOpen, setFeatureModalOpen] = useState(false);
  const [editingFeature, setEditingFeature] = useState<ProjectFeature | null>(null);
  const [approvingReq, setApprovingReq] = useState<ClientRequestItem | null>(null);
  const [approvePrice, setApprovePrice] = useState('0');
  const [approveNotes, setApproveNotes] = useState('');
  const [selectedRequestIds, setSelectedRequestIds] = useState<Set<number>>(() => new Set());
  const [bulkDiscountInput, setBulkDiscountInput] = useState('0');
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [bulkNotes, setBulkNotes] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const [selectedFeatureIds, setSelectedFeatureIds] = useState<Set<number>>(() => new Set());
  const [featureDiscountInput, setFeatureDiscountInput] = useState('');
  const [bulkFeatureSubmitting, setBulkFeatureSubmitting] = useState(false);
  const selectAllFeaturesRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();
  const [featurePage, setFeaturePage] = useState(1);
  const [featurePageSize, setFeaturePageSize] = useState<number | 'all'>(10);
  const [mobileShowAllFeatures, setMobileShowAllFeatures] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const activePid = scopedProjectId ?? (selectedProjectFilter !== 'all' ? Number(selectedProjectFilter) : null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projList, featList] = await Promise.all([
        apiClient.getProjects(),
        apiClient.getFeatures({
          project_id: activePid ?? undefined,
          category: categoryFilter !== 'all' && categoryFilter !== 'client_requested' ? categoryFilter : undefined,
          search,
        }),
      ]);
      setProjects(projList.items);

      let visibleFeatures = featList;
      if (categoryFilter === 'client_requested') {
        visibleFeatures = featList.filter(
          (f) => f.is_client_requested || f.category_slug === 'client_requested'
        );
      }
      setFeatures(visibleFeatures);

      if (scopedProjectId) {
        const detail = await apiClient.getProjectDetail(scopedProjectId);
        setProjectDetail(detail);
        setRequests(detail.client_requests.filter((r) => r.status === 'requested'));
      } else {
        setProjectDetail(null);
        const targetProjects = activePid
          ? projList.items.filter((p) => p.id === activePid)
          : projList.items.filter((p) => p.pending_requests_count > 0);
        const reqLists = await Promise.all(
          targetProjects.map((p) => apiClient.getClientRequests(p.id))
        );
        setRequests(reqLists.flat().filter((r) => r.status === 'requested'));
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load features.'));
    } finally {
      setLoading(false);
    }
  }, [activePid, categoryFilter, scopedProjectId, search]);

  useEffect(() => {
    const t = setTimeout(() => loadData(), 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const selectedFeatures = useMemo(
    () => features.filter((f) => selectedFeatureIds.has(f.id)),
    [features, selectedFeatureIds]
  );
  const allFeaturesSelected =
    features.length > 0 && selectedFeatures.length === features.length;
  const someFeaturesSelected = selectedFeatures.length > 0 && !allFeaturesSelected;

  useEffect(() => {
    if (selectAllFeaturesRef.current) {
      selectAllFeaturesRef.current.indeterminate = someFeaturesSelected;
    }
  }, [someFeaturesSelected]);

  const selectedFeaturesCurrentTotal = useMemo(
    () => selectedFeatures.reduce((acc, f) => acc + Number(f.price ?? 0), 0),
    [selectedFeatures]
  );
  const selectedFeaturesDefaultTotal = useMemo(
    () =>
      selectedFeatures.reduce((acc, f) => {
        const qty = f.quantity || 1;
        const unit =
          f.default_price != null && Number(f.default_price) > 0
            ? Number(f.default_price)
            : Number(f.price ?? 0) / qty;
        return acc + unit * qty;
      }, 0),
    [selectedFeatures]
  );
  const hasFeatureDiscountInput = featureDiscountInput.trim() !== '';
  const parsedFeatureDiscount = Number(featureDiscountInput);
  const featureDiscountPct =
    hasFeatureDiscountInput && Number.isFinite(parsedFeatureDiscount)
      ? Math.min(100, Math.max(0, parsedFeatureDiscount))
      : 0;
  const previewFeatureDiscountTotal = useMemo(
    () =>
      selectedFeatures.reduce((acc, f) => {
        const qty = f.quantity || 1;
        const unit =
          f.default_price != null && Number(f.default_price) > 0
            ? Number(f.default_price)
            : Number(f.price ?? 0) / qty;
        const nextUnit = Number(((unit * (100 - featureDiscountPct)) / 100).toFixed(2));
        return acc + Number((nextUnit * qty).toFixed(2));
      }, 0),
    [selectedFeatures, featureDiscountPct]
  );
  const previewFeatureSavings = Math.max(
    0,
    selectedFeaturesDefaultTotal - previewFeatureDiscountTotal
  );

  const toggleFeatureSelection = (id: number) => {
    setSelectedFeatureIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFeatures = () => {
    if (allFeaturesSelected) {
      setSelectedFeatureIds(new Set());
    } else {
      setSelectedFeatureIds(new Set(features.map((f) => f.id)));
    }
  };

  const handleBulkFeatureStatus = async (
    nextStatus: 'not_started' | 'in_progress' | 'under_review' | 'completed'
  ) => {
    if (selectedFeatures.length === 0) return;
    setBulkFeatureSubmitting(true);
    try {
      await apiClient.bulkUpdateFeatures({
        feature_ids: selectedFeatures.map((f) => f.id),
        status: nextStatus,
      });
      const label = nextStatus.replace('_', ' ');
      setToast(
        `Updated ${selectedFeatures.length} ${selectedFeatures.length === 1 ? 'feature' : 'features'} to ${label}.`
      );
      setSelectedFeatureIds(new Set());
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to update selected features.'));
    } finally {
      setBulkFeatureSubmitting(false);
    }
  };

  const handleBulkFeatureDiscount = async () => {
    if (selectedFeatures.length === 0 || !hasFeatureDiscountInput) return;
    setBulkFeatureSubmitting(true);
    try {
      await apiClient.bulkUpdateFeatures({
        feature_ids: selectedFeatures.map((f) => f.id),
        discount_percent: featureDiscountPct,
      });
      setToast(
        featureDiscountPct > 0
          ? `Applied ${featureDiscountPct}% discount to ${selectedFeatures.length} ${selectedFeatures.length === 1 ? 'feature' : 'features'}.`
          : `Restored default pricing on ${selectedFeatures.length} ${selectedFeatures.length === 1 ? 'feature' : 'features'}.`
      );
      setFeatureDiscountInput('');
      setSelectedFeatureIds(new Set());
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to apply discount to selected features.'));
    } finally {
      setBulkFeatureSubmitting(false);
    }
  };

  const handleDeleteFeature = async (feat: ProjectFeature) => {
    if (!window.confirm(`Delete feature "${feat.title}"?`)) return;
    try {
      await apiClient.deleteFeature(feat.id);
      setToast(`Deleted "${feat.title}".`);
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to delete feature.'));
    }
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingReq) return;
    try {
      await apiClient.approveClientRequest(approvingReq.project_id, approvingReq.id, {
        price: Number(approvePrice || 0),
        default_price:
          approvingReq.estimated_cost != null ? Number(approvingReq.estimated_cost) : undefined,
        category_slug: 'client_requested',
        developer_notes: approveNotes.trim() || undefined,
      });
      setToast(`Approved "${approvingReq.title}" and added to project scope.`);
      setApprovingReq(null);
      setApprovePrice('0');
      setApproveNotes('');
      setSelectedRequestIds((prev) => {
        const next = new Set(prev);
        next.delete(approvingReq.id);
        return next;
      });
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to approve request.'));
    }
  };

  const selectedRequests = useMemo(
    () => requests.filter((r) => selectedRequestIds.has(r.id)),
    [requests, selectedRequestIds]
  );
  const allRequestsSelected =
    requests.length > 0 && selectedRequests.length === requests.length;
  const someRequestsSelected = selectedRequests.length > 0 && !allRequestsSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someRequestsSelected;
    }
  }, [someRequestsSelected]);

  const rawDiscount = Number(bulkDiscountInput === '' ? 0 : bulkDiscountInput);
  const bulkDiscountPct = Number.isFinite(rawDiscount)
    ? Math.min(100, Math.max(0, rawDiscount))
    : 0;
  const getDiscountedPrice = (orig: number, pct: number) =>
    Number(((orig * (100 - pct)) / 100).toFixed(2));
  const selectedOriginalTotal = useMemo(
    () => selectedRequests.reduce((acc, r) => acc + Number(r.estimated_cost ?? 0), 0),
    [selectedRequests]
  );
  const selectedFinalTotal = useMemo(
    () =>
      selectedRequests.reduce(
        (acc, r) => acc + getDiscountedPrice(Number(r.estimated_cost ?? 0), bulkDiscountPct),
        0
      ),
    [selectedRequests, bulkDiscountPct]
  );
  const selectedSavings = Math.max(0, selectedOriginalTotal - selectedFinalTotal);

  const toggleRequestSelection = (id: number) => {
    setSelectedRequestIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllRequests = () => {
    if (allRequestsSelected) {
      setSelectedRequestIds(new Set());
    } else {
      setSelectedRequestIds(new Set(requests.map((r) => r.id)));
    }
  };

  const handleBulkApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedRequests.length === 0) return;
    setBulkSubmitting(true);
    try {
      const byProject = new Map<number, ClientRequestItem[]>();
      selectedRequests.forEach((req) => {
        const list = byProject.get(req.project_id) ?? [];
        list.push(req);
        byProject.set(req.project_id, list);
      });
      await Promise.all(
        Array.from(byProject.entries()).map(([pid, list]) =>
          apiClient.approveClientRequestsBatch(pid, {
            request_ids: list.map((r) => r.id),
            discount_percent: bulkDiscountPct,
            category_slug: 'client_requested',
            developer_notes: bulkNotes.trim() || undefined,
          })
        )
      );
      const count = selectedRequests.length;
      setToast(
        bulkDiscountPct > 0
          ? `Approved ${count} client ${count === 1 ? 'request' : 'requests'} with ${bulkDiscountPct}% discount.`
          : `Approved ${count} client ${count === 1 ? 'request' : 'requests'} and added to project scope.`
      );
      setBulkApproveOpen(false);
      setBulkNotes('');
      setBulkDiscountInput('0');
      setSelectedRequestIds(new Set());
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to approve selected requests.'));
    } finally {
      setBulkSubmitting(false);
    }
  };

  const handleRejectRequest = async (req: ClientRequestItem) => {
    try {
      await apiClient.rejectClientRequest(req.project_id, req.id, 'Out of current sprint scope');
      setToast(`Rejected "${req.title}".`);
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to reject request.'));
    }
  };

  const completedCount = features.filter((f) => f.status === 'completed').length;
  const pct = features.length > 0 ? Math.round((completedCount / features.length) * 100) : 0;
  const visibleFeatures = useMemo(
    () =>
      sliceVisibleItems(features, {
        isMobile,
        page: featurePage,
        pageSize: featurePageSize,
        mobileExpanded: mobileShowAllFeatures,
        mobileLimit: 5,
      }),
    [features, isMobile, featurePage, featurePageSize, mobileShowAllFeatures]
  );

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={(next) => {
        setSearch(next);
        setFeaturePage(1);
        setMobileShowAllFeatures(false);
      }}
      searchPlaceholder="Search features..."
      primaryActionLabel="Add Feature"
      onPrimaryAction={() => {
        setEditingFeature(null);
        setFeatureModalOpen(true);
      }}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
          onAddFeatureClick={() => {
            setEditingFeature(null);
            setFeatureModalOpen(true);
          }}
          onBudgetSynced={() => {
            setToast('Project budget synced with active features.');
            loadData();
          }}
        />
      )}

      <section className="flex flex-col gap-gutter-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            {!projectDetail && (
              <p className="font-label text-label-md text-on-surface-variant">
                BuildFlow Feature Scope
              </p>
            )}
            <h1 className="font-headline text-headline-lg text-on-surface">Features Management</h1>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            {!scopedProjectId && projects.length > 0 && (
              <select
                aria-label="Filter by project"
                value={selectedProjectFilter}
                onChange={(e) => {
                  setSelectedProjectFilter(e.target.value);
                  setFeaturePage(1);
                  setMobileShowAllFeatures(false);
                }}
                className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md text-on-surface"
              >
                <option value="all">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <div
              role="tablist"
              aria-label="Feature view mode"
              className="inline-flex items-center p-1 rounded bg-surface-container-low border border-outline-variant gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-sm font-label text-label-md ${
                  viewMode === 'cards'
                    ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                Cards
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-sm font-label text-label-md ${
                  viewMode === 'table'
                    ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                Compact Table
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-outline-variant pb-gutter-md">
          <div className="flex flex-wrap items-center gap-gutter-sm">
            {[
              { slug: 'all', label: 'All Features' },
              { slug: 'basic', label: 'Basic Features' },
              { slug: 'additional', label: 'Additional Features' },
              { slug: 'client_requested', label: `Client Requested (${requests.length})` },
              { slug: 'custom', label: 'Custom Features' },
            ].map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat.slug);
                  setFeaturePage(1);
                  setMobileShowAllFeatures(false);
                }}
                className={`px-gutter-md py-1.5 rounded font-label text-label-md transition-colors duration-state-change ${
                  categoryFilter === cat.slug
                    ? 'bg-primary text-on-primary'
                    : cat.slug === 'client_requested' && requests.length > 0
                    ? 'bg-warning-container/60 border border-warning/30 text-on-warning-container'
                    : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <span className="text-body-sm text-on-surface-variant tabular-nums">
            {completedCount} of {features.length} completed ({pct}%)
          </span>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadData} />
      ) : (
        <>
          {/* Client Requested Features Approval Banner */}
          {requests.length > 0 && (
            <section aria-label="Pending client requests" className="flex flex-col gap-gutter-md">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
                  <Inbox className="w-4 h-4 text-warning" aria-hidden="true" />
                  Client Requested Features — Awaiting Approval
                </h2>
                <label className="inline-flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest cursor-pointer hover:bg-surface-container-low text-label-md font-label text-on-surface select-none">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="Select all client requests"
                    checked={allRequestsSelected}
                    onChange={toggleSelectAllRequests}
                    className="rounded border-outline-variant text-secondary"
                  />
                  <span>
                    Select All ({selectedRequests.length}/{requests.length})
                  </span>
                </label>
              </div>

              {selectedRequests.length > 0 && (
                <div className="bg-surface-container-low border border-secondary/40 rounded-lg p-gutter-md shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
                  <div className="flex flex-wrap items-center gap-gutter-sm sm:gap-gutter-md tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-secondary text-on-secondary font-label text-label-sm">
                      {selectedRequests.length} selected
                    </span>
                    <div className="flex flex-wrap items-center gap-gutter-xs text-body-sm">
                      <span className="text-on-surface-variant">Total:</span>
                      {selectedSavings >= 0.5 && (
                        <span className="line-through text-on-surface-variant">
                          {formatCurrency(selectedOriginalTotal)}
                        </span>
                      )}
                      <span className="font-headline text-title-md text-primary">
                        {formatCurrency(selectedFinalTotal)}
                      </span>
                      {selectedSavings >= 0.5 && (
                        <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                          Save {formatCurrency(selectedSavings)} ({bulkDiscountPct}% off)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <label className="inline-flex items-center gap-1.5 text-label-sm font-label text-on-surface-variant">
                      <span>Discount</span>
                      <span className="relative inline-flex items-center">
                        <input
                          type="number"
                          aria-label="Discount percentage"
                          min="0"
                          max="100"
                          step="0.5"
                          value={bulkDiscountInput}
                          onChange={(e) => setBulkDiscountInput(e.target.value)}
                          className="w-20 pl-2.5 pr-6 py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm text-on-surface tabular-nums text-right"
                        />
                        <span className="absolute right-2 text-on-surface-variant pointer-events-none">
                          %
                        </span>
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRequestIds(new Set());
                        setBulkDiscountInput('0');
                      }}
                      className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-label-md font-label text-on-surface-variant hover:bg-surface-container-low"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkApproveOpen(true)}
                      className="px-gutter-md py-1.5 rounded bg-primary text-on-primary text-label-md font-label hover:bg-primary-container"
                    >
                      Approve Selected ({selectedRequests.length})
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
                {requests.map((req) => {
                  const isSelected = selectedRequestIds.has(req.id);
                  return (
                  <article
                    key={req.id}
                    className={`bg-surface-container-lowest border rounded-lg p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md transition-colors ${
                      isSelected ? 'border-secondary ring-1 ring-secondary/30' : 'border-warning/40'
                    }`}
                  >
                    <header className="flex items-start justify-between gap-gutter-sm">
                      <label className="flex items-start gap-gutter-sm cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          aria-label={`Select request ${req.title}`}
                          checked={isSelected}
                          onChange={() => toggleRequestSelection(req.id)}
                          className="mt-1 rounded border-outline-variant text-secondary shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-gutter-sm flex-wrap">
                            <h3 className="font-title text-title-md text-on-surface">{req.title}</h3>
                            <StatusBadge value="requested" />
                          </div>
                          <p className="text-body-sm text-on-surface-variant mt-0.5">
                            Priority: {req.priority}
                          </p>
                        </div>
                      </label>
                      <span className="font-label text-label-md text-on-surface-variant tabular-nums shrink-0">
                        {req.estimated_cost ? formatCurrency(req.estimated_cost) : 'Needs pricing'}
                      </span>
                    </header>
                    <p className="text-body-md text-on-surface-variant">
                      {req.description || 'Submitted via private client link.'}
                    </p>
                    <footer className="flex items-center justify-between gap-gutter-sm pt-gutter-md border-t border-outline-variant">
                      <span className="text-body-sm text-on-surface-variant tabular-nums">
                        Target: {formatShortDate(req.suggested_deadline)}
                      </span>
                      <div className="flex items-center gap-gutter-sm">
                        <button
                          type="button"
                          onClick={() => handleRejectRequest(req)}
                          className="px-gutter-md py-1.5 rounded text-label-md font-label text-error hover:bg-error-container/40"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setApprovingReq(req);
                            setApprovePrice(String(req.estimated_cost ?? 0));
                          }}
                          className="px-gutter-md py-1.5 rounded bg-primary text-on-primary text-label-md font-label hover:bg-primary-container"
                        >
                          Approve &amp; Price
                        </button>
                      </div>
                    </footer>
                  </article>
                  );
                })}
              </div>
            </section>
          )}

          {features.length === 0 ? (
            <EmptyState
              title="No features found"
              description="Add project features to track itemized scope, pricing, and live project completion."
              actionLabel="+ Add Feature"
              onAction={() => {
                setEditingFeature(null);
                setFeatureModalOpen(true);
              }}
            />
          ) : (
            <section className="flex flex-col gap-gutter-md" aria-label="Project features list">
              {viewMode === 'cards' && (
                <div className="flex justify-end">
                  <label className="inline-flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest cursor-pointer hover:bg-surface-container-low text-label-md font-label text-on-surface select-none">
                    <input
                      ref={selectAllFeaturesRef}
                      type="checkbox"
                      aria-label="Select all features"
                      checked={allFeaturesSelected}
                      onChange={toggleSelectAllFeatures}
                      className="rounded border-outline-variant text-secondary"
                    />
                    <span>
                      Select All ({selectedFeatures.length}/{features.length})
                    </span>
                  </label>
                </div>
              )}

              {selectedFeatures.length > 0 && (
                <div className="bg-surface-container-low border border-secondary/40 rounded-lg p-gutter-md shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-gutter-md">
                  <div className="flex flex-wrap items-center gap-gutter-sm tabular-nums">
                    <span className="px-2 py-0.5 rounded bg-secondary text-on-secondary font-label text-label-sm">
                      {selectedFeatures.length} selected
                    </span>
                    <span className="text-body-sm text-on-surface-variant">
                      Total:{' '}
                      <strong className="text-on-surface">
                        {formatCurrency(selectedFeaturesCurrentTotal)}
                      </strong>
                    </span>
                    {hasFeatureDiscountInput && (
                      <div className="flex flex-wrap items-center gap-gutter-xs text-body-sm">
                        <span className="text-on-surface-variant">→</span>
                        {previewFeatureSavings >= 0.5 && selectedFeaturesDefaultTotal > 0 && (
                          <span className="line-through text-on-surface-variant">
                            {formatCurrency(selectedFeaturesDefaultTotal)}
                          </span>
                        )}
                        <span className="font-headline text-title-sm text-primary">
                          {formatCurrency(previewFeatureDiscountTotal)}
                        </span>
                        {previewFeatureSavings >= 0.5 && selectedFeaturesDefaultTotal > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                            Save {formatCurrency(previewFeatureSavings)} (
                            {formatPercent(
                              (previewFeatureSavings / selectedFeaturesDefaultTotal) * 100
                            )}{' '}
                            off)
                          </span>
                        ) : featureDiscountPct === 0 ? (
                          <span className="text-label-sm text-on-surface-variant">
                            (Default)
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="Bulk feature status">
                      <button
                        type="button"
                        disabled={bulkFeatureSubmitting}
                        onClick={() => handleBulkFeatureStatus('in_progress')}
                        className="px-gutter-md py-1.5 rounded border border-secondary/40 bg-surface-container-lowest text-secondary font-label text-label-sm hover:bg-surface-container disabled:opacity-50"
                      >
                        Mark In Progress
                      </button>
                      <button
                        type="button"
                        disabled={bulkFeatureSubmitting}
                        onClick={() => handleBulkFeatureStatus('completed')}
                        className="px-gutter-md py-1.5 rounded bg-success-container text-on-success-container font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                      >
                        Mark Completed
                      </button>
                      <select
                        aria-label="More status actions"
                        disabled={bulkFeatureSubmitting}
                        defaultValue=""
                        onChange={(e) => {
                          const val = e.target.value as
                            | ''
                            | 'not_started'
                            | 'under_review';
                          if (val) {
                            handleBulkFeatureStatus(val);
                            e.target.value = '';
                          }
                        }}
                        className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface"
                      >
                        <option value="">More status...</option>
                        <option value="not_started">Not Started</option>
                        <option value="under_review">Under Review</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-gutter-xs">
                      <span className="relative inline-flex items-center">
                        <input
                          type="number"
                          aria-label="Feature discount percentage"
                          placeholder="0"
                          min="0"
                          max="100"
                          step="0.5"
                          value={featureDiscountInput}
                          onChange={(e) => setFeatureDiscountInput(e.target.value)}
                          className="w-20 pl-2.5 pr-6 py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm text-on-surface tabular-nums text-right"
                        />
                        <span className="absolute right-2 text-on-surface-variant pointer-events-none">
                          %
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={bulkFeatureSubmitting || !hasFeatureDiscountInput}
                        onClick={handleBulkFeatureDiscount}
                        className="px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
                      >
                        Apply %
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFeatureIds(new Set());
                        setFeatureDiscountInput('');
                      }}
                      className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label text-on-surface-variant hover:bg-surface-container-low"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {viewMode === 'cards' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-lg items-stretch">
                  {visibleFeatures.map((feat) => {
                    const isSelected = selectedFeatureIds.has(feat.id);
                    return (
                    <article
                      key={feat.id}
                      className={`bg-surface-container-lowest border rounded-lg p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md transition-colors ${
                        isSelected
                          ? 'border-secondary ring-1 ring-secondary/30'
                          : feat.status === 'in_progress'
                            ? 'border-secondary'
                            : 'border-outline-variant'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <label className="flex items-start gap-gutter-sm cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`Select feature ${feat.title}`}
                            checked={isSelected}
                            onChange={() => toggleFeatureSelection(feat.id)}
                            className="mt-1 rounded border-outline-variant text-secondary"
                          />
                          <div>
                            <div className="flex items-center gap-gutter-xs flex-wrap">
                              <h3 className="font-title text-title-md text-on-surface">{feat.title}</h3>
                              {feat.is_custom && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                                  Custom
                                </span>
                              )}
                            </div>
                            <span className="font-label text-label-sm text-on-surface-variant">
                              {(() => {
                                const group = (feat.group_name || '').trim();
                                const cat = (feat.category_name || 'Feature').trim();
                                const label =
                                  group && group.toLowerCase() !== cat.toLowerCase()
                                    ? `${group} · ${cat}`
                                    : group || cat;
                                return `${label} · ${feat.priority}`;
                              })()}
                              {feat.estimated_days != null ? ` · ${feat.estimated_days}d` : ''}
                              {feat.project_name && !scopedProjectId ? ` · ${feat.project_name}` : ''}
                            </span>
                          </div>
                        </label>
                        <StatusBadge value={feat.status} />
                      </div>

                      <p className="text-body-sm text-on-surface-variant">
                        {feat.description || 'No description provided.'}
                      </p>

                      <footer className="pt-gutter-sm border-t border-outline-variant flex items-center justify-between gap-gutter-sm text-body-sm text-on-surface-variant tabular-nums">
                        <div className="flex items-center gap-gutter-xs flex-wrap min-w-0">
                          <span className="font-medium text-on-surface">
                            {formatCurrency(feat.price)}
                          </span>
                          {feat.quantity > 1 && (
                            <span className="text-label-sm font-label bg-surface-container-low px-1.5 py-0.5 rounded-sm">
                              ×{feat.quantity}
                            </span>
                          )}
                          {(() => {
                            const defaultTotal = Number(feat.default_price ?? feat.price) * (feat.quantity || 1);
                            const diff = defaultTotal - Number(feat.price);
                            if (feat.custom_price == null || Math.abs(diff) < 0.5) return null;
                            return (
                              <>
                                <span className="line-through text-label-sm">
                                  {formatCurrency(defaultTotal)}
                                </span>
                                {diff > 0 && defaultTotal > 0 ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                                    Save {formatCurrency(diff)} (
                                    {formatPercent((diff / defaultTotal) * 100)} off)
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                                    +{formatCurrency(Math.abs(diff))}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          <span className="truncate">· {feat.assignee_name || 'Developer'}</span>
                        </div>
                        <div className="flex items-center gap-gutter-sm shrink-0">
                          <button
                            type="button"
                            aria-label={`Edit ${feat.title}`}
                            onClick={() => {
                              setEditingFeature(feat);
                              setFeatureModalOpen(true);
                            }}
                            className="text-on-surface-variant hover:text-on-surface"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${feat.title}`}
                            onClick={() => handleDeleteFeature(feat)}
                            className="text-error hover:opacity-80"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </footer>
                    </article>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low border-b border-outline-variant">
                      <tr>
                        <th className="w-10 px-gutter-lg py-gutter-md">
                          <input
                            ref={selectAllFeaturesRef}
                            type="checkbox"
                            aria-label="Select all features"
                            checked={allFeaturesSelected}
                            onChange={toggleSelectAllFeatures}
                            className="rounded border-outline-variant text-secondary"
                          />
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Feature
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Category
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Priority
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Cost
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Target Date
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                          Status
                        </th>
                        <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {visibleFeatures.map((feat) => {
                        const isSelected = selectedFeatureIds.has(feat.id);
                        return (
                        <tr
                          key={feat.id}
                          className={
                            isSelected
                              ? 'bg-surface-container-low/60'
                              : 'hover:bg-surface-container-low/40'
                          }
                        >
                          <td className="px-gutter-lg py-gutter-md">
                            <input
                              type="checkbox"
                              aria-label={`Select feature ${feat.title}`}
                              checked={isSelected}
                              onChange={() => toggleFeatureSelection(feat.id)}
                              className="rounded border-outline-variant text-secondary"
                            />
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-body-md text-on-surface font-medium">
                            <div className="flex items-center gap-gutter-xs flex-wrap">
                              <span>{feat.title}</span>
                              {feat.is_custom && (
                                <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                                  Custom
                                </span>
                              )}
                            </div>
                            {(feat.group_name || feat.estimated_days != null) && (
                              <span className="text-body-sm text-on-surface-variant font-normal tabular-nums">
                                {feat.group_name || ''}
                                {feat.group_name && feat.estimated_days != null ? ' · ' : ''}
                                {feat.estimated_days != null ? `${feat.estimated_days}d` : ''}
                              </span>
                            )}
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant">
                            {feat.category_name || 'Custom'}
                          </td>
                          <td className="px-gutter-lg py-gutter-md">
                            <StatusBadge value={feat.priority} />
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-body-md text-on-surface tabular-nums">
                            <div className="flex items-center gap-gutter-xs flex-wrap">
                              <span>{formatCurrency(feat.price)}</span>
                              {feat.quantity > 1 && (
                                <span className="text-label-sm font-label text-on-surface-variant">
                                  ×{feat.quantity}
                                </span>
                              )}
                            </div>
                            {(() => {
                              const defaultTotal = Number(feat.default_price ?? feat.price) * (feat.quantity || 1);
                              const diff = defaultTotal - Number(feat.price);
                              if (feat.custom_price == null || Math.abs(diff) < 0.5) return null;
                              return (
                                <div className="flex flex-wrap items-center gap-1 text-label-sm font-label mt-0.5">
                                  <span className="line-through text-on-surface-variant">
                                    {formatCurrency(defaultTotal)}
                                  </span>
                                  {diff > 0 && defaultTotal > 0 ? (
                                    <span className="px-1 py-0.5 rounded-sm bg-success-container text-on-success-container">
                                      Save {formatCurrency(diff)} (
                                      {formatPercent((diff / defaultTotal) * 100)} off)
                                    </span>
                                  ) : (
                                    <span className="px-1 py-0.5 rounded-sm bg-warning-container text-on-warning-container">
                                      +{formatCurrency(Math.abs(diff))}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant tabular-nums">
                            {formatShortDate(feat.target_date)}
                          </td>
                          <td className="px-gutter-lg py-gutter-md">
                            <StatusBadge value={feat.status} />
                          </td>
                          <td className="px-gutter-lg py-gutter-md text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFeature(feat);
                                setFeatureModalOpen(true);
                              }}
                              className="font-label text-label-sm text-secondary hover:underline mr-3"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFeature(feat)}
                              className="font-label text-label-sm text-error hover:underline"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <FeatureListPagination
                totalItems={features.length}
                isMobile={isMobile}
                page={featurePage}
                pageSize={featurePageSize}
                mobileExpanded={mobileShowAllFeatures}
                mobileLimit={5}
                onPageChange={(nextPage) => setFeaturePage(nextPage)}
                onPageSizeChange={(nextSize) => {
                  setFeaturePageSize(nextSize);
                  setFeaturePage(1);
                }}
                onToggleMobileExpanded={() => setMobileShowAllFeatures((prev) => !prev)}
                itemLabel="features"
              />
            </section>
          )}
        </>
      )}

      <FeatureFormModal
        isOpen={featureModalOpen}
        projects={projects}
        defaultProjectId={activePid}
        initialFeature={editingFeature}
        onClose={() => setFeatureModalOpen(false)}
        onSaved={() => {
          setToast(editingFeature ? 'Feature updated.' : 'Feature created.');
          loadData();
        }}
      />

      <Modal
        isOpen={bulkApproveOpen}
        title="Approve Selected Client Requests"
        subtitle={`${selectedRequests.length} ${selectedRequests.length === 1 ? 'feature' : 'features'} selected`}
        onClose={() => setBulkApproveOpen(false)}
      >
        <form onSubmit={handleBulkApproveSubmit} className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-md">
          <ul className="max-h-56 overflow-y-auto divide-y divide-outline-variant border border-outline-variant rounded-lg">
            {selectedRequests.map((req) => {
              const orig = Number(req.estimated_cost ?? 0);
              const discounted = getDiscountedPrice(orig, bulkDiscountPct);
              const itemSaved = Math.max(0, orig - discounted);
              return (
                <li
                  key={req.id}
                  className="px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm text-body-sm"
                >
                  <span className="text-on-surface font-title truncate">{req.title}</span>
                  <div className="flex items-center gap-gutter-xs shrink-0 tabular-nums">
                    {itemSaved >= 0.5 && (
                      <span className="line-through text-on-surface-variant text-label-sm">
                        {formatCurrency(orig)}
                      </span>
                    )}
                    <span className="font-title text-on-surface">
                      {formatCurrency(discounted)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md items-end">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Discount on Total (%)
              </span>
              <div className="relative flex items-center">
                <input
                  type="number"
                  aria-label="Modal discount percentage"
                  min="0"
                  max="100"
                  step="0.5"
                  value={bulkDiscountInput}
                  onChange={(e) => setBulkDiscountInput(e.target.value)}
                  className="w-full pl-gutter-md pr-8 py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
                />
                <span className="absolute right-3 text-on-surface-variant pointer-events-none">
                  %
                </span>
              </div>
            </label>

            <div className="rounded-lg bg-surface-container-low border border-outline-variant p-gutter-sm flex flex-col gap-0.5 tabular-nums">
              <div className="flex items-center justify-between text-label-sm text-on-surface-variant">
                <span>Original Total</span>
                <span>{formatCurrency(selectedOriginalTotal)}</span>
              </div>
              {selectedSavings >= 0.5 && (
                <div className="flex items-center justify-between text-label-sm text-on-success-container">
                  <span>Discount ({bulkDiscountPct}%)</span>
                  <span>−{formatCurrency(selectedSavings)}</span>
                </div>
              )}
              <div className="flex items-center justify-between font-title text-title-sm text-primary pt-1 border-t border-outline-variant/60">
                <span>Final Total</span>
                <span>{formatCurrency(selectedFinalTotal)}</span>
              </div>
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Developer Notes (optional)
            </span>
            <textarea
              rows={2}
              value={bulkNotes}
              onChange={(e) => setBulkNotes(e.target.value)}
              placeholder="e.g., Bundle discount applied for phase 1"
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>

          <div className="flex flex-wrap justify-end gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
            <button
              type="button"
              onClick={() => setBulkApproveOpen(false)}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bulkSubmitting}
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md disabled:opacity-50"
            >
              {bulkSubmitting
                ? 'Approving...'
                : `Confirm & Approve (${selectedRequests.length})`}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(approvingReq)}
        title="Approve & Price Client Request"
        subtitle={approvingReq?.title}
        onClose={() => setApprovingReq(null)}
      >
        <form onSubmit={handleApproveSubmit} className="p-gutter-xl flex flex-col gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Approved Feature Cost
            </span>
            <input
              type="number"
              min="0"
              value={approvePrice}
              onChange={(e) => setApprovePrice(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Developer Notes
            </span>
            <textarea
              rows={2}
              value={approveNotes}
              onChange={(e) => setApproveNotes(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <div className="flex justify-end gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
            <button
              type="button"
              onClick={() => setApprovingReq(null)}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md"
            >
              Approve Feature
            </button>
          </div>
        </form>
      </Modal>

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadData}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadData}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

