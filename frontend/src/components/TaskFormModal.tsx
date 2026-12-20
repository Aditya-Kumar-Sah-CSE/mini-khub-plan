import React, { useState } from 'react';
import type { CreateTaskPayload } from '../api/taskClient';
import type { ProjectFeature, ProjectSummary } from '../types/buildflow';
import type { Task, TaskPriority, TaskStatus } from '../types/task';
import { extractErrorMessage } from '../utils/format';
import { Modal } from './common/Modal';

interface TaskFormModalProps {
  isOpen: boolean;
  initialTask?: Task | null;
  projects?: ProjectSummary[];
  features?: ProjectFeature[];
  defaultProjectId?: number | null;
  onClose: () => void;
  onSubmit: (payload: CreateTaskPayload) => Promise<void>;
}

const TaskFormInner: React.FC<Omit<TaskFormModalProps, 'isOpen'>> = ({
  initialTask,
  projects = [],
  features = [],
  defaultProjectId = null,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState(initialTask?.title ?? '');
  const [description, setDescription] = useState(initialTask?.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(initialTask?.status ?? 'todo');
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? 'medium');
  const [dueDate, setDueDate] = useState(initialTask?.due_date ?? '');
  const [projectId, setProjectId] = useState<string>(
    initialTask?.project_id ? String(initialTask.project_id) : defaultProjectId ? String(defaultProjectId) : ''
  );
  const [featureId, setFeatureId] = useState<string>(
    initialTask?.feature_id ? String(initialTask.feature_id) : ''
  );
  const [assigneeName, setAssigneeName] = useState(initialTask?.assignee_name ?? '');
  const [isClientVisible, setIsClientVisible] = useState(initialTask?.is_client_visible ?? false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredFeatures = projectId
    ? features.filter((f) => String(f.project_id) === projectId)
    : features;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Title is required.');
      return;
    }
    if (trimmedTitle.length > 120) {
      setError('Title must be 120 characters or fewer.');
      return;
    }
    if (description.length > 2000) {
      setError('Description must be 2,000 characters or fewer.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        title: trimmedTitle,
        description: description.trim() || undefined,
        status,
        priority,
        due_date: dueDate || null,
        project_id: projectId ? Number(projectId) : null,
        feature_id: featureId ? Number(featureId) : null,
        assignee_name: assigneeName.trim() || null,
        is_client_visible: isClientVisible,
      });
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save task.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-gutter-xl flex flex-col gap-gutter-md">
      {error && (
        <div
          role="alert"
          className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
        >
          {error}
        </div>
      )}

      <label className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-on-surface-variant">Title *</span>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Integrate Razorpay & UPI intent"
          maxLength={120}
          className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-on-surface-variant">Description</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional details (max 2,000 characters)"
          rows={3}
          maxLength={2000}
          className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
        />
      </label>

      {(projects.length > 0 || features.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Project</span>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setFeatureId('');
              }}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="">Standalone Task</option>
              {projects.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Linked Feature</span>
            <select
              value={featureId}
              onChange={(e) => setFeatureId(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            >
              <option value="">Unassigned</option>
              {filteredFeatures.map((f) => (
                <option key={f.id} value={String(f.id)}>
                  {f.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="review">Review</option>
            <option value="done">Completed</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Priority</span>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Due Date</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface tabular-nums"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md items-center">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Assignee</span>
          <input
            type="text"
            value={assigneeName}
            onChange={(e) => setAssigneeName(e.target.value)}
            placeholder="e.g., Arjun Kapoor"
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
          />
        </label>
        <label className="flex items-center justify-between px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-sm cursor-pointer sm:mt-4">
          <span>Visible in Client Workspace</span>
          <input
            type="checkbox"
            checked={isClientVisible}
            onChange={(e) => setIsClientVisible(e.target.checked)}
            className="rounded border-outline-variant text-secondary"
          />
        </label>
      </div>

      <div className="flex justify-end gap-gutter-sm pt-gutter-md border-t border-outline-variant">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
        >
          {submitting ? 'Saving...' : 'Save Task'}
        </button>
      </div>
    </form>
  );
};

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  isOpen,
  initialTask,
  defaultProjectId,
  onClose,
  ...rest
}) => (
  <Modal
    isOpen={isOpen}
    title={initialTask ? 'Edit Task' : 'Create New Task'}
    onClose={onClose}
    maxWidthClass="max-w-xl"
  >
    <TaskFormInner
      key={`${initialTask?.id ?? 'new'}-${defaultProjectId ?? 'none'}-${isOpen ? 'open' : 'closed'}`}
      initialTask={initialTask}
      defaultProjectId={defaultProjectId}
      onClose={onClose}
      {...rest}
    />
  </Modal>
);
