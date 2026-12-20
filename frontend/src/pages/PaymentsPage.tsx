import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { FileText, Send } from 'lucide-react';
import { EmptyState, ErrorBanner, LoadingSkeleton, ToastBanner } from '../components/common/FeedbackStates';
import { StatusBadge } from '../components/common/StatusBadge';
import { WorkspaceShell } from '../components/layout/WorkspaceShell';
import {
  CreatePaymentModal,
  InvoiceModal,
  RecordPaymentModal,
} from '../components/payments/PaymentModals';
import { EditProjectModal } from '../components/projects/EditProjectModal';
import { ProjectSubNav } from '../components/projects/ProjectSubNav';
import { ShareClientModal } from '../components/projects/ShareClientModal';
import { apiClient } from '../services/apiClient';
import type {
  InvoiceRecord,
  PaymentRecord,
  PaymentsListResponse,
  ProjectDetail,
  ProjectSummary,
} from '../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../utils/format';

export const PaymentsPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const scopedProjectId = projectId ? Number(projectId) : null;

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [paymentsRes, setPaymentsRes] = useState<PaymentsListResponse | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState(
    scopedProjectId ? String(scopedProjectId) : 'all'
  );
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [recordingPayment, setRecordingPayment] = useState<PaymentRecord | null>(null);
  const [viewingInvoice, setViewingInvoice] = useState<InvoiceRecord | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [editProjectOpen, setEditProjectOpen] = useState(false);

  const activePid =
    scopedProjectId ?? (selectedProjectFilter !== 'all' ? Number(selectedProjectFilter) : undefined);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, payRes, invRes] = await Promise.all([
        apiClient.getProjects(),
        apiClient.getPayments({ project_id: activePid, status: statusFilter, search }),
        apiClient.getInvoices(activePid),
      ]);
      setProjects(projRes.items);
      setPaymentsRes(payRes);
      setInvoices(invRes);

      if (scopedProjectId) {
        const detail = await apiClient.getProjectDetail(scopedProjectId);
        setProjectDetail(detail);
      } else {
        setProjectDetail(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load payment records.'));
    } finally {
      setLoading(false);
    }
  }, [activePid, scopedProjectId, search, statusFilter]);

  useEffect(() => {
    const t = setTimeout(() => loadData(), 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const handleGenerateInvoice = async (payment: PaymentRecord) => {
    try {
      const inv = await apiClient.generateInvoice(payment.id);
      setToast(`Generated invoice ${inv.invoice_number}.`);
      setViewingInvoice(inv);
      loadData();
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to generate invoice.'));
    }
  };

  const handleCheckRazorpay = async (payment: PaymentRecord) => {
    try {
      const res = await apiClient.prepareRazorpayIntent(payment.id);
      setToast(res.message);
    } catch (err) {
      setToast(extractErrorMessage(err, 'Unable to check Razorpay readiness.'));
    }
  };

  const summary = paymentsRes?.summary ?? {
    total_value: 0,
    amount_received: 0,
    pending_amount: 0,
    overdue_amount: 0,
  };
  const collectedPct =
    summary.total_value > 0 ? Math.round((summary.amount_received / summary.total_value) * 100) : 0;
  const pendingPct =
    summary.total_value > 0 ? Math.round((summary.pending_amount / summary.total_value) * 100) : 0;

  return (
    <WorkspaceShell
      searchQuery={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search invoices, milestones, TXN IDs..."
      primaryActionLabel="Create Payment"
      onPrimaryAction={() => setCreateOpen(true)}
    >
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />

      {projectDetail && (
        <ProjectSubNav
          detail={projectDetail}
          onShareClick={() => setShareOpen(true)}
          onEditClick={() => setEditProjectOpen(true)}
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div>
          <p className="font-label text-label-md text-on-surface-variant">
            {projectDetail ? projectDetail.project.name : 'All Projects Billing & Ledger'}
          </p>
          <h1 className="font-headline text-headline-lg text-on-surface">Payment Management</h1>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {!scopedProjectId && projects.length > 0 && (
            <select
              aria-label="Filter payments by project"
              value={selectedProjectFilter}
              onChange={(e) => setSelectedProjectFilter(e.target.value)}
              className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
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
            aria-label="Filter payments by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
          >
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="pending">Pending</option>
            <option value="overdue">Overdue</option>
          </select>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-surface-container-lowest border border-outline-variant text-label-md font-label text-on-surface hover:bg-surface-container-low"
          >
            <Send className="w-3.5 h-3.5 text-secondary" aria-hidden="true" />
            Create Payment Request
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadData} />
      ) : (
        <>
          {/* 4 Financial Summary Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-2">
              <span className="font-label text-label-md text-on-surface-variant">
                Total Project Value
              </span>
              <span className="font-headline text-headline-lg text-on-surface tabular-nums">
                {formatCurrency(summary.total_value)}
              </span>
              <span className="text-body-sm text-on-surface-variant tabular-nums">
                {paymentsRes?.total ?? 0} scheduled records
              </span>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-2">
              <span className="font-label text-label-md text-on-surface-variant">
                Amount Received
              </span>
              <span className="font-headline text-headline-lg text-success tabular-nums">
                {formatCurrency(summary.amount_received)}
              </span>
              <span className="text-body-sm text-success tabular-nums">{collectedPct}% collected</span>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-2">
              <span className="font-label text-label-md text-on-surface-variant">
                Pending Amount
              </span>
              <span className="font-headline text-headline-lg text-warning tabular-nums">
                {formatCurrency(summary.pending_amount)}
              </span>
              <span className="text-body-sm text-on-surface-variant">Upcoming / partial</span>
            </article>
            <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-2">
              <span className="font-label text-label-md text-on-surface-variant">
                Overdue Payments
              </span>
              <span className="font-headline text-headline-lg text-error tabular-nums">
                {formatCurrency(summary.overdue_amount)}
              </span>
              <span className="text-body-sm text-error">Past due date</span>
            </article>
          </section>

          {/* Collection Progress */}
          <section className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl shadow-sm flex flex-col gap-gutter-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
              <div>
                <h2 className="font-title text-title-md text-on-surface">Collection Progress</h2>
                <p className="text-body-sm text-on-surface-variant">
                  Manual UPI, bank transfer, cash, and verified Razorpay provider architecture
                </p>
              </div>
              <span className="font-title text-title-md text-on-surface tabular-nums">
                {formatCurrency(summary.amount_received)} / {formatCurrency(summary.total_value)} (
                {collectedPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-surface-container-low overflow-hidden flex">
              <div className="h-full bg-success" style={{ width: `${collectedPct}%` }} />
              <div className="h-full bg-warning/60" style={{ width: `${pendingPct}%` }} />
            </div>
          </section>

          {/* Payment Milestones Table */}
          {(paymentsRes?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="No payment schedules yet"
              description="Add advance, milestone, or custom payment requests to record payments and issue invoices."
              actionLabel="+ Create Payment Request"
              onAction={() => setCreateOpen(true)}
            />
          ) : (
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm">
              <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex items-center justify-between">
                <h2 className="font-title text-title-lg text-on-surface">Payment Milestones</h2>
                <span className="font-label text-label-sm text-on-surface-variant">
                  UPI · Bank · Cash · Razorpay Ready
                </span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-container-low border-b border-outline-variant">
                    <tr>
                      <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                        Payment Title
                      </th>
                      <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                        Due / Paid
                      </th>
                      <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                        Due Date
                      </th>
                      <th className="px-gutter-lg py-gutter-md font-label text-label-md text-on-surface-variant">
                        Method &amp; Ref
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
                    {paymentsRes!.items.map((p) => (
                      <tr key={p.id} className="hover:bg-surface-container-low/40">
                        <td className="px-gutter-lg py-gutter-md">
                          <p className="text-body-md text-on-surface font-medium">{p.title}</p>
                          {p.project_name && !scopedProjectId && (
                            <p className="text-body-sm text-on-surface-variant">{p.project_name}</p>
                          )}
                        </td>
                        <td className="px-gutter-lg py-gutter-md tabular-nums">
                          <p className="text-body-md text-on-surface">{formatCurrency(p.amount_due)}</p>
                          <p className="text-body-sm text-success">
                            Paid {formatCurrency(p.amount_paid)}
                          </p>
                        </td>
                        <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface-variant tabular-nums">
                          {formatShortDate(p.due_date)}
                        </td>
                        <td className="px-gutter-lg py-gutter-md">
                          <p className="text-body-sm text-on-surface uppercase">
                            {p.method || 'Awaiting payment'}
                          </p>
                          {p.transaction_ref && (
                            <p className="font-mono text-mono-sm text-on-surface-variant">
                              {p.transaction_ref}
                            </p>
                          )}
                        </td>
                        <td className="px-gutter-lg py-gutter-md">
                          <StatusBadge value={p.status} />
                        </td>
                        <td className="px-gutter-lg py-gutter-md text-right whitespace-nowrap">
                          {p.status !== 'paid' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setRecordingPayment(p)}
                                className="font-label text-label-sm text-primary hover:underline mr-3"
                              >
                                Record Payment
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCheckRazorpay(p)}
                                className="font-label text-label-sm text-on-surface-variant hover:text-on-surface mr-3"
                              >
                                Razorpay
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleGenerateInvoice(p)}
                            className="font-label text-label-sm text-secondary hover:underline"
                          >
                            Invoice
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Invoices History */}
          {invoices.length > 0 && (
            <section className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden shadow-sm">
              <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex items-center justify-between">
                <h2 className="font-title text-title-md text-on-surface flex items-center gap-gutter-sm">
                  <FileText className="w-4 h-4 text-secondary" aria-hidden="true" />
                  Generated Invoices
                </h2>
                <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {invoices.length} invoices
                </span>
              </header>
              <div className="divide-y divide-outline-variant">
                {invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="px-gutter-xl py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
                  >
                    <div>
                      <p className="font-mono text-mono-md text-on-surface">{inv.invoice_number}</p>
                      <p className="text-body-sm text-on-surface-variant">
                        {inv.project_name} · Issued {formatShortDate(inv.issued_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-gutter-md">
                      <span className="font-title text-title-sm text-on-surface tabular-nums">
                        {formatCurrency(inv.amount, inv.currency)}
                      </span>
                      <StatusBadge value={inv.status} />
                      <button
                        type="button"
                        onClick={() => setViewingInvoice(inv)}
                        className="font-label text-label-sm text-secondary hover:underline"
                      >
                        View Invoice
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <CreatePaymentModal
        isOpen={createOpen}
        projects={projects}
        defaultProjectId={activePid ?? null}
        onClose={() => setCreateOpen(false)}
        onSaved={() => {
          setToast('Payment schedule created.');
          loadData();
        }}
      />

      <RecordPaymentModal
        payment={recordingPayment}
        onClose={() => setRecordingPayment(null)}
        onRecorded={() => {
          setToast('Payment recorded.');
          loadData();
        }}
      />

      <InvoiceModal invoice={viewingInvoice} onClose={() => setViewingInvoice(null)} />

      {projectDetail && (
        <>
          <ShareClientModal
            isOpen={shareOpen}
            projectId={projectDetail.project.id}
            projectName={projectDetail.project.name}
            shareLinks={projectDetail.share_links}
            onClose={() => setShareOpen(false)}
            onUpdated={loadData}
          />
          <EditProjectModal
            isOpen={editProjectOpen}
            detail={projectDetail}
            onClose={() => setEditProjectOpen(false)}
            onSaved={loadData}
          />
        </>
      )}
    </WorkspaceShell>
  );
};

