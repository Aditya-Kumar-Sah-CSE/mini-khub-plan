import React, { useState } from 'react';
import { ListChecks, PlusCircle, RotateCcw } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  FeatureStatus,
  PriorityLevel,
  ProjectFeature,
  ProjectSummary,
} from '../../types/buildflow';
import { extractErrorMessage, formatCurrency } from '../../utils/format';
import { Modal } from '../common/Modal';
import { FeatureTemplateChecklist } from './FeatureTemplateChecklist';

interface FeatureFormModalProps {
  isOpen: boolean;
  projects: ProjectSummary[];
  defaultProjectId?: number | null;
  initialFeature?: ProjectFeature | null;
  onClose: () => void;
  onSaved: () => void;
}

const FeatureFormInner: React.FC<Omit<FeatureFormModalProps, 'isOpen'>> = ({
  projects,
  defaultProjectId,
  initialFeature,
  onClose,
  onSaved,
}) => {
  const [projectId, setProjectId] = useState<string>(
    initialFeature?.project_id
      ? String(initialFeature.project_id)
      : defaultProjectId
      ? String(defaultProjectId)
      : projects[0]
      ? String(projects[0].id)
      : ''
  );
  const [title, setTitle] = useState(initialFeature?.title ?? '');
  const [description, setDescription] = useState(initialFeature?.description ?? '');
  const [groupName, setGroupName] = useState(initialFeature?.group_name ?? '');
  const [categorySlug, setCategorySlug] = useState(initialFeature?.category_slug ?? 'basic');
  const [status, setStatus] = useState<FeatureStatus>(initialFeature?.status ?? 'not_started');
  const [priority, setPriority] = useState<PriorityLevel>(initialFeature?.priority ?? 'medium');
  const [defaultPrice, setDefaultPrice] = useState(
    String(initialFeature?.default_price ?? initialFeature?.price ?? 0)
  );
  const [customPrice, setCustomPrice] = useState(
    initialFeature?.custom_price != null ? String(initialFeature.custom_price) : ''
  );
  const [quantity, setQuantity] = useState(String(initialFeature?.quantity ?? 1));
  const [estimatedDays, setEstimatedDays] = useState(
    initialFeature?.estimated_days != null ? String(initialFeature.estimated_days) : '1'
  );
  const [isCustom, setIsCustom] = useState(Boolean(initialFeature?.is_custom));
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState(initialFeature?.assignee_name ?? 'Arjun Kapoor');
  const [targetDate, setTargetDate] = useState(initialFeature?.target_date ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numericDefault = Math.max(0, Number(defaultPrice || 0));
  const hasCustomOverride = customPrice.trim() !== '';
  const numericCustom = hasCustomOverride ? Number(customPrice) : null;
  const numericQty = Math.max(1, Math.floor(Number(quantity || 1)));
  const unitEffective =
    numericCustom !== null && !Number.isNaN(numericCustom) ? Math.max(0, numericCustom) : numericDefault;
  const computedLineTotal = unitEffective * numericQty;
  const unitSavings = numericDefault - unitEffective;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Feature title is required.');
      return;
    }
    if (!projectId) {
      setError('Please select a project.');
      return;
    }
    if (Number(defaultPrice || 0) < 0 || (hasCustomOverride && Number(customPrice) < 0)) {
      setError('Prices cannot be negative.');
      return;
    }
    if (numericQty < 1) {
      setError('Quantity must be at least 1.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const parsedDays = estimatedDays.trim() === '' ? undefined : Math.max(0, Number(estimatedDays));
      const parsedCustom = hasCustomOverride ? Math.max(0, Number(customPrice)) : null;

      if (initialFeature) {
        await apiClient.updateFeature(initialFeature.id, {
          title: title.trim(),
          description: description.trim() || null,
          group_name: groupName.trim() || null,
          category_slug: categorySlug,
          status,
          priority,
          default_price: numericDefault,
          custom_price: parsedCustom,
          quantity: numericQty,
          estimated_days: parsedDays ?? null,
          is_custom: isCustom,
          assignee_name: assignee.trim() || null,
          target_date: targetDate || null,
          reason: reason.trim() || undefined,
        });
      } else {
        await apiClient.createFeature(Number(projectId), {
          title: title.trim(),
          description: description.trim() || undefined,
          group_name: groupName.trim() || undefined,
          category_slug: categorySlug,
          status,
          priority,
          price: computedLineTotal,
          default_price: numericDefault,
          custom_price: parsedCustom,
          quantity: numericQty,
          estimated_days: parsedDays,
          is_custom: isCustom || categorySlug === 'custom',
          assignee_name: assignee.trim() || undefined,
          target_date: targetDate || null,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save feature.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-gutter-xl flex flex-col gap-gutter-md">
      {error && (
        <div className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm">
          {error}
        </div>
      )}

      {!initialFeature && (
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Project *</span>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-on-surface-variant">Feature Name *</span>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Shopping Cart & Checkout"
          className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-on-surface-variant">Description</span>
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Category</span>
          <select
            value={categorySlug}
            onChange={(e) => setCategorySlug(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            <option value="basic">Basic Features</option>
            <option value="additional">Additional Features</option>
            <option value="client_requested">Client Requested</option>
            <option value="custom">Custom Features</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Priority</span>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as PriorityLevel)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Group Name</span>
          <input
            type="text"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="e.g., Shopping Experience"
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as FeatureStatus)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            <option value="not_started">Not Started</option>
            <option value="in_progress">In Progress</option>
            <option value="under_review">Under Review</option>
            <option value="completed">Completed</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Default Price (₹)</span>
          <input
            type="number"
            min="0"
            value={defaultPrice}
            onChange={(e) => setDefaultPrice(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
          />
        </label>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-sm text-on-surface-variant">
              Negotiated Price (₹)
            </span>
            {hasCustomOverride && (
              <button
                type="button"
                onClick={() => setCustomPrice('')}
                className="inline-flex items-center gap-1 font-label text-label-sm text-secondary hover:underline"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Restore Default
              </button>
            )}
          </div>
          <input
            type="number"
            min="0"
            placeholder={String(numericDefault)}
            value={customPrice}
            onChange={(e) => setCustomPrice(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
          />
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Quantity</span>
          <input
            type="number"
            min="1"
            max="999"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Est. Days</span>
          <input
            type="number"
            min="0"
            step="0.5"
            value={estimatedDays}
            onChange={(e) => setEstimatedDays(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
          />
        </label>

        <div className="sm:col-span-2 px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-2 text-body-sm tabular-nums">
          <span className="text-on-surface-variant">
            Final Line Total:{' '}
            <strong className="text-on-surface">{formatCurrency(computedLineTotal)}</strong>
            {numericQty > 1 ? ` (${numericQty} × ${formatCurrency(unitEffective)})` : ''}
          </span>
          <div className="flex items-center gap-gutter-sm">
            {hasCustomOverride && unitSavings > 0 && (
              <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                Save {formatCurrency(unitSavings * numericQty)}
              </span>
            )}
            {hasCustomOverride && unitSavings < 0 && (
              <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                +{formatCurrency(Math.abs(unitSavings) * numericQty)}
              </span>
            )}
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-label text-label-sm text-on-surface-variant">
              <input
                type="checkbox"
                checked={isCustom}
                onChange={(e) => setIsCustom(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
              Custom feature
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Assignee</span>
          <input
            type="text"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Target Date</span>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
          />
        </label>

        {initialFeature && (
          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Reason for Price Change (optional audit note)
            </span>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Client negotiated bundle discount"
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
        )}
      </div>

      <div className="flex justify-end gap-gutter-sm pt-gutter-md border-t border-outline-variant">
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
          {saving ? 'Saving...' : 'Save Feature'}
        </button>
      </div>
    </form>
  );
};

const FeatureModalBody: React.FC<Omit<FeatureFormModalProps, 'isOpen'>> = ({
  projects,
  defaultProjectId,
  initialFeature,
  onClose,
  onSaved,
}) => {
  const [mode, setMode] = useState<'checklist' | 'single'>(initialFeature ? 'single' : 'checklist');
  const [sharedProjectId, setSharedProjectId] = useState<string>(
    initialFeature?.project_id
      ? String(initialFeature.project_id)
      : defaultProjectId
      ? String(defaultProjectId)
      : projects[0]
      ? String(projects[0].id)
      : ''
  );

  if (initialFeature) {
    return (
      <FeatureFormInner
        projects={projects}
        defaultProjectId={defaultProjectId}
        initialFeature={initialFeature}
        onClose={onClose}
        onSaved={onSaved}
      />
    );
  }

  return (
    <div className="flex flex-col">
      <div
        role="tablist"
        aria-label="Add feature mode"
        className="px-gutter-md sm:px-gutter-xl pt-gutter-md border-b border-outline-variant bg-surface-container-low/40 flex items-center gap-gutter-sm overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'checklist'}
          onClick={() => setMode('checklist')}
          className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm border-b-2 font-label text-label-md transition-colors whitespace-nowrap shrink-0 ${
            mode === 'checklist'
              ? 'border-secondary text-secondary'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <ListChecks className="w-4 h-4" aria-hidden="true" />
          Feature Template Checklist
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'single'}
          onClick={() => setMode('single')}
          className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm border-b-2 font-label text-label-md transition-colors whitespace-nowrap shrink-0 ${
            mode === 'single'
              ? 'border-secondary text-secondary'
              : 'border-transparent text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          Single / Custom Feature
        </button>
      </div>

      {mode === 'checklist' ? (
        <FeatureTemplateChecklist
          projects={projects}
          projectId={sharedProjectId}
          onProjectChange={setSharedProjectId}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : (
        <FeatureFormInner
          projects={projects}
          defaultProjectId={sharedProjectId ? Number(sharedProjectId) : defaultProjectId}
          initialFeature={null}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </div>
  );
};

export const FeatureFormModal: React.FC<FeatureFormModalProps> = ({
  isOpen,
  initialFeature,
  defaultProjectId,
  onClose,
  ...rest
}) => (
  <Modal
    isOpen={isOpen}
    title={initialFeature ? 'Edit Feature' : 'Add Project Feature'}
    subtitle={
      initialFeature
        ? 'Update scope, negotiated pricing, or status.'
        : 'Pick multiple features from industry templates or add a custom feature.'
    }
    maxWidthClass={initialFeature ? 'max-w-2xl' : 'max-w-4xl'}
    onClose={onClose}
  >
    <FeatureModalBody
      key={`${initialFeature?.id ?? 'new'}-${defaultProjectId ?? 'none'}-${isOpen ? 'open' : 'closed'}`}
      initialFeature={initialFeature}
      defaultProjectId={defaultProjectId}
      onClose={onClose}
      {...rest}
    />
  </Modal>
);

