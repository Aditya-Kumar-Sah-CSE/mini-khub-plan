import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InfraWorkspaceData } from '../../types/infrastructure';
import { extractErrorMessage, formatCurrency } from '../../utils/format';

interface InfraCalculatorTabProps {
  workspace: InfraWorkspaceData;
  onUpdated: (next: InfraWorkspaceData, msg: string) => void;
}

export const InfraCalculatorTab: React.FC<InfraCalculatorTabProps> = ({
  workspace,
  onUpdated,
}) => {
  const { assumptions, project_id: projectId, scaling_scenarios: scenarios, profile } = workspace;
  const currency = profile.currency || 'INR';

  const [form, setForm] = useState({
    registered_users: String(assumptions.registered_users),
    mau: String(assumptions.mau),
    dau: String(assumptions.dau),
    peak_concurrent_users: String(assumptions.peak_concurrent_users),
    requests_per_user: String(assumptions.requests_per_user),
    monthly_page_views: String(assumptions.monthly_page_views),
    monthly_orders: String(assumptions.monthly_orders),
    avg_order_value: String(assumptions.avg_order_value),
    product_image_storage_gb: String(assumptions.product_image_storage_gb),
    monthly_bandwidth_gb: String(assumptions.monthly_bandwidth_gb),
    emails_per_month: String(assumptions.emails_per_month),
    database_storage_gb: String(assumptions.database_storage_gb),
    file_upload_volume_gb: String(assumptions.file_upload_volume_gb),
    gateway_percent_fee: String(assumptions.gateway_percent_fee),
    gateway_fixed_fee: String(assumptions.gateway_fixed_fee),
    gateway_tax_percent: String(assumptions.gateway_tax_percent),
  });
  const [customUsers, setCustomUsers] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, Number(v || 0)])
      );
      await apiClient.updateProjectInfraAssumptions(projectId, payload);
      const customVal = customUsers.trim() ? Math.max(1, Number(customUsers)) : undefined;
      const next = await apiClient.calculateProjectInfra(projectId, {
        label: customVal ? `Scaling (${customVal.toLocaleString()} users)` : 'Workload Recalculated',
        custom_users: customVal,
      });
      onUpdated(next, 'Workload assumptions & scaling projections updated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to recalculate scaling projections.'));
    } finally {
      setSaving(false);
    }
  };

  const fields: Array<{ key: keyof typeof form; label: string }> = [
    { key: 'registered_users', label: 'Registered Users' },
    { key: 'mau', label: 'Monthly Active Users (MAU)' },
    { key: 'dau', label: 'Daily Active Users (DAU)' },
    { key: 'peak_concurrent_users', label: 'Peak Concurrent Users' },
    { key: 'requests_per_user', label: 'Requests / User / Mo' },
    { key: 'monthly_page_views', label: 'Monthly Page Views' },
    { key: 'product_image_storage_gb', label: 'Product Image Storage (GB)' },
    { key: 'monthly_bandwidth_gb', label: 'Monthly Bandwidth (GB)' },
    { key: 'emails_per_month', label: 'Emails / Month' },
    { key: 'database_storage_gb', label: 'Database Storage (GB)' },
    { key: 'file_upload_volume_gb', label: 'File Uploads (GB)' },
    { key: 'monthly_orders', label: 'Monthly Orders (E-Com)' },
    { key: 'avg_order_value', label: `Avg Order Value (${currency})` },
    { key: 'gateway_percent_fee', label: 'Gateway Fee (%)' },
    { key: 'gateway_fixed_fee', label: `Gateway Fixed Fee (${currency})` },
    { key: 'gateway_tax_percent', label: 'Gateway Tax (%)' },
  ];

  const utilBadge = (level: string, pct: number) => {
    const cls =
      level === 'critical'
        ? 'bg-error-container text-on-error-container'
        : level === 'scale'
          ? 'bg-warning-container text-on-warning-container'
          : level === 'monitor'
            ? 'bg-surface-container text-secondary'
            : 'bg-success-container text-on-success-container';
    return (
      <span className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] ${cls}`}>
        {pct.toFixed(0)}% · {level}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <form
        onSubmit={handleCalculate}
        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
      >
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
              <Calculator className="w-4 h-4 text-secondary" aria-hidden="true" />
              Workload Assumptions &amp; E-Commerce Gateway Inputs
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Projections evaluate actual MAU, API requests, storage, bandwidth &amp; DB connections — not registered users alone.
            </p>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <input
              type="number"
              min="1"
              placeholder="Custom users..."
              value={customUsers}
              onChange={(e) => setCustomUsers(e.target.value)}
              className="w-36 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-gutter-lg py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
            >
              {saving ? 'Calculating...' : 'Recalculate'}
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="text-body-sm text-error">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm">
          {fields.map((f) => (
            <label key={f.key} className="flex flex-col gap-1">
              <span className="font-label text-[11px] text-on-surface-variant">{f.label}</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form[f.key]}
                onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
            </label>
          ))}
        </div>
      </form>

      {/* Multi-Tier Scaling Matrix */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm">
        <header className="px-gutter-lg py-gutter-md border-b border-outline-variant">
          <h2 className="font-title text-title-md text-on-surface">
            Smart User-Scaling Cost Matrix
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Thresholds: Monitor ≥{profile.warn_threshold_percent}% · Scale ≥{profile.scale_threshold_percent}% · Critical ≥{profile.critical_threshold_percent}%
          </p>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-body-sm tabular-nums">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Metric</th>
                {scenarios.map((sc) => (
                  <th key={sc.user_tier} className="px-gutter-md py-gutter-sm font-label text-primary text-right">
                    {sc.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {[
                { key: 'frontend_hosting', label: 'Frontend Hosting' },
                { key: 'backend_hosting', label: 'Backend Server' },
                { key: 'database', label: 'Database' },
                { key: 'object_storage', label: 'Object Storage' },
                { key: 'email_service', label: 'Email Service' },
                { key: 'caching', label: 'Redis / Cache' },
                { key: 'monitoring', label: 'Monitoring' },
              ].map((row) => (
                <tr key={row.key}>
                  <td className="px-gutter-md py-gutter-xs text-on-surface">{row.label}</td>
                  {scenarios.map((sc) => (
                    <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right text-on-surface-variant">
                      {formatCurrency(sc.breakdown_json?.[row.key] ?? 0, currency)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="bg-surface-container-low/60 font-title">
                <td className="px-gutter-md py-gutter-sm text-on-surface">Total Monthly (incl. tax)</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-sm text-right text-primary">
                    {formatCurrency(sc.monthly_total, currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-gutter-md py-gutter-xs text-on-surface">Total Annual</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right text-on-surface">
                    {formatCurrency(sc.annual_total, currency)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-gutter-md py-gutter-xs text-on-surface">Cost / Active User</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right text-secondary">
                    {currency === 'INR' ? '₹' : `${currency} `}
                    {sc.cost_per_user.toFixed(2)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-gutter-md py-gutter-xs text-on-surface">Est. CPU / RAM</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right text-[11px] text-on-surface-variant">
                    {sc.cpu_required} / {sc.ram_gb_required} GB
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-gutter-md py-gutter-xs text-on-surface">API Req / DB Conns</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right text-[11px] text-on-surface-variant">
                    {sc.monthly_api_requests.toLocaleString()} / {sc.db_connections_required}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-gutter-md py-gutter-xs text-on-surface">Utilization</td>
                {scenarios.map((sc) => (
                  <td key={sc.user_tier} className="px-gutter-md py-gutter-xs text-right">
                    {utilBadge(sc.utilization_level, sc.estimated_utilization_pct)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

