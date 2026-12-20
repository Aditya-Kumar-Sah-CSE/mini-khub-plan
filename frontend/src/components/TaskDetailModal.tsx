import React from 'react';
import type { Task } from '../types/task';
import { formatShortDate } from '../utils/format';
import { Modal } from './common/Modal';
import { StatusBadge } from './common/StatusBadge';

interface TaskDetailModalProps {
  task: Task | null;
  onClose: () => void;
  onEdit: (task: Task) => void;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({ task, onClose, onEdit }) => (
  <Modal
    isOpen={Boolean(task)}
    title={task?.title ?? 'Task Details'}
    subtitle={task ? `Task #${task.id}${task.project_name ? ` · ${task.project_name}` : ''}` : undefined}
    onClose={onClose}
    headerBadge={
      task ? (
        <div className="flex items-center gap-gutter-xs">
          <StatusBadge value={task.status} />
          <StatusBadge value={task.priority} />
        </div>
      ) : undefined
    }
  >
    {task && (
      <div className="p-gutter-xl flex flex-col gap-gutter-lg">
        <div>
          <p className="font-label text-label-sm text-on-surface-variant mb-1">Description</p>
          <p className="text-body-md text-on-surface whitespace-pre-wrap">
            {task.description || 'No description provided.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md bg-surface-container-low/60 border border-outline-variant rounded-lg p-gutter-md text-body-sm">
          <div>
            <span className="text-on-surface-variant">Linked Feature:</span>{' '}
            <strong className="text-on-surface">{task.feature_title || 'None'}</strong>
          </div>
          <div>
            <span className="text-on-surface-variant">Due Date:</span>{' '}
            <strong className="text-on-surface tabular-nums">
              {task.due_date ? formatShortDate(task.due_date) : 'None'}
            </strong>
          </div>
          <div>
            <span className="text-on-surface-variant">Assignee:</span>{' '}
            <strong className="text-on-surface">{task.assignee_name || 'Unassigned'}</strong>
          </div>
          <div>
            <span className="text-on-surface-variant">Client Visibility:</span>{' '}
            <strong className="text-on-surface">
              {task.is_client_visible ? 'Client Visible' : 'Internal Only'}
            </strong>
          </div>
        </div>

        <div className="flex justify-end gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(task);
            }}
            className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
          >
            Edit Task
          </button>
        </div>
      </div>
    )}
  </Modal>
);
