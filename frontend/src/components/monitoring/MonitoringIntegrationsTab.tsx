import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { API_BASE_URL, apiClient } from '../../services/apiClient';
import type {
  GrafanaDashboardSummary,
  MonitoringCapabilitiesPayload,
  MonitoringConnection,
  MonitoringProviderCapability,
  MonitoringProviderGroup,
} from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';
import { Modal } from '../common/Modal';
import { ConnectionWizardModal } from './ConnectionWizardModal';
import { ProviderIcon } from './providerIcons';

interface MonitoringIntegrationsTabProps {
  projectId: number;
  capabilities: MonitoringCapabilitiesPayload;
  connections: MonitoringConnection[];
  onRefresh: (message: string) => void;
}

const SYNC_SUPPORTED_CODES = new Set([
  'github',
  'vercel',
  'render',
  'railway',
  'sentry',
  'grafana_cloud',
  'prometheus',
  'loki',
  'tempo',
  'posthog',
  'uptime_kuma',
]);

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  connected: { label: 'Connected', cls: 'bg-success-container text-on-success-container' },
  pending_verification: {
    label: 'Pending Verification',
    cls: 'bg-warning-container text-on-warning-container',
  },
  configured: { label: 'Ready to Sync', cls: 'bg-secondary-container text-on-secondary-container' },
  pending_phase: {
    label: 'Pending Setup',
    cls: 'bg-warning-container text-on-warning-container',
  },
  not_configured: {
    label: 'Not Connected',
    cls: 'bg-surface-container-high text-on-surface-variant',
  },
  error: { label: 'Error', cls: 'bg-error-container text-on-error-container' },
};

const FALLBACK_GROUPS: MonitoringProviderGroup[] = [
  { id: 'source_deploy', label: 'Source Control & Deployment', description: '', order: 1 },
  { id: 'errors', label: 'Error Monitoring', description: '', order: 2 },
  { id: 'observability', label: 'Observability', description: '', order: 3 },
  { id: 'analytics', label: 'Product Analytics', description: '', order: 4 },
  { id: 'uptime', label: 'Uptime Monitoring', description: '', order: 5 },
  { id: 'cloud', label: 'Cloud Monitoring', description: '', order: 6 },
];

export const MonitoringIntegrationsTab: React.FC<MonitoringIntegrationsTabProps> = ({
  projectId,
  capabilities,
  connections,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('all');
  const [wizardProvider, setWizardProvider] = useState<MonitoringProviderCapability | null>(null);
  const [editingConn, setEditingConn] = useState<MonitoringConnection | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<MonitoringConnection | null>(null);
  const [oneTimeToken, setOneTimeToken] = useState<{ label: string; token: string; serviceName?: string | null } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [grafanaList, setGrafanaList] = useState<{
    connName: string;
    items: GrafanaDashboardSummary[];
  } | null>(null);

  const groups = useMemo(() => {
    const raw = capabilities.groups && capabilities.groups.length > 0 ? capabilities.groups : FALLBACK_GROUPS;
    return [...raw].sort((a, b) => a.order - b.order);
  }, [capabilities.groups]);

  const connectionsByProvider = useMemo(() => {
    const map = new Map<string, MonitoringConnection[]>();
    for (const c of connections) {
      const list = map.get(c.provider_code) ?? [];
      list.push(c);
      map.set(c.provider_code, list);
    }
    return map;
  }, [connections]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups
      .filter((g) => activeGroup === 'all' || g.id === activeGroup)
      .map((g) => {
        const items = capabilities.providers.filter((p) => {
          const gid = p.group_id || p.wizard?.group_id || 'observability';
          if (gid !== g.id) return false;
          if (!q) return true;
          return (
            p.name.toLowerCase().includes(q) ||
            (p.short_description || p.notes || '').toLowerCase().includes(q) ||
            p.available_metrics.some((m) => m.toLowerCase().includes(q))
          );
        });
        return { ...g, providers: items };
      })
      .filter((g) => g.providers.length > 0);
  }, [groups, capabilities.providers, activeGroup, search]);

  const openWizardForCreate = (provider: MonitoringProviderCapability) => {
    setEditingConn(null);
    setWizardProvider(provider);
  };

  const openWizardForEdit = (conn: MonitoringConnection) => {
    const provider = capabilities.providers.find((p) => p.provider_code === conn.provider_code);
    if (!provider) return;
    setEditingConn(conn);
    setWizardProvider(provider);
  };

  const handleWizardSaved = (conn: MonitoringConnection, isEdit: boolean) => {
    setWizardProvider(null);
    setEditingConn(null);
    if (conn.newly_generated_ingest_token) {
      setOneTimeToken({
        label: conn.display_name,
        token: conn.newly_generated_ingest_token,
        serviceName: conn.service_name,
      });
    }
    onRefresh(
      isEdit
        ? `Updated ${conn.display_name}.`
        : conn.status === 'connected'
          ? `Verified & connected ${conn.display_name}.`
          : `Saved ${conn.display_name} (${STATUS_BADGE[conn.status]?.label ?? conn.status}).`
    );
  };

  const handleTest = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    setActionMessage(null);
    try {
      const res = await apiClient.testMonitoringConnection(projectId, conn.id);
      setActionMessage({ ok: res.ok, text: `${conn.display_name}: ${res.message}` });
      onRefresh(res.ok ? `Checked ${conn.display_name}` : `${conn.display_name} needs attention`);
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Connection check failed.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSync = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    setActionMessage(null);
    try {
      const res = await apiClient.syncMonitoringConnection(projectId, conn.id);
      const extra =
        res.unavailable_reasons.length > 0 ? ` (${res.unavailable_reasons.join(' ')})` : '';
      setActionMessage({ ok: res.ok, text: `${conn.display_name}: ${res.message}${extra}` });
      onRefresh(res.ok ? `Synced ${conn.display_name}` : `${conn.display_name} sync failed`);
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Sync failed.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleBrowseGrafana = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    setActionMessage(null);
    try {
      const res = await apiClient.listGrafanaDashboards(projectId, conn.id);
      setGrafanaList({ connName: conn.display_name, items: res.items });
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Unable to load Grafana dashboards.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRotateToken = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    try {
      const updated = await apiClient.rotateOtelIngestToken(projectId, conn.id);
      if (updated.newly_generated_ingest_token) {
        setOneTimeToken({
          label: `${updated.display_name} (rotated)`,
          token: updated.newly_generated_ingest_token,
          serviceName: updated.service_name,
        });
      }
      onRefresh(`Rotated OTLP ingest token for ${conn.display_name}.`);
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Failed to rotate token.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRevokeToken = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    try {
      await apiClient.revokeOtelIngestToken(projectId, conn.id);
      setOneTimeToken(null);
      onRefresh(`Revoked OTLP ingest token for ${conn.display_name}.`);
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Failed to revoke token.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const confirmDisconnect = async () => {
    if (!disconnectTarget) return;
    const target = disconnectTarget;
    setDisconnectTarget(null);
    setActionBusyId(target.id);
    try {
      await apiClient.deleteMonitoringConnection(projectId, target.id);
      onRefresh(`Disconnected ${target.display_name}.`);
    } catch (err) {
      setActionMessage({ ok: false, text: extractErrorMessage(err, 'Failed to disconnect service.') });
    } finally {
      setActionBusyId(null);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setActionMessage({ ok: true, text: `${label} copied to clipboard.` });
    } catch {
      setActionMessage({ ok: false, text: `Unable to copy automatically — copy ${label} manually.` });
    }
  };

  const otelEndpoint = oneTimeToken
    ? `${API_BASE_URL}/monitoring/ingest/otel/${oneTimeToken.token}/v1`
    : '';
  const otelEnvSnippet = oneTimeToken
    ? [
        `OTEL_SERVICE_NAME=${oneTimeToken.serviceName || 'my-app'}`,
        'OTEL_EXPORTER_OTLP_PROTOCOL=http/json',
        `OTEL_EXPORTER_OTLP_ENDPOINT=${otelEndpoint}`,
      ].join('\n')
    : '';

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* One-time OTLP Ingest Token & Env Var Snippet */}
      {oneTimeToken && (
        <div className="bg-warning-container/70 text-on-warning-container border border-warning/30 rounded-lg p-gutter-lg flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-label text-label-md">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              One-Time OTLP Ingest Token — {oneTimeToken.label}
            </div>
            <button type="button" onClick={() => setOneTimeToken(null)} className="text-label-sm underline">
              Dismiss
            </button>
          </div>
          <p className="text-body-sm">
            Copy now — BuildFlow stores only the SHA-256 hash and will never show this token again.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="px-2.5 py-1.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant text-xs break-all">
              {oneTimeToken.token}
            </code>
            <button
              type="button"
              onClick={() => copyText(oneTimeToken.token, 'OTLP token')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary text-label-sm"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copy Token
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-label-sm font-medium">Environment Variables (OTLP/HTTP JSON)</span>
              <button
                type="button"
                onClick={() => copyText(otelEnvSnippet, 'Environment snippet')}
                className="text-label-sm underline"
              >
                Copy snippet
              </button>
            </div>
            <pre className="p-2.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant text-xs overflow-x-auto">
              {otelEnvSnippet}
            </pre>
          </div>
        </div>
      )}

      {actionMessage && (
        <div
          role="status"
          className={`px-gutter-md py-gutter-sm rounded-lg border text-body-sm ${
            actionMessage.ok
              ? 'bg-success-container/40 border-success/30 text-on-success-container'
              : 'bg-error-container/50 border-error/30 text-on-error-container'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Grafana Server-Side Proxy Browser */}
      {grafanaList && (
        <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-gutter-lg flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-md text-on-surface">
              Grafana Dashboards — {grafanaList.connName} (server-side proxy only)
            </span>
            <button type="button" onClick={() => setGrafanaList(null)} className="text-label-sm underline">
              Close
            </button>
          </div>
          {grafanaList.items.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">No dashboards visible to this service account.</p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-body-sm">
              {grafanaList.items.map((d) => (
                <li
                  key={d.uid}
                  className="rounded border border-outline-variant bg-surface-container-low px-3 py-2 flex flex-col"
                >
                  <span className="font-label text-label-sm text-on-surface">{d.title}</span>
                  <span className="text-label-sm text-on-surface-variant">
                    {d.folder_title} · <span className="font-mono">{d.uid}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Connected Services */}
      {connections.length > 0 && (
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-on-surface">
            Connected Services ({connections.length})
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
            {connections.map((conn) => {
              const badge = STATUS_BADGE[conn.status] ?? STATUS_BADGE.not_configured;
              const isBusy = actionBusyId === conn.id;
              return (
                <div
                  key={conn.id}
                  className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <ProviderIcon code={conn.provider_code} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-label text-label-lg text-on-surface truncate">
                            {conn.display_name}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-label-sm ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="text-label-sm text-on-surface-variant flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                          <span>{conn.provider_name}</span>
                          <span className="uppercase">· {conn.environment}</span>
                          {conn.external_org && <span>· {conn.external_org}</span>}
                          {conn.external_project_id && (
                            <span className="truncate">· {conn.external_project_id}</span>
                          )}
                        </div>
                        <div className="text-label-sm text-on-surface-variant mt-1">
                          {conn.credentials_configured
                            ? 'Encrypted credential saved'
                            : conn.provider_code === 'opentelemetry'
                              ? conn.has_active_ingest_token
                                ? `Active push token (${conn.ingest_token_prefix})`
                                : 'No active token'
                              : 'No credentials stored'}
                          {conn.last_sync_at ? ` · Last sync: ${conn.last_sync_at}` : ''}
                        </div>
                        {conn.last_error && (
                          <p className="text-label-sm text-error mt-1">{conn.last_error}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTest(conn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Test Connection
                    </button>
                    {SYNC_SUPPORTED_CODES.has(conn.provider_code) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSync(conn)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        Sync Now
                      </button>
                    )}
                    {conn.provider_code === 'grafana_cloud' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleBrowseGrafana(conn)}
                        className="px-2.5 py-1 rounded border border-outline-variant text-label-sm text-secondary hover:bg-surface-container-low disabled:opacity-50"
                      >
                        Dashboards
                      </button>
                    )}
                    {conn.provider_code === 'opentelemetry' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRotateToken(conn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Rotate Token
                        </button>
                        {conn.has_active_ingest_token && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevokeToken(conn)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm text-warning hover:bg-surface-container-low disabled:opacity-50"
                          >
                            <Unplug className="w-3.5 h-3.5" aria-hidden="true" />
                            Revoke
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openWizardForEdit(conn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setDisconnectTarget(conn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm text-error hover:bg-error-container/50 disabled:opacity-50 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Disconnect
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Searchable, Categorized Service Selection */}
      <section className="flex flex-col gap-gutter-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              Connect a Service
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Pick a provider to launch a guided, read-only setup wizard with official documentation links.
            </p>
          </div>
          <label className="relative w-full lg:w-72">
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search monitoring providers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search providers or metrics..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
          </label>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveGroup('all')}
            className={`px-3 py-1.5 rounded-full font-label text-label-sm whitespace-nowrap transition-colors ${
              activeGroup === 'all'
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-on-surface'
            }`}
          >
            All ({capabilities.providers.length})
          </button>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGroup(g.id)}
              className={`px-3 py-1.5 rounded-full font-label text-label-sm whitespace-nowrap transition-colors ${
                activeGroup === g.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {filteredGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-outline-variant p-gutter-xl text-center text-body-sm text-on-surface-variant">
            No providers match &ldquo;{search}&rdquo;.
          </div>
        ) : (
          <div className="flex flex-col gap-gutter-lg">
            {filteredGroups.map((group) => (
              <div key={group.id} className="flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-sm text-on-surface">{group.label}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-md">
                  {group.providers.map((p) => {
                    const existingList = connectionsByProvider.get(p.provider_code) ?? [];
                    const anyConnected = existingList.some((c) => c.status === 'connected');
                    const anyPending = existingList.some(
                      (c) => c.status === 'pending_verification' || c.status === 'configured' || c.status === 'pending_phase'
                    );
                    const statusBadge = anyConnected
                      ? STATUS_BADGE.connected
                      : anyPending
                        ? STATUS_BADGE.pending_verification
                        : existingList.length > 0
                          ? STATUS_BADGE.error
                          : null;

                    return (
                      <div
                        key={p.provider_code}
                        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-secondary/60 transition-colors"
                      >
                        <div className="flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProviderIcon code={p.provider_code} />
                              <div className="min-w-0">
                                <h4 className="font-label text-label-lg text-on-surface truncate">
                                  {p.name}
                                </h4>
                                {statusBadge && (
                                  <span className={`inline-block px-2 py-0.5 rounded text-label-sm mt-0.5 ${statusBadge.cls}`}>
                                    {statusBadge.label}
                                    {existingList.length > 1 ? ` (${existingList.length})` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <p className="text-body-sm text-on-surface-variant">
                            {p.short_description || p.wizard?.short_description || p.notes}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {p.available_metrics.slice(0, 4).map((m) => (
                              <span
                                key={m}
                                className="px-2 py-0.5 rounded bg-surface-container-low text-label-sm text-on-surface-variant"
                              >
                                {m.replace(/_/g, ' ')}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant">
                          <span className="text-label-sm text-on-surface-variant truncate">
                            {p.wizard?.supports_discovery ? 'Auto-discovery' : p.wizard?.supports_live_verification === false ? 'Setup required' : 'Manual endpoint'}
                          </span>
                          <button
                            type="button"
                            onClick={() => openWizardForCreate(p)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            {existingList.length > 0 ? 'Add Another' : 'Connect'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Compact Security & OTLP Summary */}
      <details className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md">
        <summary className="cursor-pointer font-label text-label-md text-on-surface inline-flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-secondary" aria-hidden="true" />
          Security, Proxy &amp; OTLP Protocol Guarantees
        </summary>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md pt-gutter-md text-body-sm">
          <ul className="text-on-surface-variant flex flex-col gap-1 list-disc pl-5">
            <li><strong>Grafana proxy:</strong> {capabilities.security.grafana_access_mode} — tokens never reach the browser.</li>
            <li><strong>Rate limiter:</strong> {capabilities.security.rate_limiter} (shared across workers).</li>
            <li><strong>SSRF guard:</strong> HTTPS enforced, DNS resolved &amp; checked, private/metadata/redirect hops blocked.</li>
            <li>{capabilities.security.secret_storage_note}</li>
          </ul>
          <ul className="flex flex-col gap-1.5">
            {(
              [
                ['OTLP/HTTP JSON', capabilities.otlp_protocols.otlp_http_json],
                ['OTLP/HTTP Protobuf', capabilities.otlp_protocols.otlp_http_protobuf],
                ['OTLP/gRPC', capabilities.otlp_protocols.otlp_grpc],
              ] as const
            ).map(([label, info]) => (
              <li key={label} className="flex items-center justify-between gap-2 border-b border-outline-variant pb-1 last:border-none">
                <span className="font-label text-label-sm">{label}</span>
                <span className={`px-2 py-0.5 rounded text-label-sm ${info.supported ? 'bg-success-container text-on-success-container' : 'bg-surface-container-high text-on-surface-variant'}`}>
                  {info.supported ? 'Supported' : 'Not enabled'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </details>

      {/* 3-Step Guided Connection Wizard */}
      <ConnectionWizardModal
        key={`${wizardProvider?.provider_code ?? 'none'}-${editingConn?.id ?? 'new'}`}
        isOpen={wizardProvider !== null}
        projectId={projectId}
        provider={wizardProvider}
        editingConnection={editingConn}
        onClose={() => {
          setWizardProvider(null);
          setEditingConn(null);
        }}
        onSaved={handleWizardSaved}
      />

      {/* Disconnect Confirmation Modal */}
      <Modal
        isOpen={disconnectTarget !== null}
        title="Disconnect Service"
        subtitle="Remove this monitoring connection and its encrypted credentials."
        maxWidthClass="max-w-md"
        onClose={() => setDisconnectTarget(null)}
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <button
              type="button"
              onClick={() => setDisconnectTarget(null)}
              className="px-3 py-1.5 rounded border border-outline-variant text-label-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDisconnect}
              className="px-3 py-1.5 rounded bg-error text-on-error font-label text-label-sm"
            >
              Confirm Disconnect
            </button>
          </div>
        }
      >
        <p className="text-body-sm text-on-surface">
          Are you sure you want to disconnect <strong>{disconnectTarget?.display_name}</strong> ({disconnectTarget?.provider_name})? Previously synced telemetry linked to this connection will also be removed.
        </p>
      </Modal>
    </div>
  );
};
