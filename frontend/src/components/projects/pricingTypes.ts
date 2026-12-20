import type { PricingMode, PriorityLevel } from '../../types/buildflow';

export interface DraftFeatureItem {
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
  isCustom: boolean;
  selected: boolean;
}

export interface DraftFeatureGroup {
  localId: string;
  slug: string;
  name: string;
  description: string;
  isCore: boolean;
  isCustomGroup?: boolean;
}

export interface DraftMilestone {
  localId: string;
  title: string;
  phaseName: string;
  percentage: number;
  amount: number;
  dueDate: string;
  colorClass: string;
}

const BAR_COLORS = [
  'bg-primary',
  'bg-secondary',
  'bg-secondary/70',
  'bg-success',
  'bg-warning',
];

export function createDefaultMilestones(finalBudget: number): DraftMilestone[] {
  const templates = [
    { title: '1. Kickoff & Core Setup', phaseName: 'Planning & Core Setup', percentage: 30 },
    { title: '2. Main Development', phaseName: 'Core Build', percentage: 30 },
    { title: '3. Additional Modules', phaseName: 'Integrations', percentage: 25 },
    { title: '4. Testing & Delivery', phaseName: 'QA & Launch', percentage: 15 },
  ];
  return distributeMilestonesByPercent(
    templates.map((t, idx) => ({
      localId: `ms_init_${idx + 1}`,
      title: t.title,
      phaseName: t.phaseName,
      percentage: t.percentage,
      amount: 0,
      dueDate: '',
      colorClass: BAR_COLORS[idx % BAR_COLORS.length],
    })),
    finalBudget
  );
}

export function distributeMilestonesByPercent(
  milestones: DraftMilestone[],
  finalBudget: number
): DraftMilestone[] {
  if (milestones.length === 0) return [];
  const safeBudget = Math.max(0, Math.round(finalBudget));
  let allocated = 0;
  return milestones.map((ms, idx) => {
    const isLast = idx === milestones.length - 1;
    const amount = isLast
      ? Math.max(0, safeBudget - allocated)
      : Math.round((safeBudget * ms.percentage) / 100);
    allocated += amount;
    return {
      ...ms,
      amount,
      colorClass: ms.colorClass || BAR_COLORS[idx % BAR_COLORS.length],
    };
  });
}

export function getEffectiveUnitPrice(item: DraftFeatureItem, mode: PricingMode): number {
  if (mode === 'standard') {
    return item.isCustom && item.customPrice !== null ? item.customPrice : item.defaultPrice;
  }
  return item.customPrice !== null ? item.customPrice : item.defaultPrice;
}

export interface BudgetSummary {
  selectedCount: number;
  totalCount: number;
  coreDefault: number;
  coreNegotiated: number;
  additionalNegotiated: number;
  customNegotiated: number;
  defaultBudget: number;
  negotiatedSubtotal: number;
  featureSavings: number;
  totalSavings: number;
  finalBudget: number;
  estimatedDaysTotal: number;
  coreSharePct: number;
  additionalSharePct: number;
  customSharePct: number;
}

export function computeBudgetSummary(
  groups: DraftFeatureGroup[],
  items: DraftFeatureItem[],
  pricingMode: PricingMode,
  discountAmount: number,
  otherCharges: number
): BudgetSummary {
  const coreGroupIds = new Set(groups.filter((g) => g.isCore).map((g) => g.localId));
  let selectedCount = 0;
  let coreDefault = 0;
  let coreNegotiated = 0;
  let additionalNegotiated = 0;
  let customNegotiated = 0;
  let defaultBudget = 0;
  let negotiatedSubtotal = 0;
  let estimatedDaysTotal = 0;

  for (const item of items) {
    if (!item.selected) continue;
    selectedCount += 1;
    const qty = Math.max(1, item.quantity || 1);
    const defTotal = Math.max(0, item.defaultPrice) * qty;
    const negTotal = Math.max(0, getEffectiveUnitPrice(item, pricingMode)) * qty;
    defaultBudget += defTotal;
    negotiatedSubtotal += negTotal;
    estimatedDaysTotal += Math.max(0, item.estimatedDays || 0) * qty;

    if (item.isCustom) {
      customNegotiated += negTotal;
    } else if (coreGroupIds.has(item.groupId)) {
      coreDefault += defTotal;
      coreNegotiated += negTotal;
    } else {
      additionalNegotiated += negTotal;
    }
  }

  const safeDiscount = Math.max(0, pricingMode === 'negotiated' ? discountAmount : 0);
  const safeOther = Math.max(0, pricingMode === 'negotiated' ? otherCharges : 0);
  const finalBudget = Math.max(0, Math.round(negotiatedSubtotal + safeOther - safeDiscount));
  const featureSavings = Math.round(defaultBudget - negotiatedSubtotal);
  const totalSavings = Math.round(defaultBudget + safeOther - finalBudget);
  const denom = negotiatedSubtotal > 0 ? negotiatedSubtotal : 1;

  return {
    selectedCount,
    totalCount: items.length,
    coreDefault: Math.round(coreDefault),
    coreNegotiated: Math.round(coreNegotiated),
    additionalNegotiated: Math.round(additionalNegotiated),
    customNegotiated: Math.round(customNegotiated),
    defaultBudget: Math.round(defaultBudget),
    negotiatedSubtotal: Math.round(negotiatedSubtotal),
    featureSavings,
    totalSavings,
    finalBudget,
    estimatedDaysTotal: Math.round(estimatedDaysTotal * 10) / 10,
    coreSharePct: negotiatedSubtotal > 0 ? (coreNegotiated / denom) * 100 : 100,
    additionalSharePct: negotiatedSubtotal > 0 ? (additionalNegotiated / denom) * 100 : 0,
    customSharePct: negotiatedSubtotal > 0 ? (customNegotiated / denom) * 100 : 0,
  };
}

