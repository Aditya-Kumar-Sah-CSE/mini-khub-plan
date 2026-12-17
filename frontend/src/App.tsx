import React, { useState, useEffect, useCallback } from 'react';
import type { Task, TaskPriority, TaskStatus } from './types/task';
import { taskClient } from './api/taskClient';
import type { CreateTaskPayload } from './api/taskClient';
import { TaskCard } from './components/TaskCard';
import { TaskFormModal } from './components/TaskFormModal';
import { TaskDetailModal } from './components/TaskDetailModal';

export function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters & Search (FR-06, FR-07, FR-08)
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [viewingTask, setViewingTask] = useState<Task | null>(null);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await taskClient.getTasks({
        status: statusFilter,
        priority: priorityFilter,
        search: searchQuery,
      });
      setTasks(response.items);
    } catch (err: any) {
      setError(err.message || 'Unable to load tasks. Please check if the backend server is running.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchTasks();
    }, 250); // Debounce search slightly
    return () => clearTimeout(timer);
  }, [fetchTasks]);

  const showTemporaryFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleCreateOrUpdate = async (payload: CreateTaskPayload) => {
    if (editingTask) {
      await taskClient.updateTask(editingTask.id, payload);
      showTemporaryFeedback('Task updated successfully.');
    } else {
      await taskClient.createTask(payload);
      showTemporaryFeedback('Task created successfully.');
    }
    setEditingTask(null);
    await fetchTasks();
  };

  const handleDelete = async (task: Task) => {
    const confirmed = window.confirm(`Are you sure you want to permanently delete "${task.title}"?`);
    if (!confirmed) return;

    try {
      await taskClient.deleteTask(task.id);
      showTemporaryFeedback('Task deleted.');
      await fetchTasks();
    } catch (err: any) {
      setError(err.message || 'Failed to delete task.');
    }
  };

  const openCreateModal = () => {
    setEditingTask(null);
    setIsFormOpen(true);
  };

  const openEditModal = (task: Task) => {
    setEditingTask(task);
    setIsFormOpen(true);
  };

  // Task count summary
  const todoCount = tasks.filter((t) => t.status === 'todo').length;
  const inProgressCount = tasks.filter((t) => t.status === 'in_progress').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f3f4f6', color: '#111827', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: '900px', margin: '0 auto', padding: '24px 16px' }}>
        {/* Header */}
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 700 }}>Mini K-Hub Plan</h1>
            <p style={{ margin: '4px 0 0', fontSize: '0.9rem', color: '#6b7280' }}>
              Team Task Board & Deadline Tracker
            </p>
          </div>
          <button onClick={openCreateModal} style={primaryBtnStyle}>
            + Add Task
          </button>
        </header>

        {/* Success Feedback Banner */}
        {feedback && (
          <div style={{ padding: '10px 14px', marginBottom: '16px', backgroundColor: '#dcfce7', color: '#166534', borderRadius: '8px', fontSize: '0.9rem', fontWeight: 500 }}>
            {feedback}
          </div>
        )}

        {/* Task Count Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px', marginBottom: '20px' }}>
          <SummaryBox label="Showing Total" count={tasks.length} color="#111827" />
          <SummaryBox label="To Do" count={todoCount} color="#6b7280" />
          <SummaryBox label="In Progress" count={inProgressCount} color="#2563eb" />
          <SummaryBox label="Done" count={doneCount} color="#16a34a" />
        </div>

        {/* Search & Filters */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '20px', backgroundColor: '#ffffff', padding: '12px', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
          <input
            type="text"
            placeholder="Search tasks by title..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: '1 1 220px', padding: '8px 12px', borderRadius: '6px', border: '1px solid #d1d5db', fontSize: '0.95rem' }}
          />
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TaskStatus | 'all')}
            style={filterSelectStyle}
          >
            <option value="all">All Statuses</option>
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="done">Done</option>
          </select>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | 'all')}
            style={filterSelectStyle}
          >
            <option value="all">All Priorities</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>

        {/* Main Content: Loading / Error / Empty / Task List */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: '40px', color: '#6b7280' }}>
            Loading tasks...
          </div>
        ) : error ? (
          <div style={{ padding: '20px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px' }}>{error}</p>
            <button onClick={fetchTasks} style={retryBtnStyle}>Retry</button>
          </div>
        ) : tasks.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 16px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px dashed #d1d5db' }}>
            <h3 style={{ margin: '0 0 8px', color: '#374151' }}>No tasks found</h3>
            <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: '#6b7280' }}>
              {searchQuery || statusFilter !== 'all' || priorityFilter !== 'all'
                ? 'Try clearing your filters or create a new task.'
                : 'Get started by creating your first task.'}
            </p>
            <button onClick={openCreateModal} style={primaryBtnStyle}>
              + Create Task
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onView={(t) => setViewingTask(t)}
                onEdit={openEditModal}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}
      </div>

      {/* Modals */}
      <TaskFormModal
        isOpen={isFormOpen}
        initialTask={editingTask}
        onClose={() => {
          setIsFormOpen(false);
          setEditingTask(null);
        }}
        onSubmit={handleCreateOrUpdate}
      />

      <TaskDetailModal
        task={viewingTask}
        onClose={() => setViewingTask(null)}
        onEdit={openEditModal}
      />
    </div>
  );
}

const SummaryBox: React.FC<{ label: string; count: number; color: string }> = ({ label, count, color }) => (
  <div style={{ backgroundColor: '#ffffff', padding: '12px 16px', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
    <div style={{ fontSize: '0.8rem', color: '#6b7280', marginBottom: '4px' }}>{label}</div>
    <div style={{ fontSize: '1.5rem', fontWeight: 700, color }}>{count}</div>
  </div>
);

const primaryBtnStyle: React.CSSProperties = {
  padding: '10px 18px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: '#2563eb',
  color: '#ffffff',
  fontSize: '0.95rem',
  fontWeight: 600,
  cursor: 'pointer',
};

const filterSelectStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: '6px',
  border: '1px solid #d1d5db',
  backgroundColor: '#ffffff',
  fontSize: '0.95rem',
  cursor: 'pointer',
};

const retryBtnStyle: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: '6px',
  border: '1px solid #dc2626',
  backgroundColor: '#ffffff',
  color: '#dc2626',
  cursor: 'pointer',
  fontWeight: 500,
};

export default App;