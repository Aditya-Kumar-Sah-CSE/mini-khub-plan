import React from 'react';
import { Calendar, Eye } from 'lucide-react';
import type { Task } from '../types/task';
import { formatShortDate } from '../utils/format';
import { StatusBadge } from './common/StatusBadge';

interface TaskCardProps {
  task: Task;
  onView: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({ task, onView, onEdit, onDelete }) => (
  <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm hover:border-secondary transition-colors duration-state-change flex flex-col gap-gutter-sm">
    <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
      {task.feature_title ? (
        <span className="px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
          {task.feature_title}
        </span>
      ) : (
        <span className="px-gutter-sm py-0.5 rounded bg-surface-container-low text-on-surface-variant font-label text-label-sm">
          {task.project_name || 'General'}
        </span>
      )}
      <div className="flex items-center gap-gutter-xs">
        <StatusBadge value={task.priority} />
        <StatusBadge value={task.status} />
      </div>
    </div>

    <h3
      onClick={() => onView(task)}
      className="font-title text-title-sm text-on-surface cursor-pointer hover:text-secondary break-words"
    >
      {task.title}
    </h3>

    {task.description && (
      <p className="text-body-sm text-on-surface-variant line-clamp-2">{task.description}</p>
    )}

    <footer className="pt-gutter-sm border-t border-outline-variant flex items-center justify-between gap-gutter-sm flex-wrap text-body-sm text-on-surface-variant">
      <div className="flex items-center gap-gutter-md tabular-nums">
        <span className="inline-flex items-center gap-1">
          <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
          {task.due_date ? `Due ${formatShortDate(task.due_date)}` : 'No due date'}
        </span>
        {task.is_client_visible && (
          <span className="inline-flex items-center gap-1 text-secondary">
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            Client visible
          </span>
        )}
      </div>
      <div className="flex items-center gap-gutter-sm">
        <button
          type="button"
          onClick={() => onView(task)}
          className="font-label text-label-sm text-on-surface-variant hover:text-on-surface"
        >
          View
        </button>
        <button
          type="button"
          onClick={() => onEdit(task)}
          className="font-label text-label-sm text-secondary hover:underline"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => onDelete(task)}
          className="font-label text-label-sm text-error hover:underline"
        >
          Delete
        </button>
      </div>
    </footer>
  </article>
);
