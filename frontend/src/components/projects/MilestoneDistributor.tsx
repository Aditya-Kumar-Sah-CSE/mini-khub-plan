import React from 'react';
import { AlertTriangle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatCurrency } from '../../utils/format';
import { distributeMilestonesByPercent, type DraftMilestone } from './pricingTypes';

interface MilestoneDistributorProps {
  milestones: DraftMilestone[];
  finalBudget: number;
  currency: string;
  onChange: (next: DraftMilestone[]) => void;
}

export const MilestoneDistributor: React.FC<MilestoneDistributorProps> = ({
  milestones,
  finalBudget,
  currency,
  onChange,
}) => {
  const totalPct = Math.round(milestones.reduce((acc, m) => acc + (m.percentage || 0), 0) * 100) / 100;
  const totalAmount = Math.round(milestones.reduce((acc, m) => acc + (m.amount || 0), 0));
  const pctValid = milestones.length === 0 || Math.abs(totalPct - 100) <= 0.05;
  const amtValid =
    milestones.length === 0 || finalBudget === 0 || Math.abs(totalAmount - Math.round(finalBudget)) <= 1;

  const handleFieldChange = (id: string, patch: Partial<DraftMilestone>) => {
    const updated = milestones.map((m) => (m.localId === id ? { ...m, ...patch } : m));
    onChange(updated);
  };

  const handlePercentChange = (id: string, nextPct: number) => {
    const safePct = Math.max(0, Math.min(100, Number.isNaN(nextPct) ? 0 : nextPct));
    const updated = milestones.map((m) =>
      m.localId === id ? { ...m, percentage: safePct } : m
    );
    onChange(distributeMilestonesByPercent(updated, finalBudget));
  };

  const handleAmountChange = (id: string, nextAmt: number) => {
    const safeAmt = Math.max(0, Number.isNaN(nextAmt) ? 0 : Math.round(nextAmt));
    const pct = finalBudget > 0 ? Math.round((safeAmt / finalBudget) * 1000) / 10 : 0;
    handleFieldChange(id, { amount: safeAmt, percentage: pct });
  };

  const handleAddMilestone = () => {
    const nextIdx = milestones.length + 1;
    const next: DraftMilestone[] = [
      ...milestones,
      {
        localId: `ms_${Date.now()}_${nextIdx}`,
        title: `${nextIdx}. Milestone ${nextIdx}`,
        phaseName: 'Delivery Stage',
        percentage: 0,
        amount: 0,
        dueDate: '',
        colorClass: 'bg-secondary',
      },
    ];
    onChange(next);
  };

  const handleRemove = (id: string) => {
    const remaining = milestones.filter((m) => m.localId !== id);
    onChange(remaining);
  };

  const handleEqualDistribute = () => {
    if (milestones.length === 0) return;
    const basePct = Math.floor((100 / milestones.length) * 10) / 10;
    let used = 0;
    const leveled = milestones.map((m, i) => {
      const isLast = i === milestones.length - 1;
      const pct = isLast ? Math.round((100 - used) * 10) / 10 : basePct;
      used += pct;
      return { ...m, percentage: pct };
    });
    onChange(distributeMilestonesByPercent(leveled, finalBudget));
  };

  return (
    <section
      aria-label="Milestone breakdown configuration"
      className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h3 className="font-title text-title-sm text-on-surface">
            Milestone Breakdown &amp; Payment Schedule
          </h3>
          <p className="text-body-sm text-on-surface-variant">
            Total must equal 100% and {formatCurrency(finalBudget, currency)}.
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={handleEqualDistribute}
            className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-outline-variant bg-surface text-label-sm font-label text-on-surface-variant hover:text-on-surface"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            Auto-Split
          </button>
          <button
            type="button"
            onClick={handleAddMilestone}
            className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded border border-outline-variant bg-surface text-label-sm font-label text-secondary hover:bg-surface-container-low"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            Add Milestone
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-gutter-sm">
        {milestones.map((ms) => (
          <div
            key={ms.localId}
            className="p-gutter-sm rounded border border-outline-variant bg-surface/60 flex flex-col gap-gutter-xs"
          >
            <div className="flex items-center gap-gutter-xs">
              <input
                type="text"
                aria-label="Milestone title"
                value={ms.title}
                onChange={(e) => handleFieldChange(ms.localId, { title: e.target.value })}
                className="flex-1 min-w-0 px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm text-on-surface focus:border-secondary focus:outline-none"
              />
              {milestones.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove ${ms.title}`}
                  onClick={() => handleRemove(ms.localId)}
                  className="p-1 text-on-surface-variant hover:text-error shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-12 gap-gutter-xs items-center">
              <label className="col-span-3 flex items-center gap-1 text-body-sm">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  aria-label={`${ms.title} percentage`}
                  value={ms.percentage}
                  onChange={(e) => handlePercentChange(ms.localId, Number(e.target.value))}
                  className="w-full px-1.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums text-right"
                />
                <span className="text-on-surface-variant">%</span>
              </label>

              <label className="col-span-5 flex items-center gap-1 text-body-sm">
                <span className="text-on-surface-variant">₹</span>
                <input
                  type="number"
                  min="0"
                  aria-label={`${ms.title} amount`}
                  value={ms.amount}
                  onChange={(e) => handleAmountChange(ms.localId, Number(e.target.value))}
                  className="w-full px-1.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums text-right"
                />
              </label>

              <input
                type="date"
                aria-label={`${ms.title} due date`}
                value={ms.dueDate}
                onChange={(e) => handleFieldChange(ms.localId, { dueDate: e.target.value })}
                className="col-span-4 px-1.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm tabular-nums"
              />
            </div>

            <div className="w-full h-1.5 rounded-full bg-surface-container-low overflow-hidden">
              <div
                className={`h-full ${ms.colorClass} rounded-full transition-all duration-state-change`}
                style={{ width: `${Math.min(100, Math.max(0, ms.percentage))}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-gutter-xs px-gutter-sm py-1.5 rounded text-label-sm font-label tabular-nums ${
          pctValid && amtValid
            ? 'bg-success-container/40 text-on-success-container'
            : 'bg-warning-container/70 text-on-warning-container'
        }`}
      >
        <span className="inline-flex items-center gap-1">
          {(!pctValid || !amtValid) && <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />}
          Total: {totalPct}%
        </span>
        <span>
          {formatCurrency(totalAmount, currency)} / {formatCurrency(finalBudget, currency)}
        </span>
      </div>
    </section>
  );
};

