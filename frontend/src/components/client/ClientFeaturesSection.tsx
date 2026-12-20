import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  ClientRequestItem,
  ClientTemplateGroup,
  ClientTemplateItem,
} from '../../types/buildflow';
import { extractErrorMessage, formatCurrency } from '../../utils/format';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';

interface ClientFeaturesSectionProps {
  token: string;
  currency: string;
  templateName?: string | null;
  catalogGroups: ClientTemplateGroup[];
  showPrices: boolean;
  allowRequests: boolean;
  submittedRequests: ClientRequestItem[];
  onSubmitted: () => void;
  onNotify: (msg: string) => void;
}

export const ClientFeaturesSection: React.FC<ClientFeaturesSectionProps> = ({
  token,
  currency,
  templateName,
  catalogGroups,
  showPrices,
  allowRequests,
  submittedRequests,
  onSubmitted,
  onNotify,
}) => {
  const [catalogSearch, setCatalogSearch] = useState('');
  const [openCatalogSlug, setOpenCatalogSlug] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [customSubmitting, setCustomSubmitting] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const DEFAULT_CUSTOM_FEATURE_PRICE = 2000;

  const itemKey = (item: ClientTemplateItem) => item.title.trim().toLowerCase();

  const allItems = useMemo(() => catalogGroups.flatMap((g) => g.items), [catalogGroups]);
  const selectableItems = useMemo(
    () => allItems.filter((it) => !it.already_added && !it.already_requested),
    [allItems]
  );

  const selectedItems = useMemo(
    () => selectableItems.filter((it) => selectedKeys.has(itemKey(it))),
    [selectableItems, selectedKeys]
  );

  const selectedTotal = useMemo(
    () => selectedItems.reduce((acc, it) => acc + Number(it.default_price ?? 0), 0),
    [selectedItems]
  );

  const fullCatalogTotal = useMemo(
    () => allItems.reduce((acc, it) => acc + Number(it.default_price ?? 0), 0),
    [allItems]
  );

  const toggleItem = (item: ClientTemplateItem) => {
    if (!allowRequests || item.already_added || item.already_requested) return;
    const k = itemKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleCategory = (group: ClientTemplateGroup) => {
    if (!allowRequests) return;
    const avail = group.items.filter((it) => !it.already_added && !it.already_requested);
    if (avail.length === 0) return;
    const allChecked = avail.every((it) => selectedKeys.has(itemKey(it)));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      avail.forEach((it) => {
        if (allChecked) next.delete(itemKey(it));
        else next.add(itemKey(it));
      });
      return next;
    });
  };

  const handleSelectAll = () => {
    if (!allowRequests) return;
    setSelectedKeys(new Set(selectableItems.map(itemKey)));
  };

  const handleClearSelection = () => {
    setSelectedKeys(new Set());
  };

  const handleConfirmBatchSubmit = async () => {
    if (selectedItems.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiClient.submitClientRequestsBatch(
        token,
        selectedItems.map((it) => ({
          template_item_id: it.template_item_id ?? undefined,
          title: it.title,
          priority: it.priority,
          description: it.description ?? undefined,
        }))
      );
      setSelectedKeys(new Set());
      setConfirmOpen(false);
      onNotify('Your feature requests have been submitted successfully.');
      onSubmitted();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to submit selected features.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customName.trim();
    if (!trimmedName) {
      setCustomError('Feature name is required.');
      return;
    }
    setCustomSubmitting(true);
    setCustomError(null);
    try {
      await apiClient.submitClientRequest(token, {
        title: trimmedName,
        description: customDescription.trim() || undefined,
        priority: 'medium',
      });
      setCustomName('');
      setCustomDescription('');
      setCustomOpen(false);
      onNotify('Your custom feature request has been submitted successfully.');
      onSubmitted();
    } catch (err) {
      setCustomError(extractErrorMessage(err, 'Unable to submit custom feature request.'));
    } finally {
      setCustomSubmitting(false);
    }
  };

  const pendingRequests = submittedRequests.filter((r) => r.status === 'requested');

  return (
    <section
      aria-label="Default Feature Catalog"
      className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden flex flex-col"
    >
      <header className="px-gutter-lg sm:px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div>
          <div className="flex items-center gap-gutter-sm flex-wrap">
            <Sparkles className="w-4 h-4 text-secondary" aria-hidden="true" />
            <h2 className="font-title text-title-lg text-on-surface">
              Default Feature Catalog &amp; Pricing
            </h2>
            {templateName && (
              <span className="px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
                {templateName}
              </span>
            )}
          </div>
          <p className="text-body-sm text-on-surface-variant mt-0.5">
            {allowRequests
              ? 'Select multiple features across categories and submit them together for developer approval.'
              : 'Browse available standard modules for this project.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm sm:gap-gutter-md shrink-0 tabular-nums">
          <span className="font-label text-label-sm text-on-surface-variant">
            {allItems.length} features
          </span>
          {showPrices && catalogGroups.length > 0 && (
            <span className="font-title text-title-sm text-primary">
              {formatCurrency(fullCatalogTotal, currency)} Full Catalog
            </span>
          )}
          {allowRequests && (
            <button
              type="button"
              onClick={() => {
                setCustomError(null);
                setCustomOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Custom Feature
            </button>
          )}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mx-gutter-lg sm:mx-gutter-xl mt-gutter-md px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
        >
          {error}
        </div>
      )}

      {catalogGroups.length === 0 ? (
        <div className="p-gutter-xl text-body-sm text-on-surface-variant">
          No preset catalog modules configured for this project category yet.
        </div>
      ) : (
        <>
          <div className="px-gutter-lg sm:px-gutter-xl py-gutter-md border-b border-outline-variant bg-surface-container-low/40 flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search
                className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search default features..."
                className="w-full pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm focus:border-secondary focus:outline-none"
              />
            </div>

            {allowRequests && (
              <div className="flex items-center gap-gutter-xs">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
                >
                  Select All
                </button>
                <button
                  type="button"
                  disabled={selectedItems.length === 0}
                  onClick={handleClearSelection}
                  className="px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low disabled:opacity-50"
                >
                  Clear Selection
                </button>
              </div>
            )}
          </div>

          <div className="p-gutter-md sm:p-gutter-xl flex flex-col gap-gutter-sm">
            {catalogGroups.map((group) => {
              const term = catalogSearch.trim().toLowerCase();
              const visibleItems = term
                ? group.items.filter(
                    (it) =>
                      it.title.toLowerCase().includes(term) ||
                      (it.description ?? '').toLowerCase().includes(term)
                  )
                : group.items;
              if (term && visibleItems.length === 0) return null;

              const isExpanded = term ? true : openCatalogSlug === group.slug;

              const availInGroup = group.items.filter(
                (it) => !it.already_added && !it.already_requested
              );
              const selectedInGroup = availInGroup.filter((it) =>
                selectedKeys.has(itemKey(it))
              ).length;
              const allGroupChecked =
                availInGroup.length > 0 && selectedInGroup === availInGroup.length;
              const groupTotal = group.items.reduce(
                (acc, it) => acc + Number(it.default_price ?? 0),
                0
              );
              const groupDays = group.items.reduce(
                (acc, it) => acc + Number(it.estimated_days ?? 0),
                0
              );

              return (
                <div
                  key={group.slug}
                  className="shrink-0 border border-outline-variant rounded-lg bg-surface-container-lowest overflow-hidden"
                >
                  <div className="px-gutter-sm sm:px-gutter-md py-gutter-sm bg-surface-container-low/60 flex flex-wrap sm:flex-nowrap items-center justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      {allowRequests && (
                        <input
                          type="checkbox"
                          aria-label={`Select category ${group.name}`}
                          checked={allGroupChecked}
                          disabled={availInGroup.length === 0}
                          onChange={() => toggleCategory(group)}
                          className="rounded border-outline-variant text-secondary shrink-0"
                        />
                      )}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setOpenCatalogSlug((prev) =>
                            prev === group.slug ? null : group.slug
                          )
                        }
                        className="flex items-center gap-1.5 text-left min-w-0"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-title text-title-sm text-on-surface truncate">
                          {group.name}
                        </span>
                        {group.is_core && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-surface-container text-primary font-label text-label-sm shrink-0">
                            Core
                          </span>
                        )}
                        {selectedInGroup > 0 && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-secondary text-on-secondary font-label text-label-sm shrink-0 tabular-nums">
                            {selectedInGroup} selected
                          </span>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-gutter-md shrink-0 tabular-nums text-body-sm">
                      <span className="hidden sm:inline text-on-surface-variant">
                        {group.items.length} features · {groupDays}d
                      </span>
                      {showPrices && (
                        <span className="font-title text-title-sm text-on-surface">
                          {formatCurrency(groupTotal, currency)}
                        </span>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <ul className="divide-y divide-outline-variant">
                      {visibleItems.map((item) => {
                        const checked = selectedKeys.has(itemKey(item));
                        const disabled =
                          !allowRequests || item.already_added || item.already_requested;

                        return (
                          <li
                            key={`${group.slug}-${item.title}`}
                            className={`px-gutter-md py-gutter-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm transition-colors ${
                              checked ? 'bg-surface-container/35' : ''
                            }`}
                          >
                            <label
                              className={`flex items-start gap-gutter-sm min-w-0 flex-1 ${
                                disabled ? 'cursor-default' : 'cursor-pointer'
                              }`}
                            >
                              {allowRequests && (
                                <input
                                  type="checkbox"
                                  disabled={disabled}
                                  checked={item.already_added || checked}
                                  onChange={() => toggleItem(item)}
                                  className="mt-0.5 rounded border-outline-variant text-secondary shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-gutter-xs flex-wrap">
                                  <span className="font-title text-title-sm text-on-surface">
                                    {item.title}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-sm font-label text-label-sm ${
                                      item.is_required
                                        ? 'bg-surface-container text-primary'
                                        : 'bg-surface-variant/60 text-on-surface-variant'
                                    }`}
                                  >
                                    {item.is_required ? 'Required' : 'Optional'}
                                  </span>
                                  <StatusBadge value={item.priority} />
                                  <span className="text-body-sm text-on-surface-variant tabular-nums">
                                    {item.estimated_days}d
                                  </span>
                                </div>
                                {item.description && (
                                  <p className="text-body-sm text-on-surface-variant mt-0.5">
                                    {item.description}
                                  </p>
                                )}
                              </div>
                            </label>

                            <div className="flex items-center justify-between sm:justify-end gap-gutter-md w-full sm:w-auto pl-6 sm:pl-0 shrink-0 tabular-nums">
                              {showPrices &&
                                item.default_price !== null &&
                                item.default_price !== undefined && (
                                  <span className="font-title text-title-sm text-on-surface">
                                    {formatCurrency(item.default_price, currency)}
                                  </span>
                                )}
                              {item.already_added ? (
                                <span className="px-gutter-sm py-0.5 rounded bg-success-container text-on-success-container font-label text-label-sm">
                                  Included
                                </span>
                              ) : item.already_requested ? (
                                <span className="px-gutter-sm py-0.5 rounded bg-warning-container text-on-warning-container font-label text-label-sm">
                                  Pending Approval
                                </span>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>

          {/* Sticky Selection Summary Bar */}
          {allowRequests && (
            <div className="sticky bottom-0 z-10 px-gutter-md sm:px-gutter-xl py-gutter-md border-t border-outline-variant bg-surface-container-lowest flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm sm:gap-gutter-md">
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-gutter-md sm:gap-gutter-lg tabular-nums w-full sm:w-auto">
                <span className="text-body-sm text-on-surface">
                  Selected Features: <strong>{selectedItems.length}</strong>
                </span>
                {showPrices && (
                  <span className="text-body-sm text-on-surface">
                    Estimated Total:{' '}
                    <strong className="text-primary">
                      {formatCurrency(selectedTotal, currency)}
                    </strong>
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={selectedItems.length === 0}
                onClick={() => {
                  setError(null);
                  setConfirmOpen(true);
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                Submit Selected Features
              </button>
            </div>
          )}
        </>
      )}

      {/* Pending Requests Summary */}
      {pendingRequests.length > 0 && (
        <div className="px-gutter-lg sm:px-gutter-xl py-gutter-lg border-t border-outline-variant bg-surface-container-low/40 flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-sm text-on-surface">
            Pending Developer Approval ({pendingRequests.length})
          </h3>
          <div className="flex flex-col gap-gutter-xs">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest flex flex-wrap items-center justify-between gap-gutter-sm"
              >
                <div className="min-w-0">
                  <span className="block font-title text-title-sm text-on-surface">{req.title}</span>
                  {req.description && (
                    <span className="block text-body-sm text-on-surface-variant">
                      {req.description}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-gutter-sm tabular-nums">
                  {showPrices && req.estimated_cost != null && (
                    <span className="text-body-sm text-on-surface-variant">
                      {formatCurrency(req.estimated_cost, currency)}
                    </span>
                  )}
                  <span className="px-gutter-sm py-0.5 rounded bg-warning-container text-on-warning-container font-label text-label-sm">
                    Pending Approval
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Confirmation Modal before single batch submission */}
      <Modal
        isOpen={confirmOpen}
        title="Confirm Feature Requests"
        subtitle={`Review ${selectedItems.length} selected feature${selectedItems.length !== 1 ? 's' : ''} before submitting for developer approval.`}
        onClose={() => setConfirmOpen(false)}
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm sm:gap-gutter-md">
            <span className="font-title text-title-sm text-on-surface tabular-nums">
              {selectedItems.length} Selected
              {showPrices ? ` · Total ${formatCurrency(selectedTotal, currency)}` : ''}
            </span>
            <div className="flex items-center gap-gutter-sm w-full sm:w-auto">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="flex-1 sm:flex-none px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmBatchSubmit}
                className="flex-1 sm:flex-none px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        }
      >
        <div className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-sm">
          {error && (
            <div
              role="alert"
              className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
            >
              {error}
            </div>
          )}
          <ul className="divide-y divide-outline-variant border border-outline-variant rounded-lg overflow-hidden">
            {selectedItems.map((it) => (
              <li
                key={`confirm-${it.title}`}
                className="px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-md bg-surface-container-lowest"
              >
                <div className="min-w-0">
                  <p className="font-title text-title-sm text-on-surface">{it.title}</p>
                  <p className="text-body-sm text-on-surface-variant tabular-nums">
                    {it.priority} · {it.estimated_days}d
                  </p>
                </div>
                {showPrices && it.default_price != null && (
                  <span className="font-title text-title-sm text-on-surface tabular-nums shrink-0">
                    {formatCurrency(it.default_price, currency)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-body-sm text-on-surface-variant mt-1">
            Submitted features start as <strong>Pending Approval</strong>. Final pricing and inclusion are confirmed by your developer.
          </p>
        </div>
      </Modal>

      {/* Custom Feature Request Modal (Name + Description only, default ₹2,000) */}
      <Modal
        isOpen={customOpen}
        title="Add Custom Feature"
        subtitle="Request a custom feature not listed in the default catalog."
        onClose={() => setCustomOpen(false)}
      >
        <form
          onSubmit={handleCustomSubmit}
          className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-md"
        >
          {customError && (
            <div
              role="alert"
              className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
            >
              {customError}
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Feature Name *
            </span>
            <input
              type="text"
              required
              maxLength={160}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g., AI Product Recommendations"
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md focus:border-secondary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Description
            </span>
            <textarea
              rows={3}
              maxLength={2000}
              value={customDescription}
              onChange={(e) => setCustomDescription(e.target.value)}
              placeholder="Describe what you need for this custom feature..."
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md focus:border-secondary focus:outline-none"
            />
          </label>

          {showPrices && (
            <div className="px-gutter-md py-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low/60 flex items-center justify-between gap-gutter-sm tabular-nums">
              <span className="text-body-sm text-on-surface-variant">
                Default Suggested Price
              </span>
              <span className="font-title text-title-sm text-primary">
                {formatCurrency(DEFAULT_CUSTOM_FEATURE_PRICE, currency)}
              </span>
            </div>
          )}

          <p className="text-body-sm text-on-surface-variant">
            Starts as <strong>Pending Approval</strong>. Final pricing is confirmed by your developer.
          </p>

          <div className="flex flex-wrap justify-end gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
            <button
              type="button"
              disabled={customSubmitting}
              onClick={() => setCustomOpen(false)}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={customSubmitting}
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50"
            >
              {customSubmitting ? 'Submitting...' : 'Submit Custom Feature'}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
};

