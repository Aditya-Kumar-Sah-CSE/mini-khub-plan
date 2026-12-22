import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Archive,
  Building2,
  Calendar,
  IndianRupee,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { ProjectDetail } from '../../types/buildflow';
import { formatCurrency, formatShortDate } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';

interface ProjectSubNavProps {
  detail: ProjectDetail;
  onShareClick: () => void;
  onEditClick: () => void;
  onAddTaskClick?: () => void;
  onAddFeatureClick?: () => void;
  onToggleArchive?: () => void;
  onBudgetSynced?: () => void;
}

export const ProjectSubNav: React.FC<ProjectSubNavProps> = ({
  detail,
  onShareClick,
  onEditClick,
  onAddTaskClick,
  onAddFeatureClick,
  onToggleArchive,
  onBudgetSynced,
}) => {
  const { project, metrics } = detail;
  const basePath = `/projects/${project.id}`;
  const [syncing, setSyncing] = useState(false);

  const expectedBudget = Math.max(
    0,
    (metrics.features_budget_total ?? 0) +
      Number(project.other_charges ?? 0) -
      Number(project.discount_amount ?? 0)
  );
  const hasBudgetDrift =
    metrics.features_total > 0 &&
    metrics.features_budget_total != null &&
    Math.abs(Number(project.total_budget ?? 0) - expectedBudget) >= 1;

  const handleSyncBudget = async () => {
    setSyncing(true);
    try {
      await apiClient.recalculateProjectBudget(project.id);
      onBudgetSynced?.();
    } finally {
      setSyncing(false);
    }
  };

  const tabs = [
    { to: basePath, label: 'Overview', end: true },
    { to: `${basePath}/features`, label: 'Features' },
    { to: `${basePath}/tasks`, label: 'Tasks' },
    { to: `${basePath}/timeline`, label: 'Timeline' },
    { to: `${basePath}/payments`, label: 'Payments' },
    { to: `${basePath}/infrastructure`, label: 'Infrastructure & Cost' },
    { to: `${basePath}/monitoring`, label: 'Monitoring' },
    { to: `${basePath}/activity`, label: 'Activity' },
  ];

  return (
    <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm flex flex-col gap-gutter-lg">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-gutter-lg">
        <div className="flex items-start gap-gutter-lg min-w-0">
          <span className="w-12 h-12 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
            <ShoppingBag className="w-6 h-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <h1 className="font-headline text-headline-lg text-on-surface truncate">
                {project.name}
              </h1>
              <StatusBadge value={project.status} />
            </div>
            <div className="flex flex-wrap items-center gap-gutter-lg mt-1 text-body-sm text-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                {project.client_company || project.client_name}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                Deadline: {formatShortDate(project.expected_delivery_date)}
              </span>
              <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
                <IndianRupee className="w-3.5 h-3.5" aria-hidden="true" />
                Total Budget: {formatCurrency(project.total_budget, project.currency)}
                {hasBudgetDrift && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleSyncBudget}
                    className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-container text-on-warning-container font-label text-label-sm hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    {syncing
                      ? 'Syncing...'
                      : `Sync Budget (${formatCurrency(expectedBudget, project.currency)})`}
                  </button>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={onShareClick}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-label-md hover:bg-surface-container-low transition-colors duration-state-change"
          >
            <Share2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            <span>Share Client View</span>
          </button>
          <button
            type="button"
            onClick={onEditClick}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-label-md hover:bg-surface-container-low transition-colors duration-state-change"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Edit Project</span>
          </button>
          {onAddTaskClick && (
            <button
              type="button"
              onClick={onAddTaskClick}
              className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-surface-container-lowest text-on-surface border border-outline-variant font-label text-label-md hover:bg-surface-container-low transition-colors duration-state-change"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Task</span>
            </button>
          )}
          {onAddFeatureClick && (
            <button
              type="button"
              onClick={onAddFeatureClick}
              className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container transition-colors duration-state-change"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Feature</span>
            </button>
          )}
          {onToggleArchive && (
            <button
              type="button"
              onClick={onToggleArchive}
              className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-surface-container-lowest text-on-surface-variant border border-outline-variant font-label text-label-md hover:bg-surface-container-low transition-colors duration-state-change"
            >
              {project.status === 'archived' ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Restore</span>
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Archive</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="border-t border-outline-variant pt-gutter-md">
        <div role="tablist" aria-label="Project sections" className="flex items-center gap-gutter-xl overflow-x-auto">
          {tabs.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `pb-gutter-sm border-b-2 font-label text-label-lg whitespace-nowrap transition-colors duration-state-change ${
                  isActive
                    ? 'border-primary text-primary'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </div>
      </div>
    </section>
  );
};

