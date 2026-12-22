import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  FeatureTemplateDetail,
  FeatureTemplateSummary,
  PriorityLevel,
  ProjectSummary,
} from '../../types/buildflow';
import { extractErrorMessage, formatCurrency, formatPercent } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';

interface ChecklistGroup {
  localId: string;
  slug: string;
  name: string;
  isCore: boolean;
}

interface ChecklistItem {
  localId: string;
  groupId: string;
  title: string;
  description: string;
  categorySlug: string;
  defaultPrice: number;
  customPrice: number | null;
  quantity: number;
  estimatedDays: number;
  priority: PriorityLevel;
  isRequired: boolean;
  alreadyAdded: boolean;
  selected: boolean;
}

const KEYWORD_SLUGS: Array<[string[], string]> = [
  [['e-com', 'ecom', 'shop', 'storefront', 'marketplace'], 'ecommerce-platform'],
  [['lms', 'edu', 'course', 'learning', 'school', 'academy'], 'educational-platform-lms'],
  [['saas', 'subscription'], 'saas-application'],
  [['crm', 'sales', 'lead'], 'sales-crm-platform'],
  [['business management', 'erp', 'hr', 'employee'], 'business-management-system'],
  [['portfolio', 'agency', 'landing', 'blog'], 'portfolio-business-website'],
  [['food', 'restaurant', 'delivery'], 'food-delivery-platform'],
  [['booking', 'appointment', 'salon', 'clinic'], 'booking-appointment-system'],
  [['job', 'recruit', 'career'], 'job-portal'],
  [['social', 'community', 'network'], 'social-networking-platform'],
  [['mobile', 'android', 'ios', 'flutter', 'react native'], 'mobile-application-backend'],
  [['api', 'microservice', 'backend service'], 'api-backend-service'],
];

function matchTemplateForProject(
  templates: FeatureTemplateSummary[],
  project?: ProjectSummary
): FeatureTemplateSummary | undefined {
  if (templates.length === 0) return undefined;
  if (project?.template_id) {
    const byId = templates.find((t) => t.id === project.template_id);
    if (byId) return byId;
  }
  const catRaw = (project?.category ?? '').trim().toLowerCase();
  if (catRaw) {
    const exact = templates.find(
      (t) =>
        t.category.toLowerCase() === catRaw ||
        t.name.toLowerCase() === catRaw ||
        t.slug.toLowerCase() === catRaw
    );
    if (exact) return exact;
    for (const [keywords, slug] of KEYWORD_SLUGS) {
      if (keywords.some((kw) => catRaw.includes(kw))) {
        const hit = templates.find((t) => t.slug === slug);
        if (hit) return hit;
      }
    }
  }
  const nameRaw = (project?.name ?? '').trim().toLowerCase();
  if (nameRaw) {
    for (const [keywords, slug] of KEYWORD_SLUGS) {
      if (keywords.some((kw) => nameRaw.includes(kw))) {
        const hit = templates.find((t) => t.slug === slug);
        if (hit) return hit;
      }
    }
  }
  return templates.find((t) => t.slug === 'ecommerce-platform') ?? templates[0];
}

function hydrateChecklist(
  tpl: FeatureTemplateDetail,
  existingTitles: Set<string>
): { groups: ChecklistGroup[]; items: ChecklistItem[]; defaultOpenGroupId: string | null } {
  const groups: ChecklistGroup[] = [];
  const items: ChecklistItem[] = [];

  tpl.groups.forEach((g) => {
    const groupLocalId = `chk_grp_${g.id ?? g.slug}`;
    groups.push({
      localId: groupLocalId,
      slug: g.slug,
      name: g.name,
      isCore: Boolean(g.is_core),
    });

    g.items.forEach((it) => {
      const alreadyAdded = existingTitles.has(it.title.trim().toLowerCase());
      items.push({
        localId: `chk_item_${it.id ?? `${g.slug}_${it.title}`}`,
        groupId: groupLocalId,
        title: it.title,
        description: it.description ?? '',
        categorySlug: g.is_core ? 'basic' : 'additional',
        defaultPrice: Number(it.default_price || 0),
        customPrice: null,
        quantity: 1,
        estimatedDays: Number(it.estimated_days || 1),
        priority: it.priority || 'medium',
        isRequired: Boolean(it.is_required),
        alreadyAdded,
        selected: !alreadyAdded && Boolean(it.is_required || g.is_core),
      });
    });
  });

  return { groups, items, defaultOpenGroupId: null };
}

interface FeatureTemplateChecklistProps {
  projects: ProjectSummary[];
  projectId: string;
  onProjectChange: (nextProjectId: string) => void;
  onClose: () => void;
  onSaved: () => void;
}

export const FeatureTemplateChecklist: React.FC<FeatureTemplateChecklistProps> = ({
  projects,
  projectId,
  onProjectChange,
  onClose,
  onSaved,
}) => {
  const selectedProject = useMemo(
    () => projects.find((p) => String(p.id) === projectId),
    [projects, projectId]
  );
  const currency = selectedProject?.currency || 'INR';

  const [templates, setTemplates] = useState<FeatureTemplateSummary[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [templateDetail, setTemplateDetail] = useState<FeatureTemplateDetail | null>(null);
  const [existingTitles, setExistingTitles] = useState<Set<string>>(() => new Set());
  const [groups, setGroups] = useState<ChecklistGroup[]>([]);
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [featureSearch, setFeatureSearch] = useState('');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [bulkDiscountInput, setBulkDiscountInput] = useState('');
  const [addToBudget, setAddToBudget] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const pidNum = projectId ? Number(projectId) : null;

    Promise.all([
      apiClient.getTemplates(),
      pidNum ? apiClient.getFeatures({ project_id: pidNum }) : Promise.resolve([]),
    ])
      .then(async ([tplList, existingFeatures]) => {
        if (!active) return;
        setTemplates(tplList);
        const titleSet = new Set(
          existingFeatures
            .filter((f) => f.status !== 'rejected')
            .map((f) => f.title.trim().toLowerCase())
        );
        setExistingTitles(titleSet);

        const match = matchTemplateForProject(
          tplList,
          projects.find((p) => String(p.id) === projectId)
        );
        if (match) {
          setSelectedTemplateId(match.id);
          const detail = await apiClient.getTemplate(match.id);
          if (!active) return;
          setTemplateDetail(detail);
          const hydrated = hydrateChecklist(detail, titleSet);
          setGroups(hydrated.groups);
          setItems(hydrated.items);
          setOpenGroupId(hydrated.defaultOpenGroupId);
          setPriceDrafts({});
        } else {
          setGroups([]);
          setItems([]);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load feature templates.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [projectId, projects]);

  const handleTemplateSwitch = async (nextIdStr: string) => {
    const nextId = Number(nextIdStr);
    if (!nextId) return;
    setSelectedTemplateId(nextId);
    setLoading(true);
    setError(null);
    try {
      const detail = await apiClient.getTemplate(nextId);
      setTemplateDetail(detail);
      const hydrated = hydrateChecklist(detail, existingTitles);
      setGroups(hydrated.groups);
      setItems(hydrated.items);
      setOpenGroupId(hydrated.defaultOpenGroupId);
      setPriceDrafts({});
      setBulkDiscountInput('');
      setFeatureSearch('');
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load selected template.'));
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    if (!templateDetail) return;
    const hydrated = hydrateChecklist(templateDetail, existingTitles);
    setGroups(hydrated.groups);
    setItems(hydrated.items);
    setOpenGroupId(hydrated.defaultOpenGroupId);
    setPriceDrafts({});
    setBulkDiscountInput('');
    setFeatureSearch('');
  };

  const handleSelectAll = (checked: boolean) => {
    setItems((prev) =>
      prev.map((i) => (i.alreadyAdded ? i : { ...i, selected: checked }))
    );
  };

  const toggleGroup = (groupId: string) => {
    const selectable = items.filter((i) => i.groupId === groupId && !i.alreadyAdded);
    const allChecked = selectable.length > 0 && selectable.every((i) => i.selected);
    setItems((prev) =>
      prev.map((i) =>
        i.groupId === groupId && !i.alreadyAdded ? { ...i, selected: !allChecked } : i
      )
    );
  };

  const handlePriceChange = (localId: string, rawVal: string) => {
    if (rawVal.trim() === '') {
      setPriceDrafts((prev) => ({ ...prev, [localId]: '' }));
      setItems((prev) =>
        prev.map((i) => (i.localId === localId ? { ...i, customPrice: null } : i))
      );
      return;
    }
    const parsed = Number(rawVal);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setPriceDrafts((prev) => ({ ...prev, [localId]: rawVal }));
    setItems((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, customPrice: parsed } : i))
    );
  };

  const handlePriceBlur = (localId: string) => {
    setPriceDrafts((prev) => {
      if (!(localId in prev)) return prev;
      const next = { ...prev };
      delete next[localId];
      return next;
    });
  };

  const handleRestore = (localId: string) => {
    handlePriceBlur(localId);
    setItems((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, customPrice: null } : i))
    );
  };

  const selectedItems = useMemo(() => items.filter((i) => i.selected), [items]);
  const selectedDefaultTotal = useMemo(
    () =>
      selectedItems.reduce((acc, i) => acc + i.defaultPrice * (i.quantity || 1), 0),
    [selectedItems]
  );
  const selectedTotal = useMemo(
    () =>
      selectedItems.reduce((acc, i) => {
        const unit = i.customPrice !== null ? i.customPrice : i.defaultPrice;
        return acc + unit * (i.quantity || 1);
      }, 0),
    [selectedItems]
  );
  const selectedSavings = Math.max(0, selectedDefaultTotal - selectedTotal);
  const hasBulkDiscountInput = bulkDiscountInput.trim() !== '';
  const parsedBulkDiscount = Number(bulkDiscountInput);
  const bulkDiscountPct =
    hasBulkDiscountInput && Number.isFinite(parsedBulkDiscount)
      ? Math.min(100, Math.max(0, parsedBulkDiscount))
      : 0;
  const previewDiscountTotal = useMemo(
    () =>
      selectedItems.reduce((acc, i) => {
        const unit = Number(
          ((i.defaultPrice * (100 - bulkDiscountPct)) / 100).toFixed(2)
        );
        return acc + unit * (i.quantity || 1);
      }, 0),
    [selectedItems, bulkDiscountPct]
  );
  const previewSavings = Math.max(0, selectedDefaultTotal - previewDiscountTotal);

  const handleApplyBulkDiscount = () => {
    if (selectedItems.length === 0 || !hasBulkDiscountInput) return;
    const selectedIds = new Set(selectedItems.map((i) => i.localId));
    setPriceDrafts((prev) => {
      const next = { ...prev };
      selectedIds.forEach((id) => {
        delete next[id];
      });
      return next;
    });
    setItems((prev) =>
      prev.map((i) => {
        if (i.alreadyAdded || !i.selected) return i;
        if (bulkDiscountPct === 0) {
          return { ...i, customPrice: null };
        }
        const discounted = Number(
          ((i.defaultPrice * (100 - bulkDiscountPct)) / 100).toFixed(2)
        );
        return {
          ...i,
          customPrice: discounted !== i.defaultPrice ? discounted : null,
        };
      })
    );
  };
  const selectedDays = useMemo(
    () =>
      selectedItems.reduce((acc, i) => acc + (i.estimatedDays || 0) * (i.quantity || 1), 0),
    [selectedItems]
  );

  const handleSubmit = async () => {
    if (!projectId) {
      setError('Please select a project.');
      return;
    }
    if (selectedItems.length === 0) {
      setError('Select at least one feature from the checklist.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const groupNameMap = Object.fromEntries(groups.map((g) => [g.localId, g.name]));
      await apiClient.createFeaturesBatch(Number(projectId), {
        add_to_project_budget: addToBudget,
        features: selectedItems.map((i) => {
          const unit = i.customPrice !== null ? i.customPrice : i.defaultPrice;
          return {
            title: i.title,
            description: i.description || undefined,
            group_name: groupNameMap[i.groupId] || 'General',
            category_slug: i.categorySlug,
            status: 'not_started',
            priority: i.priority,
            default_price: i.defaultPrice,
            custom_price: i.customPrice,
            quantity: i.quantity,
            estimated_days: i.estimatedDays,
            price: unit * i.quantity,
            is_required: i.isRequired,
            is_custom: false,
          };
        }),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add selected features.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="p-gutter-md sm:p-gutter-xl flex flex-col gap-gutter-md">
      {error && (
        <div
          role="alert"
          className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
        >
          {error}
        </div>
      )}

      {/* Project & Category Template Pickers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Project *</span>
          <select
            value={projectId}
            onChange={(e) => onProjectChange(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">
            Application Template
          </span>
          <select
            aria-label="Application Template"
            value={selectedTemplateId ?? ''}
            onChange={(e) => handleTemplateSwitch(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.category} ({t.feature_count} features)
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Checklist Header & Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
        <div className="flex items-center gap-gutter-sm flex-wrap">
          <h3 className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-secondary" aria-hidden="true" />
            Feature Template Checklist
          </h3>
          <span className="font-label text-label-sm text-secondary bg-surface-container px-gutter-sm py-0.5 rounded tabular-nums">
            {selectedItems.length} / {items.length} selected
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs">
          <button
            type="button"
            onClick={() => handleSelectAll(true)}
            className="px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => handleSelectAll(false)}
            className="px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
          >
            Deselect All
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            Reset Template
          </button>
        </div>
      </div>

      <div className="relative">
        <Search
          className="w-3.5 h-3.5 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={featureSearch}
          onChange={(e) => setFeatureSearch(e.target.value)}
          placeholder="Search features..."
          className="w-full pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm focus:border-secondary focus:outline-none"
        />
      </div>

      {/* Bulk % Discount Strip for Selected Checklist Items */}
      {selectedItems.length > 0 && (
        <div className="bg-surface-container-low border border-secondary/40 rounded-lg p-gutter-sm sm:p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm tabular-nums">
          <div className="flex flex-wrap items-center gap-gutter-xs sm:gap-gutter-sm text-body-sm">
            <span className="px-2 py-0.5 rounded bg-secondary text-on-secondary font-label text-label-sm">
              {selectedItems.length} selected
            </span>
            {selectedSavings >= 0.5 && selectedDefaultTotal > 0 ? (
              <>
                <span className="line-through text-on-surface-variant">
                  {formatCurrency(selectedDefaultTotal, currency)}
                </span>
                <span className="font-title text-title-sm text-primary">
                  {formatCurrency(selectedTotal, currency)}
                </span>
                <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                  Save {formatCurrency(selectedSavings, currency)} (
                  {formatPercent((selectedSavings / selectedDefaultTotal) * 100)} off)
                </span>
              </>
            ) : (
              <span className="font-title text-title-sm text-on-surface">
                {formatCurrency(selectedTotal, currency)}
              </span>
            )}
            {hasBulkDiscountInput && previewSavings >= 0.5 && selectedDefaultTotal > 0 && Math.abs(previewDiscountTotal - selectedTotal) >= 0.5 && (
              <span className="text-label-sm font-label text-secondary">
                → {formatCurrency(previewDiscountTotal, currency)} ({bulkDiscountPct}% off)
              </span>
            )}
          </div>

          <div className="flex items-center gap-gutter-xs shrink-0">
            <span className="text-label-sm font-label text-on-surface-variant">
              Discount
            </span>
            <span className="relative inline-flex items-center">
              <input
                type="number"
                aria-label="Checklist discount percentage"
                placeholder="0"
                min="0"
                max="100"
                step="0.5"
                value={bulkDiscountInput}
                onChange={(e) => setBulkDiscountInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyBulkDiscount();
                  }
                }}
                className="w-20 pl-2.5 pr-6 py-1 rounded border border-outline-variant bg-surface-container-lowest text-body-sm text-on-surface tabular-nums text-right"
              />
              <span className="absolute right-2 text-on-surface-variant pointer-events-none">
                %
              </span>
            </span>
            <button
              type="button"
              disabled={!hasBulkDiscountInput}
              onClick={handleApplyBulkDiscount}
              className="px-gutter-md py-1 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
            >
              Apply %
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Groups */}
      {loading ? (
        <div className="p-gutter-xl text-center text-body-sm text-on-surface-variant border border-outline-variant rounded-lg">
          Loading feature template checklist...
        </div>
      ) : groups.length === 0 ? (
        <div className="p-gutter-xl text-center text-body-sm text-on-surface-variant border border-dashed border-outline-variant rounded-lg">
          No preset groups in this template. Choose another template above or switch to the Single / Custom Feature tab.
        </div>
      ) : (
        <div className="flex flex-col gap-gutter-sm">
          {groups.map((grp) => {
            const term = featureSearch.trim().toLowerCase();
            const groupAll = items.filter((i) => i.groupId === grp.localId);
            const groupVisible = term
              ? groupAll.filter(
                  (i) =>
                    i.title.toLowerCase().includes(term) ||
                    i.description.toLowerCase().includes(term)
                )
              : groupAll;
            if (term && groupVisible.length === 0) return null;

            const selectableInGroup = groupAll.filter((i) => !i.alreadyAdded);
            const selectedInGroup = groupAll.filter((i) => i.selected);
            const allChecked =
              selectableInGroup.length > 0 &&
              selectableInGroup.every((i) => i.selected);
            const groupSubtotal = selectedInGroup.reduce((acc, i) => {
              const unit = i.customPrice !== null ? i.customPrice : i.defaultPrice;
              return acc + unit * (i.quantity || 1);
            }, 0);
            const groupDays = selectedInGroup.reduce(
              (acc, i) => acc + (i.estimatedDays || 0) * (i.quantity || 1),
              0
            );
            const isCollapsed = term ? false : openGroupId !== grp.localId;

            return (
              <div
                key={grp.localId}
                className="shrink-0 border border-outline-variant rounded-lg bg-surface-container-lowest overflow-hidden"
              >
                <div className="px-gutter-sm sm:px-gutter-md py-gutter-sm bg-surface-container-low/60 flex flex-wrap sm:flex-nowrap items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Select category ${grp.name}`}
                      checked={allChecked}
                      disabled={selectableInGroup.length === 0}
                      onChange={() => toggleGroup(grp.localId)}
                      className="rounded border-outline-variant text-secondary shrink-0"
                    />
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setOpenGroupId((prev) =>
                          prev === grp.localId ? null : grp.localId
                        )
                      }
                      className="flex items-center gap-1.5 text-left min-w-0"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" />
                      )}
                      <span className="font-title text-title-sm text-on-surface truncate">
                        {grp.name}
                      </span>
                      {grp.isCore && (
                        <span className="font-label text-label-sm text-primary bg-surface-container px-1.5 py-0.5 rounded-sm shrink-0">
                          Core
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-gutter-md shrink-0 tabular-nums">
                    <span className="hidden sm:inline text-body-sm text-on-surface-variant">
                      {selectedInGroup.length}/{groupAll.length} features · {groupDays}d
                    </span>
                    <span className="font-title text-title-sm text-on-surface">
                      {formatCurrency(groupSubtotal, currency)}
                    </span>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="divide-y divide-outline-variant">
                    {groupVisible.map((item) => {
                      const unitEffective =
                        item.customPrice !== null ? item.customPrice : item.defaultPrice;
                      const isCustomized =
                        item.customPrice !== null && item.customPrice !== item.defaultPrice;
                      const unitDiff = item.defaultPrice - unitEffective;

                      return (
                        <div
                          key={item.localId}
                          className={`p-gutter-sm sm:p-gutter-md flex flex-col sm:flex-row sm:items-start justify-between gap-gutter-sm sm:gap-gutter-md ${
                            item.alreadyAdded
                              ? 'bg-surface/80 opacity-70'
                              : item.selected
                              ? 'bg-surface-container-lowest'
                              : 'bg-surface/50'
                          }`}
                        >
                          <label className="flex items-start gap-gutter-sm min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={item.alreadyAdded}
                              checked={item.alreadyAdded || item.selected}
                              onChange={() =>
                                setItems((prev) =>
                                  prev.map((i) =>
                                    i.localId === item.localId
                                      ? { ...i, selected: !i.selected }
                                      : i
                                  )
                                )
                              }
                              className="mt-0.5 rounded border-outline-variant text-secondary shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-gutter-xs flex-wrap">
                                <span className="font-title text-title-sm text-on-surface">
                                  {item.title}
                                </span>
                                {item.alreadyAdded ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">
                                    Already Added
                                  </span>
                                ) : (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-sm font-label text-label-sm ${
                                      item.isRequired
                                        ? 'bg-surface-container text-primary'
                                        : 'bg-surface-variant/60 text-on-surface-variant'
                                    }`}
                                  >
                                    {item.isRequired ? 'Required' : 'Optional'}
                                  </span>
                                )}
                                <StatusBadge value={item.priority} />
                                <span className="text-body-sm text-on-surface-variant tabular-nums">
                                  {item.estimatedDays}d
                                </span>
                              </div>
                              {item.description && (
                                <p className="text-body-sm text-on-surface-variant mt-0.5">
                                  {item.description}
                                </p>
                              )}
                            </div>
                          </label>

                          <div className="flex flex-col items-start sm:items-end gap-1 pl-6 sm:pl-0 w-full sm:w-auto shrink-0 tabular-nums">
                            {item.alreadyAdded ? (
                              <span className="font-title text-title-sm text-on-surface-variant">
                                {formatCurrency(item.defaultPrice, currency)}
                              </span>
                            ) : (
                              <>
                                <div className="flex items-center gap-gutter-xs">
                                  <span className="text-body-sm text-on-surface-variant">
                                    {currency === 'INR' ? '₹' : currency}
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    aria-label={`Price for ${item.title}`}
                                    value={
                                      priceDrafts[item.localId] !== undefined
                                        ? priceDrafts[item.localId]
                                        : item.customPrice !== null
                                        ? item.customPrice
                                        : item.defaultPrice
                                    }
                                    onChange={(e) =>
                                      handlePriceChange(item.localId, e.target.value)
                                    }
                                    onBlur={() => handlePriceBlur(item.localId)}
                                    className="w-24 px-1.5 py-0.5 rounded border border-secondary/60 bg-surface-container-lowest font-title text-title-sm text-right text-on-surface focus:outline-none focus:border-secondary"
                                  />
                                  <input
                                    type="number"
                                    min="1"
                                    max="999"
                                    aria-label={`Quantity for ${item.title}`}
                                    title="Quantity"
                                    value={item.quantity}
                                    onChange={(e) => {
                                      const qty = Math.max(
                                        1,
                                        Math.min(999, Math.floor(Number(e.target.value) || 1))
                                      );
                                      setItems((prev) =>
                                        prev.map((i) =>
                                          i.localId === item.localId
                                            ? { ...i, quantity: qty }
                                            : i
                                        )
                                      );
                                    }}
                                    className="w-12 px-1 py-0.5 rounded border border-outline-variant bg-surface text-body-sm text-center"
                                  />
                                </div>
                                <div className="flex items-center gap-gutter-xs text-label-sm font-label flex-wrap justify-end">
                                  <span
                                    className={`text-on-surface-variant ${
                                      isCustomized ? 'line-through' : ''
                                    }`}
                                  >
                                    Default {formatCurrency(item.defaultPrice, currency)}
                                  </span>
                                  {isCustomized && unitDiff > 0 && item.defaultPrice > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container">
                                      Save {formatCurrency(unitDiff * item.quantity, currency)} (
                                      {formatPercent((unitDiff / item.defaultPrice) * 100)} off)
                                    </span>
                                  )}
                                  {isCustomized && unitDiff < 0 && (
                                    <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container">
                                      +{formatCurrency(Math.abs(unitDiff) * item.quantity, currency)}
                                    </span>
                                  )}
                                  {isCustomized && (
                                    <button
                                      type="button"
                                      onClick={() => handleRestore(item.localId)}
                                      className="text-secondary hover:underline"
                                    >
                                      Restore
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Sticky Action Bar */}
      <div className="sticky bottom-0 z-10 px-gutter-md sm:px-gutter-xl py-gutter-md bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm sm:gap-gutter-md border-t border-outline-variant">
        <label className="inline-flex items-center gap-gutter-sm text-body-sm text-on-surface cursor-pointer">
          <input
            type="checkbox"
            checked={addToBudget}
            onChange={(e) => setAddToBudget(e.target.checked)}
            className="rounded border-outline-variant text-secondary"
          />
          <span>Add selected amount to project budget</span>
        </label>

        <div className="flex items-center gap-gutter-sm w-full sm:w-auto">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 sm:flex-none px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || selectedItems.length === 0}
            onClick={handleSubmit}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50 tabular-nums"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>
              {submitting
                ? 'Adding...'
                : `Add Selected (${selectedItems.length}) · ${formatCurrency(
                    selectedTotal,
                    currency
                  )}${selectedDays > 0 ? ` · ${selectedDays}d` : ''}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
