import React, { useState } from 'react';
import { CheckSquare, Plus } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InfraChecklistItem, InfraWorkspaceData } from '../../types/infrastructure';
import { extractErrorMessage } from '../../utils/format';

interface InfraChecklistTabProps {
  workspace: InfraWorkspaceData;
  onRefresh: (msg: string) => void;
}

export const InfraChecklistTab: React.FC<InfraChecklistTabProps> = ({
  workspace,
  onRefresh,
}) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grouped = workspace.checklist.reduce<Record<string, InfraChecklistItem[]>>((acc, item) => {
    (acc[item.category] = acc[item.category] || []).push(item);
    return acc;
  }, {});

  const handleToggle = async (item: InfraChecklistItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      await apiClient.toggleInfraChecklistItem(workspace.project_id, item.id, !item.is_completed);
      onRefresh(`Updated "${item.title}".`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update checklist item.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateTask = async (item: InfraChecklistItem) => {
    setBusyId(item.id);
    setError(null);
    try {
      const res = await apiClient.createTaskFromInfraChecklist(workspace.project_id, item.id);
      onRefresh(`Created Task #${res.task_id}: ${res.title}`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create task (may already exist).'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg shadow-sm flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
            <CheckSquare className="w-4 h-4 text-secondary" aria-hidden="true" />
            Deployment Planning Checklist
          </h2>
          <span className="font-title text-title-md text-secondary tabular-nums">
            {workspace.checklist_completion_percent}% Complete
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-surface-container-low overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              workspace.checklist_completion_percent === 100 ? 'bg-success' : 'bg-secondary'
            }`}
            style={{ width: `${workspace.checklist_completion_percent}%` }}
          />
        </div>
        {error && (
          <p role="alert" className="text-body-sm text-error">
            {error}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        {Object.entries(grouped).map(([category, items]) => {
          const done = items.filter((i) => i.is_completed).length;
          return (
            <section
              key={category}
              className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm"
            >
              <header className="px-gutter-md py-gutter-sm bg-surface-container-low/60 border-b border-outline-variant flex items-center justify-between">
                <h3 className="font-title text-title-sm text-on-surface">{category}</h3>
                <span className="text-label-sm font-label text-on-surface-variant tabular-nums">
                  {done}/{items.length}
                </span>
              </header>
              <ul className="divide-y divide-outline-variant">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="px-gutter-md py-gutter-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"
                  >
                    <label className="flex items-start gap-gutter-sm cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={item.is_completed}
                        disabled={busyId === item.id}
                        onChange={() => handleToggle(item)}
                        className="mt-0.5 rounded border-outline-variant text-success shrink-0"
                      />
                      <div className="min-w-0">
                        <span
                          className={`block font-title text-body-sm ${
                            item.is_completed
                              ? 'line-through text-on-surface-variant'
                              : 'text-on-surface'
                          }`}
                        >
                          {item.title}
                        </span>
                        {item.description && (
                          <span className="block text-[11px] text-on-surface-variant">
                            {item.description}
                          </span>
                        )}
                      </div>
                    </label>
                    {item.linked_task_id ? (
                      <span className="px-2 py-0.5 rounded bg-surface-container text-secondary font-label text-[11px] shrink-0">
                        Task #{item.linked_task_id}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleCreateTask(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-outline-variant bg-surface-container-lowest text-label-sm font-label hover:bg-surface-container-low disabled:opacity-50 shrink-0"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Create Task
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
};

