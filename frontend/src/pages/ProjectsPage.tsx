import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ExternalLink, Plus, RotateCcw, Share2 } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { apiClient } from '../services/apiClient';
import type { ProjectDetail, ProjectSummary } from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../utils/format';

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

export const ProjectsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [shareDetail, setShareDetail] = useState<ProjectDetail | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getProjects({
        status: statusFilter,
        search,
        include_archived: statusFilter === 'archived' || statusFilter === 'all',
      });
      setProjects(res.items);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load projects.'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => loadProjects(), 150);
    return () => clearTimeout(timer);
  }, [loadProjects]);

  const handleOpenShare = async (projectId: number) => {
    try {
      const detail = await apiClient.getProjectDetail(projectId);
      setShareDetail(detail);
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to load share links.'));
    }
  };

  const handleArchiveToggle = async (project: ProjectSummary) => {
    try {
      if (project.status === 'archived') {
        await apiClient.restoreProject(project.id);
        setToast(`Restored ${project.name}.`);
      } else {
        await apiClient.archiveProject(project.id);
        setToast(`Archived ${project.name}.`);
      }
      loadProjects();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to update project archive state.'));
    }
  };

  const filterTabs = [
    { key: 'all', label: 'All Projects' },
    { key: 'active', label: 'Active' },
    { key: 'in_progress', label: 'In Progress' },
    { key: 'review', label: 'Review' },
    { key: 'completed', label: 'Completed' },
    { key: 'draft', label: 'Drafts' },
    { key: 'archived', label: 'Archived' },
  ];

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search projects by name, client, or category..."
      primaryActionLabel="Add Project"
      onPrimaryAction={() => setIsCreateOpen(true)}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">My Projects</h1>
          <p className="text-body-md text-on-surface-variant mt-1">
            Manage active builds, client sharing links, feature budgets, and delivery timelines.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Link
            to="/projects/new"
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md text-on-surface hover:bg-surface-container-low"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Full Setup Form
          </Link>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap items-center gap-gutter-sm border-b border-outline-variant pb-gutter-md">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-gutter-md py-1.5 rounded font-label text-label-md transition-colors duration-state-change ${
              statusFilter === tab.key
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadProjects} />
      ) : projects.length === 0 ? (
        <EmptyState
          title="No matching projects"
          description="Create a project with itemized modules and client links, or adjust your filter."
          actionLabel="+ Create Project"
          onAction={() => setIsCreateOpen(true)}
        />
      ) : (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface border-b border-outline-variant">
              <tr>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Project
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Client
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Status
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Progress
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                  Budget / Paid
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {projects.map((proj) => (
                <tr key={proj.id} className="hover:bg-surface-container-low/40">
                  <td className="px-gutter-lg py-gutter-md">
                    <Link
                      to={`/projects/${proj.id}`}
                      className="font-title text-title-sm text-on-surface hover:text-secondary"
                    >
                      {proj.name}
                    </Link>
                    <p className="text-body-sm text-on-surface-variant">
                      {proj.category} · Due {formatShortDate(proj.expected_delivery_date)}
                    </p>
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant">
                    {proj.client_company || proj.client_name}
                  </td>
                  <td className="px-gutter-lg py-gutter-md">
                    <div className="flex items-center gap-gutter-xs flex-wrap">
                      <StatusBadge value={proj.status} />
                      {proj.pending_requests_count > 0 && (
                        <StatusBadge
                          value="requested"
                          label={`${proj.pending_requests_count} req`}
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-gutter-lg py-gutter-md min-w-[160px]">
                    <div className="flex items-center gap-gutter-sm">
                      <div className="flex-1 h-2 rounded-full bg-surface-container-low overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            proj.progress_percent === 100 ? 'bg-success' : 'bg-secondary'
                          }`}
                          style={{ width: `${proj.progress_percent}%` }}
                        />
                      </div>
                      <span className="font-label text-label-sm tabular-nums">
                        {proj.progress_percent}%
                      </span>
                    </div>
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-right tabular-nums">
                    <p className="font-title text-title-sm text-on-surface">
                      {formatCurrency(proj.total_budget, proj.currency)}
                    </p>
                    <p className="text-body-sm text-success">
                      {formatCurrency(proj.amount_received, proj.currency)} paid
                    </p>
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-right">
                    <div className="inline-flex items-center gap-gutter-sm">
                      <Link
                        to={`/projects/${proj.id}`}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-outline-variant text-label-sm font-label text-on-surface hover:bg-surface-container-low"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        Open
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleOpenShare(proj.id)}
                        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-outline-variant text-label-sm font-label text-secondary hover:bg-surface-container-low"
                      >
                        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Share
                      </button>
                      <button
                        type="button"
                        aria-label={proj.status === 'archived' ? 'Restore project' : 'Archive project'}
                        onClick={() => handleArchiveToggle(proj)}
                        className="inline-flex items-center px-gutter-sm py-1 rounded border border-outline-variant text-on-surface-variant hover:text-on-surface"
                      >
                        {proj.status === 'archived' ? (
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isCreateOpen && (
        <Suspense fallback={null}>
          <CreateProjectModal
            isOpen={isCreateOpen}
            onClose={() => setIsCreateOpen(false)}
            onCreated={(detail) => {
              setToast(`Created ${detail.project.name}.`);
              setShareDetail(detail);
              loadProjects();
            }}
          />
        </Suspense>
      )}

      {shareDetail && (
        <Suspense fallback={null}>
          <ShareClientModal
            isOpen={Boolean(shareDetail)}
            projectId={shareDetail.project.id}
            projectName={shareDetail.project.name}
            shareLinks={shareDetail.share_links}
            initialCreatedToken={shareDetail.newly_generated_token}
            onClose={() => setShareDetail(null)}
            onUpdated={loadProjects}
          />
        </Suspense>
      )}
    </WorkspaceShell>
  );
};

