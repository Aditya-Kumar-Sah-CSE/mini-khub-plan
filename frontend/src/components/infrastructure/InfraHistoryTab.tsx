import React, { useState } from 'react';
import { Download, Printer } from 'lucide-react';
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

