import React from 'react';
import type { Task } from '../types/task';

interface TaskDetailModalProps {
  task: Task | null;
  onClose: () => void;
  onEdit: (task: Task) => void;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({ task, onClose, onEdit }) => {
  if (!task) return null;

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>Task #{task.id}</span>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, textTransform: 'uppercase', color: '#2563eb' }}>
            {task.status.replace('_', ' ')} • {task.priority}
          </span>
        </div>

        <h2 style={{ marginTop: 0, marginBottom: '12px', fontSize: '1.35rem', color: '#111827', wordBreak: 'break-word' }}>
          {task.title}
        </h2>

        <div style={{ marginBottom: '16px' }}>
          <strong style={{ fontSize: '0.85rem', color: '#374151' }}>Description:</strong>
          <p style={{ margin: '4px 0 0', fontSize: '0.95rem', color: '#4b5563', whiteSpace: 'pre-wrap' }}>
            {task.description || 'No description provided.'}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.85rem', color: '#4b5563', backgroundColor: '#f9fafb', padding: '12px', borderRadius: '6px', marginBottom: '16px' }}>
          <div><strong>Due Date:</strong> {task.due_date || 'None'}</div>
          <div><strong>Priority:</strong> {task.priority}</div>
          <div><strong>Created:</strong> {new Date(task.created_at).toLocaleString()}</div>
          <div><strong>Updated:</strong> {new Date(task.updated_at).toLocaleString()}</div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button onClick={onClose} style={backBtnStyle}>Back</button>
          <button
            onClick={() => {
              onClose();
              onEdit(task);
            }}
            style={editBtnStyle}
          >
            Edit
          </button>
        </div>
      </div>
    </div>
  );
};

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0,0,0,0.4)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '16px',
  zIndex: 50,
};

const modalStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  borderRadius: '10px',
  padding: '24px',
  width: '100%',
  maxWidth: '500px',
  boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
};

const backBtnStyle: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: '6px',
  border: '1px solid #d1d5db',
  backgroundColor: '#ffffff',
  cursor: 'pointer',
};

const editBtnStyle: React.CSSProperties = {
  padding: '8px 16px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: '#2563eb',
  color: '#ffffff',
  fontWeight: 500,
  cursor: 'pointer',
};