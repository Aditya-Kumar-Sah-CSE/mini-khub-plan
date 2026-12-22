import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type {
  InfraBillingArrangement,
  InfraCatalogPayload,
  InfraWorkspaceData,
} from '../../types/infrastructure';
import { extractErrorMessage, formatCurrency } from '../../utils/format';

interface InfraStackTabProps {
  workspace: InfraWorkspaceData;
  catalog: InfraCatalogPayload;
  onUpdated: (next: InfraWorkspaceData, msg: string) => void;
}

interface DraftSelection {
  service_slug: string;
  provider_id: number | null;
  pricing_snapshot_id: number | null;
  region: string;
  quantity: number;
  is_enabled: boolean;
  is_optional: boolean;
  custom_price_override: string;
}

export const InfraStackTab: React.FC<InfraStackTabProps> = ({
  workspace,
  catalog,
  onUpdated,
}) => {
  const { profile, project_id: projectId } = workspace;

  const [billingArrangement, setBillingArrangement] = useState<InfraBillingArrangement>(
    profile.billing_arrangement
  );
  const [currency, setCurrency] = useState(profile.currency);
  const [monthlyBudget, setMonthlyBudget] = useState(
    profile.monthly_infra_budget != null ? String(profile.monthly_infra_budget) : ''
  );
  const [taxLabel, setTaxLabel] = useState(profile.tax_label);
  const [taxRate, setTaxRate] = useState(String(profile.tax_rate_percent));
  const [contingencyPct, setContingencyPct] = useState(String(profile.contingency_percent));
  const [marginPct, setMarginPct] = useState(String(profile.developer_margin_percent));
  const [mgmtFee, setMgmtFee] = useState(String(profile.management_fee_monthly));
  const [supportFee, setSupportFee] = useState(String(profile.support_fee_monthly));
  const [setupFee, setSetupFee] = useState(String(profile.one_time_setup_fee));
  const [warnPct, setWarnPct] = useState(String(profile.warn_threshold_percent));
  const [scalePct, setScalePct] = useState(String(profile.scale_threshold_percent));
  const [critPct, setCritPct] = useState(String(profile.critical_threshold_percent));
  const [budgetAlertPct, setBudgetAlertPct] = useState(String(profile.budget_alert_percent ?? 80));
  const [expiryWarnDays, setExpiryWarnDays] = useState(String(profile.expiry_warning_days ?? 30));
  const [domainExpiry, setDomainExpiry] = useState(profile.domain_expiry_date ?? '');
  const [sslExpiry, setSslExpiry] = useState(profile.ssl_expiry_date ?? '');
  const [shareClient, setShareClient] = useState(profile.share_infra_with_client);
  const [isEcom, setIsEcom] = useState(profile.is_ecommerce);

  const [draftSelections, setDraftSelections] = useState<Record<string, DraftSelection>>(() => {
    const map: Record<string, DraftSelection> = {};
    catalog.services.forEach((svc) => {
      const existing = workspace.selections.find((s) => s.service_slug === svc.slug);
      map[svc.slug] = {
        service_slug: svc.slug,
        provider_id: existing?.provider_id ?? null,
        pricing_snapshot_id: existing?.pricing_snapshot_id ?? null,
        region: existing?.region ?? 'global',
        quantity: existing?.quantity ?? 1,
        is_enabled: existing ? existing.is_enabled : false,
        is_optional: existing?.is_optional ?? false,
        custom_price_override:
          existing?.custom_price_override != null ? String(existing.custom_price_override) : '',
      };
    });
    return map;
  });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingStack, setSavingStack] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    try {
      const next = await apiClient.updateProjectInfraProfile(projectId, {
        billing_arrangement: billingArrangement,
        currency,
        monthly_infra_budget: monthlyBudget.trim() === '' ? null : Number(monthlyBudget),
        tax_label: taxLabel.trim() || 'GST',
        tax_rate_percent: Number(taxRate || 0),
        contingency_percent: Number(contingencyPct || 0),
        developer_margin_percent: Number(marginPct || 0),
        management_fee_monthly: Number(mgmtFee || 0),
        support_fee_monthly: Number(supportFee || 0),
        one_time_setup_fee: Number(setupFee || 0),
        warn_threshold_percent: Number(warnPct || 70),
        scale_threshold_percent: Number(scalePct || 85),
        critical_threshold_percent: Number(critPct || 95),
        budget_alert_percent: Number(budgetAlertPct || 80),
        expiry_warning_days: Number(expiryWarnDays || 30),
        domain_expiry_date: domainExpiry || null,
        ssl_expiry_date: sslExpiry || null,
        share_infra_with_client: shareClient,
        is_ecommerce: isEcom,
      });
      onUpdated(next, 'Billing settings & margins updated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save billing profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveStack = async () => {
    setSavingStack(true);
    setError(null);
    try {
      const payload = Object.values(draftSelections)
        .filter((s) => s.is_enabled && s.provider_id != null)
        .map((s) => ({
          service_slug: s.service_slug,
          provider_id: s.provider_id,
          pricing_snapshot_id: s.pricing_snapshot_id,
          region: s.region || 'global',
          quantity: Number(s.quantity || 1),
          is_optional: s.is_optional,
          is_enabled: true,
          custom_price_override:
            s.custom_price_override.trim() === '' ? null : Number(s.custom_price_override),
        }));
      const next = await apiClient.replaceProjectInfraSelections(projectId, payload);
      onUpdated(next, 'Infrastructure stack saved & cost recalculated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save service selections.'));
    } finally {
      setSavingStack(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {error && (
        <div
          role="alert"
          className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
        >
          {error}
        </div>
      )}

      {/* Service Selections */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-title text-title-md text-on-surface">
              Service Providers &amp; Plans (10 Categories)
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Leave override blank to use official catalog pricing. Unverified plans stay flagged transparently.
            </p>
          </div>
          <button
            type="button"
            disabled={savingStack}
            onClick={handleSaveStack}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            {savingStack ? 'Saving...' : 'Save Stack & Recalculate'}
          </button>
        </header>

        <div className="flex flex-col gap-gutter-sm">
          {catalog.services.map((svc) => {
            const draft = draftSelections[svc.slug];
            const providersForSvc = catalog.providers.filter((p) => p.service_slug === svc.slug);
            const selectedProvider = providersForSvc.find((p) => p.id === draft.provider_id);
            const plansForProv = selectedProvider?.plans ?? [];

            return (
              <div
                key={svc.slug}
                className={`p-gutter-md rounded-lg border flex flex-col lg:flex-row lg:items-center gap-gutter-md ${
                  draft.is_enabled
                    ? 'border-secondary/40 bg-surface-container-low/40'
                    : 'border-outline-variant bg-surface'
                }`}
              >
                <label className="inline-flex items-center gap-gutter-sm min-w-[200px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.is_enabled}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      const firstProv = providersForSvc[0] ?? null;
                      setDraftSelections((prev) => ({
                        ...prev,
                        [svc.slug]: {
                          ...prev[svc.slug],
                          is_enabled: enabled,
                          provider_id:
                            enabled && !prev[svc.slug].provider_id && firstProv
                              ? firstProv.id
                              : prev[svc.slug].provider_id,
                          pricing_snapshot_id:
                            enabled && !prev[svc.slug].pricing_snapshot_id && firstProv?.plans[0]
                              ? firstProv.plans[0].id
                              : prev[svc.slug].pricing_snapshot_id,
                        },
                      }));
                    }}
                    className="rounded border-outline-variant text-secondary"
                  />
                  <div>
                    <span className="block font-title text-title-sm text-on-surface">
                      {svc.name}
                    </span>
                    <span className="block text-[11px] text-on-surface-variant">
                      Unit: {svc.default_billing_unit.replace(/_/g, ' ')}
                    </span>
                  </div>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm flex-1">
                  <select
                    aria-label={`${svc.name} provider`}
                    disabled={!draft.is_enabled}
                    value={draft.provider_id ?? ''}
                    onChange={(e) => {
                      const nextPid = e.target.value ? Number(e.target.value) : null;
                      const pObj = providersForSvc.find((p) => p.id === nextPid);
                      setDraftSelections((prev) => ({
                        ...prev,
                        [svc.slug]: {
                          ...prev[svc.slug],
                          provider_id: nextPid,
                          pricing_snapshot_id: pObj?.plans[0]?.id ?? null,
                          region: pObj?.regions[0] ?? 'global',
                        },
                      }));
                    }}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm disabled:opacity-50"
                  >
                    <option value="">Select provider</option>
                    {providersForSvc.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.supports_api ? '(API)' : ''}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={`${svc.name} plan`}
                    disabled={!draft.is_enabled || plansForProv.length === 0}
                    value={draft.pricing_snapshot_id ?? ''}
                    onChange={(e) => {
                      const nextPlanId = e.target.value ? Number(e.target.value) : null;
                      setDraftSelections((prev) => ({
                        ...prev,
                        [svc.slug]: { ...prev[svc.slug], pricing_snapshot_id: nextPlanId },
                      }));
                    }}
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm disabled:opacity-50"
                  >
                    <option value="">Select plan</option>
                    {plansForProv.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.plan_name} —{' '}
                        {pl.base_price != null
                          ? `${pl.currency} ${pl.base_price}`
                          : 'Needs price'}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={!draft.is_enabled}
                    aria-label={`${svc.name} custom price override`}
                    placeholder="Price override (opt)"
                    value={draft.custom_price_override}
                    onChange={(e) =>
                      setDraftSelections((prev) => ({
                        ...prev,
                        [svc.slug]: { ...prev[svc.slug], custom_price_override: e.target.value },
                      }))
                    }
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums disabled:opacity-50"
                  />

                  <input
                    type="number"
                    min="0"
                    step="1"
                    disabled={!draft.is_enabled}
                    aria-label={`${svc.name} quantity`}
                    placeholder="Qty"
                    value={draft.quantity}
                    onChange={(e) =>
                      setDraftSelections((prev) => ({
                        ...prev,
                        [svc.slug]: {
                          ...prev[svc.slug],
                          quantity: Math.max(0, Number(e.target.value || 1)),
                        },
                      }))
                    }
                    className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm tabular-nums disabled:opacity-50"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Billing Arrangement, Margins, Tax & Client Report Sharing */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
      >
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-title text-title-md text-on-surface">
              Billing Arrangement, Taxes &amp; Internal Margins
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Internal margins, contingency &amp; profit are NEVER exposed in Client View.
            </p>
          </div>
          <span className="text-label-sm font-label text-success tabular-nums">
            Est. Profit: {formatCurrency(workspace.latest_estimate?.developer_monthly_profit ?? 0, currency)}/mo
          </span>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Billing Arrangement</span>
            <select
              value={billingArrangement}
              onChange={(e) => setBillingArrangement(e.target.value as InfraBillingArrangement)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            >
              <option value="client_direct">Client pays providers directly</option>
              <option value="developer_managed">Developer manages &amp; bills client</option>
              <option value="monthly_maintenance">Monthly maintenance plan</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Report Currency</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Monthly Infra Budget Cap</span>
            <input
              type="number"
              min="0"
              placeholder="Optional"
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Tax Label &amp; Rate (%)</span>
            <div className="flex gap-1">
              <input
                type="text"
                value={taxLabel}
                onChange={(e) => setTaxLabel(e.target.value)}
                className="w-20 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
              />
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="flex-1 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Contingency Buffer (%)</span>
            <input
              type="number"
              min="0"
              max="100"
              value={contingencyPct}
              onChange={(e) => setContingencyPct(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Developer Margin (%)</span>
            <input
              type="number"
              min="0"
              max="500"
              value={marginPct}
              onChange={(e) => setMarginPct(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Management Fee / mo</span>
            <input
              type="number"
              min="0"
              value={mgmtFee}
              onChange={(e) => setMgmtFee(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Support Fee / mo</span>
            <input
              type="number"
              min="0"
              value={supportFee}
              onChange={(e) => setSupportFee(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">One-Time Setup Fee</span>
            <input
              type="number"
              min="0"
              value={setupFee}
              onChange={(e) => setSetupFee(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Warn / Scale / Crit (%)</span>
            <div className="flex gap-1">
              <input
                type="number"
                aria-label="Monitor threshold percent"
                value={warnPct}
                onChange={(e) => setWarnPct(e.target.value)}
                className="w-1/3 px-1.5 py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
              <input
                type="number"
                aria-label="Scale threshold percent"
                value={scalePct}
                onChange={(e) => setScalePct(e.target.value)}
                className="w-1/3 px-1.5 py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
              <input
                type="number"
                aria-label="Critical threshold percent"
                value={critPct}
                onChange={(e) => setCritPct(e.target.value)}
                className="w-1/3 px-1.5 py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Budget Alert / Expiry Days</span>
            <div className="flex gap-1">
              <input
                type="number"
                aria-label="Budget alert percent"
                min="1"
                max="100"
                value={budgetAlertPct}
                onChange={(e) => setBudgetAlertPct(e.target.value)}
                className="w-1/2 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
              <input
                type="number"
                aria-label="Expiry warning days"
                min="1"
                max="365"
                value={expiryWarnDays}
                onChange={(e) => setExpiryWarnDays(e.target.value)}
                className="w-1/2 px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm tabular-nums"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Domain Expiry Date</span>
            <input
              type="date"
              value={domainExpiry}
              onChange={(e) => setDomainExpiry(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">SSL Expiry Date</span>
            <input
              type="date"
              value={sslExpiry}
              onChange={(e) => setSslExpiry(e.target.value)}
              className="px-gutter-sm py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-sm border-t border-outline-variant">
          <div className="flex flex-wrap items-center gap-gutter-lg text-body-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={shareClient}
                onChange={(e) => setShareClient(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
              <span>Share redacted report in Client View (hides margins &amp; profit)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isEcom}
                onChange={(e) => setIsEcom(e.target.checked)}
                className="rounded border-outline-variant text-secondary"
              />
              <span>E-Commerce project</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container disabled:opacity-50"
          >
            {savingProfile ? 'Saving...' : 'Save Billing Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};

