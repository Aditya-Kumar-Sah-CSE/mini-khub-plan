import React, { useRef, useState } from 'react';
import { Download, Printer, Trash2, Upload } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InfraWorkspaceData } from '../../types/infrastructure';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../../utils/format';

interface InfraHistoryTabProps {
  workspace: InfraWorkspaceData;
  onRefresh: (msg: string) => void;
}

export const InfraHistoryTab: React.FC<InfraHistoryTabProps> = ({
  workspace,
  onRefresh,
}) => {
  const currency = workspace.profile.currency || 'INR';
  const [periodLabel, setPeriodLabel] = useState(() =>
    new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
  );
  const [actualMonthly, setActualMonthly] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const [expService, setExpService] = useState('backend_hosting');
  const [expProvider, setExpProvider] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCurrency, setExpCurrency] = useState(currency);
  const [expCycle, setExpCycle] = useState<'monthly' | 'annual' | 'one_time'>('monthly');
  const [expRef, setExpRef] = useState('');

  const handleAddActualExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expProvider.trim() || !expAmount.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiClient.createInfraActualExpense(workspace.project_id, {
        period_label: periodLabel.trim(),
        service_slug: expService,
        provider_name: expProvider.trim(),
        billing_cycle: expCycle,
        native_currency: expCurrency,
        native_amount: Number(expAmount),
        invoice_reference: expRef.trim() || undefined,
      });
      setExpProvider('');
      setExpAmount('');
      setExpRef('');
      onRefresh('Actual expense recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record actual expense.'));
    } finally {
      setSaving(false);
    }
  };

  const handleImportCsv = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiClient.importInfraExpensesCsv(workspace.project_id, file);
      onRefresh(`Imported ${res.imported_count} actual expense(s) (${res.skipped_count} skipped).`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to import billing CSV.'));
    } finally {
      setSaving(false);
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const handleDeleteActual = async (expenseId: number) => {
    try {
      await apiClient.deleteInfraActualExpense(workspace.project_id, expenseId);
      onRefresh('Actual expense deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete expense.'));
    }
  };

  const chartPoints = [...workspace.cost_history].reverse();
  const maxVal = Math.max(
    1,
    ...chartPoints.map((c) => Math.max(c.estimated_monthly, c.actual_monthly ?? 0))
  );

  const tier100 = workspace.scaling_scenarios.find((s) => s.user_tier === 100);
  const tier1000 = workspace.scaling_scenarios.find((s) => s.user_tier === 1000);
  const prevEst = workspace.estimates_history[1];
  const curEst = workspace.estimates_history[0];

  const handleLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periodLabel.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiClient.recordInfraCostHistory(workspace.project_id, {
        period_label: periodLabel.trim(),
        actual_monthly: actualMonthly.trim() === '' ? null : Number(actualMonthly),
        notes: notes.trim() || undefined,
      });
      setActualMonthly('');
      setNotes('');
      onRefresh('Cost history snapshot recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record cost history.'));
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    setError(null);
    try {
      await apiClient.downloadInfraCsv(workspace.project_id);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to download CSV export.'));
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Export & Quick Comparisons */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md shadow-sm">
        <div>
          <h2 className="font-title text-title-md text-on-surface">
            Cost History, Forecasting &amp; Export
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Track estimated vs actual monthly spend and compare user-tier projections.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm print:hidden">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="text-body-sm text-error">
          {error}
        </div>
      )}

      {/* Comparison Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md tabular-nums">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <h3 className="font-title text-title-sm text-on-surface mb-gutter-sm">
            Previous Estimate vs Current Estimate
          </h3>
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-on-surface-variant">
              Previous ({prevEst?.label || 'None'}):{' '}
              <strong className="text-on-surface">
                {prevEst ? formatCurrency(prevEst.internal_monthly_total, currency) : '—'}
              </strong>
            </span>
            <span className="text-on-surface-variant">
              Current ({curEst?.label || 'None'}):{' '}
              <strong className="text-primary">
                {curEst ? formatCurrency(curEst.internal_monthly_total, currency) : '—'}
              </strong>
            </span>
          </div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <h3 className="font-title text-title-sm text-on-surface mb-gutter-sm">
            100 Users vs 1,000 Users Projection
          </h3>
          <div className="flex items-center justify-between text-body-sm">
            <span className="text-on-surface-variant">
              100 Users:{' '}
              <strong className="text-on-surface">
                {tier100 ? formatCurrency(tier100.monthly_total, currency) : '—'}/mo
              </strong>
            </span>
            <span className="text-on-surface-variant">
              1,000 Users:{' '}
              <strong className="text-secondary">
                {tier1000 ? formatCurrency(tier1000.monthly_total, currency) : '—'}/mo
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Inline SVG Trend Chart */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
        <h3 className="font-title text-title-sm text-on-surface mb-gutter-md">
          Estimated vs Actual Monthly Spend
        </h3>
        {chartPoints.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant py-gutter-lg text-center">
            Record your first monthly snapshot below to populate the trend chart.
          </p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg viewBox="0 0 600 180" className="w-full max-w-3xl h-44 mx-auto" role="img" aria-label="Monthly infrastructure cost chart">
              {chartPoints.map((pt, idx) => {
                const slot = 540 / Math.max(1, chartPoints.length);
                const x = 40 + idx * slot;
                const estH = (pt.estimated_monthly / maxVal) * 120;
                const actH = pt.actual_monthly != null ? (pt.actual_monthly / maxVal) * 120 : 0;
                return (
                  <g key={pt.id}>
                    <rect
                      x={x + slot * 0.15}
                      y={145 - estH}
                      width={Math.min(28, slot * 0.32)}
                      height={estH}
                      rx={3}
                      fill="#0051D5"
                    >
                      <title>{`${pt.period_label} Estimated: ${formatCurrency(pt.estimated_monthly, currency)}`}</title>
                    </rect>
                    {pt.actual_monthly != null && (
                      <rect
                        x={x + slot * 0.5}
                        y={145 - actH}
                        width={Math.min(28, slot * 0.32)}
                        height={actH}
                        rx={3}
                        fill="#006E2D"
                      >
                        <title>{`${pt.period_label} Actual: ${formatCurrency(pt.actual_monthly, currency)}`}</title>
                      </rect>
                    )}
                    <text
                      x={x + slot * 0.45}
                      y={165}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#47464F"
                    >
                      {pt.period_label}
                    </text>
                  </g>
                );
              })}
              <line x1="30" y1="145" x2="580" y2="145" stroke="#C8C5D0" strokeWidth="1" />
            </svg>
            <div className="flex justify-center gap-gutter-md text-label-sm mt-1">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-3 rounded-sm bg-secondary inline-block" /> Estimated
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-3 rounded-sm bg-success inline-block" /> Actual
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Monthly Estimated vs Actual Variance Comparison */}
      {(workspace.variance_comparison ?? []).length > 0 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm">
          <header className="px-gutter-lg py-gutter-md border-b border-outline-variant">
            <h3 className="font-title text-title-sm text-on-surface">
              Monthly Variance Comparison (Estimated vs Actual)
            </h3>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-body-sm tabular-nums">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Period</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Estimated</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Actual</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Variance</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {(workspace.variance_comparison ?? []).map((v) => (
                  <tr key={v.period_label}>
                    <td className="px-gutter-md py-gutter-xs font-title text-on-surface">{v.period_label}</td>
                    <td className="px-gutter-md py-gutter-xs text-right">{formatCurrency(v.estimated_monthly, currency)}</td>
                    <td className="px-gutter-md py-gutter-xs text-right">{formatCurrency(v.actual_monthly, currency)}</td>
                    <td className="px-gutter-md py-gutter-xs text-right">
                      {v.variance_amount > 0 ? '+' : ''}
                      {formatCurrency(v.variance_amount, currency)}
                      {v.variance_percent != null ? ` (${v.variance_percent}%)` : ''}
                    </td>
                    <td className="px-gutter-md py-gutter-xs">
                      <span
                        className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] ${
                          v.status === 'over_budget'
                            ? 'bg-error-container text-on-error-container'
                            : v.status === 'under_budget'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-surface-container text-primary'
                        }`}
                      >
                        {v.status.replace('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Manual Actual Expense Entry & Billing CSV Import */}
      <form
        onSubmit={handleAddActualExpense}
        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md print:hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h3 className="font-title text-title-sm text-on-surface">
              Record Actual Expense (Separate from Estimates)
            </h3>
            <p className="text-[12px] text-on-surface-variant">
              Preserves native currency + FX timestamp. Billing CSV columns: date, service, provider, amount, currency, billing_cycle, period, reference
            </p>
          </div>
          <div>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleImportCsv(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Billing CSV
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-gutter-sm items-end">
          <select
            value={expService}
            onChange={(e) => setExpService(e.target.value)}
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
          >
            <option value="frontend_hosting">Frontend</option>
            <option value="backend_hosting">Backend</option>
            <option value="database">Database</option>
            <option value="object_storage">Storage</option>
            <option value="email_service">Email</option>
            <option value="caching">Redis</option>
            <option value="domain">Domain</option>
            <option value="monitoring">Monitoring</option>
          </select>
          <input
            type="text"
            required
            placeholder="Provider (e.g. Render)"
            value={expProvider}
            onChange={(e) => setExpProvider(e.target.value)}
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
          />
          <input
            type="number"
            required
            min="0"
            step="0.01"
            placeholder="Amount"
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
          />
          <div className="flex gap-1">
            <select
              value={expCurrency}
              onChange={(e) => setExpCurrency(e.target.value)}
              className="w-1/2 px-1.5 py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            >
              <option value="INR">INR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
            <select
              value={expCycle}
              onChange={(e) => setExpCycle(e.target.value as 'monthly' | 'annual' | 'one_time')}
              className="w-1/2 px-1.5 py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            >
              <option value="monthly">Mo</option>
              <option value="annual">Yr</option>
              <option value="one_time">1x</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Invoice Ref"
            value={expRef}
            onChange={(e) => setExpRef(e.target.value)}
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-gutter-md py-1.5 rounded bg-secondary text-on-secondary font-label text-label-sm disabled:opacity-50"
          >
            Add Expense
          </button>
        </div>
      </form>

      {(workspace.actual_expenses ?? []).length > 0 && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-body-sm tabular-nums">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Period</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Provider / Service</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Native</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Monthly Eq.</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Source</th>
                <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {(workspace.actual_expenses ?? []).map((exp) => (
                <tr key={exp.id}>
                  <td className="px-gutter-md py-gutter-xs">{exp.period_label}</td>
                  <td className="px-gutter-md py-gutter-xs">
                    <span className="font-title text-on-surface">{exp.provider_name}</span>
                    <span className="text-[11px] text-on-surface-variant ml-1">
                      ({exp.service_slug.replace(/_/g, ' ')})
                    </span>
                  </td>
                  <td className="px-gutter-md py-gutter-xs text-[12px] text-on-surface-variant">
                    {exp.native_currency} {exp.native_amount} ({exp.billing_cycle})
                  </td>
                  <td className="px-gutter-md py-gutter-xs text-right font-title text-on-surface">
                    {formatCurrency(exp.monthly_equivalent, currency)}
                  </td>
                  <td className="px-gutter-md py-gutter-xs text-[11px] capitalize">
                    {exp.source_type.replace('_', ' ')}
                  </td>
                  <td className="px-gutter-md py-gutter-xs text-right">
                    <button
                      type="button"
                      aria-label={`Delete expense ${exp.provider_name}`}
                      onClick={() => handleDeleteActual(exp.id)}
                      className="text-error hover:opacity-80"
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Log Snapshot Form */}
      <form
        onSubmit={handleLog}
        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm grid grid-cols-1 sm:grid-cols-4 gap-gutter-sm items-end print:hidden"
      >
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Period Label</span>
          <input
            type="text"
            required
            value={periodLabel}
            onChange={(e) => setPeriodLabel(e.target.value)}
            placeholder="e.g., Dec 2026"
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Actual Monthly ({currency})</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={actualMonthly}
            onChange={(e) => setActualMonthly(e.target.value)}
            placeholder="Optional"
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Notes</span>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Traffic spike"
            className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="px-gutter-lg py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Log Snapshot'}
        </button>
      </form>

      {/* History Table */}
      {workspace.cost_history.length > 0 && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-body-sm tabular-nums">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Period</th>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant text-right">Estimated / mo</th>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant text-right">Actual / mo</th>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Notes</th>
                <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Recorded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {workspace.cost_history.map((h) => (
                <tr key={h.id}>
                  <td className="px-gutter-md py-gutter-sm font-title text-on-surface">{h.period_label}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">{formatCurrency(h.estimated_monthly, currency)}</td>
                  <td className="px-gutter-md py-gutter-sm text-right">
                    {h.actual_monthly != null ? formatCurrency(h.actual_monthly, currency) : '—'}
                  </td>
                  <td className="px-gutter-md py-gutter-sm text-on-surface-variant">{h.notes || '—'}</td>
                  <td className="px-gutter-md py-gutter-sm text-on-surface-variant">{formatShortDate(h.recorded_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

