import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { RefreshCw, Settings2 } from 'lucide-react';
import { ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { InfraCalculatorTab } from '../components/infrastructure/InfraCalculatorTab';
import { InfraCatalogModal } from '../components/infrastructure/InfraCatalogModal';
import { InfraChecklistTab } from '../components/infrastructure/InfraChecklistTab';
import { InfraCompareTab } from '../components/infrastructure/InfraCompareTab';
import { InfraDashboardTab } from '../components/infrastructure/InfraDashboardTab';
import { InfraHistoryTab } from '../components/infrastructure/InfraHistoryTab';
import { InfraStackTab } from '../components/infrastructure/InfraStackTab';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { ApiError, apiClient, type ApiErrorKind } from '../services/apiClient';
import type { ProjectDetail } from '../types/buildflow';
import type { InfraCatalogPayload, InfraWorkspaceData } from '../types/infrastructure';
import { extractErrorMessage } from '../utils/format';

type InfraSubTab = 'dashboard' | 'stack' | 'calculator' | 'compare' | 'checklist' | 'history';

export const InfrastructurePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const pid = Number(projectId);

  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [catalog, setCatalog] = useState<InfraCatalogPayload | null>(null);
  const [workspace, setWorkspace] = useState<InfraWorkspaceData | null>(null);
  const [activeTab, setActiveTab] = useState<InfraSubTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ApiErrorKind | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const loadAll = useCallback(async () => {
    if (!pid) return;
    setLoading(true);
    setError(null);
    setErrorKind(null);
    try {
      const [detail, cat, ws] = await Promise.all([
        apiClient.getProjectDetail(pid),
        apiClient.getInfraCatalog(),
        apiClient.getProjectInfra(pid),
      ]);
      setProjectDetail(detail);
      setCatalog(cat);
      setWorkspace(ws);
    } catch (err) {
      setErrorKind(err instanceof ApiError ? err.kind : null);
      setError(extractErrorMessage(err, 'Unable to load Infrastructure & Cost module.'));
    } finally {
      setLoading(false);
    }
  }, [pid]);

  useEffect(() => {
    if (!pid) return;
    let active = true;
    Promise.all([
      apiClient.getProjectDetail(pid),
      apiClient.getInfraCatalog(),
      apiClient.getProjectInfra(pid),
    ])
      .then(([detail, cat, ws]) => {
        if (!active) return;
        setProjectDetail(detail);
        setCatalog(cat);
        setWorkspace(ws);
        setError(null);
        setErrorKind(null);
      })
      .catch((err) => {
        if (!active) return;
        setErrorKind(err instanceof ApiError ? err.kind : null);
        setError(extractErrorMessage(err, 'Unable to load Infrastructure & Cost module.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pid]);

  const handleUpdated = (next: InfraWorkspaceData, msg: string) => {
    setWorkspace(next);
    setToast(msg);
  };

  const tabs: Array<{ id: InfraSubTab; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'stack', label: 'Stack & Billing' },
    { id: 'calculator', label: 'Scaling Calculator' },
    { id: 'compare', label: 'Compare Providers' },
    { id: 'checklist', label: `Checklist (${workspace?.checklist_completion_percent ?? 0}%)` },
    { id: 'history', label: 'History & Export' },
  ];

  return (
    <WorkspaceShell>
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
          onBudgetSynced={() => {
            setToast('Project budget synced with active features.');
            loadAll();
          }}
        />
      )}

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">
            Infrastructure &amp; Cost Intelligence
          </h1>
          <p className="text-body-sm text-on-surface-variant">
            Recurring cloud planning &amp; FinOps estimation — tracked strictly separately from your development budget.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm print:hidden">
          <button
            type="button"
            onClick={() => setCatalogOpen(true)}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low"
          >
            <Settings2 className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            Manage Catalog &amp; Sync APIs
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm hover:bg-surface-container-low"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error || !workspace || !catalog ? (
        <ErrorBanner
          title={
            errorKind === 'network'
              ? 'Backend server unreachable'
              : errorKind === 'auth'
                ? 'Authentication required'
                : errorKind === 'server'
                  ? 'Backend error loading infrastructure'
                  : errorKind === 'not_found'
                    ? 'Project or endpoint not found'
                    : 'Unable to load data'
          }
          message={error || 'Unable to load infrastructure workspace.'}
          onRetry={loadAll}
        />
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Infrastructure sections"
            className="flex items-center gap-1 overflow-x-auto border-b border-outline-variant pb-1 print:hidden"
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-gutter-md py-gutter-sm rounded-t font-label text-label-sm whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'dashboard' && (
            <InfraDashboardTab
              workspace={workspace}
              onGoToStack={() => setActiveTab('stack')}
              onOpenCatalog={() => setCatalogOpen(true)}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
            />
          )}
          {activeTab === 'stack' && (
            <InfraStackTab
              workspace={workspace}
              catalog={catalog}
              onUpdated={handleUpdated}
            />
          )}
          {activeTab === 'calculator' && (
            <InfraCalculatorTab workspace={workspace} onUpdated={handleUpdated} />
          )}
          {activeTab === 'compare' && (
            <InfraCompareTab projectId={pid} services={catalog.services} />
          )}
          {activeTab === 'checklist' && (
            <InfraChecklistTab
              workspace={workspace}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
            />
          )}
          {activeTab === 'history' && (
            <InfraHistoryTab
              workspace={workspace}
              onRefresh={(msg) => {
                setToast(msg);
                loadAll();
              }}
            />
          )}

          <InfraCatalogModal
            isOpen={catalogOpen}
            catalog={catalog}
            onClose={() => setCatalogOpen(false)}
            onUpdated={(msg) => {
              setToast(msg);
              loadAll();
            }}
          />
        </>
      )}

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadAll}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadAll}
          />
        </>
      )}
    </WorkspaceShell>
  );
};
