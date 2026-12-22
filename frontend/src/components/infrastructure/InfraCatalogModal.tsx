import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Modal } from '../common/Modal';
import { apiClient } from '../../services/apiClient';
import type { InfraCatalogPayload, InfraPricingPlan } from '../../types/infrastructure';
import { extractErrorMessage } from '../../utils/format';

interface InfraCatalogModalProps {
  isOpen: boolean;
  catalog: InfraCatalogPayload;
  onClose: () => void;
  onUpdated: (msg: string) => void;
}

export const InfraCatalogModal: React.FC<InfraCatalogModalProps> = ({
  isOpen,
  catalog,
  onClose,
  onUpdated,
}) => {
  const [syncing, setSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<string | null>(null);
  const [fxValue, setFxValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Add custom provider form
  const [newProvService, setNewProvService] = useState('backend_hosting');
  const [newProvName, setNewProvName] = useState('');
  const [newProvUrl, setNewProvUrl] = useState('');

  // Quick inline plan price edit
  const [priceDrafts, setPriceDrafts] = useState<Record<number, string>>({});
  const [credKey, setCredKey] = useState('');
  const [credVal, setCredVal] = useState('');
  const [credProvider, setCredProvider] = useState('aws_pricelist');

  const handleSaveCredential = async () => {
    if (!credKey.trim() || !credVal.trim()) return;
    setError(null);
    try {
      await apiClient.saveInfraIntegrationCredentials(credProvider, {
        [credKey.trim()]: credVal.trim(),
      });
      setCredKey('');
      setCredVal('');
      onUpdated(`Encrypted credential saved for ${credProvider}.`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save encrypted credential.'));
    }
  };

  const handleSyncApis = async () => {
    setSyncing(true);
    setError(null);
    setSyncReport(null);
    try {
      const res = await apiClient.syncInfraPricing();
      const summary = res.adapters
        .map((a) => `${a.adapter.toUpperCase()}: ${a.status} (${a.updated_count} updated)`)
        .join(' · ');
      setSyncReport(`FX USD→INR: ${res.fx.rate ?? 'Unavailable'} (${res.fx.source_type}) · ${summary}`);
      onUpdated('Live pricing sync completed.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Pricing sync failed.'));
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveManualFx = async () => {
    const val = Number(fxValue);
    if (!Number.isFinite(val) || val <= 0) return;
    setError(null);
    try {
      await apiClient.setManualFxRate({
        base_currency: 'USD',
        quote_currency: 'INR',
        rate: val,
      });
      setFxValue('');
      onUpdated(`Manual FX USD→INR set to ${val}.`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save manual FX rate.'));
    }
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProvName.trim() || !newProvUrl.trim()) return;
    setError(null);
    try {
      await apiClient.createInfraProvider({
        service_slug: newProvService,
        code: newProvName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: newProvName.trim(),
        official_pricing_url: newProvUrl.trim(),
      });
      setNewProvName('');
      setNewProvUrl('');
      onUpdated('Custom provider added to catalog.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add custom provider.'));
    }
  };

  const handleVerifyPlan = async (plan: InfraPricingPlan) => {
    const raw = priceDrafts[plan.id];
    const parsed = raw !== undefined && raw.trim() !== '' ? Number(raw) : plan.base_price;
    if (parsed == null || Number.isNaN(parsed) || parsed < 0) return;
    setError(null);
    try {
      await apiClient.updateInfraPlan(plan.id, {
        base_price: parsed,
        is_verified: true,
      });
      onUpdated(`Verified manual price for ${plan.plan_name}.`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update pricing plan.'));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title="Provider Catalog & Live Pricing Sync"
      subtitle="Sync official APIs (Azure, Frankfurter FX, AWS/GCP when env keys exist) or enter verified manual prices."
      maxWidthClass="max-w-4xl"
      onClose={onClose}
    >
      <div className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg max-h-[75vh] overflow-y-auto">
        {error && (
          <div role="alert" className="text-body-sm text-error">
            {error}
          </div>
        )}
        {syncReport && (
          <div className="p-gutter-sm rounded bg-success-container/40 text-on-success-container text-body-sm">
            {syncReport}
          </div>
        )}

        {/* API Sync & Manual FX */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <div className="p-gutter-md rounded-lg border border-outline-variant bg-surface-container-low/40 flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-sm text-on-surface">Official Pricing APIs</h3>
            <ul className="text-[12px] text-on-surface-variant space-y-1">
              {catalog.integrations.map((i) => (
                <li key={i.provider_code} className="flex items-center justify-between gap-2">
                  <span>{i.display_name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {i.credentials_configured && (
                      <span className="px-1.5 py-0.5 rounded bg-success-container text-on-success-container font-label text-[10px]">
                        Encrypted
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded bg-surface-container text-primary font-label">
                      {i.last_sync_status || (i.requires_api_key ? 'Env Key' : 'Ready')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncApis}
              className="mt-1 inline-flex items-center justify-center gap-1.5 px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {syncing ? 'Syncing Official APIs...' : 'Sync Live Prices & FX'}
            </button>
          </div>

          <div className="p-gutter-md rounded-lg border border-outline-variant bg-surface-container-low/40 flex flex-col gap-gutter-sm">
            <h3 className="font-title text-title-sm text-on-surface">
              Manual USD → INR FX Fallback
            </h3>
            <p className="text-[12px] text-on-surface-variant">
              Only used if the live Frankfurter FX API is unavailable. Marked clearly as Manual.
            </p>
            <div className="flex gap-gutter-xs mt-auto">
              <input
                type="number"
                step="0.01"
                min="1"
                placeholder="e.g., 84.50"
                value={fxValue}
                onChange={(e) => setFxValue(e.target.value)}
                className="flex-1 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
              />
              <button
                type="button"
                onClick={handleSaveManualFx}
                className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
              >
                Set FX
              </button>
            </div>
          </div>
        </div>

        {/* Encrypted Integration Credentials (Fernet at rest; secrets manager recommended in prod) */}
        <div className="p-gutter-md rounded-lg border border-outline-variant bg-surface flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-sm text-on-surface">
            Encrypted Integration Credentials (At Rest)
          </h3>
          <p className="text-[11px] text-on-surface-variant">
            Stored encrypted with Fernet (INFRA_ENCRYPTION_KEY) and never returned in API responses. Prefer AWS/GCP Secrets Manager or Vault in production.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-xs">
            <select
              value={credProvider}
              onChange={(e) => setCredProvider(e.target.value)}
              className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            >
              {catalog.integrations.map((i) => (
                <option key={i.provider_code} value={i.provider_code}>
                  {i.display_name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Env key (e.g. GCP_BILLING_API_KEY)"
              value={credKey}
              onChange={(e) => setCredKey(e.target.value)}
              className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <input
              type="password"
              placeholder="Secret value"
              value={credVal}
              onChange={(e) => setCredVal(e.target.value)}
              className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <button
              type="button"
              onClick={handleSaveCredential}
              className="px-gutter-md py-1 rounded bg-primary text-on-primary font-label text-label-sm"
            >
              Encrypt &amp; Save
            </button>
          </div>
        </div>

        {/* Add Custom Provider */}
        <form
          onSubmit={handleAddProvider}
          className="p-gutter-md rounded-lg border border-outline-variant bg-surface flex flex-col sm:flex-row gap-gutter-sm items-end"
        >
          <label className="flex flex-col gap-1 flex-1 w-full">
            <span className="font-label text-[11px] text-on-surface-variant">Category</span>
            <select
              value={newProvService}
              onChange={(e) => setNewProvService(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            >
              {catalog.services.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 flex-1 w-full">
            <span className="font-label text-[11px] text-on-surface-variant">Provider Name</span>
            <input
              type="text"
              required
              placeholder="e.g., Fly.io"
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1 flex-1 w-full">
            <span className="font-label text-[11px] text-on-surface-variant">Official Pricing URL</span>
            <input
              type="url"
              required
              placeholder="https://..."
              value={newProvUrl}
              onChange={(e) => setNewProvUrl(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
          </label>
          <button
            type="submit"
            className="w-full sm:w-auto px-gutter-md py-1.5 rounded bg-secondary text-on-secondary font-label text-label-sm"
          >
            Add Provider
          </button>
        </form>

        {/* Verify / Edit Existing Plans */}
        <div className="border border-outline-variant rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-body-sm tabular-nums">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Provider / Plan</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Source</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Price</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Verify</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {catalog.providers.flatMap((prov) =>
                prov.plans.map((pl) => (
                  <tr key={pl.id}>
                    <td className="px-gutter-md py-gutter-xs">
                      <span className="font-title text-on-surface">{prov.name}</span>
                      <span className="text-on-surface-variant"> — {pl.plan_name}</span>
                    </td>
                    <td className="px-gutter-md py-gutter-xs text-[11px]">
                      {pl.source_type === 'api' ? 'Live API' : pl.is_verified ? 'Manual Verified' : 'Unverified'}
                    </td>
                    <td className="px-gutter-md py-gutter-xs">
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] text-on-surface-variant">{pl.currency}</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="—"
                          value={
                            priceDrafts[pl.id] !== undefined
                              ? priceDrafts[pl.id]
                              : pl.base_price != null
                                ? String(pl.base_price)
                                : ''
                          }
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({ ...prev, [pl.id]: e.target.value }))
                          }
                          className="w-24 px-1.5 py-0.5 rounded border border-outline-variant bg-surface text-right"
                        />
                      </div>
                    </td>
                    <td className="px-gutter-md py-gutter-xs text-right">
                      <button
                        type="button"
                        onClick={() => handleVerifyPlan(pl)}
                        className="px-2 py-0.5 rounded bg-surface-container text-primary font-label text-[11px] hover:bg-surface-container-high"
                      >
                        Save
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

