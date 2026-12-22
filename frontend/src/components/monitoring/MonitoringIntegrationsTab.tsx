import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unplug,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  GrafanaDashboardSummary,
  MonitoringCapabilitiesPayload,
  MonitoringConnection,
  MonitoringEnvironment,
  MonitoringProviderCapability,
} from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';

interface MonitoringIntegrationsTabProps {
  projectId: number;
  capabilities: MonitoringCapabilitiesPayload;
  connections: MonitoringConnection[];
  onRefresh: (message: string) => void;
}

const DEPLOY_CODES = new Set([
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
  configured: { label: 'Ready to sync', cls: 'bg-secondary-container text-on-secondary-container' },
  pending_phase: {
    label: 'Config validated (adapter pending)',
    cls: 'bg-secondary-container text-on-secondary-container',
  },
  not_configured: {
    label: 'Not configured',
    cls: 'bg-surface-container-high text-on-surface-variant',
  },
  error: { label: 'Error', cls: 'bg-error-container text-on-error-container' },
};

export const MonitoringIntegrationsTab: React.FC<MonitoringIntegrationsTabProps> = ({
  projectId,
  capabilities,
  connections,
  onRefresh,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [providerCode, setProviderCode] = useState<string>('opentelemetry');
  const [displayName, setDisplayName] = useState('');
  const [environment, setEnvironment] = useState<MonitoringEnvironment>('prod');
  const [baseUrl, setBaseUrl] = useState('');
  const [externalOrg, setExternalOrg] = useState('');
  const [externalProjectId, setExternalProjectId] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [secretToken, setSecretToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [oneTimeToken, setOneTimeToken] = useState<{ label: string; token: string } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [grafanaList, setGrafanaList] = useState<{
    connName: string;
    items: GrafanaDashboardSummary[];
  } | null>(null);

  const selectedCap: MonitoringProviderCapability | undefined = capabilities.providers.find(
    (p) => p.provider_code === providerCode
  );

  const resetForm = () => {
    setDisplayName('');
    setBaseUrl('');
    setExternalOrg('');
    setExternalProjectId('');
    setServiceName('');
    setSecretToken('');
    setFormError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setFormError('Display name is required.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await apiClient.createMonitoringConnection(projectId, {
        provider_code: providerCode,
        environment,
        display_name: displayName.trim(),
        base_url: baseUrl.trim() || null,
        external_org: externalOrg.trim() || null,
        external_project_id: externalProjectId.trim() || null,
        service_name: serviceName.trim() || null,
        credentials: secretToken.trim() ? { api_token: secretToken.trim() } : undefined,
      });
      if (created.newly_generated_ingest_token) {
        setOneTimeToken({
          label: created.display_name,
          token: created.newly_generated_ingest_token,
        });
      }
      resetForm();
      setFormOpen(false);
      onRefresh(`Added ${created.display_name} (${created.provider_name}).`);
    } catch (err) {
      setFormError(extractErrorMessage(err, 'Failed to save monitoring connection.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTest = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    setActionMessage(null);
    try {
      const res = await apiClient.testMonitoringConnection(projectId, conn.id);
      setActionMessage(`${conn.display_name}: ${res.message}`);
      onRefresh(res.ok ? `Checked ${conn.display_name}` : `${conn.display_name} needs attention`);
    } catch (err) {
      setActionMessage(extractErrorMessage(err, 'Connection check failed.'));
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
        res.unavailable_reasons.length > 0
          ? ` (Limits: ${res.unavailable_reasons.join(' ')})`
          : '';
      setActionMessage(`${conn.display_name}: ${res.message}${extra}`);
      onRefresh(res.ok ? `Synced ${conn.display_name}` : `${conn.display_name} sync failed`);
    } catch (err) {
      setActionMessage(extractErrorMessage(err, 'Sync failed.'));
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
      setActionMessage(extractErrorMessage(err, 'Unable to load Grafana dashboards via proxy.'));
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
        });
      }
      onRefresh(`Rotated OTLP ingest token for ${conn.display_name}.`);
    } catch (err) {
      setActionMessage(extractErrorMessage(err, 'Failed to rotate token.'));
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
      setActionMessage(extractErrorMessage(err, 'Failed to revoke token.'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDelete = async (conn: MonitoringConnection) => {
    setActionBusyId(conn.id);
    try {
      await apiClient.deleteMonitoringConnection(projectId, conn.id);
      onRefresh(`Removed ${conn.display_name}.`);
    } catch (err) {
      setActionMessage(extractErrorMessage(err, 'Failed to remove connection.'));
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCopyToken = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setActionMessage('Ingest token copied to clipboard.');
    } catch {
      setActionMessage('Unable to copy automatically — please copy the token manually.');
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* One-time OTLP ingest token disclosure */}
      {oneTimeToken && (
        <div className="bg-warning-container text-on-warning-container border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-label text-label-md">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              One-Time OTLP Ingest Token — {oneTimeToken.label}
            </div>
            <button
              type="button"
              onClick={() => setOneTimeToken(null)}
              className="text-label-sm underline"
            >
              Dismiss
            </button>
          </div>
          <p className="text-body-sm">
            Copy this token now — BuildFlow stores only its SHA-256 hash and will never display it again.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="px-2.5 py-1.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant text-xs break-all">
              {oneTimeToken.token}
            </code>
            <button
              type="button"
              onClick={() => handleCopyToken(oneTimeToken.token)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-primary text-on-primary text-label-sm"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copy
            </button>
          </div>
        </div>
      )}

      {/* Security & Protocol Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 font-label text-label-md text-on-surface">
            <ShieldAlert className="w-4 h-4 text-secondary" aria-hidden="true" />
            Security &amp; Proxy Guarantees
          </div>
          <ul className="text-body-sm text-on-surface-variant flex flex-col gap-1 list-disc pl-5">
            <li>
              <strong>Grafana access:</strong> {capabilities.security.grafana_access_mode} — service tokens are never sent to the browser.
            </li>
            <li>
              <strong>Rate limiter:</strong> {capabilities.security.rate_limiter} (shared across workers).
            </li>
            <li>
              <strong>SSRF guard:</strong> HTTPS enforced, DNS resolved &amp; checked, private/metadata/redirect hops blocked.
            </li>
            <li>{capabilities.security.secret_storage_note}</li>
          </ul>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-2">
          <div className="font-label text-label-md text-on-surface">
            OTLP Protocol Compatibility
          </div>
          <ul className="text-body-sm flex flex-col gap-1.5">
            {(
              [
                ['OTLP/HTTP JSON', capabilities.otlp_protocols.otlp_http_json],
                ['OTLP/HTTP Protobuf', capabilities.otlp_protocols.otlp_http_protobuf],
                ['OTLP/gRPC', capabilities.otlp_protocols.otlp_grpc],
              ] as const
            ).map(([label, info]) => (
              <li key={label} className="flex flex-col border-b border-outline-variant pb-1 last:border-none">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-on-surface">{label}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-label-sm ${
                      info.supported
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-surface-container-high text-on-surface-variant'
                    }`}
                  >
                    {info.supported ? 'Supported' : 'Not enabled'}
                  </span>
                </div>
                <span className="text-label-sm text-on-surface-variant">{info.notes}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Connected Sources */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-headline text-title-md text-on-surface">
              Project Monitoring Connections ({connections.length})
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Credentials are encrypted at rest with Fernet and never returned by the API.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setFormOpen((v) => !v);
              setFormError(null);
            }}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {formOpen ? 'Cancel' : 'Add Connection'}
          </button>
        </div>

        {actionMessage && (
          <div className="px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline-variant text-body-sm text-on-surface">
            {actionMessage}
          </div>
        )}

        {grafanaList && (
          <div className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md text-on-surface">
                Grafana Dashboards — {grafanaList.connName} (server-side proxy only)
              </span>
              <button
                type="button"
                onClick={() => setGrafanaList(null)}
                className="text-label-sm underline"
              >
                Close
              </button>
            </div>
            {grafanaList.items.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">No dashboards visible to this service account.</p>
            ) : (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-body-sm">
                {grafanaList.items.map((d) => (
                  <li
                    key={d.uid}
                    className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 flex flex-col"
                  >
                    <span className="font-label text-label-sm text-on-surface">{d.title}</span>
                    <span className="text-label-sm text-on-surface-variant">
                      {d.folder_title} · uid: <span className="font-mono">{d.uid}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {formOpen && (
          <form
            onSubmit={handleCreate}
            className="bg-surface-container-low border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Provider
                <select
                  value={providerCode}
                  onChange={(e) => setProviderCode(e.target.value)}
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                >
                  {capabilities.providers.map((p) => (
                    <option key={p.provider_code} value={p.provider_code}>
                      {p.name} (Phase {p.phase})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Display Name *
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Prod Backend OTel"
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                  required
                />
              </label>

              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Environment
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as MonitoringEnvironment)}
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                >
                  <option value="prod">Production</option>
                  <option value="staging">Staging</option>
                  <option value="dev">Development</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Base URL {selectedCap?.requires_base_url ? '*' : '(optional)'}
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://prometheus.example.com"
                  required={Boolean(selectedCap?.requires_base_url)}
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Service Name (optional)
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="e.g., api-server"
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                External Org / Workspace (optional)
                <input
                  type="text"
                  value={externalOrg}
                  onChange={(e) => setExternalOrg(e.target.value)}
                  placeholder="e.g., my-org"
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                External Project / Repo ID (optional)
                <input
                  type="text"
                  value={externalProjectId}
                  onChange={(e) => setExternalProjectId(e.target.value)}
                  placeholder="e.g., owner/repo"
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                />
              </label>
            </div>

            {providerCode !== 'opentelemetry' ? (
              <label className="flex flex-col gap-1 text-label-sm text-on-surface">
                Read-Only API Token / Key (encrypted at rest, cleared after save)
                <input
                  type="password"
                  value={secretToken}
                  onChange={(e) => setSecretToken(e.target.value)}
                  placeholder="Leave blank to configure later"
                  autoComplete="new-password"
                  className="rounded border border-outline-variant bg-surface-container-lowest px-2.5 py-2 text-body-sm"
                />
              </label>
            ) : (
              <p className="text-body-sm text-on-surface-variant">
                Saving an OpenTelemetry connection automatically generates a one-time, SHA-256 hashed ingest token.
              </p>
            )}

            {selectedCap && (
              <p className="text-label-sm text-on-surface-variant">
                Auth: <strong>{selectedCap.auth_method}</strong> · Rate limit: {selectedCap.rate_limit}
              </p>
            )}

            {formError && (
              <div className="rounded bg-error-container text-on-error-container px-gutter-md py-gutter-sm text-body-sm">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setFormOpen(false);
                }}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-sm disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Connection'}
              </button>
            </div>
          </form>
        )}

        {connections.length === 0 ? (
          <div className="text-body-sm text-on-surface-variant py-gutter-lg text-center border border-dashed border-outline-variant rounded">
            No monitoring connections added for this project yet.
          </div>
        ) : (
          <div className="flex flex-col gap-gutter-sm">
            {connections.map((conn) => {
              const badge = STATUS_BADGE[conn.status] ?? STATUS_BADGE.not_configured;
              const isBusy = actionBusyId === conn.id;
              return (
                <div
                  key={conn.id}
                  className="border border-outline-variant rounded-lg p-gutter-md flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-md"
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-label text-label-lg text-on-surface">
                        {conn.display_name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                        {conn.provider_name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-surface-container-low text-label-sm uppercase">
                        {conn.environment}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-label-sm ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-label-sm text-on-surface-variant flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>
                        Credentials:{' '}
                        {conn.credentials_configured
                          ? 'Encrypted & saved'
                          : conn.provider_code === 'opentelemetry'
                            ? conn.has_active_ingest_token
                              ? `Active token (${conn.ingest_token_prefix})`
                              : 'No active token'
                            : 'Not set'}
                      </span>
                      {conn.base_url && <span className="truncate">URL: {conn.base_url}</span>}
                      {conn.last_sync_at && <span>Checked: {conn.last_sync_at}</span>}
                    </div>
                    {conn.last_error && (
                      <p className="text-label-sm text-error">{conn.last_error}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTest(conn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Test
                    </button>
                    {DEPLOY_CODES.has(conn.provider_code) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSync(conn)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Sync Now
                      </button>
                    )}
                    {conn.provider_code === 'grafana_cloud' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleBrowseGrafana(conn)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm text-secondary hover:bg-surface-container-low disabled:opacity-50"
                      >
                        Browse Dashboards
                      </button>
                    )}
                    {conn.provider_code === 'opentelemetry' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRotateToken(conn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Rotate Token
                        </button>
                        {conn.has_active_ingest_token && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevokeToken(conn)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm text-warning hover:bg-surface-container-low disabled:opacity-50"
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
                      onClick={() => handleDelete(conn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-outline-variant text-label-sm text-error hover:bg-error-container disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 15-Provider Capability Matrix */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
        <div>
          <h2 className="font-headline text-title-md text-on-surface">
            Supported Provider Capability Matrix ({capabilities.providers.length})
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Exact API metrics, unavailable limitations, auth scopes, and rollout phase per provider.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-on-surface-variant">
                <th className="py-2 pr-3">Provider</th>
                <th className="py-2 pr-3">Phase</th>
                <th className="py-2 pr-3">Available Metrics</th>
                <th className="py-2 pr-3">Unavailable / Limits</th>
                <th className="py-2 pr-3">Rate Limit</th>
                <th className="py-2">Docs</th>
              </tr>
            </thead>
            <tbody className="text-body-sm">
              {capabilities.providers.map((p) => (
                <tr key={p.provider_code} className="border-b border-outline-variant last:border-none align-top">
                  <td className="py-2.5 pr-3">
                    <div className="font-label text-label-md text-on-surface">{p.name}</div>
                    <div className="text-label-sm text-on-surface-variant">{p.category}</div>
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-surface-container-high text-label-sm">
                      Phase {p.phase}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-label-sm text-on-surface">
                    {p.available_metrics.join(', ')}
                  </td>
                  <td className="py-2.5 pr-3 text-label-sm text-on-surface-variant">
                    <div>{p.unavailable_metrics.join(', ')}</div>
                    <div className="mt-0.5">{p.notes}</div>
                  </td>
                  <td className="py-2.5 pr-3 text-label-sm text-on-surface-variant">
                    {p.rate_limit}
                  </td>
                  <td className="py-2.5">
                    <a
                      href={p.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-label-sm text-secondary hover:underline"
                    >
                      Docs
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

