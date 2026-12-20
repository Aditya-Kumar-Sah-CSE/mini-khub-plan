import React, { useState } from 'react';
import { apiClient } from '../../services/apiClient';
import type { ProjectDetail, ProjectStatus } from '../../types/buildflow';
import { extractErrorMessage } from '../../utils/format';
import { Modal } from '../common/Modal';

interface EditProjectModalProps {
  isOpen: boolean;
  detail: ProjectDetail;
  onClose: () => void;
  onSaved: () => void;
}

export const EditProjectModal: React.FC<EditProjectModalProps> = ({
  isOpen,
  detail,
  onClose,
  onSaved,
}) => {
  const { project } = detail;
  const [name, setName] = useState(project.name);
  const [category, setCategory] = useState(project.category);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [clientName, setClientName] = useState(project.client_name);
  const [clientCompany, setClientCompany] = useState(project.client_company || '');
  const [expectedDelivery, setExpectedDelivery] = useState(project.expected_delivery_date || '');
  const [totalBudget, setTotalBudget] = useState(String(project.total_budget));
  const [description, setDescription] = useState(project.description || '');
  const [allowClientRequests, setAllowClientRequests] = useState(detail.allow_client_requests);
  const [allowTaskVis, setAllowTaskVis] = useState(detail.allow_client_task_visibility);
  const [enablePayments, setEnablePayments] = useState(detail.enable_payment_tracking);
  const [enableSharing, setEnableSharing] = useState(detail.enable_progress_sharing);
  const [includeItemized, setIncludeItemized] = useState(detail.include_itemized_in_client_view);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiClient.updateProject(project.id, {
        name: name.trim(),
        category,
        status,
        client_name: clientName.trim() || project.client_name,
        client_company: clientCompany.trim() || null,
        expected_delivery_date: expectedDelivery || null,
        total_budget: Number(totalBudget || 0),
        description: description.trim() || null,
        allow_client_requests: allowClientRequests,
        allow_client_task_visibility: allowTaskVis,
        enable_payment_tracking: enablePayments,
        enable_progress_sharing: enableSharing,
        include_itemized_in_client_view: includeItemized,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update project.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} title="Edit Project" subtitle={project.name} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-gutter-xl flex flex-col gap-gutter-lg">
        {error && (
          <div className="p-gutter-md rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Project Name *</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            >
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="in_progress">In Progress</option>
              <option value="review">Review</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Client Name</span>
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Company</span>
            <input
              type="text"
              value={clientCompany}
              onChange={(e) => setClientCompany(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Category</span>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Expected Delivery
            </span>
            <input
              type="date"
              value={expectedDelivery}
              onChange={(e) => setExpectedDelivery(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
            />
          </label>
          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Total Budget</span>
            <input
              type="number"
              min="0"
              value={totalBudget}
              onChange={(e) => setTotalBudget(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
            />
          </label>
          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Description</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
          {[
            ['Allow client feature requests', allowClientRequests, setAllowClientRequests],
            ['Allow client task visibility', allowTaskVis, setAllowTaskVis],
            ['Enable payment tracking', enablePayments, setEnablePayments],
            ['Enable progress sharing', enableSharing, setEnableSharing],
            ['Show itemized pricing to client', includeItemized, setIncludeItemized],
          ].map(([lbl, val, setter]) => (
            <label
              key={lbl as string}
              className="flex items-center justify-between p-gutter-sm rounded border border-outline-variant bg-surface text-body-sm cursor-pointer"
            >
              <span>{lbl as string}</span>
              <input
                type="checkbox"
                checked={val as boolean}
                onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
            </label>
          ))}
        </div>

        <div className="flex justify-end gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

