import React from 'react';
import type { Task, TaskPriority, TaskStatus } from '../types/task';

interface TaskCardProps {
  task: Task;
  onView: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

const statusLabels: Record<TaskStatus, { label: string; color: string }> = {
  todo: { label: 'To Do', color: '#6b7280' },
  in_progress: { label: 'In Progress', color: '#2563eb' },
  done: { label: 'Done', color: '#16a34a' },
};

const priorityLabels: Record<TaskPriority, { label: string; color: string }> = {
  low: { label: 'Low', color: '#059669' },
  medium: { label: 'Medium', color: '#d97706' },
  high: { label: 'High', color: '#dc2626' },
};

export const TaskCard: React.FC<TaskCardProps> = ({ task, onView, onEdit, onDelete }) => {
  const statusInfo = statusLabels[task.status];
  const priorityInfo = priorityLabels[task.priority];

  return (
    <div
      style={{
        border: '1px solid #e5e7eb',
        borderRadius: '8px',
        padding: '16px',
        backgroundColor: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
        <h3
          onClick={() => onView(task)}
          style={{ margin: 0, fontSize: '1.1rem', color: '#111827', cursor: 'pointer', wordBreak: 'break-word' }}
        >
          {task.title}
        </h3>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: `${statusInfo.color}15`,
              color: statusInfo.color,
            }}
          >
            {statusInfo.label}
          </span>
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: `${priorityInfo.color}15`,
              color: priorityInfo.color,
            }}
          >
            {priorityInfo.label}
          </span>
        </div>
      </div>

      {task.description && (
        <p style={{ margin: 0, fontSize: '0.9rem', color: '#4b5563', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {task.description}
        </p>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px', flexWrap: 'wrap', gap: '8px' }}>
        <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>
          {task.due_date ? `Due: ${task.due_date}` : 'No due date'}
        </span>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={() => onView(task)} style={btnSecondary}>View</button>
          <button onClick={() => onEdit(task)} style={btnSecondary}>Edit</button>
          <button onClick={() => onDelete(task)} style={btnDanger}>Delete</button>
        </div>
      </div>
    </div>
  );
};

const btnSecondary: React.CSSProperties = {
  padding: '4px 10px',
  fontSize: '0.85rem',
  borderRadius: '6px',
  border: '1px solid #d1d5db',
  backgroundColor: '#f9fafb',
  color: '#374151',
  cursor: 'pointer',
};

const btnDanger: React.CSSProperties = {
  ...btnSecondary,
  borderColor: '#fecaca',
  backgroundColor: '#fef2f2',
  color: '#dc2626',
};