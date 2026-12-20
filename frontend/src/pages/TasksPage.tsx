import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CalendarDays, Eye, Kanban, List } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { TaskDetailModal } from '../components/TaskDetailModal';
import { TaskFormModal } from '../components/TaskFormModal';
import { apiClient, type CreateTaskPayload } from '../services/apiClient';
import type { ProjectDetail, ProjectFeature, ProjectSummary } from '../types/buildflow';
import type { Task, TaskPriority, TaskStatus } from '../types/task';
import { extractErrorMessage, formatShortDate } from '../utils/format';

const COLUMNS: Array<{ status: TaskStatus; title: string; dot: string }> = [
  { status: 'todo', title: 'To Do', dot: 'bg-outline' },
  { status: 'in_progress', title: 'In Progress', dot: 'bg-secondary' },
  { status: 'review', title: 'Review', dot: 'bg-warning' },
  { status: 'done', title: 'Completed', dot: 'bg-success' },
];

export const TasksPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const scopedProjectId = projectId ? Number(projectId) : null;

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [features, setFeatures] = useState<ProjectFeature[]>([]);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(
    scopedProjectId ? String(scopedProjectId) : 'all'
  );
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'kanban' | 'list' | 'calendar'>('kanban');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [viewingTask, setViewingTask] = useState<Task | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const activePid =
    scopedProjectId ?? (selectedProjectFilter !== 'all' ? Number(selectedProjectFilter) : undefined);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskRes, projRes, featRes] = await Promise.all([
        apiClient.getTasks({
          project_id: activePid,
          status: statusFilter,
          priority: priorityFilter,
          search,
        }),
        apiClient.getProjects(),
        apiClient.getFeatures({ project_id: activePid }),
      ]);
      setTasks(taskRes.items);
      setProjects(projRes.items);
      setFeatures(featRes);

      if (scopedProjectId) {
        const detail = await apiClient.getProjectDetail(scopedProjectId);
        setProjectDetail(detail);
      } else {
        setProjectDetail(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load tasks.'));
    } finally {
      setLoading(false);
    }
  }, [activePid, priorityFilter, scopedProjectId, search, statusFilter]);

  useEffect(() => {
    const t = setTimeout(() => loadTasks(), 150);
    return () => clearTimeout(t);
  }, [loadTasks]);

  const handleSubmitTask = async (payload: CreateTaskPayload) => {
    if (editingTask) {
      await apiClient.updateTask(editingTask.id, payload);
      setToast(`Updated "${payload.title}".`);
    } else {
      await apiClient.createTask(payload);
      setToast(`Created "${payload.title}".`);
    }
    setEditingTask(null);
    loadTasks();
  };

  const handleQuickStatusChange = async (task: Task, nextStatus: TaskStatus) => {
    try {
      await apiClient.updateTask(task.id, { status: nextStatus });
      setToast(`Moved "${task.title}" to ${nextStatus.replace('_', ' ')}.`);
      loadTasks();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to update task status.'));
    }
  };

  const handleDeleteTask = async (task: Task) => {
    if (!window.confirm(`Permanently delete "${task.title}"?`)) return;
    try {
      await apiClient.deleteTask(task.id);
      setToast(`Deleted "${task.title}".`);
      loadTasks();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Failed to delete task.'));
    }
  };

  // Group tasks by due date for Calendar view
  const calendarGroups = tasks.reduce<Record<string, Task[]>>((acc, t) => {
    const key = t.due_date || 'Unscheduled';
    if (!acc[key]) acc[key] = [];
    acc[key].push(t);
    return acc;
  }, {});
  const sortedDates = Object.keys(calendarGroups).sort((a, b) => {
    if (a === 'Unscheduled') return 1;
    if (b === 'Unscheduled') return -1;
    return a.localeCompare(b);
  });

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search tasks by title or feature..."
      primaryActionLabel="Create Task"
      onPrimaryAction={() => {
        setEditingTask(null);
        setFormOpen(true);
      }}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
          onAddTaskClick={() => {
            setEditingTask(null);
            setFormOpen(true);
          }}
        />
      )}

      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
        <div>
          <p className="font-label text-label-md text-on-surface-variant">
            {projectDetail ? projectDetail.project.name : 'All Projects & Standalone Tasks'}
          </p>
          <h1 className="font-headline text-headline-lg text-on-surface">Task Management</h1>
        </div>

        <div
          role="tablist"
          aria-label="Task view mode"
          className="inline-flex items-center p-1 rounded bg-surface-container-low border border-outline-variant gap-1 self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'kanban'}
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-sm font-label text-label-md ${
              viewMode === 'kanban'
                ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
            Kanban Board
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-sm font-label text-label-md ${
              viewMode === 'list'
                ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            List View
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'calendar'}
            onClick={() => setViewMode('calendar')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-sm font-label text-label-md ${
              viewMode === 'calendar'
                ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            Calendar View
          </button>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-gutter-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md">
        {!scopedProjectId && (
          <select
            aria-label="Filter by project"
            value={selectedProjectFilter}
            onChange={(e) => setSelectedProjectFilter(e.target.value)}
            className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface font-label text-label-md"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
          className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface font-label text-label-md"
        >
          <option value="all">All Statuses</option>
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="review">Review</option>
          <option value="done">Completed</option>
        </select>
        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | 'all')}
          className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface font-label text-label-md"
        >
          <option value="all">All Priorities</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        <span className="ml-auto font-label text-label-sm text-on-surface-variant tabular-nums">
          {tasks.length} tasks
        </span>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTasks} />
      ) : tasks.length === 0 ? (
        <EmptyState
          title="No tasks found"
          description="Create tasks linked to features, set deadlines, and toggle client visibility."
          actionLabel="+ Create Task"
          onAction={() => {
            setEditingTask(null);
            setFormOpen(true);
          }}
        />
      ) : viewMode === 'kanban' ? (
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter-lg items-start">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.status);
            return (
              <div
                key={col.status}
                className="bg-surface-container-low/60 border border-outline-variant rounded-lg p-gutter-md flex flex-col gap-gutter-md"
              >
                <header className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-gutter-sm">
                    <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                    <h2 className="font-title text-title-sm text-on-surface">{col.title}</h2>
                  </div>
                  <span className="px-gutter-sm py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant text-label-sm font-label text-on-surface-variant tabular-nums">
                    {colTasks.length}
                  </span>
                </header>

                <div className="flex flex-col gap-gutter-md">
                  {colTasks.map((task) => (
                    <article
                      key={task.id}
                      className={`bg-surface-container-lowest border rounded-lg p-gutter-lg shadow-sm hover:border-secondary transition-colors duration-state-change flex flex-col gap-gutter-sm ${
                        task.status === 'in_progress' ? 'border-secondary' : 'border-outline-variant'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
                        <span className="px-gutter-sm py-0.5 rounded bg-surface-container text-secondary font-label text-label-sm truncate max-w-[140px]">
                          {task.feature_title || task.project_name || 'General'}
                        </span>
                        <StatusBadge value={task.priority} />
                      </div>

                      <h3
                        onClick={() => setViewingTask(task)}
                        className="font-title text-title-sm text-on-surface cursor-pointer hover:text-secondary"
                      >
                        {task.title}
                      </h3>

                      {task.description && (
                        <p className="text-body-sm text-on-surface-variant line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-gutter-sm pt-1">
                        <select
                          aria-label={`Change status for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            handleQuickStatusChange(task, e.target.value as TaskStatus)
                          }
                          className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface text-label-sm font-label"
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="review">Review</option>
                          <option value="done">Completed</option>
                        </select>
                        <div className="flex items-center gap-gutter-sm">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTask(task);
                              setFormOpen(true);
                            }}
                            className="font-label text-label-sm text-secondary hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task)}
                            className="font-label text-label-sm text-error hover:underline"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      <footer className="pt-gutter-sm border-t border-outline-variant flex items-center justify-between text-body-sm text-on-surface-variant tabular-nums">
                        <span>{task.due_date ? `Due ${formatShortDate(task.due_date)}` : 'No deadline'}</span>
                        <span className="inline-flex items-center gap-1">
                          {task.is_client_visible ? (
                            <>
                              <Eye className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
                              Client visible
                            </>
                          ) : (
                            'Internal'
                          )}
                        </span>
                      </footer>
                    </article>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      ) : viewMode === 'list' ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Task Title
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Related Feature
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Priority
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Deadline
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                  Status
                </th>
                <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {tasks.map((task) => (
                <tr key={task.id} className="hover:bg-surface-container-low/40">
                  <td className="px-gutter-lg py-gutter-md">
                    <button
                      type="button"
                      onClick={() => setViewingTask(task)}
                      className="text-body-md text-on-surface font-medium hover:text-secondary text-left"
                    >
                      {task.title}
                    </button>
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant">
                    {task.feature_title || task.project_name || 'Standalone'}
                  </td>
                  <td className="px-gutter-lg py-gutter-md">
                    <StatusBadge value={task.priority} />
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant tabular-nums">
                    {formatShortDate(task.due_date)}
                  </td>
                  <td className="px-gutter-lg py-gutter-md">
                    <select
                      aria-label={`Status for ${task.title}`}
                      value={task.status}
                      onChange={(e) => handleQuickStatusChange(task, e.target.value as TaskStatus)}
                      className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface text-label-sm font-label"
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="review">Review</option>
                      <option value="done">Completed</option>
                    </select>
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(task);
                        setFormOpen(true);
                      }}
                      className="font-label text-label-sm text-secondary hover:underline mr-3"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task)}
                      className="font-label text-label-sm text-error hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg">
          {sortedDates.map((dateKey) => (
            <div
              key={dateKey}
              className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <header className="flex items-center justify-between pb-gutter-sm border-b border-outline-variant">
                <h2 className="font-title text-title-sm text-on-surface tabular-nums">
                  {dateKey === 'Unscheduled' ? 'No Deadline' : formatShortDate(dateKey)}
                </h2>
                <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {calendarGroups[dateKey].length} tasks
                </span>
              </header>
              <ul className="flex flex-col gap-gutter-sm">
                {calendarGroups[dateKey].map((t) => (
                  <li
                    key={t.id}
                    onClick={() => setViewingTask(t)}
                    className="p-gutter-sm rounded border border-outline-variant hover:border-secondary cursor-pointer flex items-center justify-between gap-gutter-sm"
                  >
                    <span className="text-body-sm text-on-surface truncate">{t.title}</span>
                    <StatusBadge value={t.status} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      <TaskFormModal
        isOpen={formOpen}
        initialTask={editingTask}
        projects={projects}
        features={features}
        defaultProjectId={activePid ?? null}
        onClose={() => {
          setFormOpen(false);
          setEditingTask(null);
        }}
        onSubmit={handleSubmitTask}
      />

      <TaskDetailModal
        task={viewingTask}
        onClose={() => setViewingTask(null)}
        onEdit={(task) => {
          setEditingTask(task);
          setFormOpen(true);
        }}
      />

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadTasks}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadTasks}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

