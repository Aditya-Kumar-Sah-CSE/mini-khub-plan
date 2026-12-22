import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  MonitoringConnection,
  MonitoringDiscoveredResourceOption,
  MonitoringEnvironment,
  MonitoringFieldSchema,
  MonitoringProviderCapability,
  MonitoringVerifyResponse,
} from '../../types/monitoring';
import { extractErrorMessage } from '../../utils/format';
import { Modal } from '../common/Modal';
import { ProviderIcon } from './providerIcons';

interface ConnectionWizardModalProps {
  isOpen: boolean;
  projectId: number;
  provider: MonitoringProviderCapability | null;
  editingConnection?: MonitoringConnection | null;
  onClose: () => void;
  onSaved: (conn: MonitoringConnection, isEdit: boolean) => void;
}

const ERROR_CODE_LABELS: Record<string, { label: string; cls: string }> = {
  success: { label: 'Verified', cls: 'bg-success-container text-on-success-container' },
  pending_setup: { label: 'Pending setup', cls: 'bg-warning-container text-on-warning-container' },
  auth_failed: { label: 'Authentication failed', cls: 'bg-error-container text-on-error-container' },
  missing_permissions: { label: 'Missing permissions', cls: 'bg-error-container text-on-error-container' },
  resource_not_found: { label: 'Resource not found', cls: 'bg-error-container text-on-error-container' },
  rate_limited: { label: 'Rate limited', cls: 'bg-warning-container text-on-warning-container' },
  ssrf_blocked: { label: 'Blocked URL (SSRF policy)', cls: 'bg-error-container text-on-error-container' },
  validation_error: { label: 'Missing or invalid field', cls: 'bg-warning-container text-on-warning-container' },
  network_error: { label: 'Network error', cls: 'bg-error-container text-on-error-container' },
  unsupported_capability: { label: 'Unsupported', cls: 'bg-surface-container-high text-on-surface-variant' },
};

function getInitialValues(
  provider: MonitoringProviderCapability,
  editing?: MonitoringConnection | null
): Record<string, string> {
  const out: Record<string, string> = {};
  const fields = provider.wizard?.fields ?? [];
  for (const f of fields) {
    if (f.target === 'display_name') {
      out[f.key] = editing?.display_name ?? `${provider.name} (Prod)`;
    } else if (f.target === 'environment') {
      out[f.key] = editing?.environment ?? f.default ?? 'prod';
    } else if (f.target === 'base_url') {
      out[f.key] = editing?.base_url ?? f.default ?? '';
    } else if (f.target === 'external_org') {
      out[f.key] = editing?.external_org ?? '';
    } else if (f.target === 'external_project_id') {
      out[f.key] = editing?.external_project_id ?? '';
    } else if (f.target === 'service_name') {
      out[f.key] = editing?.service_name ?? '';
    } else if (f.target.startsWith('credentials.')) {
      out[f.key] = ''; // NEVER pre-populate stored secret credentials
    }
  }
  return out;
}

export const ConnectionWizardModal: React.FC<ConnectionWizardModalProps> = ({
  isOpen,
  projectId,
  provider,
  editingConnection = null,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(editingConnection);
  const wizard = provider?.wizard;
  const fields = useMemo(() => wizard?.fields ?? [], [wizard]);

  const [step, setStep] = useState<1 | 2 | 3>(isEdit ? 2 : 1);
  const [values, setValues] = useState<Record<string, string>>(() =>
    provider ? getInitialValues(provider, editingConnection) : {}
  );
  const [customHostMode, setCustomHostMode] = useState(
    Boolean(
      editingConnection?.base_url &&
        provider?.provider_code === 'posthog' &&
        !['https://us.posthog.com', 'https://eu.posthog.com'].includes(editingConnection.base_url)
    )
  );
  const [expandedOptional, setExpandedOptional] = useState<Record<string, boolean>>({});
  const [discoverBusy, setDiscoverBusy] = useState(false);
  const [discoverMsg, setDiscoverMsg] = useState<string | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discovered, setDiscovered] = useState<Record<string, MonitoringDiscoveredResourceOption[]>>({});
  const [accountLabel, setAccountLabel] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<MonitoringVerifyResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!isOpen || !provider) return null;

  const setField = (key: string, val: string) => {
    setValues((prev) => ({ ...prev, [key]: val }));
    setVerifyResult(null);
    setSaveError(null);
  };

  const buildPayloadParts = () => {
    let displayName = `${provider.name} (Prod)`;
    let environment: MonitoringEnvironment = 'prod';
    let baseUrl: string | null = null;
    let externalOrg: string | null = null;
    let externalProjectId: string | null = null;
    let serviceName: string | null = null;
    const credentials: Record<string, string> = {};

    for (const f of fields) {
      const raw = (values[f.key] ?? '').trim();
      if (f.target === 'display_name') displayName = raw;
      else if (f.target === 'environment') environment = (raw || 'prod') as MonitoringEnvironment;
      else if (f.target === 'base_url') baseUrl = raw && raw !== 'custom' ? raw : null;
      else if (f.target === 'external_org') externalOrg = raw || null;
      else if (f.target === 'external_project_id') externalProjectId = raw || null;
      else if (f.target === 'service_name') serviceName = raw || null;
      else if (f.target.startsWith('credentials.') && raw) {
        credentials[f.target.split('.', 2)[1]] = raw;
      }
    }
    return {
      displayName,
      environment,
      baseUrl,
      externalOrg,
      externalProjectId,
      serviceName,
      credentials: Object.keys(credentials).length > 0 ? credentials : undefined,
    };
  };

  const validateStep2 = (): string | null => {
    const parts = buildPayloadParts();
    if (!parts.displayName.trim()) return 'Connection name is required.';
    for (const f of fields) {
      if (!f.required) continue;
      if (f.target.startsWith('credentials.')) {
        const hasExisting = Boolean(isEdit && editingConnection?.credentials_configured);
        const raw = (values[f.key] ?? '').trim();
        if (!hasExisting && !raw) return `${f.label} is required.`;
      } else if (f.target === 'base_url' && !parts.baseUrl) {
        return `${f.label} is required.`;
      } else if (f.target === 'external_org' && !parts.externalOrg) {
        return `${f.label} is required.`;
      } else if (f.target === 'external_project_id' && !parts.externalProjectId) {
        return `${f.label} is required.`;
      }
    }
    return null;
  };

  const handleDiscover = async () => {
    const parts = buildPayloadParts();
    setDiscoverBusy(true);
    setDiscoverError(null);
    setDiscoverMsg(null);
    try {
      const res = await apiClient.discoverMonitoringResources(projectId, {
        provider_code: provider.provider_code,
        connection_id: editingConnection?.id,
        base_url: parts.baseUrl,
        external_org: parts.externalOrg,
        credentials: parts.credentials,
      });
      if (res.ok) {
        setDiscovered(res.resources);
        setAccountLabel(res.account_label);
        setDiscoverMsg(res.message);
      } else {
        setDiscoverError(res.message);
      }
    } catch (err) {
      setDiscoverError(extractErrorMessage(err, 'Failed to load accessible resources.'));
    } finally {
      setDiscoverBusy(false);
    }
  };

  const handleVerify = async () => {
    const parts = buildPayloadParts();
    setVerifying(true);
    setVerifyResult(null);
    setSaveError(null);
    try {
      const res = await apiClient.verifyMonitoringConnection(projectId, {
        provider_code: provider.provider_code,
        connection_id: editingConnection?.id,
        environment: parts.environment,
        display_name: parts.displayName,
        base_url: parts.baseUrl,
        external_org: parts.externalOrg,
        external_project_id: parts.externalProjectId,
        service_name: parts.serviceName,
        credentials: parts.credentials,
      });
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        ok: false,
        status: 'error',
        error_code: 'network_error',
        message: extractErrorMessage(err, 'Verification request failed.'),
        details: {},
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleSave = async (opts: { verifyOnSave: boolean; saveAsPending: boolean }) => {
    const valErr = validateStep2();
    if (valErr) {
      setSaveError(valErr);
      setStep(2);
      return;
    }
    const parts = buildPayloadParts();
    setSaving(true);
    setSaveError(null);
    try {
      let saved: MonitoringConnection;
      if (isEdit && editingConnection) {
        saved = await apiClient.updateMonitoringConnection(projectId, editingConnection.id, {
          display_name: parts.displayName,
          environment: parts.environment,
          base_url: parts.baseUrl,
          external_org: parts.externalOrg,
          external_project_id: parts.externalProjectId,
          service_name: parts.serviceName,
          credentials: parts.credentials,
          verify_on_save: opts.verifyOnSave && !opts.saveAsPending,
        });
      } else {
        saved = await apiClient.createMonitoringConnection(projectId, {
          provider_code: provider.provider_code,
          display_name: parts.displayName,
          environment: parts.environment,
          base_url: parts.baseUrl,
          external_org: parts.externalOrg,
          external_project_id: parts.externalProjectId,
          service_name: parts.serviceName,
          credentials: parts.credentials,
          verify_on_save: opts.verifyOnSave,
          save_as_pending: opts.saveAsPending,
        });
      }
      // Clear sensitive inputs immediately after successful save
      setValues({});
      onSaved(saved, isEdit);
    } catch (err) {
      setSaveError(extractErrorMessage(err, 'Unable to save connection.'));
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: MonitoringFieldSchema) => {
    const isCollapsedOptional = field.optional_toggle && !expandedOptional[field.key] && !values[field.key];
    if (isCollapsedOptional) {
      return (
        <div key={field.key}>
          <button
            type="button"
            onClick={() => setExpandedOptional((p) => ({ ...p, [field.key]: true }))}
            className="text-label-sm text-secondary hover:underline"
          >
            + Configure {field.label}
          </button>
        </div>
      );
    }

    const discoverOptions = field.discover_kind ? discovered[field.discover_kind] ?? [] : [];
    const curVal = values[field.key] ?? '';

    if (field.type === 'region_select') {
      const presetVals = (field.options ?? []).map((o) => o.value).filter((v) => v !== 'custom');
      const selectVal = customHostMode ? 'custom' : presetVals.includes(curVal) ? curVal : presetVals[0] ?? '';
      return (
        <div key={field.key} className="flex flex-col gap-1.5">
          <label className="text-label-sm text-on-surface font-medium">
            {field.label} {field.required ? '*' : ''}
          </label>
          <select
            aria-label={field.label}
            value={selectVal}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'custom') {
                setCustomHostMode(true);
                setField(field.key, '');
              } else {
                setCustomHostMode(false);
                setField(field.key, v);
              }
            }}
            className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-body-sm"
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {customHostMode && (
            <input
              type="url"
              aria-label="Self-hosted PostHog URL"
              value={curVal}
              onChange={(e) => setField(field.key, e.target.value)}
              placeholder="https://analytics.yourdomain.com"
              className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-body-sm"
            />
          )}
          {field.help_text && <span className="text-label-sm text-on-surface-variant">{field.help_text}</span>}
        </div>
      );
    }

    if (field.type === 'select') {
      return (
        <label key={field.key} className="flex flex-col gap-1 text-label-sm text-on-surface font-medium">
          <span>
            {field.label} {field.required ? '*' : ''}
          </span>
          <select
            aria-label={field.label}
            value={curVal || field.default || ''}
            onChange={(e) => setField(field.key, e.target.value)}
            className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-body-sm font-normal"
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (field.type === 'resource_picker' && discoverOptions.length > 0) {
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <label className="text-label-sm text-on-surface font-medium">
            {field.label} {field.required ? '*' : ''}
          </label>
          <select
            aria-label={field.label}
            value={curVal}
            onChange={(e) => {
              const selectedVal = e.target.value;
              setField(field.key, selectedVal);
              const opt = discoverOptions.find((o) => o.value === selectedVal);
              if (opt?.environments && opt.environments.length > 0 && provider.provider_code === 'railway') {
                setField('service_name', opt.environments[0]);
              }
            }}
            className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-body-sm"
          >
            <option value="">— Select {field.label} —</option>
            {discoverOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
                {opt.meta ? ` (${opt.meta})` : ''}
              </option>
            ))}
          </select>
          {field.help_text && <span className="text-label-sm text-on-surface-variant">{field.help_text}</span>}
        </div>
      );
    }

    const isPassword = field.type === 'password';
    return (
      <label key={field.key} className="flex flex-col gap-1 text-label-sm text-on-surface font-medium">
        <span>
          {field.label} {field.required && !(isEdit && isPassword && editingConnection?.credentials_configured) ? '*' : ''}
        </span>
        <input
          type={isPassword ? 'password' : field.type === 'url' ? 'url' : 'text'}
          aria-label={field.label}
          value={curVal}
          onChange={(e) => setField(field.key, e.target.value)}
          placeholder={
            isEdit && isPassword && editingConnection?.credentials_configured
              ? 'Leave blank to keep existing encrypted token'
              : field.placeholder
          }
          autoComplete={isPassword ? 'new-password' : 'off'}
          className="rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-body-sm font-normal"
        />
        {field.help_text && (
          <span className="text-label-sm text-on-surface-variant font-normal">{field.help_text}</span>
        )}
      </label>
    );
  };

  const parts = buildPayloadParts();
  const isOtel = provider.provider_code === 'opentelemetry';
  const liveVerifySupported = wizard?.supports_live_verification ?? true;
  const errMeta = verifyResult ? ERROR_CODE_LABELS[verifyResult.error_code] ?? ERROR_CODE_LABELS.network_error : null;

  return (
    <Modal
      isOpen={isOpen}
      title={isEdit ? `Edit ${provider.name}` : `Connect ${provider.name}`}
      subtitle={wizard?.short_description || provider.notes}
      headerIcon={<ProviderIcon code={provider.provider_code} size="sm" />}
      maxWidthClass="max-w-2xl"
      onClose={() => {
        setValues({});
        onClose();
      }}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setValues({});
                onClose();
              }}
              className="px-3 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low"
            >
              Cancel
            </button>

            {step === 1 && (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container"
              >
                Continue to Credentials
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                onClick={() => {
                  const err = validateStep2();
                  if (err) {
                    setSaveError(err);
                    return;
                  }
                  setSaveError(null);
                  setStep(3);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container"
              >
                Continue to Verify
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {step === 3 && (
              <>
                {!isOtel && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave({ verifyOnSave: false, saveAsPending: true })}
                    className="px-3 py-1.5 rounded border border-outline-variant text-label-sm hover:bg-surface-container-low disabled:opacity-50"
                  >
                    {liveVerifySupported ? 'Save as Pending' : 'Save Encrypted (Pending Setup)'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    handleSave({
                      verifyOnSave: liveVerifySupported && !isOtel,
                      saveAsPending: !liveVerifySupported,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {isOtel
                    ? isEdit
                      ? 'Save Changes'
                      : 'Generate Ingest Token & Connect'
                    : liveVerifySupported
                      ? isEdit
                        ? 'Verify & Update'
                        : 'Verify & Connect'
                      : 'Save Pending Verification'}
                </button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-gutter-lg">
        {/* Progress Indicator */}
        <ol className="grid grid-cols-3 gap-2" aria-label="Setup steps">
          {[
            { num: 1, title: '1. Setup' },
            { num: 2, title: '2. Credentials' },
            { num: 3, title: '3. Verify & Connect' },
          ].map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <li
                key={s.num}
                className={`rounded-lg px-3 py-2 text-center font-label text-label-sm border transition-colors ${
                  active
                    ? 'bg-primary text-on-primary border-primary'
                    : done
                      ? 'bg-success-container text-on-success-container border-success/30'
                      : 'bg-surface-container-low text-on-surface-variant border-outline-variant'
                }`}
              >
                {s.title}
              </li>
            );
          })}
        </ol>

        {/* STEP 1: Setup */}
        {step === 1 && (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap gap-2">
              {wizard?.token_create_url && (
                <a
                  href={wizard.token_create_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  {wizard.token_button_label || 'Generate Token'}
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
              {(wizard?.setup_guide_url || provider.docs_url) && (
                <a
                  href={wizard?.setup_guide_url || provider.docs_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low"
                >
                  Open Official Setup Guide
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>

            {wizard?.setup_steps && wizard.setup_steps.length > 0 && (
              <div className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                <p className="font-label text-label-sm text-on-surface mb-2">Step-by-step instructions</p>
                <ol className="list-decimal pl-5 flex flex-col gap-1 text-body-sm text-on-surface">
                  {wizard.setup_steps.map((txt, idx) => (
                    <li key={idx}>{txt}</li>
                  ))}
                </ol>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md text-body-sm">
              <div className="rounded-lg border border-outline-variant p-gutter-md">
                <p className="font-label text-label-sm text-on-surface mb-1.5">Minimum Required Permissions</p>
                <div className="flex flex-wrap gap-1.5">
                  {provider.required_permissions.map((perm) => (
                    <code
                      key={perm}
                      className="px-2 py-0.5 rounded bg-surface-container-high text-xs font-mono"
                    >
                      {perm}
                    </code>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-outline-variant p-gutter-md">
                <p className="font-label text-label-sm text-on-surface mb-1.5">Supported Capabilities</p>
                <p className="text-label-sm text-on-surface-variant">
                  {provider.available_metrics.join(', ')}
                </p>
              </div>
            </div>

            {wizard?.integration_note && (
              <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-gutter-md text-body-sm text-on-surface-variant">
                <strong className="text-on-surface">Note:</strong> {wizard.integration_note}
              </div>
            )}

            {wizard?.security_warning && (
              <div className="rounded-lg border border-warning/30 bg-warning-container/40 p-gutter-md flex items-start gap-2 text-body-sm text-on-warning-container">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{wizard.security_warning}</span>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Provider-Specific Dynamic Form */}
        {step === 2 && (
          <div className="flex flex-col gap-gutter-md">
            {isEdit && editingConnection?.credentials_configured && !isOtel && (
              <div className="rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-label-sm text-on-surface-variant">
                Existing credentials are encrypted and never displayed. Leave the token field blank to keep the current credential, or paste a new one to replace it.
              </div>
            )}

            <div className="flex flex-col gap-gutter-md">{fields.map(renderField)}</div>

            {wizard?.supports_discovery && (
              <div className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-label-sm text-on-surface">
                    Auto-discover accessible resources from {provider.name}
                  </span>
                  <button
                    type="button"
                    disabled={discoverBusy}
                    onClick={handleDiscover}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-label-sm hover:bg-surface-container-high disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${discoverBusy ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {discoverBusy ? 'Loading...' : 'Load Resources'}
                  </button>
                </div>
                {accountLabel && (
                  <p className="text-label-sm text-success">Authenticated account: {accountLabel}</p>
                )}
                {discoverMsg && <p className="text-label-sm text-on-surface-variant">{discoverMsg}</p>}
                {discoverError && <p className="text-label-sm text-error">{discoverError}</p>}
              </div>
            )}

            {saveError && (
              <div className="rounded-lg bg-error-container text-on-error-container px-3 py-2 text-body-sm">
                {saveError}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: Verify & Connect */}
        {step === 3 && (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md flex flex-col gap-1.5 text-body-sm">
              <div className="font-label text-label-md text-on-surface">Configuration Summary</div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-label-sm">
                <dt className="text-on-surface-variant">Provider</dt>
                <dd className="text-on-surface">{provider.name}</dd>
                <dt className="text-on-surface-variant">Connection Name</dt>
                <dd className="text-on-surface">{parts.displayName}</dd>
                <dt className="text-on-surface-variant">Environment</dt>
                <dd className="text-on-surface uppercase">{parts.environment}</dd>
                {parts.baseUrl && (
                  <>
                    <dt className="text-on-surface-variant">Endpoint URL</dt>
                    <dd className="text-on-surface truncate">{parts.baseUrl}</dd>
                  </>
                )}
                {parts.externalOrg && (
                  <>
                    <dt className="text-on-surface-variant">Org / Workspace / Team</dt>
                    <dd className="text-on-surface">{parts.externalOrg}</dd>
                  </>
                )}
                {parts.externalProjectId && (
                  <>
                    <dt className="text-on-surface-variant">Project / Repo / Service</dt>
                    <dd className="text-on-surface">{parts.externalProjectId}</dd>
                  </>
                )}
                {!isOtel && (
                  <>
                    <dt className="text-on-surface-variant">Credential</dt>
                    <dd className="text-on-surface">
                      {parts.credentials
                        ? 'Entered (will be encrypted with Fernet)'
                        : isEdit && editingConnection?.credentials_configured
                          ? 'Keeping existing encrypted credential'
                          : 'Not provided'}
                    </dd>
                  </>
                )}
              </dl>
            </div>

            {isOtel ? (
              <div className="rounded-lg border border-outline-variant p-gutter-md text-body-sm flex flex-col gap-1.5">
                <div className="font-label text-label-md text-on-surface">
                  Built-in OTLP/HTTP JSON Receiver
                </div>
                <p className="text-on-surface-variant">
                  BuildFlow generates a SHA-256 hashed push token when you connect. Copy-paste environment variables will be shown immediately after creation.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerify}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md hover:bg-surface-container-low disabled:opacity-50"
                >
                  {verifying ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-secondary" aria-hidden="true" />
                  )}
                  {verifying ? 'Verifying with Provider...' : 'Test Connection'}
                </button>

                {verifyResult && errMeta && (
                  <div
                    role="status"
                    className={`rounded-lg border p-gutter-md flex flex-col gap-1 text-body-sm ${
                      verifyResult.ok
                        ? 'bg-success-container/40 border-success/30 text-on-success-container'
                        : 'bg-error-container/50 border-error/30 text-on-error-container'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {verifyResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span className={`px-2 py-0.5 rounded text-label-sm ${errMeta.cls}`}>
                        {errMeta.label}
                      </span>
                    </div>
                    <p>{verifyResult.message}</p>
                  </div>
                )}
              </div>
            )}

            {saveError && (
              <div className="rounded-lg bg-error-container text-on-error-container px-3 py-2 text-body-sm">
                {saveError}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};

