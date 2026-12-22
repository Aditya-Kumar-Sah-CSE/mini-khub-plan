import React, { useEffect, useState } from 'react';
import { Award, ExternalLink } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InfraCompareResponse, InfraService } from '../../types/infrastructure';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../../utils/format';

interface InfraCompareTabProps {
  projectId: number;
  services: InfraService[];
}

export const InfraCompareTab: React.FC<InfraCompareTabProps> = ({ projectId, services }) => {
  const [selectedSlug, setSelectedSlug] = useState(services[0]?.slug || 'backend_hosting');
  const [data, setData] = useState<InfraCompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .compareInfraProviders(projectId, selectedSlug)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load provider comparison.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, selectedSlug]);

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md shadow-sm">
        <div>
          <h2 className="font-title text-title-md text-on-surface">Provider Comparison</h2>
          <p className="text-body-sm text-on-surface-variant">
            Side-by-side comparison using verified catalog and official API sources.
          </p>
        </div>
        <select
          aria-label="Comparison service category"
          value={selectedSlug}
          onChange={(e) => setSelectedSlug(e.target.value)}
          className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface text-body-sm"
        >
          {services.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="text-body-sm text-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-gutter-xl text-center text-body-sm text-on-surface-variant">
          Loading provider comparison...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
          {(data?.providers ?? []).map((p) => (
            <article
              key={p.provider_id}
              className={`bg-surface-container-lowest border rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-sm ${
                p.is_recommended
                  ? 'border-success ring-1 ring-success/30'
                  : p.is_selected
                    ? 'border-secondary'
                    : 'border-outline-variant'
              }`}
            >
              <header className="flex items-start justify-between gap-gutter-sm">
                <div>
                  <h3 className="font-title text-title-md text-on-surface">{p.provider_name}</h3>
                  <p className="text-body-sm text-on-surface-variant">
                    {p.plan_name || 'No plans yet'}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {p.is_recommended && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-[11px]">
                      <Award className="w-3 h-3" aria-hidden="true" />
                      Recommended
                    </span>
                  )}
                  {p.is_selected && (
                    <span className="px-1.5 py-0.5 rounded-sm bg-surface-container text-secondary font-label text-[11px]">
                      Selected
                    </span>
                  )}
                </div>
              </header>

              <div className="py-gutter-sm border-y border-outline-variant tabular-nums">
                <p className="font-headline text-title-lg text-primary">
                  {p.monthly_converted != null
                    ? `${formatCurrency(p.monthly_converted, data?.currency || 'INR')}/mo`
                    : p.native_price != null
                      ? `${p.native_currency} ${p.native_price}`
                      : 'Needs verified price'}
                </p>
                {p.annual_converted != null && (
                  <p className="text-body-sm text-on-surface-variant">
                    {formatCurrency(p.annual_converted, data?.currency || 'INR')}/yr
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-1 text-[11px] font-label">
                <span
                  className={`px-1.5 py-0.5 rounded-sm ${
                    p.source_type === 'api'
                      ? 'bg-success-container text-on-success-container'
                      : p.is_verified
                        ? 'bg-surface-container text-primary'
                        : 'bg-warning-container text-on-warning-container'
                  }`}
                >
                  {p.source_type === 'api' ? 'Live API' : p.is_verified ? 'Manual Verified' : 'Unverified'}
                </span>
                {p.supports_api && (
                  <span className="px-1.5 py-0.5 rounded-sm bg-surface-container-low text-secondary">
                    API Adapter
                  </span>
                )}
                {p.last_verified_at && (
                  <span className="px-1.5 py-0.5 rounded-sm bg-surface-container-low text-on-surface-variant">
                    Verified {formatShortDate(p.last_verified_at)}
                  </span>
                )}
              </div>

              {p.recommendation_reason && (
                <p className="text-[12px] text-success">{p.recommendation_reason}</p>
              )}

              <p className="text-body-sm text-on-surface-variant">
                Regions: {(p.regions || []).join(', ') || 'Global'}
              </p>

              {(p.pros || []).length > 0 && (
                <ul className="text-[12px] text-on-surface list-disc list-inside space-y-0.5">
                  {p.pros.map((pro, i) => (
                    <li key={i}>{pro}</li>
                  ))}
                </ul>
              )}
              {(p.cons || []).length > 0 && (
                <ul className="text-[12px] text-on-surface-variant list-disc list-inside space-y-0.5">
                  {p.cons.map((con, i) => (
                    <li key={i}>{con}</li>
                  ))}
                </ul>
              )}

              <a
                href={p.official_pricing_url}
                target="_blank"
                rel="noreferrer"
                className="mt-auto pt-gutter-xs text-label-sm font-label text-secondary hover:underline inline-flex items-center gap-1"
              >
                Official Pricing Page <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
