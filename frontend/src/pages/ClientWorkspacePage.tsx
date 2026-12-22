import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Circle,
  Disc,
  Layers,
  Lightbulb,
  Link2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ClientFeaturesSection } from '../components/client/ClientFeaturesSection';
import { ClientIdeaSection } from '../components/client/ClientIdeaSection';
import { ClientInfraReportCard } from '../components/client/ClientInfraReportCard';
import { ClientInstallAppButton } from '../components/client/ClientInstallAppButton';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { FeatureListPagination } from '../components/common/FeatureListPagination';
import { StatusBadge } from '../components/common/StatusBadge';
import { useIsMobile } from '../hooks/useIsMobile';
import { apiClient } from '../services/apiClient';
import type { ClientWorkspaceData } from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatPercent, formatShortDate } from '../utils/format';
import { sliceVisibleItems } from '../utils/pagination';

type PortalTab = 'idea' | 'features';

export const ClientWorkspacePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab: PortalTab =
    searchParams.get('tab') === 'idea' ? 'idea' : 'features';

  const [activeTab, setActiveTab] = useState<PortalTab>(initialTab);
  const [data, setData] = useState<ClientWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const [featuresPage, setFeaturesPage] = useState(1);
  const [featuresPageSize, setFeaturesPageSize] = useState<number | 'all'>(10);
  const [mobileShowAllApproved, setMobileShowAllApproved] = useState(false);

  // Prevent search engines from indexing private client workspace URLs
  useEffect(() => {
    const existing = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    const prevContent = existing?.content ?? null;
    const meta = existing ?? document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    if (!existing) document.head.appendChild(meta);
    return () => {
      if (prevContent !== null && existing) {
        existing.content = prevContent;
      } else if (!existing) {
        meta.remove();
      }
    };
  }, []);

  // Remember this private client URL so an installed PWA launches straight back here
  useEffect(() => {
    if (!token) return;
    try {
      window.localStorage.setItem('buildflow_client_pwa_path', `/client/project/${token}`);
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  }, [token]);

  // Personalize app title when client installs or switches to home screen
  useEffect(() => {
    if (!data?.project_name) return;
    const prevTitle = document.title;
    document.title = `${data.project_name} — BuildFlow`;
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]') as HTMLMetaElement | null;
    const prevAppleTitle = appleTitle?.content ?? null;
    if (appleTitle) appleTitle.content = data.project_name.slice(0, 24);
    return () => {
      document.title = prevTitle;
      if (appleTitle && prevAppleTitle !== null) appleTitle.content = prevAppleTitle;
    };
  }, [data?.project_name]);

  const loadWorkspace = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const ws = await apiClient.getClientWorkspace(token);
      setData(ws);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to access this client project workspace.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiClient
      .getClientWorkspace(token)
      .then((ws) => {
        if (!active) return;
        setData(ws);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to access this client project workspace.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const selectTab = (tab: PortalTab) => {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  const getFeatureSavings = (feat: ClientWorkspaceData['features'][number]) => {
    if (feat.price == null || feat.custom_price == null) return null;
    const qty = feat.quantity && feat.quantity > 0 ? feat.quantity : 1;
    const defaultTotal = Number(feat.default_price ?? feat.price) * qty;
    const diff = defaultTotal - Number(feat.price);
    if (defaultTotal <= 0 || diff < 0.5) return null;
    return { defaultTotal, diff, percent: (diff / defaultTotal) * 100 };
  };

  const approvedTotal = (data?.features ?? []).reduce(
    (acc, f) => acc + Number(f.price ?? 0),
    0
  );
  const approvedDefaultTotal = (data?.features ?? []).reduce((acc, f) => {
    const savings = getFeatureSavings(f);
    return acc + (savings ? savings.defaultTotal : Number(f.price ?? 0));
  }, 0);
  const totalSaved = (data?.features ?? []).reduce((acc, f) => {
    const savings = getFeatureSavings(f);
    return acc + (savings ? savings.diff : 0);
  }, 0);
  const visibleApprovedFeatures = sliceVisibleItems(data?.features ?? [], {
    isMobile,
    page: featuresPage,
    pageSize: featuresPageSize,
    mobileExpanded: mobileShowAllApproved,
    mobileLimit: 5,
  });

  const clientInitials = (data?.client_name || 'CL')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Minimal Header (No Login Required) */}
      <header className="h-14 bg-surface-container-lowest border-b border-outline-variant px-gutter-md sm:px-gutter-lg lg:px-section flex items-center justify-between gap-gutter-sm sm:gap-gutter-lg sticky top-0 z-20">
        <div className="flex items-center gap-gutter-sm sm:gap-gutter-md min-w-0">
          <span className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-headline text-title-md sm:text-title-lg text-on-surface truncate">BuildFlow</span>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Private Client Workspace
          </span>
        </div>

        <div className="flex items-center gap-gutter-sm sm:gap-gutter-md shrink-0">
          <ClientInstallAppButton projectName={data?.project_name} />
          <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-mono-sm text-on-surface-variant bg-surface-container-low px-gutter-md py-1 rounded border border-outline-variant">
            <Link2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            /client/project/{token?.slice(0, 10)}...
          </span>
          {data && (
            <span className="inline-flex items-center gap-1.5 text-body-sm text-on-surface-variant">
              <span className="w-6 h-6 rounded-full bg-surface-container text-primary flex items-center justify-center font-label text-label-sm">
                {clientInitials || 'CL'}
              </span>
              <span className="hidden sm:inline">{data.client_company || data.client_name}</span>
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 py-gutter-lg sm:py-gutter-xl px-gutter-md sm:px-gutter-lg max-w-5xl w-full mx-auto flex flex-col gap-gutter-lg sm:gap-gutter-xl overflow-x-clip">
        <ToastBanner message={toast} onDismiss={() => setToast(null)} />

        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error || !data ? (
          <ErrorBanner message={error || 'Invalid or expired workspace link.'} onRetry={loadWorkspace} />
        ) : (
          <>
            {/* SECTION 1: Overall Development Progress */}
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md sm:p-gutter-xl shadow-sm flex flex-col gap-gutter-md">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
                <div>
                  <h1 className="font-headline text-headline-md text-on-surface">
                    {data.project_name}
                  </h1>
                  <p className="text-body-sm text-on-surface-variant mt-0.5">
                    Managed by {data.developer_name} · {data.category}
                  </p>
                </div>
                <StatusBadge value={data.status} />
              </div>

              <div className="pt-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center justify-between gap-gutter-xs sm:gap-gutter-md">
                  <span className="font-title text-title-sm text-on-surface">
                    Overall Development Progress ({data.features_completed} / {data.features_total} features)
                  </span>
                  <span className="font-title text-title-md text-secondary tabular-nums">
                    {data.progress_percent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={data.progress_percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-2.5 rounded-full bg-surface-container-low overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-state-change ${
                      data.progress_percent === 100 ? 'bg-success' : 'bg-secondary'
                    }`}
                    style={{ width: `${data.progress_percent}%` }}
                  />
                </div>
              </div>
            </section>

            {/* SECTION 2: Approved Features & Status */}
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-hidden">
              <header className="px-gutter-lg sm:px-gutter-xl py-gutter-lg border-b border-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
                <div>
                  <h2 className="font-title text-title-lg text-on-surface">
                    Approved Features &amp; Status
                  </h2>
                  <p className="text-body-sm text-on-surface-variant tabular-nums">
                    {data.features.length} {data.features.length === 1 ? 'Module' : 'Modules'}
                  </p>
                </div>
                {data.include_itemized_in_client_view && (
                  <div className="flex flex-col items-end gap-0.5 tabular-nums">
                    <span className="font-title text-title-md text-primary">
                      {formatCurrency(approvedTotal, data.currency)} Total
                    </span>
                    {totalSaved >= 0.5 && approvedDefaultTotal > 0 && (
                      <div className="flex flex-wrap items-center justify-end gap-1.5 text-label-sm font-label">
                        <span className="line-through text-on-surface-variant">
                          {formatCurrency(approvedDefaultTotal, data.currency)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container">
                          Save {formatCurrency(totalSaved, data.currency)} (
                          {formatPercent((totalSaved / approvedDefaultTotal) * 100)} off)
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </header>

              {data.features.length === 0 ? (
                <div className="px-gutter-lg sm:px-gutter-xl py-gutter-xl text-center text-body-md text-on-surface-variant">
                  No approved features yet.
                </div>
              ) : (
                <>
                <ul className="divide-y divide-outline-variant">
                  {visibleApprovedFeatures.map((feat) => {
                    const savings = getFeatureSavings(feat);
                    return (
                      <li
                        key={feat.id}
                        className="px-gutter-lg sm:px-gutter-xl py-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
                      >
                        <div className="flex items-center gap-gutter-md min-w-0">
                          {feat.status === 'completed' ? (
                            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                          ) : feat.status === 'in_progress' || feat.status === 'under_review' ? (
                            <Disc className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
                          ) : (
                            <Circle className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <p className="font-title text-title-sm text-on-surface">{feat.title}</p>
                            {feat.target_date && (
                              <p className="text-body-sm text-on-surface-variant tabular-nums">
                                Est. completion: {formatShortDate(feat.target_date)}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-gutter-md w-full sm:w-auto pl-7 sm:pl-0 shrink-0">
                          {data.include_itemized_in_client_view && feat.price != null && (
                            <div className="flex flex-col items-start sm:items-end tabular-nums">
                              <span className="font-title text-title-sm text-on-surface">
                                {formatCurrency(feat.price, data.currency)}
                                {feat.quantity && feat.quantity > 1 && (
                                  <span className="ml-1 text-label-sm font-label text-on-surface-variant">
                                    ×{feat.quantity}
                                  </span>
                                )}
                              </span>
                              {savings && (
                                <div className="flex flex-wrap items-center justify-start sm:justify-end gap-1.5 text-label-sm font-label mt-0.5">
                                  <span className="line-through text-on-surface-variant">
                                    {formatCurrency(savings.defaultTotal, data.currency)}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container">
                                    Save {formatCurrency(savings.diff, data.currency)} (
                                    {formatPercent(savings.percent)} off)
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                          <StatusBadge value={feat.status === 'not_started' ? 'pending' : feat.status} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="px-gutter-lg sm:px-gutter-xl pb-gutter-md">
                  <FeatureListPagination
                    totalItems={data.features.length}
                    isMobile={isMobile}
                    page={featuresPage}
                    pageSize={featuresPageSize}
                    mobileExpanded={mobileShowAllApproved}
                    mobileLimit={5}
                    onPageChange={(nextPage) => setFeaturesPage(nextPage)}
                    onPageSizeChange={(nextSize) => {
                      setFeaturesPageSize(nextSize);
                      setFeaturesPage(1);
                    }}
                    onToggleMobileExpanded={() =>
                      setMobileShowAllApproved((prev) => !prev)
                    }
                    itemLabel="features"
                  />
                </div>
                </>
              )}
            </section>

            {/* ONLY TWO MAIN ACTIONS: IDEA & FEATURES */}
            <div
              role="tablist"
              aria-label="Client portal sections"
              className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm sm:gap-gutter-md"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'idea'}
                onClick={() => selectTab('idea')}
                className={`p-gutter-md sm:p-gutter-lg rounded-lg border text-left transition-colors flex items-center gap-gutter-md ${
                  activeTab === 'idea'
                    ? 'bg-primary text-on-primary border-primary shadow-sm'
                    : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                <Lightbulb className="w-5 h-5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block font-headline text-title-md">IDEA</span>
                  <span
                    className={`block text-body-sm ${
                      activeTab === 'idea' ? 'text-on-primary/80' : 'text-on-surface-variant'
                    }`}
                  >
                    Share idea, links &amp; screenshots
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'features'}
                onClick={() => selectTab('features')}
                className={`p-gutter-md sm:p-gutter-lg rounded-lg border text-left transition-colors flex items-center gap-gutter-md ${
                  activeTab === 'features'
                    ? 'bg-primary text-on-primary border-primary shadow-sm'
                    : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block font-headline text-title-md">FEATURES</span>
                  <span
                    className={`block text-body-sm ${
                      activeTab === 'features' ? 'text-on-primary/80' : 'text-on-surface-variant'
                    }`}
                  >
                    Catalog &amp; multi-select request
                  </span>
                </div>
              </button>
            </div>

            {/* Active Section Content */}
            {token && activeTab === 'idea' ? (
              <ClientIdeaSection
                key={`idea-${data.project_id}`}
                token={token}
                initialIdea={data.client_idea}
                currentCategory={data.category}
                currentTemplateName={data.template_name}
                currency={data.currency}
                showPrices={data.include_itemized_in_client_view}
                onUpdated={(updatedIdea, categoryChanged) => {
                  setData((prev) =>
                    prev
                      ? {
                          ...prev,
                          category: updatedIdea.category || prev.category,
                          client_idea: updatedIdea,
                        }
                      : prev
                  );
                  if (categoryChanged) {
                    loadWorkspace();
                  }
                }}
                onNotify={(msg) => setToast(msg)}
              />
            ) : token ? (
              <ClientFeaturesSection
                token={token}
                currency={data.currency}
                templateName={data.template_name}
                catalogGroups={data.default_features_catalog ?? []}
                showPrices={data.include_itemized_in_client_view}
                allowRequests={data.allow_client_requests}
                submittedRequests={data.client_requests}
                onSubmitted={loadWorkspace}
                onNotify={(msg) => setToast(msg)}
              />
            ) : null}

            {/* Optional Client-Safe Infrastructure Report (hidden unless developer enables sharing) */}
            {token && <ClientInfraReportCard token={token} />}
          </>
        )}
      </main>
    </div>
  );
};
