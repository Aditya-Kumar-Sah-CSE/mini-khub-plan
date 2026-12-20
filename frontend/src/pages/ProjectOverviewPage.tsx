import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ExternalLink,
  History,
  Lightbulb,
  Link2,
  Loader2,
  Maximize2,
  StickyNote,
  X,
} from 'lucide-react';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { FeatureFormModal } from '../components/features/FeatureFormModal';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { TaskFormModal } from '../components/TaskFormModal';
import { apiClient, resolveAssetUrl, type CreateTaskPayload } from '../services/apiClient';
import type { IdeaImage, ProjectDetail } from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../utils/format';

export const ProjectOverviewPage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const numericProjectId = Number(projectId);

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [addFeatureOpen, setAddFeatureOpen] = useState(false);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [pricingHistoryOpen, setPricingHistoryOpen] = useState(false);
  const [previewIdeaImage, setPreviewIdeaImage] = useState<IdeaImage | null>(null);

  const loadDetail = useCallback(async () => {
    if (!numericProjectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getProjectDetail(numericProjectId);
      setDetail(data);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load project details.'));
    } finally {
      setLoading(false);
    }
  }, [numericProjectId]);

  useEffect(() => {
    if (!numericProjectId) return;
    let active = true;
    apiClient
      .getProjectDetail(numericProjectId)
      .then((data) => {
        if (!active) return;
        setDetail(data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load project details.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [numericProjectId]);

  const handleToggleArchive = async () => {
    if (!detail) return;
    try {
      if (detail.project.status === 'archived') {
        await apiClient.restoreProject(detail.project.id);
        setToast('Project restored.');
      } else {
        await apiClient.archiveProject(detail.project.id);
        setToast('Project archived.');
      }
      loadDetail();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to update archive status.'));
    }
  };

  const handleCreateTask = async (payload: CreateTaskPayload) => {
    await apiClient.createTask({ ...payload, project_id: numericProjectId });
    setToast('Task added to project.');
    loadDetail();
  };

  const nextMilestone = detail?.milestones.find((m) => m.status !== 'completed');

  return (
    <WorkspaceShell primaryActionLabel="Add Project">
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error || !detail ? (
        <ErrorBanner message={error || 'Project not found.'} onRetry={loadDetail} />
      ) : (
        <>
          <ProjectSubNav
            detail={detail}
            onShareClick={() => setShareOpen(true)}
            onEditClick={() => setEditOpen(true)}
            onAddTaskClick={() => setAddTaskOpen(true)}
            onAddFeatureClick={() => setAddFeatureOpen(true)}
            onToggleArchive={handleToggleArchive}
            onBudgetSynced={() => {
              setToast('Project budget synced with active features.');
              loadDetail();
            }}
          />

          {/* 5 Overview Metrics */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-gutter-lg">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">
                Overall Progress
              </span>
              <span className="font-headline text-headline-lg text-secondary tabular-nums">
                {detail.metrics.progress_percent}%
              </span>
              <div className="w-full h-1.5 rounded-full bg-surface-container-low mt-1">
                <div
                  className="h-full bg-secondary rounded-full"
                  style={{ width: `${detail.metrics.progress_percent}%` }}
                />
              </div>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">Features</span>
              <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                {detail.metrics.features_completed} / {detail.metrics.features_total}
              </span>
              <span className="text-body-sm text-on-surface-variant tabular-nums">
                {detail.metrics.features_in_progress} in progress · {detail.metrics.features_pending} pending
              </span>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">Tasks</span>
              <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                {detail.metrics.tasks_completed} / {detail.metrics.tasks_total}
              </span>
              <span className="text-body-sm text-success tabular-nums">
                {detail.metrics.tasks_total > 0
                  ? Math.round((detail.metrics.tasks_completed / detail.metrics.tasks_total) * 100)
                  : 0}
                % tasks done
              </span>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface-variant">
                Remaining Budget
              </span>
              <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                {formatCurrency(detail.metrics.remaining_budget, detail.project.currency)}
              </span>
              <span className="text-body-sm text-on-surface-variant tabular-nums">
                {formatCurrency(detail.metrics.amount_received, detail.project.currency)} received
              </span>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-1 col-span-2 sm:col-span-1">
              <span className="font-label text-label-md text-on-surface-variant">
                Next Deadline
              </span>
              <span className="font-headline text-headline-md text-on-surface tabular-nums">
                {formatShortDate(nextMilestone?.due_date || detail.project.expected_delivery_date)}
              </span>
              <span className="text-body-sm text-warning truncate">
                {nextMilestone?.title || 'Project Delivery'}
              </span>
            </article>
          </section>

          {/* Pricing Summary Strip & Change History */}
          {(() => {
            const p = detail.project;
            const defaultB = Number(p.default_budget ?? p.total_budget);
            const negotiatedB = Number(p.negotiated_budget ?? p.total_budget);
            const discountB = Number(p.discount_amount ?? 0);
            const otherB = Number(p.other_charges ?? 0);
            const agreedB = p.client_agreed_budget != null ? Number(p.client_agreed_budget) : null;
            const totalSavings = defaultB - Number(p.total_budget);
            const hasAgreedMismatch = agreedB !== null && Math.round(agreedB) !== Math.round(p.total_budget);
            const showStrip =
              p.pricing_mode === 'negotiated' ||
              discountB > 0 ||
              otherB > 0 ||
              hasAgreedMismatch ||
              Math.abs(totalSavings) >= 1;
            const pricingHistory = detail.pricing_history ?? [];

            if (!showStrip && pricingHistory.length === 0) return null;

            return (
              <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
                {showStrip && (
                  <div className="flex flex-wrap items-center justify-between gap-gutter-md">
                    <div className="flex flex-wrap items-center gap-gutter-lg tabular-nums text-body-sm">
                      <div>
                        <span className="block font-label text-label-sm text-on-surface-variant">
                          Pricing Mode
                        </span>
                        <span className="font-title text-title-sm text-on-surface">
                          {p.pricing_mode === 'negotiated' ? 'Custom Negotiated' : 'Standard'}
                        </span>
                      </div>
                      <div>
                        <span className="block font-label text-label-sm text-on-surface-variant">
                          Default Budget
                        </span>
                        <span className="font-title text-title-sm text-on-surface">
                          {formatCurrency(defaultB, p.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="block font-label text-label-sm text-on-surface-variant">
                          Negotiated Subtotal
                        </span>
                        <span className="font-title text-title-sm text-on-surface">
                          {formatCurrency(negotiatedB, p.currency)}
                        </span>
                      </div>
                      {otherB > 0 && (
                        <div>
                          <span className="block font-label text-label-sm text-on-surface-variant">
                            Other Charges
                          </span>
                          <span className="font-title text-title-sm text-on-surface">
                            +{formatCurrency(otherB, p.currency)}
                          </span>
                        </div>
                      )}
                      {discountB > 0 && (
                        <div>
                          <span className="block font-label text-label-sm text-on-surface-variant">
                            Client Discount
                          </span>
                          <span className="font-title text-title-sm text-success">
                            -{formatCurrency(discountB, p.currency)}
                          </span>
                        </div>
                      )}
                      <div>
                        <span className="block font-label text-label-sm text-on-surface-variant">
                          Final Budget
                        </span>
                        <span className="font-title text-title-sm text-primary">
                          {formatCurrency(p.total_budget, p.currency)}
                        </span>
                      </div>
                      {Math.abs(totalSavings) >= 1 && (
                        <span
                          className={`px-gutter-sm py-0.5 rounded font-label text-label-sm ${
                            totalSavings > 0
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {totalSavings > 0
                            ? `Saved ${formatCurrency(totalSavings, p.currency)}`
                            : `+${formatCurrency(Math.abs(totalSavings), p.currency)}`}
                        </span>
                      )}
                    </div>

                    {hasAgreedMismatch && agreedB !== null && (
                      <div className="inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded border border-warning/40 bg-warning-container/60 text-on-warning-container text-body-sm tabular-nums">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Client agreed target: {formatCurrency(agreedB, p.currency)} (diff{' '}
                          {formatCurrency(Math.abs(agreedB - p.total_budget), p.currency)})
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {pricingHistory.length > 0 && (
                  <div className={showStrip ? 'pt-gutter-md border-t border-outline-variant' : ''}>
                    <button
                      type="button"
                      onClick={() => setPricingHistoryOpen((prev) => !prev)}
                      className="flex items-center gap-gutter-sm font-title text-title-sm text-on-surface hover:text-secondary"
                    >
                      {pricingHistoryOpen ? (
                        <ChevronDown className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                      )}
                      <History className="w-4 h-4 text-secondary" aria-hidden="true" />
                      <span>Pricing Change History</span>
                      <span className="font-label text-label-sm text-on-surface-variant bg-surface-container-low px-1.5 py-0.5 rounded-sm tabular-nums">
                        {pricingHistory.length}
                      </span>
                    </button>

                    {pricingHistoryOpen && (
                      <div className="mt-gutter-md overflow-x-auto">
                        <table className="w-full text-left border-collapse text-body-sm">
                          <thead className="bg-surface-container-low border-b border-outline-variant">
                            <tr>
                              <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">
                                Date
                              </th>
                              <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">
                                Change
                              </th>
                              <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">
                                Field
                              </th>
                              <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">
                                Old → New
                              </th>
                              <th className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface-variant">
                                Reason
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant">
                            {pricingHistory.map((entry) => (
                              <tr key={entry.id}>
                                <td className="px-gutter-md py-gutter-sm text-on-surface-variant tabular-nums whitespace-nowrap">
                                  {formatShortDate(entry.created_at)}
                                </td>
                                <td className="px-gutter-md py-gutter-sm font-label text-label-sm text-on-surface">
                                  {entry.change_type.replace(/_/g, ' ')}
                                </td>
                                <td className="px-gutter-md py-gutter-sm font-mono text-mono-sm text-on-surface-variant">
                                  {entry.field_name}
                                </td>
                                <td className="px-gutter-md py-gutter-sm tabular-nums whitespace-nowrap">
                                  <span className="text-on-surface-variant">
                                    {entry.old_value ?? '—'}
                                  </span>{' '}
                                  →{' '}
                                  <span className="text-on-surface font-medium">
                                    {entry.new_value ?? '—'}
                                  </span>
                                </td>
                                <td className="px-gutter-md py-gutter-sm text-on-surface-variant">
                                  {entry.reason || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Progress Curve + Roadmap */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-stretch">
            <article className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-lg">
              <header className="flex items-center justify-between gap-gutter-md">
                <div>
                  <h2 className="font-title text-title-lg text-on-surface">
                    Development Progress Curve
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Milestone progress vs. project completion across stages
                  </p>
                </div>
                <div className="flex items-center gap-gutter-md text-label-sm text-on-surface-variant">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
                    Actual
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-outline-variant" />
                    Target
                  </span>
                </div>
              </header>

              <div className="w-full h-56 flex items-end gap-gutter-md pt-gutter-lg border-b border-outline-variant pb-gutter-sm">
                {(detail.milestones.length > 0
                  ? detail.milestones
                  : [
                      { id: 1, title: 'Scope', progress_percent: detail.metrics.progress_percent, status: 'in_progress' },
                    ]
                ).map((ms, idx, arr) => {
                  const targetPct = Math.round(((idx + 1) / arr.length) * 100);
                  const actualPct =
                    ms.status === 'completed'
                      ? 100
                      : ms.progress_percent || detail.metrics.progress_percent;
                  return (
                    <div key={ms.id} className="flex-1 flex flex-col items-center gap-2 h-full justify-end min-w-0">
                      <div className="w-full flex items-end justify-center gap-1.5 h-full">
                        <div
                          className="w-3 bg-outline-variant/50 rounded-t-sm"
                          style={{ height: `${Math.max(12, targetPct)}%` }}
                        />
                        <div
                          className={`w-3 rounded-t-sm ${
                            ms.status === 'completed' ? 'bg-success' : 'bg-secondary'
                          }`}
                          style={{ height: `${Math.max(8, actualPct)}%` }}
                        />
                      </div>
                      <span className="font-label text-label-sm text-on-surface-variant truncate max-w-full">
                        {ms.title.split(':')[0]}
                      </span>
                    </div>
                  );
                })}
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-gutter-sm text-body-sm text-on-surface-variant">
                <span>
                  Tech Stack:{' '}
                  <strong className="font-mono text-on-surface">
                    {[
                      detail.project.tech_stack?.frontend,
                      detail.project.tech_stack?.backend,
                      detail.project.tech_stack?.database,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Custom Stack'}
                  </strong>
                </span>
                <Link
                  to={`/projects/${detail.project.id}/timeline`}
                  className="font-label text-secondary hover:underline"
                >
                  Open Gantt Timeline →
                </Link>
              </footer>
            </article>

            <article className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <header className="flex items-center justify-between">
                <h2 className="font-title text-title-lg text-on-surface">Project Roadmap</h2>
                <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {detail.milestones.filter((m) => m.status === 'completed').length} of{' '}
                  {detail.milestones.length} milestones
                </span>
              </header>

              {detail.milestones.length === 0 ? (
                <p className="text-body-sm text-on-surface-variant">
                  No milestones configured yet. Add milestones in Timeline or Payments.
                </p>
              ) : (
                <ol className="flex flex-col gap-gutter-md">
                  {detail.milestones.map((ms) => (
                    <li
                      key={ms.id}
                      className={`flex items-start justify-between gap-gutter-md p-gutter-md rounded border ${
                        ms.status === 'in_progress'
                          ? 'bg-surface-container-lowest border-secondary'
                          : 'bg-surface-container-low/50 border-outline-variant'
                      }`}
                    >
                      <div className="flex items-start gap-gutter-md">
                        {ms.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-success mt-0.5 shrink-0" aria-hidden="true" />
                        ) : ms.status === 'in_progress' ? (
                          <Loader2 className="w-4 h-4 text-secondary mt-0.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="w-4 h-4 text-on-surface-variant mt-0.5 shrink-0" aria-hidden="true" />
                        )}
                        <div>
                          <p className="font-title text-title-sm text-on-surface">{ms.title}</p>
                          <p className="text-body-sm text-on-surface-variant tabular-nums">
                            {ms.due_date ? `Target ${formatShortDate(ms.due_date)}` : ms.phase_name || 'Scheduled'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-gutter-sm py-0.5 rounded font-label text-label-sm shrink-0 ${
                          ms.status === 'completed'
                            ? 'bg-success-container text-on-success-container'
                            : ms.status === 'in_progress'
                            ? 'bg-surface-container text-secondary'
                            : 'bg-surface-variant text-on-surface-variant'
                        }`}
                      >
                        {ms.status === 'completed'
                          ? 'Done'
                          : ms.status === 'in_progress'
                          ? `${ms.progress_percent}%`
                          : 'Planned'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </article>
          </div>

          {/* Client Idea & Design References */}
          {detail.client_idea &&
            (detail.client_idea.overall_idea ||
              detail.client_idea.notes.length > 0 ||
              detail.client_idea.links.length > 0 ||
              detail.client_idea.images.length > 0) && (
              <section
                aria-label="Client Project Idea"
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg"
              >
                <header className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-outline-variant pb-gutter-md">
                  <div className="flex items-center gap-gutter-sm">
                    <Lightbulb className="w-4 h-4 text-secondary" aria-hidden="true" />
                    <h2 className="font-title text-title-lg text-on-surface">
                      Client Idea &amp; Design References
                    </h2>
                  </div>
                  {detail.client_idea.updated_at && (
                    <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                      Updated {formatShortDate(detail.client_idea.updated_at)}
                    </span>
                  )}
                </header>

                {detail.client_idea.overall_idea && (
                  <div>
                    <h3 className="font-title text-title-sm text-on-surface mb-1">
                      Overall Project Idea
                    </h3>
                    <p className="text-body-md text-on-surface-variant whitespace-pre-wrap bg-surface/60 border border-outline-variant rounded-lg p-gutter-md">
                      {detail.client_idea.overall_idea}
                    </p>
                  </div>
                )}

                {detail.client_idea.notes.length > 0 && (
                  <div className="flex flex-col gap-gutter-sm">
                    <h3 className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                      <StickyNote className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                      Additional Notes ({detail.client_idea.notes.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                      {detail.client_idea.notes.map((n) => (
                        <div
                          key={n.id}
                          className="p-gutter-md rounded border border-outline-variant bg-surface/60"
                        >
                          <p className="font-title text-title-sm text-on-surface">{n.title}</p>
                          {n.description && (
                            <p className="text-body-sm text-on-surface-variant mt-0.5 whitespace-pre-wrap">
                              {n.description}
                            </p>
                          )}
                          <span className="text-label-sm text-on-surface-variant tabular-nums block mt-1">
                            {formatShortDate(n.created_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detail.client_idea.links.length > 0 && (
                  <div className="flex flex-col gap-gutter-sm">
                    <h3 className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                      Reference Links ({detail.client_idea.links.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
                      {detail.client_idea.links.map((l) => (
                        <a
                          key={l.id}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-gutter-md rounded border border-outline-variant bg-surface/60 hover:border-secondary transition-colors block"
                        >
                          <span className="inline-flex items-center gap-1.5 font-title text-title-sm text-secondary">
                            {l.title}
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                          <span className="block font-mono text-mono-sm text-on-surface-variant truncate mt-0.5">
                            {l.url}
                          </span>
                          {l.description && (
                            <span className="block text-body-sm text-on-surface-variant mt-0.5">
                              {l.description}
                            </span>
                          )}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {detail.client_idea.images.length > 0 && (
                  <div className="flex flex-col gap-gutter-sm">
                    <h3 className="font-title text-title-sm text-on-surface">
                      UI Design Screenshots ({detail.client_idea.images.length})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
                      {detail.client_idea.images.map((img) => (
                        <figure
                          key={img.id}
                          className="border border-outline-variant rounded-lg overflow-hidden bg-surface-container-lowest"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewIdeaImage(img)}
                            className="relative block w-full aspect-video bg-surface-container-low overflow-hidden group"
                          >
                            <img
                              src={resolveAssetUrl(img.image_url)}
                              alt={img.title}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-primary/0 group-hover:bg-primary/35 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <span className="px-gutter-sm py-1 rounded bg-surface-container-lowest text-on-surface font-label text-label-sm inline-flex items-center gap-1">
                                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                                View
                              </span>
                            </span>
                          </button>
                          <figcaption className="p-gutter-sm">
                            <p className="font-title text-title-sm text-on-surface truncate">
                              {img.title}
                            </p>
                            {img.description && (
                              <p className="text-body-sm text-on-surface-variant mt-0.5">
                                {img.description}
                              </p>
                            )}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

          {previewIdeaImage && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={previewIdeaImage.title}
              onClick={() => setPreviewIdeaImage(null)}
              className="fixed inset-0 z-50 bg-primary/80 flex items-center justify-center p-2 sm:p-gutter-lg"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="max-w-5xl max-h-[90vh] bg-surface-container-lowest rounded-xl overflow-hidden shadow-lg flex flex-col"
              >
                <div className="px-gutter-lg py-gutter-sm border-b border-outline-variant flex items-center justify-between gap-gutter-md">
                  <p className="font-title text-title-sm text-on-surface">
                    {previewIdeaImage.title}
                  </p>
                  <button
                    type="button"
                    aria-label="Close preview"
                    onClick={() => setPreviewIdeaImage(null)}
                    className="p-1.5 rounded border border-outline-variant"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="overflow-auto bg-surface p-gutter-md flex items-center justify-center">
                  <img
                    src={resolveAssetUrl(previewIdeaImage.image_url)}
                    alt={previewIdeaImage.title}
                    className="max-h-[75vh] max-w-full object-contain rounded"
                  />
                </div>
              </div>
            </div>
          )}

          <ShareClientModal
            isOpen={shareOpen}
            projectId={detail.project.id}
            projectName={detail.project.name}
            shareLinks={detail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadDetail}
          />
          <EditProjectModal
            isOpen={editOpen}
            detail={detail}
            onClose={() => setEditOpen(false)}
            onSaved={() => {
              setToast('Project updated.');
              loadDetail();
            }}
          />
          <FeatureFormModal
            isOpen={addFeatureOpen}
            projects={[detail.project]}
            defaultProjectId={detail.project.id}
            onClose={() => setAddFeatureOpen(false)}
            onSaved={() => {
              setToast('Feature added.');
              loadDetail();
            }}
          />
          <TaskFormModal
            isOpen={addTaskOpen}
            projects={[detail.project]}
            features={detail.features}
            defaultProjectId={detail.project.id}
            onClose={() => setAddTaskOpen(false)}
            onSubmit={handleCreateTask}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

