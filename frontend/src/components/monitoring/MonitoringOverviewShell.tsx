import React from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Database,
  GitBranch,
  Link2,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import type {
  MonitoringEnvironment,
  MonitoringMetricValue,
  MonitoringOverviewPayload,
  MonitoringTimeRange,
} from '../../types/monitoring';

interface MonitoringOverviewShellProps {
  overview: MonitoringOverviewPayload;
  timeRange: MonitoringTimeRange;
  environment: MonitoringEnvironment | 'all';
  onTimeRangeChange: (next: MonitoringTimeRange) => void;
  onEnvironmentChange: (next: MonitoringEnvironment | 'all') => void;
  onGoToIntegrations: () => void;
  onRunCorrelations?: () => void;
  correlating?: boolean;
}

const HEALTH_STYLES: Record<string, { label: string; className: string }> = {
  no_sources: {
    label: 'No connected sources',
    className: 'bg-surface-container-high text-on-surface-variant',
  },
  awaiting_data: {
    label: 'Awaiting real telemetry',
    className: 'bg-warning-container text-on-warning-container',
  },
  healthy: {
    label: 'Healthy',
    className: 'bg-success-container text-on-success-container',
  },
  degraded: {
    label: 'Degraded',
    className: 'bg-warning-container text-on-warning-container',
  },
  critical: {
    label: 'Critical incident open',
    className: 'bg-error-container text-on-error-container',
  },
};

function formatMetric(metric: MonitoringMetricValue | null | undefined, fallbackSuffix = ''): string {
  if (!metric) return 'Unavailable';
  const num = Number.isInteger(metric.value) ? String(metric.value) : metric.value.toFixed(2);
  return `${num}${metric.unit || fallbackSuffix}`;
}

export const MonitoringOverviewShell: React.FC<MonitoringOverviewShellProps> = ({
  overview,
  timeRange,
  environment,
  onTimeRangeChange,
  onEnvironmentChange,
  onGoToIntegrations,
  onRunCorrelations,
  correlating = false,
}) => {
  const healthBadge = HEALTH_STYLES[overview.health_status] ?? HEALTH_STYLES.no_sources;
  const kpiCards = [
    {
      label: 'Uptime',
      value: formatMetric(overview.metrics.uptime_pct, '%'),
      metric: overview.metrics.uptime_pct,
      hint: 'Uptime Kuma (Phase 7)',
      icon: ShieldCheck,
    },
    {
      label: 'Active Users',
      value: overview.product_analytics?.active_users != null
        ? String(overview.product_analytics.active_users)
        : formatMetric(overview.metrics.active_users),
      metric: overview.metrics.active_users,
      hint: 'PostHog (Phase 6)',
      icon: Users,
    },
    {
      label: 'Requests',
      value: formatMetric(overview.metrics.http_requests),
      metric: overview.metrics.http_requests,
      hint: 'Prometheus / OTel (Phase 4–5)',
      icon: Activity,
    },
    {
      label: 'API Latency (p95)',
      value: formatMetric(overview.metrics.api_latency_p95_ms, ' ms'),
      metric: overview.metrics.api_latency_p95_ms,
      hint: 'OTel / Sentry / Prom (Phase 3–5)',
      icon: Zap,
    },
    {
      label: 'Error Rate',
      value: formatMetric(overview.metrics.error_rate_pct, '%'),
      metric: overview.metrics.error_rate_pct,
      hint: 'Sentry / OTel (Phase 3–4)',
      icon: AlertTriangle,
    },
    {
      label: 'CPU / RAM',
      value:
        overview.metrics.cpu_pct || overview.metrics.ram_pct
          ? `${formatMetric(overview.metrics.cpu_pct, '%')} / ${formatMetric(overview.metrics.ram_pct, '%')}`
          : 'Unavailable',
      metric: overview.metrics.cpu_pct ?? overview.metrics.ram_pct,
      hint: 'Prometheus / Cloud / Railway',
      icon: Cpu,
    },
    {
      label: 'DB Latency',
      value: formatMetric(overview.metrics.db_latency_ms, ' ms'),
      metric: overview.metrics.db_latency_ms,
      hint: 'OTel / Tempo (Phase 4–5)',
      icon: Database,
    },
    {
      label: 'Latest Deployment',
      value: overview.latest_deployment ? overview.latest_deployment.status : 'Unavailable',
      metric: null,
      hint: 'GitHub / Vercel / Render / Railway',
      icon: GitBranch,
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Filter & Status Bar */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span className={`px-2.5 py-1 rounded font-label text-label-sm ${healthBadge.className}`}>
            {healthBadge.label}
          </span>
          <span className="text-body-sm text-on-surface-variant">
            {overview.connected_count} connected{' '}
            {overview.connected_count === 1 ? 'source' : 'sources'}
          </span>
          <span className="text-body-sm text-on-surface-variant">
            · Open incidents: <strong className="text-on-surface">{overview.open_incidents_count}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Range</span>
            <select
              aria-label="Monitoring time range"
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
              aria-label="Monitoring environment"
              value={environment}
              onChange={(e) => onEnvironmentChange(e.target.value as MonitoringEnvironment | 'all')}
              className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
            >
              <option value="all">All environments</option>
              <option value="prod">Production</option>
              <option value="staging">Staging</option>
              <option value="dev">Development</option>
            </select>
          </label>
        </div>
      </div>

      {/* Empty state banner when no sources connected */}
      {overview.health_status === 'no_sources' && (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              No monitoring sources connected
            </h2>
            <p className="text-body-sm text-on-surface-variant mt-1">
              {overview.note ||
                'Connect real providers in Integrations to populate uptime, errors, latency, logs, traces, and product analytics. BuildFlow never displays dummy or fabricated metrics.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex items-center justify-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container shrink-0"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Configure Integrations
          </button>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isUnavailable = card.value === 'Unavailable';
          return (
            <div
              key={card.label}
              className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between text-on-surface-variant">
                <span className="font-label text-label-sm">{card.label}</span>
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div
                className={`font-headline text-headline-sm tabular-nums ${
                  isUnavailable ? 'text-on-surface-variant' : 'text-on-surface'
                }`}
              >
                {card.value}
              </div>
              <div className="text-label-sm text-on-surface-variant truncate">
                {card.metric ? (
                  <>
                    Source: {card.metric.provider_code}
                    {card.metric.is_sampled && card.metric.sample_rate != null
                      ? ` · sampled (${Math.round(card.metric.sample_rate * 100)}%)`
                      : ''}
                    {card.metric.recorded_at ? ` · ${card.metric.recorded_at}` : ''}
                  </>
                ) : (
                  card.hint
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Cross-Platform Correlation & Retention Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg">
        <div className="lg:col-span-2 bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-md text-on-surface">
                Cross-Platform Correlation Signals
              </h2>
              <span className="text-label-sm text-on-surface-variant">
                ±{overview.clock_skew_tolerance_seconds}s UTC clock-skew tolerance · correlation only (not proof of causation)
              </span>
            </div>
            {onRunCorrelations && (
              <button
                type="button"
                disabled={correlating}
                onClick={onRunCorrelations}
                className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low disabled:opacity-50"
              >
                {correlating ? 'Analyzing...' : 'Run Correlation'}
              </button>
            )}
          </div>
          {overview.recent_correlations.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">
              No correlations yet. Once deployment, error, latency, and uptime adapters are enabled (Phases 2–8), overlapping events will be correlated with timestamp evidence and sampling metadata — without claiming unproven causation.
            </p>
          ) : (
            <ul className="flex flex-col gap-gutter-sm">
              {overview.recent_correlations.map((c) => (
                <li
                  key={c.id}
                  className="border border-outline-variant rounded p-gutter-md flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-on-surface">{c.title}</span>
                    <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                      {c.confidence}
                    </span>
                  </div>
                  <p className="text-body-sm text-on-surface-variant">{c.evidence_summary}</p>
                  {c.sampling_note && (
                    <p className="text-label-sm text-on-surface-variant">Note: {c.sampling_note}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-on-surface">
            Bounded Telemetry &amp; Security
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            BuildFlow stores normalized aggregates only — it never mirrors entire Prometheus, Loki, or Tempo datasets.
          </p>
          <dl className="grid grid-cols-2 gap-y-1.5 text-body-sm pt-2 border-t border-outline-variant">
            <dt className="text-on-surface-variant">Max log excerpts</dt>
            <dd className="text-right tabular-nums text-on-surface">
              {overview.retention_policy.max_logs}
            </dd>
            <dt className="text-on-surface-variant">Max traces</dt>
            <dd className="text-right tabular-nums text-on-surface">
              {overview.retention_policy.max_traces}
            </dd>
            <dt className="text-on-surface-variant">Points / series</dt>
            <dd className="text-right tabular-nums text-on-surface">
              {overview.retention_policy.max_metric_points_per_series}
            </dd>
            <dt className="text-on-surface-variant">Retention window</dt>
            <dd className="text-right tabular-nums text-on-surface">
              {overview.retention_policy.retention_days} days
            </dd>
          </dl>
        </div>
      </div>
    </div>
  );
};

