import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Calendar,
  CheckSquare,
  FolderKanban,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import {
  apiClient,
  getDevAuthToken,
  invalidateApiCache,
  setDevAuthToken,
} from '../../services/apiClient';
import type { ActivityLogItem, DeveloperSettings } from '../../types/buildflow';
import { formatRelativeTime } from '../../utils/format';

interface WorkspaceShellProps {
  children: React.ReactNode;
  activeProjectsCount?: number;
  pendingTasksCount?: number;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  children,
  activeProjectsCount,
  pendingTasksCount,
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search projects, features, tasks...',
  primaryActionLabel = 'Add Project',
  onPrimaryAction,
}) => {
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [devSettings, setDevSettings] = useState<DeveloperSettings | null>(null);
  const [recentActivity, setRecentActivity] = useState<ActivityLogItem[]>([]);
  const [counts, setCounts] = useState({ projects: 0, tasks: 0 });

  useEffect(() => {
    let active = true;
    // Shared deduped & TTL-cached requests: fetched once on mount instead of every route transition
    Promise.all([
      apiClient.getSettings().catch(() => null),
      apiClient.getDashboard().catch(() => null),
    ]).then(([s, d]) => {
      if (!active) return;
      if (s) setDevSettings(s);
      if (d) {
        setRecentActivity(d.recent_activity.slice(0, 6));
        setCounts({ projects: d.active_projects, tasks: d.pending_tasks_count });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const displayedProjectsCount = activeProjectsCount ?? counts.projects;
  const displayedTasksCount = pendingTasksCount ?? counts.tasks;
  const devName = devSettings?.developer_name || 'Arjun Kapoor';
  const devRole = devSettings?.developer_role || 'Full-Stack Dev';
  const initials = devName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const todayLabel = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  const handleSearchInput = (val: string) => {
    if (onSearchChange) {
      onSearchChange(val);
    } else {
      setLocalSearch(val);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSearchChange && localSearch.trim()) {
      navigate(`/projects?search=${encodeURIComponent(localSearch.trim())}`);
    }
  };

  const navItems = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
    {
      to: '/projects',
      label: 'My Projects',
      icon: FolderKanban,
      badge: displayedProjectsCount > 0 ? displayedProjectsCount : undefined,
    },
    { to: '/features', label: 'Features', icon: Sparkles },
    {
      to: '/tasks',
      label: 'Tasks',
      icon: CheckSquare,
      badge: displayedTasksCount > 0 ? displayedTasksCount : undefined,
    },
    { to: '/payments', label: 'Payments', icon: IndianRupee },
    { to: '/activity', label: 'Activity', icon: Activity },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const renderNavLinks = (onNavigate?: () => void) =>
    navItems.map((item) => {
      const Icon = item.icon;
      return (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center justify-between px-gutter-md py-gutter-sm rounded font-label text-label-lg transition-colors duration-state-change ${
              isActive
                ? 'bg-surface-container text-primary'
                : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className="flex items-center gap-gutter-md">
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-5 px-gutter-sm rounded-full font-label text-label-sm tabular-nums ${
                    isActive
                      ? 'bg-surface-container-lowest text-on-surface'
                      : 'bg-surface-container text-on-surface'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </>
          )}
        </NavLink>
      );
    });

  return (
    <div className="h-screen overflow-hidden print:h-auto print:overflow-visible flex bg-surface text-on-surface relative">
      {/* Persistent Fixed Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 print:hidden bg-surface-container-lowest border-r border-outline-variant h-screen overflow-y-auto justify-between">
        <div>
          <div className="h-14 px-gutter-lg flex items-center justify-between border-b border-outline-variant">
            <Link to="/" className="flex items-center gap-gutter-sm">
              <span className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center">
                <Layers className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline text-title-lg text-on-surface">BuildFlow</span>
            </Link>
            <span className="font-mono text-mono-sm text-on-surface-variant bg-surface-container-low px-1.5 py-0.5 rounded-sm">
              v2.4
            </span>
          </div>

          <nav aria-label="Primary navigation" className="p-gutter-md flex flex-col gap-1">
            {renderNavLinks()}
          </nav>
        </div>

        <div className="p-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            className="flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface font-label text-label-lg transition-colors duration-state-change text-left"
          >
            <LifeBuoy className="w-4 h-4" aria-hidden="true" />
            <span>Help &amp; Support</span>
          </button>
          {helpOpen && (
            <div className="px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline-variant text-body-sm text-on-surface-variant">
              Share private <code className="font-mono text-primary">/client/project/&lt;token&gt;</code> links directly from any project workspace—no client login needed.
            </div>
          )}
          <div className="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-surface-container-low">
            <div className="flex items-center gap-gutter-md min-w-0">
              <span className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-label text-label-md shrink-0">
                {initials || 'AK'}
              </span>
              <div className="min-w-0">
                <p className="font-title text-title-sm text-on-surface truncate">{devName}</p>
                <p className="text-body-sm text-on-surface-variant truncate">{devRole}</p>
              </div>
            </div>
            {getDevAuthToken() && (
              <button
                type="button"
                aria-label="Lock workspace"
                title="Lock workspace"
                onClick={() => {
                  apiClient.logoutDeveloper().catch(() => {});
                  setDevAuthToken(null);
                  invalidateApiCache();
                  window.location.reload();
                }}
                className="p-1.5 rounded text-on-surface-variant hover:text-error hover:bg-surface-container-lowest shrink-0"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Tablet/Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-primary/35 flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-64 max-w-[82vw] bg-surface-container-lowest h-full border-r border-outline-variant flex flex-col justify-between p-gutter-md">
            <div>
              <div className="flex items-center justify-between pb-gutter-md mb-gutter-md border-b border-outline-variant">
                <Link
                  to="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-gutter-sm"
                >
                  <span className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="font-headline text-title-lg text-on-surface">BuildFlow</span>
                </Link>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-8 h-8 rounded border border-outline-variant flex items-center justify-center text-on-surface-variant"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <nav aria-label="Drawer navigation" className="flex flex-col gap-1">
                {renderNavLinks(() => setMobileMenuOpen(false))}
              </nav>
            </div>

            <div className="flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded bg-surface-container-low">
              <span className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-label text-label-md shrink-0">
                {initials || 'AK'}
              </span>
              <div className="min-w-0">
                <p className="font-title text-title-sm text-on-surface truncate">{devName}</p>
                <p className="text-body-sm text-on-surface-variant truncate">{devRole}</p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column: Fixed Header + Independently Scrollable Center */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-screen overflow-hidden print:h-auto print:overflow-visible">
        {/* Top Header */}
        <header className="h-14 shrink-0 print:hidden bg-surface-container-lowest border-b border-outline-variant px-gutter-lg lg:px-gutter-xl flex items-center justify-between gap-gutter-md z-20">
          <div className="flex items-center gap-gutter-md flex-1 max-w-md min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded border border-outline-variant text-on-surface-variant shrink-0"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <form onSubmit={handleSearchSubmit} className="relative w-full">
              <Search
                className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={onSearchChange ? (searchQuery ?? '') : localSearch}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label="Search workspace"
                className="w-full pl-9 pr-12 py-1.5 rounded border border-outline-variant bg-surface text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-secondary focus:outline-none"
              />
              <span className="hidden sm:inline-block font-mono text-mono-sm text-on-surface-variant bg-surface-container-lowest border border-outline-variant px-1.5 py-0.5 rounded-sm absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                ⌘K
              </span>
            </form>
          </div>

          <div className="flex items-center gap-gutter-sm sm:gap-gutter-md shrink-0 relative">
            <span className="hidden md:inline-flex items-center gap-1.5 text-body-sm text-on-surface-variant tabular-nums">
              <Calendar className="w-4 h-4" aria-hidden="true" />
              <span>{todayLabel}</span>
            </span>

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:bg-surface-container-low hover:text-on-surface transition-colors duration-state-change"
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              {recentActivity.length > 0 && (
                <span
                  role="status"
                  aria-label="Recent activity"
                  className="absolute top-2 right-2 w-2 h-2 rounded-full bg-secondary"
                />
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-lg p-gutter-md z-40">
                <div className="flex items-center justify-between pb-gutter-sm mb-gutter-sm border-b border-outline-variant">
                  <span className="font-title text-title-sm text-on-surface">Recent Activity</span>
                  <Link
                    to="/activity"
                    onClick={() => setNotifOpen(false)}
                    className="font-label text-label-sm text-secondary hover:underline"
                  >
                    View all
                  </Link>
                </div>
                {recentActivity.length === 0 ? (
                  <p className="text-body-sm text-on-surface-variant py-gutter-sm">
                    No recent activity yet.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-gutter-sm max-h-64 overflow-y-auto">
                    {recentActivity.map((item) => (
                      <li
                        key={item.id}
                        className="text-body-sm border-b border-outline-variant/60 pb-gutter-sm last:border-none"
                      >
                        <p className="text-on-surface font-medium">{item.title}</p>
                        <p className="text-on-surface-variant mt-0.5 tabular-nums">
                          {item.project_name ? `${item.project_name} · ` : ''}
                          {formatRelativeTime(item.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onPrimaryAction ?? (() => navigate('/projects/new'))}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md sm:px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md sm:text-label-lg hover:bg-primary-container transition-colors duration-state-change whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{primaryActionLabel}</span>
            </button>
          </div>
        </header>

        {/* Independently Scrollable Center Workspace */}
        <div className="flex-1 min-h-0 overflow-y-auto print:overflow-visible pb-20 md:pb-0">
          <main className="p-gutter-lg lg:p-section max-w-[1440px] w-full mx-auto flex flex-col gap-gutter-xl">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (<768px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 h-16 bg-surface-container-lowest border-t border-outline-variant px-gutter-sm flex items-center justify-around z-30"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 ${isActive ? 'text-primary' : 'text-on-surface-variant'}`
          }
        >
          <LayoutDashboard className="w-5 h-5" aria-hidden="true" />
          <span className="font-label text-label-sm">Overview</span>
        </NavLink>
        <NavLink
          to="/projects"
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 ${isActive ? 'text-primary' : 'text-on-surface-variant'}`
          }
        >
          <FolderKanban className="w-5 h-5" aria-hidden="true" />
          <span className="font-label text-label-sm">Projects</span>
        </NavLink>
        <NavLink
          to="/tasks"
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 ${isActive ? 'text-primary' : 'text-on-surface-variant'}`
          }
        >
          <CheckSquare className="w-5 h-5" aria-hidden="true" />
          <span className="font-label text-label-sm">Tasks</span>
        </NavLink>
        <NavLink
          to="/payments"
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 ${isActive ? 'text-primary' : 'text-on-surface-variant'}`
          }
        >
          <IndianRupee className="w-5 h-5" aria-hidden="true" />
          <span className="font-label text-label-sm">Payments</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-1 text-on-surface-variant"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span className="font-label text-label-sm">More</span>
        </button>
      </nav>
    </div>
  );
};

