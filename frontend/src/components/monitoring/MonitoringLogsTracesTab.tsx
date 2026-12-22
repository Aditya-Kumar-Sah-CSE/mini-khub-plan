import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Clock, Link2, Search } from 'lucide-react';
import type {
  MonitoringEnvironment,
  MonitoringLogsResponse,
  MonitoringTimeRange,
  MonitoringTracesResponse,
} from '../../types/monitoring';

interface MonitoringLogsTracesTabProps {
  logs: MonitoringLogsResponse | null;
  traces: MonitoringTracesResponse | null;
  timeRange: MonitoringTimeRange;
  environment: MonitoringEnvironment | 'all';
  logLevel: string;
  traceIdFilter: string;
  logSearch: string;
  errorsOnly: boolean;
  onTimeRangeChange: (next: MonitoringTimeRange) => void;
  onEnvironmentChange: (next: MonitoringEnvironment | 'all') => void;
  onLogLevelChange: (next: string) => void;
  onTraceIdFilterChange: (next: string) => void;
  onLogSearchChange: (next: string) => void;
  onErrorsOnlyChange: (next: boolean) => void;
  onGoToIntegrations: () => void;
}

const LEVEL_CLS: Record<string, string> = {
  fatal: 'bg-error-container text-on-error-container',
  error: 'bg-error-container/80 text-on-error-container',
  warn: 'bg-warning-container text-on-warning-container',
  info: 'bg-secondary-container text-on-secondary-container',
  debug: 'bg-surface-container-high text-on-surface-variant',
};

export const MonitoringLogsTracesTab: React.FC<MonitoringLogsTracesTabProps> = ({
  logs,
  traces,
  timeRange,
  environment,
  logLevel,
  traceIdFilter,
  logSearch,
  errorsOnly,
  onTimeRangeChange,
  onEnvironmentChange,
  onLogLevelChange,
  onTraceIdFilterChange,
  onLogSearchChange,
  onErrorsOnlyChange,
  onGoToIntegrations,
}) => {
  const [subView, setSubView] = useState<'traces' | 'logs'>('traces');
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);

  const traceItems = traces?.items ?? [];
  const logItems = logs?.items ?? [];

  const handleInspectTraceLogs = (tid: string) => {
    onTraceIdFilterChange(tid);
    setSubView('logs');
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Sub-view & Filter Bar */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('traces')}
            className={`px-gutter-md py-1.5 rounded font-label text-label-sm ${
              subView === 'traces'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            Distributed Traces ({traces?.total ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSubView('logs')}
            className={`px-gutter-md py-1.5 rounded font-label text-label-sm ${
              subView === 'logs'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            Logs ({logs?.total ?? 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Range</span>
            <select
              aria-label="Telemetry time range"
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
              aria-label="Telemetry environment"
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
          {subView === 'traces' ? (
            <label className="inline-flex items-center gap-1.5 text-label-sm text-on-surface">
              <input
                type="checkbox"
                checked={errorsOnly}
                onChange={(e) => onErrorsOnlyChange(e.target.checked)}
              />
              Errors only
            </label>
          ) : (
            <>
              <select
                aria-label="Log level filter"
                value={logLevel}
                onChange={(e) => onLogLevelChange(e.target.value)}
                className="rounded border border-outline-variant bg-surface-container-lowest px-2 py-1 text-label-sm text-on-surface"
              >
                <option value="all">All levels</option>
                <option value="error">Error</option>
                <option value="warn">Warn</option>
                <option value="info">Info</option>
                <option value="debug">Debug</option>
              </select>
              <label className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-1 bg-surface-container-lowest">
                <Search className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search logs"
                  value={logSearch}
                  onChange={(e) => onLogSearchChange(e.target.value)}
                  placeholder="Search message..."
                  className="text-label-sm bg-transparent outline-none w-32"
                />
              </label>
              {traceIdFilter && (
                <button
                  type="button"
                  onClick={() => onTraceIdFilterChange('')}
                  className="px-2 py-1 rounded bg-secondary-container text-on-secondary-container text-label-sm"
                >
                  Trace: {traceIdFilter.slice(0, 8)}… ×
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Honest OTLP info card when empty */}
      {subView === 'traces' && traceItems.length === 0 && (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-title-md text-on-surface">
              No distributed traces received yet
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Export OpenTelemetry spans via <strong>OTLP/HTTP JSON</strong> to{' '}
              <code className="px-1.5 py-0.5 rounded bg-surface-container-lowest border border-outline-variant text-xs">
                /api/v1/monitoring/ingest/otel/&lt;token&gt;/v1/traces
              </code>
              . Bounded up to 200 traces/project with PII scrubbing &amp; sampling metadata preserved.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md shrink-0"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Manage OTLP Token
          </button>
        </div>
      )}

      {subView === 'logs' && logItems.length === 0 && (
        <div className="bg-surface-container-low border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-title-md text-on-surface">
              No log excerpts received yet
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Export OpenTelemetry logs via <strong>OTLP/HTTP JSON</strong> to{' '}
              <code className="px-1.5 py-0.5 rounded bg-surface-container-lowest border border-outline-variant text-xs">
                /api/v1/monitoring/ingest/otel/&lt;token&gt;/v1/logs
              </code>
              . Secrets/Authorization headers are scrubbed before storage (max 500 logs/project).
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToIntegrations}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md shrink-0"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Manage OTLP Token
          </button>
        </div>
      )}

      {/* Traces list with expandable span waterfall */}
      {subView === 'traces' && traceItems.length > 0 && (
        <div className="flex flex-col gap-gutter-sm">
          {traceItems.map((tr) => {
            const isOpen = expandedTraceId === tr.trace_id;
            const maxSpan = Math.max(
              tr.duration_ms ?? 1,
              ...tr.spans.map((s) => s.duration_ms ?? 0),
              1
            );
            return (
              <div
                key={tr.id}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden"
              >
                <div className="p-gutter-md flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedTraceId(isOpen ? null : tr.trace_id)}
                    className="flex items-center gap-2 text-left min-w-0"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-label text-label-md text-on-surface">
                          {tr.http_method ? `${tr.http_method} ` : ''}
                          {tr.http_route || tr.root_span_name || 'Trace'}
                        </span>
                        {tr.is_error && (
                          <span className="px-2 py-0.5 rounded bg-error-container text-on-error-container text-label-sm">
                            Error{tr.http_status ? ` ${tr.http_status}` : ''}
                          </span>
                        )}
                        {tr.sample_rate != null && (
                          <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                            sampled {Math.round(tr.sample_rate * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-label-sm text-on-surface-variant font-mono">
                        {tr.trace_id.slice(0, 16)} · {tr.service_name || tr.provider_code} · {tr.span_count} spans · {tr.started_at}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-3 text-label-sm tabular-nums shrink-0">
                    <span>
                      Total: <strong>{tr.duration_ms != null ? `${tr.duration_ms} ms` : '—'}</strong>
                    </span>
                    {tr.db_duration_ms != null && (
                      <span>
                        DB: <strong>{tr.db_duration_ms} ms</strong>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleInspectTraceLogs(tr.trace_id)}
                      className="text-secondary hover:underline"
                    >
                      View logs
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-outline-variant bg-surface-container-low p-gutter-md flex flex-col gap-2">
                    {tr.spans.map((sp) => {
                      const pct = Math.max(4, Math.round(((sp.duration_ms ?? 0) / maxSpan) * 100));
                      return (
                        <div key={sp.span_id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-label-sm">
                          <div className="md:col-span-5 truncate text-on-surface">
                            {sp.is_db ? '[DB] ' : ''}
                            {sp.name}
                          </div>
                          <div className="md:col-span-5">
                            <div className="h-2.5 w-full rounded bg-surface-container-high overflow-hidden">
                              <div
                                className={`h-full rounded ${
                                  sp.is_error
                                    ? 'bg-error'
                                    : sp.is_db
                                      ? 'bg-secondary'
                                      : 'bg-primary'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                          <div className="md:col-span-2 text-right tabular-nums text-on-surface-variant">
                            {sp.duration_ms != null ? `${sp.duration_ms} ms` : '—'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Logs table */}
      {subView === 'logs' && logItems.length > 0 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-low text-label-sm text-on-surface-variant">
                  <th className="py-2 px-4">Timestamp (UTC)</th>
                  <th className="py-2 px-4">Level</th>
                  <th className="py-2 px-4">Service</th>
                  <th className="py-2 px-4">Message</th>
                  <th className="py-2 px-4">Trace</th>
                </tr>
              </thead>
              <tbody className="text-body-sm">
                {logItems.map((lg) => (
                  <tr key={lg.id} className="border-b border-outline-variant last:border-none align-top">
                    <td className="py-2 px-4 whitespace-nowrap tabular-nums text-label-sm text-on-surface-variant">
                      {lg.logged_at || '—'}
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded uppercase text-label-sm ${LEVEL_CLS[lg.level] ?? LEVEL_CLS.info}`}>
                        {lg.level}
                      </span>
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap text-label-sm text-on-surface-variant">
                      {lg.service_name || lg.provider_code}
                    </td>
                    <td className="py-2 px-4 text-label-sm text-on-surface break-words font-mono">
                      {lg.message}
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap font-mono text-xs text-on-surface-variant">
                      {lg.trace_id ? (
                        <button
                          type="button"
                          onClick={() => onTraceIdFilterChange(lg.trace_id || '')}
                          className="text-secondary hover:underline"
                        >
                          {lg.trace_id.slice(0, 10)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

