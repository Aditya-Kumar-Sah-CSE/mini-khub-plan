import React, { useState } from 'react';
import { Clock, ExternalLink, GitBranch, GitCommitHorizontal, Link2, RefreshCw } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  MonitoringDeploymentsResponse,
  MonitoringEnvironment,
  MonitoringTimeRange,
} from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';

interface MonitoringDeploymentsTabProps {
  projectId: number;
  data: MonitoringDeploymentsResponse | null;
  timeRange: MonitoringTimeRange;
  environment: MonitoringEnvironment | 'all';
  providerFilter: string;
  onTimeRangeChange: (next: MonitoringTimeRange) => void;
  onEnvironmentChange: (next: MonitoringEnvironment | 'all') => void;
  onProviderFilterChange: (next: string) => void;
  onRefresh: (message: string) => void;
  onGoToIntegrations: () => void;
}

const DEPLOY_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  ready: { label: 'Ready', cls: 'bg-success-container text-on-success-container' },
  failed: { label: 'Failed', cls: 'bg-error-container text-on-error-container' },
  building: { label: 'Building', cls: 'bg-warning-container text-on-warning-container' },
  queued: { label: 'Queued', cls: 'bg-surface-container-high text-on-surface-variant' },
  cancelled: { label: 'Cancelled', cls: 'bg-surface-container-high text-on-surface-variant' },
  unknown: { label: 'Unknown', cls: 'bg-surface-container-high text-on-surface-variant' },
};

function formatDuration(seconds: number | null): string {
  if (seconds == null || seconds < 0) return '—';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export const MonitoringDeploymentsTab: React.FC<MonitoringDeploymentsTabProps> = ({
  projectId,
  data,
  timeRange,
  environment,
  providerFilter,
  onTimeRangeChange,
  onEnvironmentChange,
  onProviderFilterChange,
  onRefresh,
  onGoToIntegrations,
}) => {
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    ok: boolean;
    message: string;
    unavailable?: string[];
  } | null>(null);

  const sources = data?.connected_deploy_sources ?? [];
  const items = data?.items ?? [];

  const handleSync = async (connId: number, displayName: string) => {
    setSyncingId(connId);
    setSyncFeedback(null);
    try {
      const res = await apiClient.syncMonitoringConnection(projectId, connId);
      setSyncFeedback({
        ok: res.ok,
        message: `${displayName}: ${res.message}`,
        unavailable: res.unavailable_reasons,
      });
      onRefresh(res.ok ? `Synced ${displayName}` : `${displayName} sync reported an issue`);
    } catch (err) {
      setSyncFeedback({
        ok: false,
        message: extractErrorMessage(err, `Failed to sync ${displayName}.`),
      });
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Filter & Sync Sources Bar */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Range</span>
            <select
              aria-label="Deployments time range"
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
              aria-label="Deployments environment"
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
            <span>Provider</span>
            <select
              aria-label="Deployments provider"
              value={providerFilter}
              onChange={(e) => onProviderFilterChange(e.target.value)}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="all">All providers</option>
              <option value="github">GitHub</option>
              <option value="vercel">Vercel</option>
              <option value="render">Render</option>
              <option value="railway">Railway</option>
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

      {syncFeedback && (
        <div
          className={`rounded-lg border px-gutter-lg py-gutter-md text-body-sm flex flex-col gap-1 ${
            syncFeedback.ok
              ? 'bg-success-container/50 border-success/30 text-on-success-container'
              : 'bg-error-container/50 border-error/30 text-on-error-container'
          }`}
        >
          <span>{syncFeedback.message}</span>
          {syncFeedback.unavailable && syncFeedback.unavailable.length > 0 && (
            <span className="text-label-sm opacity-90">
              Limitations: {syncFeedback.unavailable.join(' ')}
            </span>
          )}
        </div>
      )}

      {/* Honest Empty States */}
      {sources.length === 0 ? (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              No deployment sources connected
            </h2>
            <p className="text-body-sm text-on-surface-variant mt-1">
              Connect GitHub, Vercel, Render, or Railway (read-only tokens) in Integrations to view real deployment history, commit SHAs, and build durations.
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
          No deployments recorded in the selected window yet. Click <strong>Sync</strong> above to pull real deployments from your connected provider APIs.
        </div>
      ) : (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
          <div className="px-gutter-lg py-gutter-md border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-headline text-title-md text-on-surface">
              Deployment History ({data?.total ?? items.length})
            </h2>
            <span className="text-label-sm text-on-surface-variant">
              Bounded up to 200 deployments per connection · UTC timestamps
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-low text-label-sm text-on-surface-variant">
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Environment</th>
                  <th className="py-2.5 px-4">Commit / Release</th>
                  <th className="py-2.5 px-4">Duration</th>
                  <th className="py-2.5 px-4">Deployed (UTC)</th>
                  <th className="py-2.5 px-4">Link</th>
                </tr>
              </thead>
              <tbody className="text-body-sm">
                {items.map((dep) => {
                  const st = DEPLOY_STATUS_STYLE[dep.status] ?? DEPLOY_STATUS_STYLE.unknown;
                  const safeLink =
                    dep.url && dep.url.startsWith('https://')
                      ? dep.url
                      : dep.raw_source_url && dep.raw_source_url.startsWith('https://')
                        ? dep.raw_source_url
                        : null;
                  return (
                    <tr
                      key={dep.id}
                      className="border-b border-outline-variant last:border-none hover:bg-surface-container-low/50 align-top"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-label text-label-md text-on-surface">{dep.provider_name}</div>
                        {dep.service_name && (
                          <div className="text-label-sm text-on-surface-variant">{dep.service_name}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-label-sm ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 uppercase text-label-sm text-on-surface-variant whitespace-nowrap">
                        {dep.environment}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {dep.commit_sha && (
                            <span className="inline-flex items-center gap-1 font-mono text-xs bg-surface-container-high px-1.5 py-0.5 rounded">
                              <GitCommitHorizontal className="w-3 h-3" aria-hidden="true" />
                              {dep.commit_sha.slice(0, 7)}
                            </span>
                          )}
                          {dep.branch && (
                            <span className="inline-flex items-center gap-1 text-label-sm text-on-surface-variant">
                              <GitBranch className="w-3 h-3" aria-hidden="true" />
                              {dep.branch}
                            </span>
                          )}
                          {dep.release_tag && (
                            <span className="px-1.5 py-0.5 rounded bg-secondary-container text-on-secondary-container text-label-sm">
                              {dep.release_tag}
                            </span>
                          )}
                        </div>
                        {dep.commit_message && (
                          <div className="text-label-sm text-on-surface-variant mt-0.5 line-clamp-1">
                            {dep.commit_message}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap text-label-sm">
                        {formatDuration(dep.duration_seconds)}
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap text-label-sm text-on-surface-variant">
                        {dep.deployed_at || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {safeLink ? (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-label-sm text-secondary hover:underline"
                          >
                            View
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

