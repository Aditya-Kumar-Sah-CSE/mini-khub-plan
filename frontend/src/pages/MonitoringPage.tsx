import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { MonitoringDeploymentsTab } from '../components/monitoring/MonitoringDeploymentsTab';
import { MonitoringIncidentsTab } from '../components/monitoring/MonitoringIncidentsTab';
import { MonitoringIntegrationsTab } from '../components/monitoring/MonitoringIntegrationsTab';
import { MonitoringLogsTracesTab } from '../components/monitoring/MonitoringLogsTracesTab';
import { MonitoringOverviewShell } from '../components/monitoring/MonitoringOverviewShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { apiClient } from '../services/apiClient';
import type { ProjectDetail } from '../types/buildflow';
import type {
  MonitoringCapabilitiesPayload,
  MonitoringConnection,
  MonitoringDeploymentsResponse,
  MonitoringEnvironment,
  MonitoringIncidentsResponse,
  MonitoringLogsResponse,
  MonitoringOverviewPayload,
  MonitoringTimeRange,
  MonitoringTracesResponse,
} from '../types/monitoring';
import { extractErrorMessage } from '../utils/format';

type MonitoringSubTab = 'overview' | 'integrations' | 'deployments' | 'incidents' | 'logs' | 'analytics';

const PENDING_TABS: Record<
  Exclude<MonitoringSubTab, 'overview' | 'integrations' | 'deployments' | 'incidents' | 'logs'>,
  { title: string; phase: string; description: string }
> = {
  analytics: {
    title: 'Product Analytics',
    phase: 'Phase 6',
    description:
      'Real visitors, active users, sessions, events, and retention via read-only PostHog HogQL queries arrive in Phase 6.',
  },
};

export const MonitoringPage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const pid = Number(projectId);

  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [capabilities, setCapabilities] = useState<MonitoringCapabilitiesPayload | null>(null);
  const [connections, setConnections] = useState<MonitoringConnection[]>([]);
  const [overview, setOverview] = useState<MonitoringOverviewPayload | null>(null);
  const [deployments, setDeployments] = useState<MonitoringDeploymentsResponse | null>(null);
  const [incidents, setIncidents] = useState<MonitoringIncidentsResponse | null>(null);
  const [logsData, setLogsData] = useState<MonitoringLogsResponse | null>(null);
  const [tracesData, setTracesData] = useState<MonitoringTracesResponse | null>(null);
  const [deployProviderFilter, setDeployProviderFilter] = useState<string>('all');
  const [incidentStatusFilter, setIncidentStatusFilter] = useState<string>('all');
  const [incidentSeverityFilter, setIncidentSeverityFilter] = useState<string>('all');
  const [logLevel, setLogLevel] = useState<string>('all');
  const [traceIdFilter, setTraceIdFilter] = useState<string>('');
  const [logSearch, setLogSearch] = useState<string>('');
  const [errorsOnlyTraces, setErrorsOnlyTraces] = useState<boolean>(false);
  const [timeRange, setTimeRange] = useState<MonitoringTimeRange>('24h');
  const [environment, setEnvironment] = useState<MonitoringEnvironment | 'all'>('all');
  const [activeTab, setActiveTab] = useState<MonitoringSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const loadAll = useCallback(
    async (
      range: MonitoringTimeRange = timeRange,
      env: MonitoringEnvironment | 'all' = environment,
      provider: string = deployProviderFilter,
      incStatus: string = incidentStatusFilter,
      incSeverity: string = incidentSeverityFilter
    ) => {
      if (!pid) return;
      setLoading(true);
      setError(null);
      try {
        const [detail, caps, conns, ov, deps, incs, lg, tr] = await Promise.all([
          apiClient.getProjectDetail(pid),
          apiClient.getMonitoringCapabilities(),
          apiClient.listMonitoringConnections(pid),
          apiClient.getMonitoringOverview(pid, { range, env }),
          apiClient.listMonitoringDeployments(pid, { range, env, provider }),
          apiClient.listMonitoringIncidents(pid, {
            range,
            env,
            status: incStatus,
            severity: incSeverity,
          }),
          apiClient.listMonitoringLogs(pid, {
            range,
            env,
            level: logLevel,
            trace_id: traceIdFilter,
            search: logSearch,
          }),
          apiClient.listMonitoringTraces(pid, {
            range,
            env,
            errors_only: errorsOnlyTraces,
          }),
        ]);
        setProjectDetail(detail);
        setCapabilities(caps);
        setConnections(conns.items);
        setOverview(ov);
        setDeployments(deps);
        setIncidents(incs);
        setLogsData(lg);
        setTracesData(tr);
      } catch (err) {
        setError(extractErrorMessage(err, 'Unable to load monitoring workspace.'));
      } finally {
        setLoading(false);
      }
    },
    [
      pid,
      timeRange,
      environment,
      deployProviderFilter,
      incidentStatusFilter,
      incidentSeverityFilter,
      logLevel,
      traceIdFilter,
      logSearch,
      errorsOnlyTraces,
    ]
  );

  useEffect(() => {
    if (!pid) return;
    let active = true;
    Promise.all([
      apiClient.getProjectDetail(pid),
      apiClient.getMonitoringCapabilities(),
      apiClient.listMonitoringConnections(pid),
      apiClient.getMonitoringOverview(pid, { range: timeRange, env: environment }),
      apiClient.listMonitoringDeployments(pid, {
        range: timeRange,
        env: environment,
        provider: deployProviderFilter,
      }),
      apiClient.listMonitoringIncidents(pid, {
        range: timeRange,
        env: environment,
        status: incidentStatusFilter,
        severity: incidentSeverityFilter,
      }),
      apiClient.listMonitoringLogs(pid, {
        range: timeRange,
        env: environment,
        level: logLevel,
        trace_id: traceIdFilter,
        search: logSearch,
      }),
      apiClient.listMonitoringTraces(pid, {
        range: timeRange,
        env: environment,
        errors_only: errorsOnlyTraces,
      }),
    ])
      .then(([detail, caps, conns, ov, deps, incs, lg, tr]) => {
        if (!active) return;
        setProjectDetail(detail);
        setCapabilities(caps);
        setConnections(conns.items);
        setOverview(ov);
        setDeployments(deps);
        setIncidents(incs);
        setLogsData(lg);
        setTracesData(tr);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load monitoring workspace.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    pid,
    timeRange,
    environment,
    deployProviderFilter,
    incidentStatusFilter,
    incidentSeverityFilter,
    logLevel,
    traceIdFilter,
    logSearch,
    errorsOnlyTraces,
  ]);

  const tabs: Array<{ id: MonitoringSubTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'integrations', label: `Integrations (${connections.length})` },
    { id: 'deployments', label: `Deployments (${deployments?.total ?? 0})` },
    { id: 'incidents', label: `Incidents (${incidents?.open_count ?? 0})` },
    { id: 'logs', label: `Logs & Traces (${(tracesData?.total ?? 0) + (logsData?.total ?? 0)})` },
    { id: 'analytics', label: 'Product Analytics' },
  ];

  const pendingMeta = activeTab === 'analytics' ? PENDING_TABS.analytics : null;

  return (
    <WorkspaceShell>
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
          onBudgetSynced={() => {
            setToast('Project budget synced with active features.');
            loadAll();
          }}
        />
      )}

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">
            Unified Monitoring &amp; Observability
          </h1>
          <p className="text-body-sm text-on-surface-variant">
            Real source-backed telemetry, encrypted provider connections, and bounded retention — zero fabricated analytics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Refresh
        </button>
      </section>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error || !overview || !capabilities ? (
        <ErrorBanner message={error || 'Unable to load monitoring workspace.'} onRetry={() => loadAll()} />
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Monitoring sections"
            className="flex items-center gap-1 overflow-x-auto border-b border-outline-variant pb-1"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-gutter-md py-gutter-sm rounded-t font-label text-label-sm whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'overview' && (
            <MonitoringOverviewShell
              overview={overview}
              timeRange={timeRange}
              environment={environment}
              onTimeRangeChange={setTimeRange}
              onEnvironmentChange={setEnvironment}
              onGoToIntegrations={() => setActiveTab('integrations')}
            />
          )}

          {activeTab === 'integrations' && (
            <MonitoringIntegrationsTab
              projectId={pid}
              capabilities={capabilities}
              connections={connections}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
            />
          )}

          {activeTab === 'deployments' && (
            <MonitoringDeploymentsTab
              projectId={pid}
              data={deployments}
              timeRange={timeRange}
              environment={environment}
              providerFilter={deployProviderFilter}
              onTimeRangeChange={setTimeRange}
              onEnvironmentChange={setEnvironment}
              onProviderFilterChange={setDeployProviderFilter}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
              onGoToIntegrations={() => setActiveTab('integrations')}
            />
          )}

          {activeTab === 'incidents' && (
            <MonitoringIncidentsTab
              projectId={pid}
              data={incidents}
              timeRange={timeRange}
              environment={environment}
              statusFilter={incidentStatusFilter}
              severityFilter={incidentSeverityFilter}
              onTimeRangeChange={setTimeRange}
              onEnvironmentChange={setEnvironment}
              onStatusFilterChange={setIncidentStatusFilter}
              onSeverityFilterChange={setIncidentSeverityFilter}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
              onGoToIntegrations={() => setActiveTab('integrations')}
            />
          )}

          {activeTab === 'logs' && (
            <MonitoringLogsTracesTab
              logs={logsData}
              traces={tracesData}
              timeRange={timeRange}
              environment={environment}
              logLevel={logLevel}
              traceIdFilter={traceIdFilter}
              logSearch={logSearch}
              errorsOnly={errorsOnlyTraces}
              onTimeRangeChange={setTimeRange}
              onEnvironmentChange={setEnvironment}
              onLogLevelChange={setLogLevel}
              onTraceIdFilterChange={setTraceIdFilter}
              onLogSearchChange={setLogSearch}
              onErrorsOnlyChange={setErrorsOnlyTraces}
              onGoToIntegrations={() => setActiveTab('integrations')}
            />
          )}

          {pendingMeta && (
            <div className="bg-surface-container-lowest border border-dashed border-outline-variant rounded-lg p-gutter-xl flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-title-md text-on-surface">{pendingMeta.title}</h2>
                <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                  {pendingMeta.phase}
                </span>
              </div>
              <p className="text-body-sm text-on-surface-variant">{pendingMeta.description}</p>
              <div>
                <button
                  type="button"
                  onClick={() => setActiveTab('integrations')}
                  className="text-label-sm text-secondary hover:underline"
                >
                  Pre-configure provider credentials in Integrations →
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={() => loadAll()}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={() => loadAll()}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

