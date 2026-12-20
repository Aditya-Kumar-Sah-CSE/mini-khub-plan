import React from 'react';

const STATUS_STYLES: Record<string, string> = {
  completed: 'bg-success-container text-on-success-container',
  done: 'bg-success-container text-on-success-container',
  paid: 'bg-success-container text-on-success-container',
  approved: 'bg-success-container text-on-success-container',
  active: 'bg-surface-container text-secondary',
  in_progress: 'bg-surface-container text-secondary',
  issued: 'bg-surface-container text-secondary',
  under_review: 'bg-warning-container text-on-warning-container',
  review: 'bg-warning-container text-on-warning-container',
  requested: 'bg-warning-container text-on-warning-container',
  pending: 'bg-warning-container text-on-warning-container',
  partial: 'bg-warning-container text-on-warning-container',
  overdue: 'bg-error-container text-on-error-container',
  rejected: 'bg-error-container text-on-error-container',
  critical: 'bg-error-container text-on-error-container',
  high: 'bg-warning-container text-on-warning-container',
  medium: 'bg-surface-container text-secondary',
  low: 'bg-surface-variant text-on-surface-variant',
  not_started: 'bg-surface-variant text-on-surface-variant',
  todo: 'bg-surface-variant text-on-surface-variant',
  planned: 'bg-surface-variant text-on-surface-variant',
  draft: 'bg-surface-variant text-on-surface-variant',
  archived: 'bg-surface-variant text-on-surface-variant',
  cancelled: 'bg-surface-variant text-on-surface-variant',
};

const LABEL_MAP: Record<string, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  review: 'Review',
  under_review: 'Under Review',
  done: 'Completed',
  completed: 'Completed',
  not_started: 'Not Started',
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Rejected',
  planned: 'Planned',
  active: 'Active',
  draft: 'Draft',
  archived: 'Archived',
  paid: 'Paid',
  partial: 'Partial',
  pending: 'Pending',
  overdue: 'Overdue',
  issued: 'Issued',
  cancelled: 'Cancelled',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

interface StatusBadgeProps {
  value: string;
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ value, label, className = '' }) => {
  const normalized = value.toLowerCase();
  const tone = STATUS_STYLES[normalized] ?? 'bg-surface-variant text-on-surface-variant';
  const text = label ?? LABEL_MAP[normalized] ?? value.replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center px-gutter-sm py-0.5 rounded font-label text-label-sm whitespace-nowrap ${tone} ${className}`}
    >
      {text}
    </span>
  );
};

