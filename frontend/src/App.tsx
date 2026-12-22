import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { DeveloperAuthGate } from './components/auth/DeveloperAuthGate';
import { ErrorBoundary, LoadingSkeleton } from './components/common/FeedbackStates';
import { DashboardPage } from './pages/DashboardPage';

const HomeOrClientPwa: React.FC = () => {
  const [searchParams] = useSearchParams();
  let redirectPath: string | null = null;
  if (searchParams.get('source') === 'pwa') {
    try {
      const saved = window.localStorage.getItem('buildflow_client_pwa_path');
      if (saved && saved.startsWith('/client/project/')) {
        redirectPath = saved;
      }
    } catch {
      // Fall back to dashboard if storage is unavailable
    }
  }
  if (redirectPath) {
    return <Navigate to={redirectPath} replace />;
  }
  return <DashboardPage />;
};

const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const CreateProjectPage = lazy(() =>
  import('./pages/CreateProjectPage').then((m) => ({ default: m.CreateProjectPage }))
);
const ProjectOverviewPage = lazy(() =>
  import('./pages/ProjectOverviewPage').then((m) => ({ default: m.ProjectOverviewPage }))
);
const FeaturesPage = lazy(() =>
  import('./pages/FeaturesPage').then((m) => ({ default: m.FeaturesPage }))
);
const TasksPage = lazy(() =>
  import('./pages/TasksPage').then((m) => ({ default: m.TasksPage }))
);
const TimelinePage = lazy(() =>
  import('./pages/TimelinePage').then((m) => ({ default: m.TimelinePage }))
);
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage }))
);
const InfrastructurePage = lazy(() =>
  import('./pages/InfrastructurePage').then((m) => ({ default: m.InfrastructurePage }))
);
const MonitoringPage = lazy(() =>
  import('./pages/MonitoringPage').then((m) => ({ default: m.MonitoringPage }))
);
const ActivityPage = lazy(() =>
  import('./pages/ActivityPage').then((m) => ({ default: m.ActivityPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ClientWorkspacePage = lazy(() =>
  import('./pages/ClientWorkspacePage').then((m) => ({ default: m.ClientWorkspacePage }))
);

const RouteFallback: React.FC = () => (
  <div className="min-h-screen bg-surface p-gutter-xl max-w-[1440px] mx-auto">
    <LoadingSkeleton rows={4} />
  </div>
);

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Client portal stays completely login-free */}
        <Route path="/client/project/:token" element={<ClientWorkspacePage />} />
        {/* Developer routes are protected when ADMIN_PASSWORD is configured on backend */}
        <Route
          path="/*"
          element={
            <DeveloperAuthGate>
              <Routes>
                <Route path="/" element={<HomeOrClientPwa />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/new" element={<CreateProjectPage />} />
                <Route path="/projects/:projectId" element={<ProjectOverviewPage />} />
                <Route path="/projects/:projectId/features" element={<FeaturesPage />} />
                <Route path="/projects/:projectId/tasks" element={<TasksPage />} />
                <Route path="/projects/:projectId/timeline" element={<TimelinePage />} />
                <Route path="/projects/:projectId/payments" element={<PaymentsPage />} />
                <Route path="/projects/:projectId/infrastructure" element={<InfrastructurePage />} />
                <Route path="/projects/:projectId/monitoring" element={<MonitoringPage />} />
                <Route path="/projects/:projectId/activity" element={<ActivityPage />} />
                <Route path="/features" element={<FeaturesPage />} />
                <Route path="/tasks" element={<TasksPage />} />
                <Route path="/payments" element={<PaymentsPage />} />
                <Route path="/activity" element={<ActivityPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </DeveloperAuthGate>
          }
        />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
