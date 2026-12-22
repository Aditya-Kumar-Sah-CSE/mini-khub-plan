import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ExternalLink,
  Layers,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InfraWorkspaceData } from '../../types/infrastructure';
import { formatCurrency, formatShortDate } from '../../utils/format';

interface InfraDashboardTabProps {
  workspace: InfraWorkspaceData;
  onGoToStack: () => void;
  onOpenCatalog: () => void;
  onRefresh?: (msg: string) => void;
}

export const InfraDashboardTab: React.FC<InfraDashboardTabProps> = ({
  workspace,
  onGoToStack,
  onOpenCatalog,
  onRefresh,
}) => {
  const { profile, latest_estimate: est, selections, scaling_scenarios: scenarios } = workspace;
  const [resolvingId, setResolvingId] = useState<number | null>(null);
  const currency = profile.currency || 'INR';

  const activeAlerts = (workspace.alerts ?? []).filter((a) => !a.is_resolved);
  const archFindings = workspace.architecture_intelligence?.findings ?? [];

  const handleResolveAlert = async (alertId: number) => {
    setResolvingId(alertId);
    try {
      await apiClient.resolveInfraAlert(workspace.project_id, alertId);
      onRefresh?.('Alert marked as resolved.');
    } finally {
      setResolvingId(null);
    }
  };

  const tier1000 = scenarios.find((s) => s.user_tier === 1000) ?? scenarios[0];
  const hostingSel = selections.find((s) => s.service_slug === 'backend_hosting' && s.is_enabled);
  const currentMonthly = est?.internal_monthly_total ?? 0;
  const currentAnnual = est?.internal_annual_total ?? 0;
  const budgetRemaining =
    profile.monthly_infra_budget != null ? profile.monthly_infra_budget - currentMonthly : null;

  const activeBySlug = Object.fromEntries(
    selections.filter((s) => s.is_enabled).map((s) => [s.service_slug, s])
  );
  const archNodes = [
    { slug: 'frontend_hosting', label: 'Frontend / CDN', fallback: 'Not selected' },
    { slug: 'backend_hosting', label: 'Backend / API', fallback: 'Not selected' },
    { slug: 'database', label: 'Database', fallback: 'Not selected' },
    { slug: 'caching', label: 'Redis Cache', fallback: 'None' },
    { slug: 'object_storage', label: 'Object Storage', fallback: 'None' },
    { slug: 'email_service', label: 'Email Service', fallback: 'None' },
    { slug: 'payment_gateway', label: 'Payment Gateway', fallback: 'None' },
    { slug: 'monitoring', label: 'Monitoring & Logs', fallback: 'None' },
  ];

  const allRecs = scenarios.flatMap((s) =>
    (s.recommendations_json || []).map((r) => ({ tier: s.label, ...r }))
  );

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Unverified / Stale Warning Banner */}
      {(est?.has_unverified_prices || (est?.stale_price_count ?? 0) > 0 || !workspace.fx_usd?.rate) && (
        <div className="p-gutter-md rounded-lg border border-warning/40 bg-warning-container/40 text-on-warning-container flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-start gap-gutter-sm text-body-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {est?.has_unverified_prices
                ? 'Some selected plans need verified pricing or live API sync — unverified plans are never filled with invented numbers.'
                : `${est?.stale_price_count ?? 0} pricing record(s) may be stale.`}
              {!workspace.fx_usd?.rate && currency !== 'USD' && ' USD→INR FX rate unavailable.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenCatalog}
            className="px-gutter-md py-1 rounded bg-primary text-on-primary font-label text-label-sm"
          >
            Sync / Verify Prices
          </button>
        </div>
      )}

      {/* 6 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Estimated Monthly Infra Cost
          </p>
          <p className="font-headline text-headline-md text-primary tabular-nums mt-1">
            {formatCurrency(currentMonthly, currency)}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 tabular-nums">
            Client Est.: {formatCurrency(est?.client_monthly_total ?? 0, currency)}/mo
          </p>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Estimated Annual Infra Cost
          </p>
          <p className="font-headline text-headline-md text-on-surface tabular-nums mt-1">
            {formatCurrency(currentAnnual, currency)}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 tabular-nums">
            Includes annual domain once ({formatCurrency(est?.annualized_domain_total ?? 0, currency)}/yr)
          </p>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Cost Per Active User (MAU)
          </p>
          <p className="font-headline text-headline-md text-secondary tabular-nums mt-1">
            {currency === 'INR' ? '₹' : `${currency} `}
            {(est?.cost_per_active_user ?? 0).toFixed(2)}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 tabular-nums">
            Based on {workspace.assumptions.mau.toLocaleString()} MAU
          </p>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Current Hosting Plan
          </p>
          <p className="font-title text-title-lg text-on-surface mt-1 truncate">
            {hostingSel?.provider_name || 'Not selected'}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 truncate">
            {hostingSel?.plan_name || 'Configure stack to estimate'}
          </p>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Estimated Cost at 1,000 Users
          </p>
          <p className="font-headline text-headline-md text-on-surface tabular-nums mt-1">
            {tier1000 ? formatCurrency(tier1000.monthly_total, currency) : '—'}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 truncate">
            {tier1000?.recommended_hosting_plan || 'Workload-based projection'}
          </p>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <p className="font-label text-label-sm text-on-surface-variant">
            Infrastructure Budget Remaining
          </p>
          <p
            className={`font-headline text-headline-md tabular-nums mt-1 ${
              budgetRemaining !== null && budgetRemaining < 0
                ? 'text-error'
                : 'text-success'
            }`}
          >
            {budgetRemaining !== null ? formatCurrency(budgetRemaining, currency) : 'No cap set'}
          </p>
          <p className="text-body-sm text-on-surface-variant mt-0.5 tabular-nums">
            {profile.monthly_infra_budget != null
              ? `Monthly cap: ${formatCurrency(profile.monthly_infra_budget, currency)}`
              : 'Separate from dev project budget'}
          </p>
        </div>
      </section>

      {/* Dynamic Architecture Diagram */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg sm:p-gutter-xl shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-gutter-sm mb-gutter-md">
          <div>
            <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
              <Layers className="w-4 h-4 text-secondary" aria-hidden="true" />
              Current Infrastructure Architecture
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Generated directly from services selected for {workspace.project_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToStack}
            className="text-label-sm font-label text-secondary hover:underline inline-flex items-center gap-1"
          >
            Edit Stack <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex flex-col items-center gap-gutter-md py-gutter-sm">
          <div className="px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary font-label text-label-sm">
            Customer / End Users ({workspace.assumptions.mau.toLocaleString()} MAU)
          </div>
          <div className="w-0.5 h-4 bg-outline-variant" />

          <div className="px-gutter-xl py-gutter-sm rounded-lg border-2 border-secondary bg-surface-container-low text-center min-w-[220px]">
            <p className="font-label text-label-sm text-secondary">Frontend / CDN</p>
            <p className="font-title text-title-sm text-on-surface">
              {activeBySlug.frontend_hosting?.provider_name || 'Not selected'}
            </p>
            <p className="text-body-sm text-on-surface-variant">
              {activeBySlug.cdn_dns?.provider_name ? `CDN: ${activeBySlug.cdn_dns.provider_name}` : 'Direct Edge'}
            </p>
          </div>
          <div className="w-0.5 h-4 bg-outline-variant" />

          <div className="px-gutter-xl py-gutter-sm rounded-lg border-2 border-primary bg-surface-container-lowest text-center min-w-[220px] shadow-sm">
            <p className="font-label text-label-sm text-primary">Backend / API Server</p>
            <p className="font-title text-title-sm text-on-surface">
              {activeBySlug.backend_hosting?.provider_name || 'Not selected'}
            </p>
            <p className="text-body-sm text-on-surface-variant">
              {activeBySlug.backend_hosting?.plan_name || 'Select hosting plan'}
            </p>
          </div>
          <div className="w-0.5 h-4 bg-outline-variant" />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-gutter-sm w-full">
            {archNodes.slice(2).map((node) => {
              const sel = activeBySlug[node.slug];
              return (
                <div
                  key={node.slug}
                  className={`p-gutter-sm rounded-lg border text-center ${
                    sel
                      ? 'border-secondary/40 bg-surface-container-low/60'
                      : 'border-dashed border-outline-variant bg-surface'
                  }`}
                >
                  <p className="font-label text-label-sm text-on-surface-variant">{node.label}</p>
                  <p className="font-title text-title-sm text-on-surface truncate mt-0.5">
                    {sel?.provider_name || node.fallback}
                  </p>
                  {sel?.plan_name && (
                    <p className="text-[11px] text-on-surface-variant truncate">{sel.plan_name}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Active Infrastructure Alerts (6 Categories) */}
      {activeAlerts.length > 0 && (
        <section
          aria-label="Infrastructure alerts"
          className="bg-surface-container-lowest border border-warning/40 rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-sm"
        >
          <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
            <Bell className="w-4 h-4 text-warning" aria-hidden="true" />
            Infrastructure Alerts ({activeAlerts.length})
          </h2>
          <ul className="flex flex-col gap-gutter-xs">
            {activeAlerts.map((al) => (
              <li
                key={al.id}
                className="p-gutter-sm rounded border border-outline-variant bg-surface-container-low/40 flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm text-body-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] uppercase ${
                        al.severity === 'critical'
                          ? 'bg-error-container text-on-error-container'
                          : al.severity === 'warning'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-surface-container text-secondary'
                      }`}
                    >
                      {al.severity}
                    </span>
                    <span className="text-[11px] font-label text-on-surface-variant uppercase">
                      {al.alert_type}
                    </span>
                    <strong className="text-on-surface">{al.title}</strong>
                  </div>
                  <p className="text-on-surface-variant mt-0.5">{al.message}</p>
                  {al.recommended_action && (
                    <p className="text-[12px] text-secondary mt-0.5">{al.recommended_action}</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={resolvingId === al.id}
                  onClick={() => handleResolveAlert(al.id)}
                  className="px-gutter-md py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-[11px] shrink-0 hover:bg-surface-container-low disabled:opacity-50"
                >
                  Resolve
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Architecture Intelligence */}
      {archFindings.length > 0 && (
        <section
          aria-label="Architecture intelligence"
          className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-sm"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
              <Sparkles className="w-4 h-4 text-secondary" aria-hidden="true" />
              Architecture Intelligence
            </h2>
            <span className="text-label-sm font-label text-on-surface-variant">
              {workspace.architecture_intelligence?.missing_count ?? 0} missing ·{' '}
              {workspace.architecture_intelligence?.redundant_count ?? 0} redundant ·{' '}
              {workspace.architecture_intelligence?.alternative_count ?? 0} alternatives
            </span>
          </header>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            {archFindings.map((f, idx) => (
              <div
                key={idx}
                className="p-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low/40 text-body-sm flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-title text-on-surface">{f.title}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] capitalize ${
                      f.kind === 'missing'
                        ? 'bg-warning-container text-on-warning-container'
                        : f.kind === 'redundant'
                          ? 'bg-surface-container text-primary'
                          : 'bg-success-container text-on-success-container'
                    }`}
                  >
                    {f.kind}
                  </span>
                </div>
                <p className="text-on-surface-variant">{f.reason}</p>
                <p className="text-[12px] text-secondary">{f.trade_off}</p>
                {f.estimated_monthly_impact != null && (
                  <p className="text-[12px] font-title text-success tabular-nums">
                    Est. monthly impact: {f.estimated_monthly_impact <= 0 ? 'Save ' : '+'}
                    {formatCurrency(Math.abs(f.estimated_monthly_impact), currency)}/mo
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Line-Item Cost Breakdown */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm">
        <header className="px-gutter-lg py-gutter-md border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 className="font-title text-title-md text-on-surface">
              Selected Services &amp; Calculation Breakdown
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              FX USD→{currency}: {workspace.fx_usd?.rate ? `${workspace.fx_usd.rate.toFixed(2)} (${workspace.fx_usd.source_type})` : 'Unavailable'} · Updated {formatShortDate(est?.created_at)}
            </p>
          </div>
          <span className="font-label text-label-sm text-on-surface-variant">
            Dev Profit (internal):{' '}
            <strong className="text-success">
              {formatCurrency(est?.developer_monthly_profit ?? 0, currency)}/mo
            </strong>
          </span>
        </header>

        {!est || est.line_items.length === 0 ? (
          <div className="p-gutter-xl text-center text-body-sm text-on-surface-variant">
            No infrastructure services selected yet. Open <strong>Stack &amp; Billing</strong> to pick providers and calculate real costs.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-body-sm">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Service</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Provider / Plan</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Billing</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant">Source</th>
                  <th className="px-gutter-md py-gutter-sm font-label text-on-surface-variant text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {est.line_items.map((li) => (
                  <tr key={li.id} className="hover:bg-surface-container-low/40">
                    <td className="px-gutter-md py-gutter-sm capitalize text-on-surface">
                      {li.service_slug.replace(/_/g, ' ')}
                    </td>
                    <td className="px-gutter-md py-gutter-sm">
                      <p className="font-title text-on-surface">{li.provider_name}</p>
                      <p className="text-on-surface-variant text-[11px]">{li.plan_name}</p>
                      {li.formula_explanation && (
                        <p className="text-[11px] text-on-surface-variant/80 font-mono mt-0.5">
                          {li.formula_explanation}
                        </p>
                      )}
                    </td>
                    <td className="px-gutter-md py-gutter-sm capitalize text-on-surface-variant">
                      {li.billing_unit.replace(/_/g, ' ')}
                    </td>
                    <td className="px-gutter-md py-gutter-sm">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] ${
                            li.source_type === 'api'
                              ? 'bg-success-container text-on-success-container'
                              : li.is_verified
                                ? 'bg-surface-container text-primary'
                                : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {li.source_type === 'api'
                            ? 'Live API'
                            : li.is_verified
                              ? 'Manual Verified'
                              : 'Needs Price'}
                        </span>
                        {li.is_stale && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-warning-container/60 text-on-warning-container text-[11px]">
                            Stale
                          </span>
                        )}
                        {li.source_url && (
                          <a
                            href={li.source_url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Official pricing for ${li.provider_name}`}
                            className="text-secondary hover:underline inline-flex"
                          >
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-gutter-md py-gutter-sm text-right tabular-nums font-title text-on-surface">
                      {li.native_amount == null
                        ? 'Pending'
                        : formatCurrency(li.converted_amount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recommendations & Gateway Separation Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <h2 className="font-title text-title-md text-on-surface mb-gutter-sm flex items-center gap-gutter-sm">
            <ShieldAlert className="w-4 h-4 text-warning" aria-hidden="true" />
            Cost &amp; Scaling Recommendations
          </h2>
          {allRecs.length === 0 ? (
            <div className="flex items-center gap-gutter-sm text-body-sm text-success py-gutter-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              Current configuration fits baseline workload thresholds.
            </div>
          ) : (
            <ul className="flex flex-col gap-gutter-sm">
              {allRecs.slice(0, 5).map((r, idx) => (
                <li key={idx} className="p-gutter-sm rounded border border-outline-variant bg-surface-container-low/40 text-body-sm">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-title text-on-surface">{r.recommended_resource}</span>
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-surface-container text-secondary font-label">
                      At {r.tier}
                    </span>
                  </div>
                  <p className="text-on-surface-variant mt-0.5">{r.reason}</p>
                  <p className="text-success text-[12px] mt-0.5">{r.expected_performance_benefit}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm">
          <h2 className="font-title text-title-md text-on-surface mb-gutter-sm">
            Payment Gateway Charges (Tracked Separately)
          </h2>
          <p className="text-body-sm text-on-surface-variant mb-gutter-md">
            Transaction fees are NOT included in server hosting totals.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm tabular-nums">
            <div className="p-gutter-sm rounded bg-surface-container-low border border-outline-variant">
              <dt className="text-label-sm text-on-surface-variant">Monthly GMV</dt>
              <dd className="font-title text-title-md text-on-surface mt-0.5">
                {formatCurrency(est?.payment_gmv_monthly ?? 0, currency)}
              </dd>
            </div>
            <div className="p-gutter-sm rounded bg-surface-container-low border border-outline-variant">
              <dt className="text-label-sm text-on-surface-variant">Gateway Fee</dt>
              <dd className="font-title text-title-md text-warning mt-0.5">
                {formatCurrency(est?.payment_gateway_monthly_fee ?? 0, currency)}
              </dd>
            </div>
            <div className="p-gutter-sm rounded bg-surface-container-low border border-outline-variant">
              <dt className="text-label-sm text-on-surface-variant">Net Settlement</dt>
              <dd className="font-title text-title-md text-success mt-0.5">
                {formatCurrency(est?.payment_net_settlement ?? 0, currency)}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
};

