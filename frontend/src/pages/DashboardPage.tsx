import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  Folder,
  IndianRupee,
  Link2,
  ShoppingBag,
  Zap,
} from 'lucide-react';
import { ErrorBanner, EmptyState, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { apiClient } from '../services/apiClient';
import type { DashboardData, ProjectDetail, ProjectSummary } from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatRelativeTime, formatShortDate } from '../utils/format';

const CreateProjectModal = lazy(() =>
  import('../components/projects/CreateProjectModal').then((m) => ({
    default: m.CreateProjectModal,
  }))
);
const ShareClientModal = lazy(() =>
  import('../components/projects/ShareClientModal').then((m) => ({
    default: m.ShareClientModal,
  }))
);

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [shareProject, setShareProject] = useState<ProjectDetail | null>(null);
  const [copiedProjectId, setCopiedProjectId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getDashboard();
      setData(res);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load dashboard data.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getDashboard()
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load dashboard data.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCopyOrShare = async (project: ProjectSummary) => {
    try {
      const tokenResp = await apiClient.createShareLink(project.id, {
        label: 'Quick Share Link',
        expires_in_days: 30,
      });
      const url = `${window.location.origin}${tokenResp.share_path}`;
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url).catch(() => {});
      }
      setCopiedProjectId(project.id);
      setToast(`Copied new private client link for ${project.name}: ${tokenResp.share_path}`);
      setTimeout(() => setCopiedProjectId(null), 2000);
      loadDashboard();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to create client link.'));
    }
  };

  const filteredProjects = (data?.projects ?? []).filter((p) => {
    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    return (
      p.name.toLowerCase().includes(term) ||
      p.client_name.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term)
    );
  });

  return (
    <WorkspaceShell
      activeProjectsCount={data?.active_projects}
      pendingTasksCount={data?.pending_tasks_count}
      searchQuery={search}
      onSearchChange={setSearch}
      primaryActionLabel="Add Project"
      onPrimaryAction={() => setIsCreateModalOpen(true)}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {/* Welcome */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-on-surface">
            Good morning, Developer
          </h1>
          <p className="text-body-md text-on-surface-variant mt-1">
            Here&apos;s what&apos;s happening with your projects.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-surface-container-lowest border border-outline-variant text-on-surface-variant font-label text-label-sm tabular-nums">
            <Link2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            {data?.active_share_links_count ?? 0} active client share links
          </span>
          <Link
            to="/projects/new"
            className="inline-flex items-center px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low"
          >
            Full Project Form
          </Link>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadDashboard} />
      ) : (
        <>
          {/* 4 KPI Overview Cards */}
          <section
            aria-label="Key metrics"
            className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md sm:gap-gutter-lg items-stretch"
          >
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md h-full">
              <header className="flex items-center justify-between gap-gutter-sm">
                <span className="font-label text-label-md text-on-surface-variant">
                  Total Projects
                </span>
                <Folder className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
              </header>
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                  {data?.total_projects ?? 0}
                </span>
                <span className="font-label text-label-sm text-on-surface-variant">All time</span>
              </div>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md h-full">
              <header className="flex items-center justify-between gap-gutter-sm">
                <span className="font-label text-label-md text-on-surface-variant">
                  Active Projects
                </span>
                <Zap className="w-4 h-4 text-secondary" aria-hidden="true" />
              </header>
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                  {data?.active_projects ?? 0}
                </span>
                <span className="font-label text-label-sm text-secondary">In sprint</span>
              </div>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md h-full">
              <header className="flex items-center justify-between gap-gutter-sm">
                <span className="font-label text-label-md text-on-surface-variant">
                  Total Revenue
                </span>
                <IndianRupee className="w-4 h-4 text-success" aria-hidden="true" />
              </header>
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                  {formatCurrency(data?.total_revenue ?? 0)}
                </span>
                <span className="font-label text-label-sm text-success">Collected</span>
              </div>
            </article>

            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col justify-between gap-gutter-md h-full">
              <header className="flex items-center justify-between gap-gutter-sm">
                <span className="font-label text-label-md text-on-surface-variant">
                  Pending Payments
                </span>
                <Clock className="w-4 h-4 text-warning" aria-hidden="true" />
              </header>
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                  {formatCurrency((data?.pending_payments ?? 0) + (data?.overdue_payments ?? 0))}
                </span>
                <span className="font-label text-label-sm text-warning tabular-nums">
                  {data?.pending_client_requests_count ?? 0} requests
                </span>
              </div>
            </article>
          </section>

          {/* Active Projects */}
          <section aria-label="Active projects" className="flex flex-col gap-gutter-lg">
            <div className="flex items-center justify-between gap-gutter-md">
              <h2 className="font-title text-title-lg text-on-surface">Active Projects</h2>
              <Link
                to="/projects"
                className="font-label text-label-md text-secondary hover:underline tabular-nums"
              >
                See all ({filteredProjects.length})
              </Link>
            </div>

            {filteredProjects.length === 0 ? (
              <EmptyState
                title="No projects yet"
                description="Create your first BuildFlow project to configure itemized features, tasks, payment milestones, and a private no-login client portal."
                actionLabel="+ Add Project"
                onAction={() => setIsCreateModalOpen(true)}
              />
            ) : (
              <>
                {/* Desktop & Tablet Table */}
                <div className="hidden md:block bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-outline-variant bg-surface">
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant">
                          Project Name
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant">
                          Client
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant">
                          Progress
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Total Budget
                        </th>
                        <th className="px-gutter-xl py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                          Client Link
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {filteredProjects.map((proj) => (
                        <tr
                          key={proj.id}
                          className="hover:bg-surface-container-low/40 transition-colors duration-state-change"
                        >
                          <td className="px-gutter-xl py-gutter-lg">
                            <Link
                              to={`/projects/${proj.id}`}
                              className="flex items-center gap-gutter-md group"
                            >
                              <span className="w-8 h-8 rounded bg-surface-container text-primary flex items-center justify-center shrink-0">
                                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <div>
                                <span className="font-title text-title-sm text-on-surface group-hover:text-secondary">
                                  {proj.name}
                                </span>
                                <span className="block text-body-sm text-on-surface-variant">
                                  {proj.features_completed} / {proj.features_total} features
                                </span>
                              </div>
                            </Link>
                          </td>
                          <td className="px-gutter-xl py-gutter-lg">
                            <span className="text-body-md text-on-surface-variant">
                              {proj.client_company || proj.client_name}
                            </span>
                          </td>
                          <td className="px-gutter-xl py-gutter-lg min-w-[200px]">
                            <div className="flex items-center gap-gutter-md">
                              <div className="flex-1 h-2 rounded-full bg-surface-container-low overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    proj.progress_percent === 100 ? 'bg-success' : 'bg-secondary'
                                  }`}
                                  style={{ width: `${proj.progress_percent}%` }}
                                />
                              </div>
                              <span className="font-label text-label-sm text-on-surface tabular-nums w-9 text-right">
                                {proj.progress_percent}%
                              </span>
                            </div>
                          </td>
                          <td className="px-gutter-xl py-gutter-lg text-right">
                            <span className="font-title text-title-sm text-on-surface tabular-nums">
                              {formatCurrency(proj.total_budget, proj.currency)}
                            </span>
                          </td>
                          <td className="px-gutter-xl py-gutter-lg text-right">
                            <button
                              type="button"
                              onClick={() => handleCopyOrShare(proj)}
                              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-sm hover:bg-surface-container-low transition-colors duration-state-change"
                            >
                              {copiedProjectId === proj.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                                  <span>Copy Client Link</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Project Cards (<md) */}
                <div className="md:hidden flex flex-col gap-gutter-md">
                  {filteredProjects.map((proj) => (
                    <article
                      key={proj.id}
                      onClick={() => navigate(`/projects/${proj.id}`)}
                      className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-gutter-sm">
                        <div>
                          <h3 className="font-title text-title-md text-on-surface">{proj.name}</h3>
                          <p className="text-body-sm text-on-surface-variant">
                            {proj.client_name} · Due {formatShortDate(proj.expected_delivery_date)}
                          </p>
                        </div>
                        <StatusBadge value={proj.status} label={`${proj.progress_percent}%`} />
                      </div>
                      <div className="w-full h-2 rounded-full bg-surface-container-low overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            proj.progress_percent === 100 ? 'bg-success' : 'bg-secondary'
                          }`}
                          style={{ width: `${proj.progress_percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-body-sm text-on-surface-variant tabular-nums">
                        <span>
                          {proj.features_completed} / {proj.features_total} features
                        </span>
                        <span className="text-warning font-medium">
                          {formatCurrency(proj.pending_amount + proj.overdue_amount, proj.currency)} pending
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Recent Activity Preview */}
          {(data?.recent_activity?.length ?? 0) > 0 && (
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-md text-on-surface">Recent Activity</h2>
                <Link to="/activity" className="font-label text-label-sm text-secondary hover:underline">
                  View feed
                </Link>
              </div>
              <div className="divide-y divide-outline-variant">
                {data!.recent_activity.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="py-gutter-sm flex items-center justify-between gap-gutter-md text-body-sm"
                  >
                    <div>
                      <p className="text-on-surface font-medium">{item.title}</p>
                      <p className="text-on-surface-variant">
                        {item.project_name ? `${item.project_name} · ` : ''}
                        {item.actor}
                      </p>
                    </div>
                    <span className="text-on-surface-variant tabular-nums shrink-0">
                      {formatRelativeTime(item.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {isCreateModalOpen && (
        <Suspense fallback={null}>
          <CreateProjectModal
            isOpen={isCreateModalOpen}
            onClose={() => setIsCreateModalOpen(false)}
            onCreated={(detail) => {
              setToast(
                detail.newly_generated_token
                  ? `Created ${detail.project.name}. Client link: ${detail.newly_generated_token.share_path}`
                  : `Created ${detail.project.name}.`
              );
              setShareProject(detail);
              loadDashboard();
            }}
          />
        </Suspense>
      )}

      {shareProject && (
        <Suspense fallback={null}>
          <ShareClientModal
            isOpen={Boolean(shareProject)}
            projectId={shareProject.project.id}
            projectName={shareProject.project.name}
            shareLinks={shareProject.share_links}
            initialCreatedToken={shareProject.newly_generated_token}
            onClose={() => setShareProject(null)}
            onUpdated={loadDashboard}
          />
        </Suspense>
      )}
    </WorkspaceShell>
  );
};

