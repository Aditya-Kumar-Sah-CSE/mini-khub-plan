import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  Flag,
  IndianRupee,
  Link2,
  MessageSquarePlus,
} from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { apiClient } from '../services/apiClient';
import type { ActivityLogItem, ProjectDetail } from '../types/buildflow';
import { extractErrorMessage, formatRelativeTime } from '../utils/format';

export const ActivityPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const scopedProjectId = projectId ? Number(projectId) : undefined;

  const [items, setItems] = useState<ActivityLogItem[]>([]);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [eventFilter, setEventFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logs, detail] = await Promise.all([
        apiClient.getActivity({
          project_id: scopedProjectId,
          event_type: eventFilter,
          search,
        }),
        scopedProjectId ? apiClient.getProjectDetail(scopedProjectId) : Promise.resolve(null),
      ]);
      setItems(logs);
      setProjectDetail(detail);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load activity feed.'));
    } finally {
      setLoading(false);
    }
  }, [eventFilter, scopedProjectId, search]);

  useEffect(() => {
    const t = setTimeout(() => loadActivity(), 150);
    return () => clearTimeout(t);
  }, [loadActivity]);

  const iconForType = (type: string) => {
    if (type === 'payment' || type === 'invoice') {
      return {
        bg: 'bg-success-container text-on-success-container',
        Icon: IndianRupee,
      };
    }
    if (type === 'client_request' || type === 'feedback') {
      return {
        bg: 'bg-warning-container text-on-warning-container',
        Icon: MessageSquarePlus,
      };
    }
    if (type === 'task') {
      return {
        bg: 'bg-surface-container text-secondary',
        Icon: CalendarClock,
      };
    }
    if (type === 'share_link') {
      return {
        bg: 'bg-surface-container text-primary',
        Icon: Link2,
      };
    }
    if (type === 'milestone') {
      return {
        bg: 'bg-surface-container text-primary',
        Icon: Flag,
      };
    }
    return {
      bg: 'bg-success-container text-on-success-container',
      Icon: Check,
    };
  };

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={setSearch}
      searchPlaceholder="Filter activity events..."
    >
      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
        />
      )}

      <div className="max-w-4xl w-full flex flex-col gap-gutter-xl">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">Activity Feed</h1>
          <p className="text-body-md text-on-surface-variant mt-1">
            Chronological log of feature updates, client requests, task changes, and payments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {[
            { key: 'all', label: 'All Activity' },
            { key: 'feature', label: 'Features' },
            { key: 'client_request', label: 'Client Requests' },
            { key: 'task', label: 'Tasks' },
            { key: 'payment', label: 'Payments' },
            { key: 'milestone', label: 'Milestones' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setEventFilter(tab.key)}
              className={`px-gutter-md py-1.5 rounded font-label text-label-md ${
                eventFilter === tab.key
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
          <ErrorBanner message={error} onRetry={loadActivity} />
        ) : items.length === 0 ? (
          <EmptyState
            title="No activity recorded yet"
            description="Project updates, feature approvals, task transitions, and payments appear here automatically."
          />
        ) : (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm divide-y divide-outline-variant">
            {items.map((item) => {
              const { bg, Icon } = iconForType(item.event_type);
              return (
                <div
                  key={item.id}
                  className="p-gutter-lg flex items-start justify-between gap-gutter-md"
                >
                  <div className="flex items-start gap-gutter-md min-w-0">
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${bg}`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-body-md text-on-surface font-medium">{item.title}</p>
                      {item.description && (
                        <p className="text-body-sm text-on-surface-variant mt-0.5">
                          {item.description}
                        </p>
                      )}
                      <p className="text-body-sm text-on-surface-variant mt-0.5">
                        {item.project_name ? `${item.project_name} · ` : ''}
                        {item.actor}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-gutter-sm shrink-0">
                    <StatusBadge value={item.event_type} label={item.event_type.replace('_', ' ')} />
                    <span className="text-body-sm text-on-surface-variant tabular-nums">
                      {formatRelativeTime(item.created_at)}
                    </span>
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadActivity}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadActivity}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

