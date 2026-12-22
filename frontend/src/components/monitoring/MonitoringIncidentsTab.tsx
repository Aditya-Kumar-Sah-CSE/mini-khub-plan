import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Link2,
  ListPlus,
  RefreshCw,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  MonitoringEnvironment,
  MonitoringIncidentsResponse,
  MonitoringTimeRange,
} from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';

interface MonitoringIncidentsTabProps {
  projectId: number;
  data: MonitoringIncidentsResponse | null;
  timeRange: MonitoringTimeRange;
  environment: MonitoringEnvironment | 'all';
  statusFilter: string;
  severityFilter: string;
  onTimeRangeChange: (next: MonitoringTimeRange) => void;
  onEnvironmentChange: (next: MonitoringEnvironment | 'all') => void;
  onStatusFilterChange: (next: string) => void;
  onSeverityFilterChange: (next: string) => void;
  onRefresh: (message: string) => void;
  onGoToIntegrations: () => void;
}

const SEVERITY_CLS: Record<string, string> = {
  critical: 'bg-error-container text-on-error-container',
  warning: 'bg-warning-container text-on-warning-container',
  info: 'bg-surface-container-high text-on-surface-variant',
};

const INC_STATUS_CLS: Record<string, string> = {
  open: 'bg-error-container/70 text-on-error-container',
  acknowledged: 'bg-warning-container text-on-warning-container',
  resolved: 'bg-success-container text-on-success-container',
};

export const MonitoringIncidentsTab: React.FC<MonitoringIncidentsTabProps> = ({
  projectId,
  data,
  timeRange,
  environment,
  statusFilter,
  severityFilter,
  onTimeRangeChange,
  onEnvironmentChange,
  onStatusFilterChange,
  onSeverityFilterChange,
  onRefresh,
  onGoToIntegrations,
}) => {
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [taskBusyId, setTaskBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string; unavailable?: string[] } | null>(null);

  const sources = data?.connected_incident_sources ?? [];
  const items = data?.items ?? [];

  const handleSync = async (connId: number, displayName: string) => {
    setSyncingId(connId);
    setFeedback(null);
    try {
      const res = await apiClient.syncMonitoringConnection(projectId, connId);
      setFeedback({
        ok: res.ok,
        message: `${displayName}: ${res.message}`,
        unavailable: res.unavailable_reasons,
      });
      onRefresh(res.ok ? `Synced ${displayName}` : `${displayName} sync failed`);
    } catch (err) {
      setFeedback({ ok: false, message: extractErrorMessage(err, `Failed to sync ${displayName}.`) });
    } finally {
      setSyncingId(null);
    }
  };

  const handleCreateTask = async (incidentId: number) => {
    setTaskBusyId(incidentId);
    setFeedback(null);
    try {
      const res = await apiClient.createTaskFromIncident(projectId, incidentId);
      const msg = res.already_exists
        ? `Already linked to Task #${res.task_id}: ${res.title}`
        : `Created Task #${res.task_id}: ${res.title}`;
      setFeedback({ ok: true, message: msg });
      onRefresh(msg);
    } catch (err) {
      setFeedback({ ok: false, message: extractErrorMessage(err, 'Failed to create task from incident.') });
    } finally {
      setTaskBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Filters & Sync */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Range</span>
            <select
              aria-label="Incidents time range"
              value={timeRange}
              onChange={(e) => onTimeRangeChange(e.target.value as MonitoringTimeRange)}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="1h">1h</option>
              <option value="24h">24h</option>
              <option value="7d">7d</option>
              <option value="30d">30d</option>
              <option value="90d">90d</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <span>Env</span>
            <select
              aria-label="Incidents environment"
              value={environment}
              onChange={(e) => onEnvironmentChange(e.target.value as MonitoringEnvironment | 'all')}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="all">All</option>
              <option value="prod">Production</option>
              <option value="staging">Staging</option>
              <option value="dev">Development</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <span>Status</span>
            <select
              aria-label="Incidents status"
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="all">All</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <span>Severity</span>
            <select
              aria-label="Incidents severity"
              value={severityFilter}
              onChange={(e) => onSeverityFilterChange(e.target.value)}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="all">All</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sources.map((src) => (
            <button
              key={src.id}
              type="button"
              disabled={syncingId !== null}
              onClick={() => handleSync(src.id, src.display_name)}
              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-label-sm hover:bg-surface-container-low disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingId === src.id ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Sync {src.provider_name}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-gutter-lg py-gutter-md text-body-sm flex flex-col gap-1 ${
            feedback.ok
              ? 'bg-success-container/50 border-success/30 text-on-success-container'
              : 'bg-error-container/50 border-error/30 text-on-error-container'
          }`}
        >
          <span>{feedback.message}</span>
          {feedback.unavailable && feedback.unavailable.length > 0 && (
            <span className="text-label-sm opacity-90">
              Limitations: {feedback.unavailable.join(' ')}
            </span>
          )}
        </div>
      )}

      {sources.length === 0 ? (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              No error tracking sources connected
            </h2>
            <p className="text-body-sm text-on-surface-variant mt-1">
              Connect Sentry (read-only token, org &amp; project slug) in Integrations to pull real issues, affected users, event counts, and link them to BuildFlow Tasks.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container shrink-0"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Configure Integrations
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-surface-container-lowest border border-dashed border-outline-variant rounded-lg p-gutter-xl text-center text-body-sm text-on-surface-variant">
          No incidents recorded for the selected filters yet. Click <strong>Sync</strong> above to pull real issues from Sentry.
        </div>
      ) : (
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-headline text-title-md text-on-surface inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning" aria-hidden="true" />
              Incidents &amp; Errors ({data?.total ?? items.length})
            </h2>
            <span className="text-label-sm text-on-surface-variant">
              Open: <strong className="text-on-surface">{data?.open_count ?? 0}</strong>
            </span>
          </div>

          {items.map((inc) => {
            const safeLink = inc.source_url && inc.source_url.startsWith('https://') ? inc.source_url : null;
            return (
              <div
                key={inc.id}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md"
              >
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-label-sm uppercase ${SEVERITY_CLS[inc.severity] ?? SEVERITY_CLS.info}`}>
                      {inc.severity}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-label-sm capitalize ${INC_STATUS_CLS[inc.status] ?? INC_STATUS_CLS.open}`}>
                      {inc.status}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                      {inc.provider_name}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface-container-low text-label-sm uppercase">
                      {inc.environment}
                    </span>
                    {inc.release_tag && (
                      <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container text-label-sm">
                        {inc.release_tag}
                      </span>
                    )}
                  </div>
                  <h3 className="font-label text-label-lg text-on-surface break-words">{inc.title}</h3>
                  {inc.message && (
                    <p className="text-body-sm text-on-surface-variant break-words">{inc.message}</p>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-label-sm text-on-surface-variant tabular-nums">
                    <span>Events: {inc.event_count ?? '—'}</span>
                    <span>Affected users: {inc.affected_users ?? '—'}</span>
                    <span>Last seen: {inc.last_seen_at || '—'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {safeLink && (
                    <a
                      href={safeLink}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm text-secondary hover:bg-surface-container-low"
                    >
                      Source
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {inc.linked_task_id ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-success-container text-on-success-container text-label-sm">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Task #{inc.linked_task_id}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={taskBusyId === inc.id}
                      onClick={() => handleCreateTask(inc.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary text-label-sm hover:bg-primary-container disabled:opacity-50"
                    >
                      <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      {taskBusyId === inc.id ? 'Creating...' : 'Create Task'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};

