import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { apiClient } from '../services/apiClient';
import type { DeveloperSettings } from '../types/buildflow';
import { extractErrorMessage } from '../utils/format';

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<DeveloperSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await apiClient.getSettings();
      setSettings(s);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load workspace settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getSettings()
      .then((s) => {
        if (!active) return;
        setSettings(s);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load workspace settings.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await apiClient.updateSettings({
        developer_name: settings.developer_name,
        developer_role: settings.developer_role,
        studio_name: settings.studio_name,
        default_currency: settings.default_currency,
        upi_id: settings.upi_id,
        razorpay_mode: settings.razorpay_mode,
        razorpay_key_id: settings.razorpay_key_id,
        default_token_expiry_days: settings.default_token_expiry_days,
        include_itemized_default: settings.include_itemized_default,
        allow_client_requests_default: settings.allow_client_requests_default,
      });
      setSettings(updated);
      setToast('Settings saved.');
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to update settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkspaceShell>
      <div className="max-w-4xl w-full flex flex-col gap-gutter-xl">
        <ToastBanner message={toast} onDismiss={() => setToast(null)} />

        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">Workspace Settings</h1>
          <p className="text-body-md text-on-surface-variant mt-1">
            Configure developer profile, UPI/Razorpay billing defaults, and private client link security.
          </p>
        </div>

        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error || !settings ? (
          <ErrorBanner message={error || 'Settings unavailable.'} onRetry={loadSettings} />
        ) : (
          <form onSubmit={handleSave} className="flex flex-col gap-gutter-xl">
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <header className="border-b border-outline-variant pb-gutter-md">
                <h2 className="font-title text-title-md text-on-surface">Developer Profile</h2>
                <p className="text-body-sm text-on-surface-variant">
                  Displayed on shared client portals and generated invoices.
                </p>
              </header>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Developer Name
                  </span>
                  <input
                    type="text"
                    value={settings.developer_name}
                    onChange={(e) =>
                      setSettings({ ...settings, developer_name: e.target.value })
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Role</span>
                  <input
                    type="text"
                    value={settings.developer_role}
                    onChange={(e) =>
                      setSettings({ ...settings, developer_role: e.target.value })
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Studio Name
                  </span>
                  <input
                    type="text"
                    value={settings.studio_name}
                    onChange={(e) => setSettings({ ...settings, studio_name: e.target.value })}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  />
                </label>
              </div>
            </section>

            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <header className="border-b border-outline-variant pb-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
                <div>
                  <h2 className="font-title text-title-md text-on-surface">
                    Payments &amp; Razorpay Readiness
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Configure manual UPI ID and Razorpay key metadata. Server secrets stay in backend env.
                  </p>
                </div>
                <span
                  className={`px-gutter-sm py-0.5 rounded font-label text-label-sm ${
                    settings.razorpay_configured_on_server
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-surface-variant text-on-surface-variant'
                  }`}
                >
                  {settings.razorpay_configured_on_server
                    ? 'Server Razorpay Keys Present'
                    : 'Manual Recording Mode'}
                </span>
              </header>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Default Currency
                  </span>
                  <select
                    value={settings.default_currency}
                    onChange={(e) =>
                      setSettings({ ...settings, default_currency: e.target.value })
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">UPI ID</span>
                  <input
                    type="text"
                    value={settings.upi_id ?? ''}
                    onChange={(e) => setSettings({ ...settings, upi_id: e.target.value })}
                    placeholder="name@upi"
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Razorpay Mode
                  </span>
                  <select
                    value={settings.razorpay_mode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        razorpay_mode: e.target.value as 'disabled' | 'test' | 'live',
                      })
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  >
                    <option value="disabled">Disabled (Manual UPI/Bank/Cash only)</option>
                    <option value="test">Test Mode</option>
                    <option value="live">Live Mode</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Razorpay Public Key ID
                  </span>
                  <input
                    type="text"
                    value={settings.razorpay_key_id ?? ''}
                    onChange={(e) =>
                      setSettings({ ...settings, razorpay_key_id: e.target.value })
                    }
                    placeholder="rzp_test_..."
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-sm"
                  />
                </label>
              </div>
            </section>

            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
              <header className="border-b border-outline-variant pb-gutter-md flex items-center gap-gutter-sm">
                <ShieldCheck className="w-4 h-4 text-secondary" aria-hidden="true" />
                <div>
                  <h2 className="font-title text-title-md text-on-surface">
                    Client Share Token Defaults
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Applied when generating private no-login client links (`/client/project/&lt;token&gt;`).
                  </p>
                </div>
              </header>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md items-center">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Default Token Expiration (Days)
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={settings.default_token_expiry_days}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        default_token_expiry_days: Number(e.target.value || 30),
                      })
                    }
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
                  />
                </label>
                <div className="flex flex-col gap-gutter-sm">
                  <label className="flex items-center justify-between px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-sm cursor-pointer">
                    <span>Include itemized pricing by default</span>
                    <input
                      type="checkbox"
                      checked={settings.include_itemized_default}
                      onChange={(e) =>
                        setSettings({ ...settings, include_itemized_default: e.target.checked })
                      }
                      className="rounded border-outline-variant text-secondary"
                    />
                  </label>
                  <label className="flex items-center justify-between px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-sm cursor-pointer">
                    <span>Allow client feature requests by default</span>
                    <input
                      type="checkbox"
                      checked={settings.allow_client_requests_default}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          allow_client_requests_default: e.target.checked,
                        })
                      }
                      className="rounded border-outline-variant text-secondary"
                    />
                  </label>
                </div>
              </div>
            </section>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-gutter-xl py-gutter-sm rounded bg-primary text-on-primary font-label text-label-lg hover:bg-primary-container"
              >
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </form>
        )}
      </div>
    </WorkspaceShell>
  );
};

