import React, { useState } from 'react';
import { Activity, BarChart3, Link2, RefreshCw, Users } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { MonitoringAnalyticsResponse } from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';

interface MonitoringAnalyticsTabProps {
  projectId: number;
  data: MonitoringAnalyticsResponse | null;
  onRefresh: (message: string) => void;
  onGoToIntegrations: () => void;
}

export const MonitoringAnalyticsTab: React.FC<MonitoringAnalyticsTabProps> = ({
  projectId,
  data,
  onRefresh,
  onGoToIntegrations,
}) => {
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const sources = data?.connected_analytics_sources ?? [];
  const latest = data?.latest ?? null;
  const maxEvent = Math.max(...(latest?.top_events.map((e) => e.count) ?? [1]), 1);

  const handleSync = async (connId: number, name: string) => {
    setSyncingId(connId);
    setFeedback(null);
    try {
      const res = await apiClient.syncMonitoringConnection(projectId, connId);
      setFeedback({ ok: res.ok, message: `${name}: ${res.message}` });
      onRefresh(res.ok ? `Synced ${name}` : `${name} sync failed`);
    } catch (err) {
      setFeedback({ ok: false, message: extractErrorMessage(err, `Failed to sync ${name}.`) });
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {sources.length > 0 && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="text-body-sm text-on-surface-variant">
            {latest?.fetched_at
              ? `Last synced (UTC): ${latest.fetched_at} · Window: ${latest.window_label}`
              : 'Connected — click Sync to pull real PostHog HogQL analytics.'}
          </div>
          <div className="flex flex-wrap gap-2">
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
      )}

      {feedback && (
        <div
          className={`rounded-lg border px-gutter-lg py-gutter-md text-body-sm ${
            feedback.ok
              ? 'bg-success-container/50 border-success/30 text-on-success-container'
              : 'bg-error-container/50 border-error/30 text-on-error-container'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {sources.length === 0 ? (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              No product analytics source connected
            </h2>
            <p className="text-body-sm text-on-surface-variant mt-1">
              Connect PostHog (Personal API Key with read-only <code>query:read</code> scope and numeric Project ID) to inspect real visitors, active users, sessions, and top events.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md shrink-0"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Configure Integrations
          </button>
        </div>
      ) : !latest ? (
        <div className="bg-surface-container-lowest border border-dashed border-outline-variant rounded-lg p-gutter-xl text-center text-body-sm text-on-surface-variant">
          No PostHog snapshots synced yet. Click <strong>Sync PostHog</strong> above to fetch real product analytics.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
            {[
              { label: 'Visitors (24h)', value: latest.visitors, icon: Users },
              { label: 'Active Users (24h)', value: latest.active_users, icon: Users },
              { label: 'Sessions (24h)', value: latest.sessions, icon: Activity },
              { label: 'Total Events (24h)', value: latest.total_events, icon: BarChart3 },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between text-on-surface-variant text-label-sm">
                    <span>{card.label}</span>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="font-headline text-headline-sm tabular-nums text-on-surface">
                    {card.value != null ? card.value.toLocaleString() : 'Unavailable'}
                  </div>
                </div>
              );
            })}
          </div>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-on-surface">Top Events (7d)</h2>
            {latest.top_events.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">No events returned in the 7-day window.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {latest.top_events.map((ev) => {
                  const pct = Math.max(4, Math.round((ev.count / maxEvent) * 100));
                  return (
                    <div key={ev.event} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-body-sm">
                      <span className="md:col-span-4 font-mono text-xs truncate text-on-surface">{ev.event}</span>
                      <div className="md:col-span-6 h-2.5 bg-surface-container-high rounded overflow-hidden">
                        <div className="h-full bg-primary rounded" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="md:col-span-2 text-right tabular-nums text-label-sm text-on-surface-variant">
                        {ev.count.toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

