import React, { useEffect, useState } from 'react';
import { Server } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { ClientInfraReport } from '../../types/infrastructure';
import { formatCurrency, formatShortDate } from '../../utils/format';

interface ClientInfraReportCardProps {
  token: string;
}

export const ClientInfraReportCard: React.FC<ClientInfraReportCardProps> = ({ token }) => {
  const [report, setReport] = useState<ClientInfraReport | null>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .getClientInfraReport(token)
      .then((res) => {
        if (!active) return;
        setReport(res);
      })
      .catch(() => {
        // Hidden gracefully when sharing is disabled (403) or unavailable
        if (active) setReport(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (!report) return null;

  const currency = report.currency || 'INR';

  return (
    <section
      aria-label="Infrastructure cost report"
      className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden"
    >
      <header className="px-gutter-lg sm:px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h2 className="font-title text-title-lg text-on-surface flex items-center gap-gutter-sm">
            <Server className="w-4 h-4 text-secondary" aria-hidden="true" />
            Estimated Running Infrastructure Cost
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Separate from one-time development scope · Updated {formatShortDate(report.pricing_last_updated)}
          </p>
        </div>
        <span className="px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm capitalize">
          {report.billing_arrangement.replace(/_/g, ' ')}
        </span>
      </header>

      <div className="p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md tabular-nums">
          <div className="p-gutter-md rounded-lg bg-surface-container-low/60 border border-outline-variant">
            <p className="text-label-sm text-on-surface-variant">Initial Setup</p>
            <p className="font-headline text-title-lg text-on-surface mt-0.5">
              {formatCurrency(report.client_one_time_total, currency)}
            </p>
          </div>
          <div className="p-gutter-md rounded-lg bg-surface-container-low/60 border border-outline-variant">
            <p className="text-label-sm text-on-surface-variant">Estimated Monthly</p>
            <p className="font-headline text-title-lg text-primary mt-0.5">
              {formatCurrency(report.client_monthly_total, currency)}/mo
            </p>
          </div>
          <div className="p-gutter-md rounded-lg bg-surface-container-low/60 border border-outline-variant">
            <p className="text-label-sm text-on-surface-variant">Estimated Annual</p>
            <p className="font-headline text-title-lg text-on-surface mt-0.5">
              {formatCurrency(report.client_annual_total, currency)}/yr
            </p>
          </div>
        </div>

        {report.providers.length > 0 && (
          <div className="flex flex-wrap gap-gutter-xs">
            {report.providers.map((p, idx) => (
              <span
                key={`${p.service_slug}-${idx}`}
                className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface text-[12px] text-on-surface"
              >
                <strong className="capitalize">{p.service_slug.replace(/_/g, ' ')}:</strong>{' '}
                {p.provider_name} ({p.plan_name})
              </span>
            ))}
          </div>
        )}

        {report.scaling_tiers.length > 0 && (
          <div className="overflow-x-auto border border-outline-variant rounded-lg">
            <table className="w-full text-left border-collapse text-body-sm tabular-nums">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">User Tier</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Monthly Est.</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant text-right">Annual Est.</th>
                  <th className="px-gutter-md py-gutter-xs font-label text-on-surface-variant">Recommended Hosting</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {report.scaling_tiers.map((tier) => (
                  <tr key={tier.user_tier}>
                    <td className="px-gutter-md py-gutter-xs font-title text-on-surface">{tier.label}</td>
                    <td className="px-gutter-md py-gutter-xs text-right">{formatCurrency(tier.monthly_total, currency)}</td>
                    <td className="px-gutter-md py-gutter-xs text-right">{formatCurrency(tier.annual_total, currency)}</td>
                    <td className="px-gutter-md py-gutter-xs text-on-surface-variant">
                      {tier.recommended_hosting_plan || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {report.payment_gmv_monthly > 0 && (
          <p className="text-body-sm text-on-surface-variant tabular-nums">
            Separate Payment Gateway Estimate: {formatCurrency(report.payment_gateway_monthly_fee, currency)}/mo on{' '}
            {formatCurrency(report.payment_gmv_monthly, currency)} GMV (net settlement{' '}
            {formatCurrency(report.payment_net_settlement, currency)}).
          </p>
        )}

        {report.has_unverified_prices && (
          <p className="text-[12px] text-warning">
            Some provider plans are pending final verified pricing from official pages.
          </p>
        )}
      </div>
    </section>
  );
};

