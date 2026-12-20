import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { EmptyState, ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { Modal } from '../components/common/Modal';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { apiClient } from '../services/apiClient';
import type { Milestone, MilestoneStatus, ProjectDetail } from '../types/buildflow';
import { extractErrorMessage, formatShortDate } from '../utils/format';

export const TimelinePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const pid = Number(projectId);

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMs, setEditingMs] = useState<Milestone | null>(null);
  const [title, setTitle] = useState('');
  const [phaseName, setPhaseName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<MilestoneStatus>('planned');
  const [progress, setProgress] = useState('0');
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const loadTimeline = useCallback(async () => {
    if (!pid) return;
    setLoading(true);
    setError(null);
    try {
      const d = await apiClient.getProjectDetail(pid);
      setDetail(d);
      setMilestones(d.milestones);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load project timeline.'));
    } finally {
      setLoading(false);
    }
  }, [pid]);

  useEffect(() => {
    if (!pid) return;
    let active = true;
    apiClient
      .getProjectDetail(pid)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        setMilestones(d.milestones);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err, 'Unable to load project timeline.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pid]);

  const openCreateModal = () => {
    setEditingMs(null);
    setTitle('');
    setPhaseName('');
    setStartDate('');
    setDueDate('');
    setStatus('planned');
    setProgress('0');
    setModalOpen(true);
  };

  const openEditModal = (ms: Milestone) => {
    setEditingMs(ms);
    setTitle(ms.title);
    setPhaseName(ms.phase_name || '');
    setStartDate(ms.start_date || '');
    setDueDate(ms.due_date || '');
    setStatus(ms.status);
    setProgress(String(ms.progress_percent));
    setModalOpen(true);
  };

  const handleSaveMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      if (editingMs) {
        await apiClient.updateMilestone(editingMs.id, {
          title: title.trim(),
          phase_name: phaseName.trim() || null,
          start_date: startDate || null,
          due_date: dueDate || null,
          status,
          progress_percent: Number(progress || 0),
        });
        setToast(`Updated milestone "${title.trim()}".`);
      } else {
        await apiClient.createMilestone(pid, {
          title: title.trim(),
          phase_name: phaseName.trim() || undefined,
          start_date: startDate || null,
          due_date: dueDate || null,
          status,
          progress_percent: Number(progress || 0),
        });
        setToast(`Added milestone "${title.trim()}".`);
      }
      setModalOpen(false);
      loadTimeline();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to save milestone.'));
    }
  };

  const filtered = milestones.filter((m) => {
    if (!search.trim()) return true;
    const term = search.trim().toLowerCase();
    return (
      m.title.toLowerCase().includes(term) ||
      (m.phase_name || '').toLowerCase().includes(term)
    );
  });

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search phases or milestones..."
      primaryActionLabel="Add Milestone"
      onPrimaryAction={openCreateModal}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error || !detail ? (
        <ErrorBanner message={error || 'Timeline unavailable.'} onRetry={loadTimeline} />
      ) : (
        <>
          <ProjectSubNav
            detail={detail}
            onShareClick={() => setShareOpen(true)}
            onEditClick={() => setEditProjectOpen(true)}
          />

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
            <div>
              <p className="font-label text-label-md text-on-surface-variant">
                {detail.project.name} · {formatShortDate(detail.project.start_date)} –{' '}
                {formatShortDate(detail.project.expected_delivery_date)}
              </p>
              <h1 className="font-headline text-headline-lg text-on-surface">Project Timeline</h1>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container self-start"
            >
              + Add Milestone
            </button>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No timeline phases yet"
              description="Add development phases and delivery milestones to visualize the project schedule."
              actionLabel="+ Add Milestone"
              onAction={openCreateModal}
            />
          ) : (
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm overflow-x-auto">
              <div className="min-w-[720px]">
                <div className="grid grid-cols-12 border-b border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-md">
                  <div className="col-span-4 font-label text-label-md text-on-surface-variant">
                    Development Phase
                  </div>
                  <div className="col-span-8 grid grid-cols-4 text-center font-label text-label-sm text-on-surface-variant tabular-nums">
                    <span>Kickoff</span>
                    <span>Build</span>
                    <span>Integration</span>
                    <span>Delivery</span>
                  </div>
                </div>

                <div className="divide-y divide-outline-variant">
                  {filtered.map((ms, idx) => {
                    const leftPct = Math.min(75, Math.round((idx / Math.max(1, filtered.length)) * 75));
                    const barWidth = Math.max(18, Math.round(100 / Math.max(1, filtered.length)));
                    const barColor =
                      ms.status === 'completed'
                        ? 'bg-success text-on-success'
                        : ms.status === 'in_progress'
                        ? 'bg-secondary text-on-secondary'
                        : 'bg-surface-variant text-on-surface-variant';
                    return (
                      <div
                        key={ms.id}
                        onClick={() => openEditModal(ms)}
                        className="grid grid-cols-12 items-center px-gutter-lg py-gutter-lg hover:bg-surface-container-low/40 cursor-pointer"
                      >
                        <div className="col-span-4 pr-gutter-md">
                          <p className="font-title text-title-sm text-on-surface">{ms.title}</p>
                          <p className="text-body-sm text-on-surface-variant tabular-nums">
                            {ms.phase_name ? `${ms.phase_name} · ` : ''}
                            {ms.due_date ? formatShortDate(ms.due_date) : 'No date'} ·{' '}
                            {ms.progress_percent}%
                          </p>
                        </div>
                        <div className="col-span-8 relative h-7 bg-surface-container-low rounded flex items-center">
                          <div
                            className={`h-5 rounded-sm text-label-sm font-label flex items-center justify-between px-2 ${barColor}`}
                            style={{
                              marginLeft: `${leftPct}%`,
                              width: `${Math.min(100 - leftPct, barWidth)}%`,
                            }}
                          >
                            <span className="truncate">
                              {ms.status === 'completed'
                                ? 'Done'
                                : ms.status === 'in_progress'
                                ? 'In Progress'
                                : 'Planned'}
                            </span>
                            <span className="tabular-nums ml-1">{ms.progress_percent}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          <Modal
            isOpen={modalOpen}
            title={editingMs ? 'Update Timeline Phase' : 'Add Timeline Milestone'}
            onClose={() => setModalOpen(false)}
          >
            <form onSubmit={handleSaveMilestone} className="p-gutter-xl flex flex-col gap-gutter-md">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-on-surface-variant">Title *</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., M3: Cart & Razorpay Checkout"
                  className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-on-surface-variant">Phase Name</span>
                <input
                  type="text"
                  value={phaseName}
                  onChange={(e) => setPhaseName(e.target.value)}
                  placeholder="e.g., Backend Development"
                  className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Start Date</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Due Date</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">Status</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as MilestoneStatus)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
                  >
                    <option value="planned">Planned</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Progress (%)
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={progress}
                    onChange={(e) => setProgress(e.target.value)}
                    className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-gutter-sm pt-gutter-md border-t border-outline-variant">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md"
                >
                  Save Milestone
                </button>
              </div>
            </form>
          </Modal>

          <ShareClientModal
            isOpen={shareOpen}
            projectId={detail.project.id}
            projectName={detail.project.name}
            shareLinks={detail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadTimeline}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={detail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadTimeline}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

