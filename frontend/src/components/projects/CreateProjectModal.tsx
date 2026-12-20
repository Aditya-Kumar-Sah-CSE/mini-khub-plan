import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiClient, type CreateProjectPayload } from '../../services/apiClient';
import type {
  FeatureTemplateDetail,
  FeatureTemplateSummary,
  PricingMode,
  PriorityLevel,
  ProjectDetail,
} from '../../types/buildflow';
import { extractErrorMessage, formatCurrency } from '../../utils/format';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import { MilestoneDistributor } from './MilestoneDistributor';
import {
  computeBudgetSummary,
  createDefaultMilestones,
  distributeMilestonesByPercent,
  getEffectiveUnitPrice,
  type DraftFeatureGroup,
  type DraftFeatureItem,
  type DraftMilestone,
} from './pricingTypes';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (detail: ProjectDetail) => void;
}

function hydrateFromTemplate(tpl: FeatureTemplateDetail): {
  groups: DraftFeatureGroup[];
  items: DraftFeatureItem[];
} {
  const groups: DraftFeatureGroup[] = [];
  const items: DraftFeatureItem[] = [];

  for (const g of tpl.groups) {
    const groupLocalId = `grp_${g.id ?? g.slug}`;
    groups.push({
      localId: groupLocalId,
      slug: g.slug,
      name: g.name,
      description: g.description ?? '',
      isCore: Boolean(g.is_core),
    });

    for (const item of g.items) {
      items.push({
        localId: `item_${item.id ?? `${g.slug}_${item.title}`}`,
        groupId: groupLocalId,
        title: item.title,
        description: item.description ?? '',
        categorySlug: g.is_core ? 'basic' : 'additional',
        defaultPrice: Number(item.default_price || 0),
        customPrice: null,
        quantity: 1,
        estimatedDays: Number(item.estimated_days || 1),
        priority: item.priority || 'medium',
        isRequired: Boolean(item.is_required),
        isCustom: false,
        // Preselect Core/Required features cleanly by default; developer can still toggle any item
        selected: Boolean(item.is_required || g.is_core),
      });
    }
  }

  return { groups, items };
}

const CreateProjectModalInner: React.FC<{
  onClose: () => void;
  onCreated: (detail: ProjectDetail) => void;
}> = ({ onClose, onCreated }) => {
  // Step 1: Project Metadata
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [frontendTech, setFrontendTech] = useState('React 19');
  const [backendTech, setBackendTech] = useState('FastAPI');
  const [databaseTech, setDatabaseTech] = useState('PostgreSQL');
  const [hostingTech, setHostingTech] = useState('Vercel + Render');

  // Step 2: Template Engine State
  const [templates, setTemplates] = useState<FeatureTemplateSummary[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templateLoadingDetail, setTemplateLoadingDetail] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<FeatureTemplateDetail | null>(null);
  const [categoryLabel, setCategoryLabel] = useState('E-Commerce Platform');

  // Step 3: Groups & Features State (Project-specific copy; never mutates template!)
  const [groups, setGroups] = useState<DraftFeatureGroup[]>([]);
  const [items, setItems] = useState<DraftFeatureItem[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [featureSearch, setFeatureSearch] = useState('');

  // Step 4: Pricing & Negotiation Mode
  const [pricingMode, setPricingMode] = useState<PricingMode>('negotiated');
  const [discountInput, setDiscountInput] = useState('0');
  const [otherChargesInput, setOtherChargesInput] = useState('0');
  const [clientAgreedInput, setClientAgreedInput] = useState('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  // Custom Group & Custom Feature Forms
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [showFeatureForm, setShowFeatureForm] = useState(false);
  const [editingFeatureLocalId, setEditingFeatureLocalId] = useState<string | null>(null);
  const [featTitle, setFeatTitle] = useState('');
  const [featDesc, setFeatDesc] = useState('');
  const [featGroupId, setFeatGroupId] = useState('');
  const [featPrice, setFeatPrice] = useState('2500');
  const [featDays, setFeatDays] = useState('1');
  const [featPriority, setFeatPriority] = useState<PriorityLevel>('medium');
  const [featQty, setFeatQty] = useState('1');

  // Step 5: Milestones & Client Preferences
  const [milestones, setMilestones] = useState<DraftMilestone[]>(() =>
    createDefaultMilestones(0)
  );
  const [includeItemized, setIncludeItemized] = useState(true);
  const [allowClientRequests, setAllowClientRequests] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  const syncMilestonesToBudget = (
    nextGroups: DraftFeatureGroup[],
    nextItems: DraftFeatureItem[],
    nextMode: PricingMode,
    nextDiscount: string,
    nextOther: string
  ) => {
    const disc = Math.max(0, Number(nextDiscount || 0));
    const other = Math.max(0, Number(nextOther || 0));
    const nextSummary = computeBudgetSummary(
      nextGroups,
      nextItems,
      nextMode,
      Number.isNaN(disc) ? 0 : disc,
      Number.isNaN(other) ? 0 : other
    );
    setMilestones((prev) => distributeMilestonesByPercent(prev, nextSummary.finalBudget));
  };

  const applyTemplateDetail = (tpl: FeatureTemplateDetail) => {
    setSelectedTemplate(tpl);
    setCategoryLabel(tpl.category);
    const hydrated = hydrateFromTemplate(tpl);
    setGroups(hydrated.groups);
    setItems(hydrated.items);
    // Keep core group expanded and collapse secondary groups initially for crisp scannability
    const initialCollapsed: Record<string, boolean> = {};
    hydrated.groups.forEach((g, idx) => {
      initialCollapsed[g.localId] = !g.isCore && idx > 1;
    });
    setCollapsedGroups(initialCollapsed);
    setFeatureSearch('');
    setPriceDrafts({});
    syncMilestonesToBudget(
      hydrated.groups,
      hydrated.items,
      pricingMode,
      discountInput,
      otherChargesInput
    );
  };

  useEffect(() => {
    let active = true;
    apiClient
      .getTemplates()
      .then(async (list) => {
        if (!active) return;
        setTemplates(list);
        if (list.length > 0) {
          const defaultTpl =
            list.find((t) => t.slug === 'ecommerce-platform') ?? list[0];
          const detail = await apiClient.getTemplate(defaultTpl.id);
          if (!active) return;
          applyTemplateDetail(detail);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load feature templates.'));
      })
      .finally(() => {
        if (active) setTemplatesLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleSelectTemplate = async (tplSummary: FeatureTemplateSummary) => {
    setCategoryDropdownOpen(false);
    setCategorySearch('');
    setTemplateLoadingDetail(true);
    setError(null);
    try {
      const detail = await apiClient.getTemplate(tplSummary.id);
      applyTemplateDetail(detail);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load category template.'));
    } finally {
      setTemplateLoadingDetail(false);
    }
  };

  const handleResetTemplate = () => {
    if (!selectedTemplate) return;
    setDiscountInput('0');
    setOtherChargesInput('0');
    setClientAgreedInput('');
    const hydrated = hydrateFromTemplate(selectedTemplate);
    setGroups(hydrated.groups);
    setItems(hydrated.items);
    const initialCollapsed: Record<string, boolean> = {};
    hydrated.groups.forEach((g, idx) => {
      initialCollapsed[g.localId] = !g.isCore && idx > 1;
    });
    setCollapsedGroups(initialCollapsed);
    setFeatureSearch('');
    setPriceDrafts({});
    syncMilestonesToBudget(hydrated.groups, hydrated.items, pricingMode, '0', '0');
  };

  const discountAmount = Math.max(0, Number(discountInput || 0));
  const otherCharges = Math.max(0, Number(otherChargesInput || 0));
  const clientAgreedBudget =
    clientAgreedInput.trim() === '' ? null : Math.max(0, Number(clientAgreedInput));

  const summary = useMemo(
    () =>
      computeBudgetSummary(
        groups,
        items,
        pricingMode,
        Number.isNaN(discountAmount) ? 0 : discountAmount,
        Number.isNaN(otherCharges) ? 0 : otherCharges
      ),
    [groups, items, pricingMode, discountAmount, otherCharges]
  );

  const filteredTemplates = useMemo(() => {
    if (!categorySearch.trim()) return templates;
    const term = categorySearch.trim().toLowerCase();
    return templates.filter(
      (t) =>
        t.category.toLowerCase().includes(term) ||
        t.name.toLowerCase().includes(term) ||
        (t.description ?? '').toLowerCase().includes(term)
    );
  }, [templates, categorySearch]);

  const filteredItemsByGroup = useMemo(() => {
    const term = featureSearch.trim().toLowerCase();
    const map: Record<string, DraftFeatureItem[]> = {};
    for (const g of groups) map[g.localId] = [];
    for (const item of items) {
      if (
        term &&
        !item.title.toLowerCase().includes(term) &&
        !item.description.toLowerCase().includes(term)
      ) {
        continue;
      }
      if (!map[item.groupId]) map[item.groupId] = [];
      map[item.groupId].push(item);
    }
    return map;
  }, [groups, items, featureSearch]);

  const updateItemsAndSync = (updater: (prev: DraftFeatureItem[]) => DraftFeatureItem[]) => {
    const next = updater(items);
    setItems(next);
    syncMilestonesToBudget(groups, next, pricingMode, discountInput, otherChargesInput);
  };

  const toggleItemSelected = (localId: string) => {
    updateItemsAndSync((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, selected: !i.selected } : i))
    );
  };

  const toggleGroupSelected = (groupId: string) => {
    const groupItems = items.filter((i) => i.groupId === groupId);
    const allSelected = groupItems.length > 0 && groupItems.every((i) => i.selected);
    updateItemsAndSync((prev) =>
      prev.map((i) => (i.groupId === groupId ? { ...i, selected: !allSelected } : i))
    );
  };

  const handleSelectAll = (checked: boolean) => {
    updateItemsAndSync((prev) => prev.map((i) => ({ ...i, selected: checked })));
  };

  const handleCustomPriceChange = (localId: string, rawVal: string) => {
    if (rawVal.trim() === '') {
      setPriceDrafts((prev) => ({ ...prev, [localId]: '' }));
      updateItemsAndSync((prev) =>
        prev.map((i) => (i.localId === localId ? { ...i, customPrice: null } : i))
      );
      return;
    }
    const parsed = Number(rawVal);
    if (Number.isNaN(parsed) || parsed < 0) return;
    setPriceDrafts((prev) => ({ ...prev, [localId]: rawVal }));
    updateItemsAndSync((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, customPrice: parsed } : i))
    );
  };

  const handleCustomPriceBlur = (localId: string) => {
    setPriceDrafts((prev) => {
      if (!(localId in prev)) return prev;
      const next = { ...prev };
      delete next[localId];
      return next;
    });
  };

  const handleRestoreDefaultPrice = (localId: string) => {
    handleCustomPriceBlur(localId);
    updateItemsAndSync((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, customPrice: null } : i))
    );
  };

  const handleQtyChange = (localId: string, rawVal: string) => {
    const qty = Math.max(1, Math.min(999, Math.floor(Number(rawVal) || 1)));
    updateItemsAndSync((prev) =>
      prev.map((i) => (i.localId === localId ? { ...i, quantity: qty } : i))
    );
  };

  const handleRemoveItem = (localId: string) => {
    updateItemsAndSync((prev) => prev.filter((i) => i.localId !== localId));
  };

  const handleAddGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const localId = `custom_grp_${Date.now()}`;
    setGroups((prev) => [
      ...prev,
      {
        localId,
        slug: trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: trimmed,
        description: 'Custom feature group',
        isCore: false,
        isCustomGroup: true,
      },
    ]);
    setFeatGroupId(localId);
    setCollapsedGroups((prev) => ({ ...prev, [localId]: false }));
    setNewGroupName('');
    setShowAddGroup(false);
  };

  const openAddFeatureForm = (preferredGroupId?: string) => {
    setEditingFeatureLocalId(null);
    setFeatTitle('');
    setFeatDesc('');
    setFeatGroupId(preferredGroupId || groups[0]?.localId || '');
    setFeatPrice('2500');
    setFeatDays('1');
    setFeatPriority('medium');
    setFeatQty('1');
    setShowFeatureForm(true);
  };

  const openEditFeatureForm = (item: DraftFeatureItem) => {
    setEditingFeatureLocalId(item.localId);
    setFeatTitle(item.title);
    setFeatDesc(item.description);
    setFeatGroupId(item.groupId);
    setFeatPrice(String(getEffectiveUnitPrice(item, pricingMode)));
    setFeatDays(String(item.estimatedDays));
    setFeatPriority(item.priority);
    setFeatQty(String(item.quantity));
    setShowFeatureForm(true);
  };

  const handleSaveFeatureForm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = featTitle.trim();
    const numericPrice = Math.max(0, Number(featPrice || 0));
    const numericDays = Math.max(0, Number(featDays || 0));
    const numericQty = Math.max(1, Math.floor(Number(featQty || 1)));
    if (!trimmed || Number.isNaN(numericPrice)) return;

    let targetGroupId = featGroupId;
    if (!targetGroupId || !groups.some((g) => g.localId === targetGroupId)) {
      const customGrpId = `custom_grp_${Date.now()}`;
      setGroups((prev) => [
        ...prev,
        {
          localId: customGrpId,
          slug: 'custom_features',
          name: 'Custom Features',
          description: 'Project-specific custom modules',
          isCore: false,
          isCustomGroup: true,
        },
      ]);
      targetGroupId = customGrpId;
    }

    if (editingFeatureLocalId) {
      updateItemsAndSync((prev) =>
        prev.map((item) =>
          item.localId === editingFeatureLocalId
            ? {
                ...item,
                groupId: targetGroupId,
                title: trimmed,
                description: featDesc.trim(),
                customPrice: numericPrice,
                defaultPrice: item.isCustom ? numericPrice : item.defaultPrice,
                estimatedDays: numericDays,
                priority: featPriority,
                quantity: numericQty,
              }
            : item
        )
      );
    } else {
      const newLocalId = `custom_item_${Date.now()}`;
      const nextGroups = groups.some((g) => g.localId === targetGroupId)
        ? groups
        : [
            ...groups,
            {
              localId: targetGroupId,
              slug: 'custom_features',
              name: 'Custom Features',
              description: 'Project-specific custom modules',
              isCore: false,
              isCustomGroup: true,
            },
          ];
      const nextItems = [
        ...items,
        {
          localId: newLocalId,
          groupId: targetGroupId,
          title: trimmed,
          description: featDesc.trim() || 'Custom scoped project module',
          categorySlug: 'custom',
          defaultPrice: numericPrice,
          customPrice: numericPrice,
          quantity: numericQty,
          estimatedDays: numericDays,
          priority: featPriority,
          isRequired: false,
          isCustom: true,
          selected: true,
        },
      ];
      setItems(nextItems);
      syncMilestonesToBudget(nextGroups, nextItems, pricingMode, discountInput, otherChargesInput);
      setCollapsedGroups((prev) => ({ ...prev, [targetGroupId]: false }));
    }

    setShowFeatureForm(false);
    setEditingFeatureLocalId(null);
  };

  const milestonePctSum =
    Math.round(milestones.reduce((acc, m) => acc + (m.percentage || 0), 0) * 100) / 100;
  const milestoneAmtSum = Math.round(milestones.reduce((acc, m) => acc + (m.amount || 0), 0));
  const milestonesValid =
    milestones.length === 0 ||
    (Math.abs(milestonePctSum - 100) <= 0.05 &&
      (summary.finalBudget === 0 || Math.abs(milestoneAmtSum - summary.finalBudget) <= 1));

  const agreedMismatch =
    pricingMode === 'negotiated' &&
    clientAgreedBudget !== null &&
    !Number.isNaN(clientAgreedBudget) &&
    Math.round(clientAgreedBudget) !== summary.finalBudget;

  const submitProject = async (status: 'active' | 'draft') => {
    if (!name.trim()) {
      setError('Application name is required.');
      return;
    }
    if (!clientName.trim()) {
      setError('Client name is required.');
      return;
    }
    if (!milestonesValid) {
      setError(
        `Milestone breakdown must total 100% and ${formatCurrency(summary.finalBudget, currency)}.`
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const groupNameMap = Object.fromEntries(groups.map((g) => [g.localId, g.name]));
      const selectedFeatures = items
        .filter((i) => i.selected)
        .map((i) => {
          const unit = getEffectiveUnitPrice(i, pricingMode);
          const customPrice =
            pricingMode === 'negotiated' || i.isCustom ? i.customPrice ?? unit : null;
          return {
            title: i.title,
            description: i.description || undefined,
            group_name: groupNameMap[i.groupId] || 'General',
            category_slug: i.isCustom ? 'custom' : i.categorySlug,
            status: 'not_started',
            priority: i.priority,
            default_price: i.defaultPrice,
            custom_price: customPrice,
            quantity: i.quantity,
            estimated_days: i.estimatedDays,
            price: unit * i.quantity,
            is_required: i.isRequired,
            is_custom: i.isCustom,
          };
        });

      const payload: CreateProjectPayload = {
        name: name.trim(),
        category: categoryLabel,
        description: `${categoryLabel} built with ${frontendTech} and ${backendTech}.`,
        status,
        client_name: clientName.trim(),
        tech_stack: {
          frontend: frontendTech,
          backend: backendTech,
          database: databaseTech,
          hosting: hostingTech,
          other: 'UPI / Razorpay Ready',
        },
        currency,
        payment_type: 'milestone',
        template_id: selectedTemplate?.id ?? null,
        pricing_mode: pricingMode,
        default_budget: summary.defaultBudget,
        negotiated_budget: summary.negotiatedSubtotal,
        discount_amount: pricingMode === 'negotiated' ? discountAmount : 0,
        other_charges: pricingMode === 'negotiated' ? otherCharges : 0,
        client_agreed_budget:
          pricingMode === 'negotiated' && clientAgreedBudget !== null
            ? clientAgreedBudget
            : null,
        total_budget: summary.finalBudget,
        allow_client_requests: allowClientRequests,
        allow_client_task_visibility: true,
        enable_payment_tracking: true,
        enable_progress_sharing: true,
        include_itemized_in_client_view: includeItemized,
        features: selectedFeatures,
        milestones: milestones.map((m, idx) => ({
          title: m.title.trim() || `Milestone ${idx + 1}`,
          phase_name: m.phaseName,
          amount: m.amount,
          percentage: m.percentage,
          progress_percent: 0,
          due_date: m.dueDate || null,
          status: idx === 0 ? 'in_progress' : 'planned',
          sort_order: idx + 1,
        })),
        generate_share_link: true,
      };

      const detail = await apiClient.createProject(payload);
      onCreated(detail);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create project.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      title="Create Project"
      subtitle="Smart quotation builder with industry feature templates, negotiable pricing, and live milestones."
      onClose={onClose}
      maxWidthClass="max-w-6xl"
      headerIcon={<ShoppingBag className="w-4 h-4" aria-hidden="true" />}
      headerBadge={
        <span className="inline-flex items-center px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
          {categoryLabel}
        </span>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <Link2 className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
            <span className="font-mono text-mono-sm text-on-surface-variant">
              Private token URL generated · {summary.selectedCount} features · ~
              {summary.estimatedDaysTotal}d est.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm sm:gap-gutter-md">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-md hover:bg-surface-container-low"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => submitProject('draft')}
              disabled={submitting}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-md hover:bg-surface-container-low"
            >
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => submitProject('active')}
              disabled={submitting || !milestonesValid}
              className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container tabular-nums"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Creating...'
                  : `Create Project · ${formatCurrency(summary.finalBudget, currency)}`}
              </span>
            </button>
          </div>
        </div>
      }
    >
      <div className="p-gutter-lg sm:p-gutter-xl grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        {/* Left Scrollable Column */}
        <div className="lg:col-span-7 flex flex-col gap-gutter-lg min-w-0">
          {error && (
            <div
              role="alert"
              className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
            >
              {error}
            </div>
          )}

          {/* Step Guide */}
          <div className="flex flex-wrap items-center gap-gutter-xs text-label-sm font-label text-on-surface-variant">
            <span className="px-2 py-0.5 rounded bg-surface-container text-primary">
              1. Details &amp; Category
            </span>
            <span>→</span>
            <span className="px-2 py-0.5 rounded bg-surface-container-low">
              2. Feature Checklist
            </span>
            <span>→</span>
            <span className="px-2 py-0.5 rounded bg-surface-container-low">
              3. Negotiate Prices
            </span>
            <span>→</span>
            <span className="px-2 py-0.5 rounded bg-surface-container-low">
              4. Milestones &amp; Save
            </span>
          </div>

          {/* 1. Metadata & Searchable Category Selector */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Application Name *
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., NovaMart E-Commerce v2"
                className="w-full px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Client Name *
              </span>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g., Aarav Retail Pvt Ltd"
                className="w-full px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              />
            </label>

            {/* Searchable Application Category / Template Selector */}
            <div ref={dropdownRef} className="relative flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Application Category (Feature Template)
              </span>
              <button
                type="button"
                aria-label="Select application category"
                onClick={() => setCategoryDropdownOpen((prev) => !prev)}
                className="w-full px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface flex items-center justify-between gap-gutter-sm hover:border-secondary"
              >
                <span className="truncate">
                  {templatesLoading ? 'Loading templates...' : categoryLabel}
                </span>
                <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
              </button>

              {categoryDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-lg overflow-hidden">
                  <div className="p-gutter-sm border-b border-outline-variant relative">
                    <Search
                      className="w-3.5 h-3.5 text-on-surface-variant absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      autoFocus
                      value={categorySearch}
                      onChange={(e) => setCategorySearch(e.target.value)}
                      placeholder="Search 13 categories..."
                      className="w-full pl-8 pr-3 py-1.5 rounded border border-outline-variant bg-surface text-body-sm focus:border-secondary focus:outline-none"
                    />
                  </div>
                  <ul className="max-h-64 overflow-y-auto divide-y divide-outline-variant/50">
                    {filteredTemplates.map((tpl) => {
                      const active = selectedTemplate?.id === tpl.id;
                      return (
                        <li key={tpl.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectTemplate(tpl)}
                            className={`w-full text-left px-gutter-md py-gutter-sm hover:bg-surface-container-low transition-colors ${
                              active ? 'bg-surface-container' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-gutter-sm">
                              <span className="font-title text-title-sm text-on-surface">
                                {tpl.category}
                              </span>
                              <span className="font-label text-label-sm text-secondary tabular-nums shrink-0">
                                {tpl.feature_count} features
                              </span>
                            </div>
                            <p className="text-body-sm text-on-surface-variant truncate mt-0.5 tabular-nums">
                              {tpl.feature_count > 0
                                ? `${tpl.group_count} groups · ~${tpl.estimated_days_total}d · Default ${formatCurrency(
                                    tpl.default_total,
                                    currency
                                  )}`
                                : 'Blank canvas for unlimited custom groups'}
                            </p>
                          </button>
                        </li>
                      );
                    })}
                    {filteredTemplates.length === 0 && (
                      <li className="px-gutter-md py-gutter-md text-body-sm text-on-surface-variant text-center">
                        No matching categories found.
                      </li>
                    )}
                  </ul>
                </div>
              )}
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">Currency</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </label>
          </section>

          {/* Tech Stack */}
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-sm text-on-surface-variant">Tech Stack</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
              {[
                ['Frontend', frontendTech, setFrontendTech],
                ['Backend', backendTech, setBackendTech],
                ['Database', databaseTech, setDatabaseTech],
                ['Hosting', hostingTech, setHostingTech],
              ].map(([lbl, val, setter]) => (
                <label
                  key={lbl as string}
                  className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface flex flex-col gap-0.5"
                >
                  <span className="font-label text-label-sm text-on-surface-variant">
                    {lbl as string}
                  </span>
                  <input
                    type="text"
                    value={val as string}
                    onChange={(e) =>
                      (setter as React.Dispatch<React.SetStateAction<string>>)(e.target.value)
                    }
                    className="font-mono text-mono-sm text-primary bg-transparent focus:outline-none w-full"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Pricing Mode Switcher */}
          <section className="bg-surface-container-low/60 border border-outline-variant rounded-lg p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div>
                <h3 className="font-title text-title-sm text-on-surface">Pricing Mode</h3>
                <p className="text-body-sm text-on-surface-variant">
                  Switch to Custom Negotiated Pricing to edit any feature price, apply discounts, or add charges.
                </p>
              </div>
              <div
                role="tablist"
                aria-label="Pricing mode"
                className="inline-flex p-1 rounded bg-surface-container-lowest border border-outline-variant gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={pricingMode === 'standard'}
                  onClick={() => {
                    setPricingMode('standard');
                    syncMilestonesToBudget(groups, items, 'standard', discountInput, otherChargesInput);
                  }}
                  className={`px-gutter-md py-1 rounded-sm font-label text-label-sm ${
                    pricingMode === 'standard'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Standard Pricing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={pricingMode === 'negotiated'}
                  onClick={() => {
                    setPricingMode('negotiated');
                    syncMilestonesToBudget(groups, items, 'negotiated', discountInput, otherChargesInput);
                  }}
                  className={`px-gutter-md py-1 rounded-sm font-label text-label-sm ${
                    pricingMode === 'negotiated'
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Custom Negotiated Pricing
                </button>
              </div>
            </div>

            {pricingMode === 'negotiated' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Client Discount ({currency === 'INR' ? '₹' : currency})
                  </span>
                  <input
                    type="number"
                    min="0"
                    aria-label="Client Discount"
                    value={discountInput}
                    onChange={(e) => {
                      if (Number(e.target.value) >= 0 || e.target.value === '') {
                        setDiscountInput(e.target.value);
                        syncMilestonesToBudget(groups, items, pricingMode, e.target.value, otherChargesInput);
                      }
                    }}
                    className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Other Charges ({currency === 'INR' ? '₹' : currency})
                  </span>
                  <input
                    type="number"
                    min="0"
                    aria-label="Other Charges"
                    value={otherChargesInput}
                    onChange={(e) => {
                      if (Number(e.target.value) >= 0 || e.target.value === '') {
                        setOtherChargesInput(e.target.value);
                        syncMilestonesToBudget(groups, items, pricingMode, discountInput, e.target.value);
                      }
                    }}
                    className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Client Agreed Budget
                  </span>
                  <input
                    type="number"
                    min="0"
                    aria-label="Client Agreed Budget"
                    placeholder="Optional target"
                    value={clientAgreedInput}
                    onChange={(e) => {
                      if (Number(e.target.value) >= 0 || e.target.value === '') {
                        setClientAgreedInput(e.target.value);
                      }
                    }}
                    className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
              </div>
            )}
          </section>

          {/* Feature Checklist Toolbar */}
          <section aria-label="Feature template checklist" className="flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm">
                <h3 className="font-title text-title-sm text-on-surface flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-secondary" aria-hidden="true" />
                  Feature Template Checklist
                </h3>
                <span className="font-label text-label-sm text-secondary bg-surface-container px-gutter-sm py-0.5 rounded tabular-nums">
                  {summary.selectedCount} / {summary.totalCount} selected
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
                  onClick={handleResetTemplate}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Reset Template
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-gutter-sm">
              <div className="relative flex-1 min-w-[180px]">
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
              <button
                type="button"
                onClick={() => setShowAddGroup((prev) => !prev)}
                className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low"
              >
                <FolderPlus className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                Add Custom Group
              </button>
              <button
                type="button"
                onClick={() => openAddFeatureForm()}
                className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-secondary text-on-secondary font-label text-label-sm hover:bg-secondary-container"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Custom Feature
              </button>
            </div>

            {/* Inline Add Custom Group */}
            {showAddGroup && (
              <div className="p-gutter-md rounded-lg border border-secondary/40 bg-surface-container-low/50 flex flex-wrap items-center gap-gutter-sm">
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Group name (e.g., AI Integration)"
                  className="flex-1 min-w-[180px] px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowAddGroup(false)}
                  className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddGroup}
                  className="px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm"
                >
                  Create Group
                </button>
              </div>
            )}

            {/* Inline Add / Edit Custom Feature Form */}
            {showFeatureForm && (
              <form
                onSubmit={handleSaveFeatureForm}
                className="p-gutter-md rounded-lg border border-secondary/40 bg-surface-container-low/50 grid grid-cols-1 sm:grid-cols-12 gap-gutter-sm"
              >
                <div className="sm:col-span-12 flex items-center justify-between">
                  <span className="font-title text-title-sm text-primary">
                    {editingFeatureLocalId ? 'Edit Feature Details' : 'Add Custom Feature'}
                  </span>
                </div>
                <label className="sm:col-span-7 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Feature Name *
                  </span>
                  <input
                    type="text"
                    required
                    value={featTitle}
                    onChange={(e) => setFeatTitle(e.target.value)}
                    placeholder="e.g., AI Chatbot"
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
                  />
                </label>
                <label className="sm:col-span-5 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Group / Category
                  </span>
                  <select
                    value={featGroupId}
                    onChange={(e) => setFeatGroupId(e.target.value)}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
                  >
                    {groups.length === 0 && <option value="">Custom Features</option>}
                    {groups.map((g) => (
                      <option key={g.localId} value={g.localId}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-12 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Description
                  </span>
                  <input
                    type="text"
                    value={featDesc}
                    onChange={(e) => setFeatDesc(e.target.value)}
                    placeholder="Short scope description..."
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
                  />
                </label>
                <label className="sm:col-span-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Price</span>
                  <input
                    type="number"
                    min="0"
                    value={featPrice}
                    onChange={(e) => setFeatPrice(e.target.value)}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
                <label className="sm:col-span-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Est. Days
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={featDays}
                    onChange={(e) => setFeatDays(e.target.value)}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
                <label className="sm:col-span-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Priority</span>
                  <select
                    value={featPriority}
                    onChange={(e) => setFeatPriority(e.target.value as PriorityLevel)}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
                <label className="sm:col-span-3 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Qty</span>
                  <input
                    type="number"
                    min="1"
                    value={featQty}
                    onChange={(e) => setFeatQty(e.target.value)}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums"
                  />
                </label>
                <div className="sm:col-span-12 flex justify-end gap-gutter-sm pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFeatureForm(false);
                      setEditingFeatureLocalId(null);
                    }}
                    className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm"
                  >
                    {editingFeatureLocalId ? 'Update Feature' : 'Add to Scope'}
                  </button>
                </div>
              </form>
            )}

            {/* Collapsible Feature Groups */}
            {templateLoadingDetail ? (
              <div className="p-gutter-xl text-center text-body-sm text-on-surface-variant border border-outline-variant rounded-lg">
                Loading feature template...
              </div>
            ) : groups.length === 0 ? (
              <div className="p-gutter-xl text-center border border-dashed border-outline-variant rounded-lg flex flex-col items-center gap-gutter-sm">
                <p className="font-title text-title-sm text-on-surface">
                  Custom Application Blueprint
                </p>
                <p className="text-body-sm text-on-surface-variant">
                  Create custom feature groups (e.g., AI Integration, Core Setup) and add unlimited features with negotiated pricing.
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddGroup(true)}
                  className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-primary text-on-primary font-label text-label-sm"
                >
                  <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add First Group
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {groups.map((grp) => {
                  const groupAll = items.filter((i) => i.groupId === grp.localId);
                  const groupVisible = filteredItemsByGroup[grp.localId] ?? [];
                  if (featureSearch.trim() && groupVisible.length === 0) return null;

                  const selectedInGroup = groupAll.filter((i) => i.selected);
                  const allGroupChecked =
                    groupAll.length > 0 && selectedInGroup.length === groupAll.length;
                  const groupSubtotal = selectedInGroup.reduce(
                    (acc, i) => acc + getEffectiveUnitPrice(i, pricingMode) * (i.quantity || 1),
                    0
                  );
                  const groupDays = selectedInGroup.reduce(
                    (acc, i) => acc + (i.estimatedDays || 0) * (i.quantity || 1),
                    0
                  );
                  const isCollapsed = featureSearch.trim()
                    ? false
                    : Boolean(collapsedGroups[grp.localId]);

                  return (
                    <div
                      key={grp.localId}
                      className="border border-outline-variant rounded-lg bg-surface-container-lowest overflow-hidden"
                    >
                      <div className="px-gutter-md py-gutter-sm bg-surface-container-low/60 flex items-center justify-between gap-gutter-sm">
                        <div className="flex items-center gap-gutter-sm min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`Select category ${grp.name}`}
                            checked={allGroupChecked}
                            onChange={() => toggleGroupSelected(grp.localId)}
                            className="rounded border-outline-variant text-secondary shrink-0"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({
                                ...prev,
                                [grp.localId]: !prev[grp.localId],
                              }))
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
                          <button
                            type="button"
                            aria-label={`Add feature to ${grp.name}`}
                            onClick={() => openAddFeatureForm(grp.localId)}
                            className="p-1 text-secondary hover:bg-surface-container rounded"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {!isCollapsed && (
                        <div className="divide-y divide-outline-variant">
                          {groupVisible.length === 0 ? (
                            <p className="px-gutter-md py-gutter-sm text-body-sm text-on-surface-variant">
                              No features in this group yet. Click + to add one.
                            </p>
                          ) : (
                            groupVisible.map((item) => {
                              const unitEffective = getEffectiveUnitPrice(item, pricingMode);
                              const lineTotal = unitEffective * (item.quantity || 1);
                              const isCustomized =
                                item.customPrice !== null &&
                                item.customPrice !== item.defaultPrice;
                              const unitDiff = item.defaultPrice - unitEffective;
                              const showInlineInput =
                                pricingMode === 'negotiated' || editingPriceId === item.localId;

                              return (
                                <div
                                  key={item.localId}
                                  className={`p-gutter-md flex flex-col gap-gutter-xs transition-colors ${
                                    item.selected
                                      ? 'bg-surface-container-lowest'
                                      : 'bg-surface/60 opacity-75'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-gutter-md">
                                    <label className="flex items-start gap-gutter-sm min-w-0 flex-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={item.selected}
                                        onChange={() => toggleItemSelected(item.localId)}
                                        className="mt-0.5 rounded border-outline-variant text-secondary shrink-0"
                                      />
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-gutter-xs flex-wrap">
                                          <span className="font-title text-title-sm text-on-surface">
                                            {item.title}
                                          </span>
                                          <span
                                            className={`px-1.5 py-0.5 rounded-sm font-label text-label-sm ${
                                              item.isRequired
                                                ? 'bg-surface-container text-primary'
                                                : 'bg-surface-variant/60 text-on-surface-variant'
                                            }`}
                                          >
                                            {item.isRequired ? 'Required' : 'Optional'}
                                          </span>
                                          {item.isCustom && (
                                            <span className="px-1.5 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                                              Custom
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

                                    {/* Price & Edit Controls */}
                                    <div className="flex flex-col items-end gap-1 shrink-0 tabular-nums">
                                      <div className="flex items-center gap-gutter-xs">
                                        {showInlineInput ? (
                                          <>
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
                                                handleCustomPriceChange(
                                                  item.localId,
                                                  e.target.value
                                                )
                                              }
                                              onBlur={() => handleCustomPriceBlur(item.localId)}
                                              className="w-24 px-1.5 py-0.5 rounded border border-secondary/60 bg-surface-container-lowest font-title text-title-sm text-right text-on-surface focus:outline-none focus:border-secondary"
                                            />
                                            <input
                                              type="number"
                                              min="1"
                                              max="999"
                                              aria-label={`Quantity for ${item.title}`}
                                              title="Quantity"
                                              value={item.quantity}
                                              onChange={(e) =>
                                                handleQtyChange(item.localId, e.target.value)
                                              }
                                              className="w-12 px-1 py-0.5 rounded border border-outline-variant bg-surface text-body-sm text-center"
                                            />
                                          </>
                                        ) : (
                                          <>
                                            <span className="font-title text-title-sm text-on-surface">
                                              {formatCurrency(lineTotal, currency)}
                                            </span>
                                            <button
                                              type="button"
                                              aria-label={`Edit price for ${item.title}`}
                                              onClick={() => {
                                                setPricingMode('negotiated');
                                                setEditingPriceId(item.localId);
                                              }}
                                              className="p-1 text-secondary hover:bg-surface-container rounded"
                                              title="Edit Price"
                                            >
                                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                          </>
                                        )}
                                      </div>

                                      {/* Default vs Negotiated / Savings / Restore */}
                                      <div className="flex items-center gap-gutter-xs text-label-sm font-label flex-wrap justify-end">
                                        {!item.isCustom && (
                                          <span
                                            className={`text-on-surface-variant ${
                                              isCustomized ? 'line-through' : ''
                                            }`}
                                          >
                                            Default {formatCurrency(item.defaultPrice, currency)}
                                          </span>
                                        )}
                                        {isCustomized && unitDiff > 0 && (
                                          <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container">
                                            Save {formatCurrency(unitDiff * item.quantity, currency)}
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
                                            onClick={() => handleRestoreDefaultPrice(item.localId)}
                                            className="text-secondary hover:underline"
                                          >
                                            Restore
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          aria-label={`Edit details for ${item.title}`}
                                          onClick={() => openEditFeatureForm(item)}
                                          className="text-on-surface-variant hover:text-on-surface"
                                        >
                                          Edit
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Remove ${item.title}`}
                                          onClick={() => handleRemoveItem(item.localId)}
                                          className="text-error hover:opacity-80"
                                        >
                                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Pricing Summary & Milestone Breakdown */}
        <aside className="lg:col-span-5 lg:sticky lg:top-0 flex flex-col gap-gutter-md bg-surface border border-outline-variant rounded-lg p-gutter-lg">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-md text-on-surface-variant">
                Final Project Budget
              </span>
              <span className="font-mono text-mono-sm text-on-surface-variant bg-surface-container-low px-1.5 py-0.5 rounded-sm">
                {currency} · {pricingMode === 'negotiated' ? 'Negotiated' : 'Standard'}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-gutter-sm">
              <span className="font-headline text-display-lg-mobile text-primary tabular-nums">
                {formatCurrency(summary.finalBudget, currency)}
              </span>
              <span className="font-label text-label-sm text-secondary tabular-nums">
                {summary.selectedCount} features · ~{summary.estimatedDaysTotal}d
              </span>
            </div>

            {/* Detailed Formula Breakdown */}
            <dl className="divide-y divide-outline-variant/60 text-body-sm tabular-nums">
              <div className="py-1 flex justify-between">
                <dt className="text-on-surface-variant">Default Budget</dt>
                <dd className="text-on-surface font-medium">
                  {formatCurrency(summary.defaultBudget, currency)}
                </dd>
              </div>
              <div className="py-1 flex justify-between">
                <dt className="text-on-surface-variant">Negotiated Subtotal</dt>
                <dd className="text-on-surface font-medium">
                  {formatCurrency(summary.negotiatedSubtotal, currency)}
                </dd>
              </div>
              {pricingMode === 'negotiated' && otherCharges > 0 && (
                <div className="py-1 flex justify-between">
                  <dt className="text-on-surface-variant">Other Charges</dt>
                  <dd className="text-on-surface">
                    +{formatCurrency(otherCharges, currency)}
                  </dd>
                </div>
              )}
              {pricingMode === 'negotiated' && discountAmount > 0 && (
                <div className="py-1 flex justify-between">
                  <dt className="text-on-surface-variant">Client Discount</dt>
                  <dd className="text-success font-medium">
                    -{formatCurrency(discountAmount, currency)}
                  </dd>
                </div>
              )}
              <div className="py-1.5 flex justify-between">
                <dt className="font-title text-title-sm text-on-surface">Total Savings</dt>
                <dd
                  className={`font-title text-title-sm ${
                    summary.totalSavings > 0
                      ? 'text-success'
                      : summary.totalSavings < 0
                      ? 'text-warning'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {summary.totalSavings >= 0
                    ? formatCurrency(summary.totalSavings, currency)
                    : `+${formatCurrency(Math.abs(summary.totalSavings), currency)}`}
                </dd>
              </div>
            </dl>

            {/* Client Agreed Budget Mismatch Warning (never overwrites!) */}
            {agreedMismatch && clientAgreedBudget !== null && (
              <div
                role="alert"
                className="p-gutter-sm rounded border border-warning/50 bg-warning-container/60 text-on-warning-container text-body-sm flex items-start gap-gutter-xs"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Calculated budget ({formatCurrency(summary.finalBudget, currency)}) differs from
                  Client Agreed Budget ({formatCurrency(clientAgreedBudget, currency)}) by{' '}
                  <strong>
                    {formatCurrency(Math.abs(summary.finalBudget - clientAgreedBudget), currency)}
                  </strong>
                  . Adjust feature prices or discount manually.
                </span>
              </div>
            )}

            {/* Budget Composition Bar */}
            <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline-variant">
              <div className="flex items-center justify-between text-label-sm font-label">
                <span className="text-on-surface-variant">Budget Composition</span>
                <span className="text-on-surface tabular-nums">
                  {Math.round(summary.coreSharePct)}% Core ·{' '}
                  {Math.round(summary.additionalSharePct)}% Add-on ·{' '}
                  {Math.round(summary.customSharePct)}% Custom
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container-low overflow-hidden flex gap-0.5">
                <div className="h-full bg-primary" style={{ width: `${summary.coreSharePct}%` }} />
                <div
                  className="h-full bg-secondary"
                  style={{ width: `${summary.additionalSharePct}%` }}
                />
                <div className="h-full bg-success" style={{ width: `${summary.customSharePct}%` }} />
              </div>
            </div>
          </div>

          <MilestoneDistributor
            milestones={milestones}
            finalBudget={summary.finalBudget}
            currency={currency}
            onChange={setMilestones}
          />

          <div className="flex flex-col gap-gutter-sm">
            <label className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded bg-surface-container-lowest border border-outline-variant cursor-pointer">
              <span className="text-body-sm text-on-surface">
                Include itemized breakdown in client link
              </span>
              <input
                type="checkbox"
                checked={includeItemized}
                onChange={(e) => setIncludeItemized(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
            </label>
            <label className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded bg-surface-container-lowest border border-outline-variant cursor-pointer">
              <span className="text-body-sm text-on-surface">Allow client feature requests</span>
              <input
                type="checkbox"
                checked={allowClientRequests}
                onChange={(e) => setAllowClientRequests(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
            </label>
          </div>
        </aside>
      </div>
    </Modal>
  );
};

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  if (!isOpen) return null;
  return <CreateProjectModalInner onClose={onClose} onCreated={onCreated} />;
};
