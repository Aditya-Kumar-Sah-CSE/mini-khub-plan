import React, { useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { InvoiceRecord, PaymentRecord, ProjectSummary } from '../../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../../utils/format';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';

const CreatePaymentInner: React.FC<{
  projects: ProjectSummary[];
  defaultProjectId?: number | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ projects, defaultProjectId, onClose, onSaved }) => {
  const [projectId, setProjectId] = useState(
    defaultProjectId ? String(defaultProjectId) : projects[0] ? String(projects[0].id) : ''
  );
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('milestone');
  const [amountDue, setAmountDue] = useState('');
  const [amountPaid, setAmountPaid] = useState('0');
  const [dueDate, setDueDate] = useState('');
  const [method, setMethod] = useState('upi');
  const [txRef, setTxRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const due = Number(amountDue);
    const paid = Number(amountPaid || 0);
    if (!projectId || !title.trim() || Number.isNaN(due) || due <= 0) {
      setError('Project, payment title, and positive amount due are required.');
      return;
    }
    if (paid > due) {
      setError('Paid amount cannot exceed amount due.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiClient.createPayment(Number(projectId), {
        title: title.trim(),
        payment_kind: kind,
        amount_due: due,
        amount_paid: paid,
        due_date: dueDate || null,
        method: paid > 0 ? method : null,
        transaction_ref: txRef.trim() || undefined,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create payment schedule.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-gutter-xl flex flex-col gap-gutter-md">
        {error && (
          <div className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm">
            {error}
          </div>
        )}
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Project *</span>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          >
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface-variant">Payment Title *</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Milestone 1: Project Advance"
            className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
          />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Payment Type</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            >
              <option value="advance">Advance Payment</option>
              <option value="milestone">Milestone Payment</option>
              <option value="partial">Partial Payment</option>
              <option value="final">Final Delivery</option>
              <option value="custom">Custom</option>
            </select>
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
            <span className="font-label text-label-sm text-on-surface-variant">Amount Due *</span>
            <input
              type="number"
              min="1"
              value={amountDue}
              onChange={(e) => setAmountDue(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Initial Paid (Optional)
            </span>
            <input
              type="number"
              min="0"
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
            />
          </label>
        </div>
        {Number(amountPaid || 0) > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">Method</span>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
              >
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Transaction Ref
              </span>
              <input
                type="text"
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                placeholder="UPI-..."
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-sm"
              />
            </label>
          </div>
        )}
        <div className="flex justify-end gap-gutter-sm pt-gutter-md border-t border-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
          >
            {saving ? 'Saving...' : 'Create Payment'}
          </button>
        </div>
      </form>
  );
};

export const CreatePaymentModal: React.FC<{
  isOpen: boolean;
  projects: ProjectSummary[];
  defaultProjectId?: number | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ isOpen, projects, defaultProjectId, onClose, onSaved }) => (
  <Modal isOpen={isOpen} title="Create Payment Request / Milestone" onClose={onClose}>
    <CreatePaymentInner
      key={`${isOpen ? 'open' : 'closed'}-${defaultProjectId ?? projects[0]?.id ?? 'none'}`}
      projects={projects}
      defaultProjectId={defaultProjectId}
      onClose={onClose}
      onSaved={onSaved}
    />
  </Modal>
);

const RecordPaymentInner: React.FC<{
  payment: PaymentRecord;
  remaining: number;
  onClose: () => void;
  onRecorded: () => void;
}> = ({ payment, remaining, onClose, onRecorded }) => {
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState<'upi' | 'bank_transfer' | 'cash'>('upi');
  const [txRef, setTxRef] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amount);
    if (Number.isNaN(val) || val <= 0 || val > remaining) {
      setError(`Amount must be between 1 and ${remaining}.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiClient.recordPayment(payment.id, {
        amount: val,
        method,
        transaction_ref: txRef.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onRecorded();
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to record payment.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-gutter-xl flex flex-col gap-gutter-md">
          {error && (
            <div className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                Amount Received *
              </span>
              <input
                type="number"
                min="1"
                max={remaining}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">Method *</span>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as 'upi' | 'bank_transfer' | 'cash')}
                className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
              >
                <option value="upi">UPI (GPay / PhonePe / BHIM)</option>
                <option value="bank_transfer">Bank Transfer (NEFT / IMPS)</option>
                <option value="cash">Cash</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">
              Transaction Reference / UTR
            </span>
            <input
              type="text"
              value={txRef}
              onChange={(e) => setTxRef(e.target.value)}
              placeholder="e.g., UPI-431982041"
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface font-mono text-mono-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md"
            />
          </label>
          <p className="text-body-sm text-on-surface-variant bg-surface-container-low px-gutter-md py-gutter-sm rounded">
            Online Razorpay payments are never simulated and only settle after verified provider confirmation.
          </p>
          <div className="flex justify-end gap-gutter-sm pt-gutter-md border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-gutter-lg py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
            >
              {saving ? 'Recording...' : 'Record Payment'}
            </button>
          </div>
        </form>
  );
};

export const RecordPaymentModal: React.FC<{
  payment: PaymentRecord | null;
  currency?: string;
  onClose: () => void;
  onRecorded: () => void;
}> = ({ payment, currency = 'INR', onClose, onRecorded }) => {
  const remaining = payment ? Math.max(0, payment.amount_due - payment.amount_paid) : 0;
  return (
    <Modal
      isOpen={Boolean(payment)}
      title="Record Manual Payment"
      subtitle={
        payment
          ? `${payment.title} · Remaining: ${formatCurrency(remaining, currency)}`
          : undefined
      }
      onClose={onClose}
    >
      {payment && (
        <RecordPaymentInner
          key={`${payment.id}-${remaining}`}
          payment={payment}
          remaining={remaining}
          onClose={onClose}
          onRecorded={onRecorded}
        />
      )}
    </Modal>
  );
};

export const InvoiceModal: React.FC<{
  invoice: InvoiceRecord | null;
  onClose: () => void;
}> = ({ invoice, onClose }) => (
  <Modal
    isOpen={Boolean(invoice)}
    title={invoice ? `Invoice ${invoice.invoice_number}` : 'Invoice'}
    subtitle={invoice?.project_name || undefined}
    onClose={onClose}
    headerIcon={<FileText className="w-4 h-4" aria-hidden="true" />}
    headerBadge={invoice ? <StatusBadge value={invoice.status} /> : undefined}
  >
    {invoice && (
      <div className="p-gutter-xl flex flex-col gap-gutter-lg">
        <div className="grid grid-cols-2 gap-gutter-md bg-surface-container-low/60 border border-outline-variant rounded-lg p-gutter-lg text-body-sm">
          <div>
            <p className="text-on-surface-variant">Billed To</p>
            <p className="font-title text-title-sm text-on-surface mt-0.5">
              {invoice.client_name || 'Client'}
            </p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-on-surface-variant">Issued Date</p>
            <p className="font-title text-title-sm text-on-surface mt-0.5">
              {formatShortDate(invoice.issued_at)}
            </p>
          </div>
        </div>

        <div className="border border-outline-variant rounded-lg overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant">
                  Description
                </th>
                <th className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">
                  Amount Due
                </th>
                <th className="px-gutter-lg py-gutter-sm font-label text-label-sm text-on-surface-variant text-right">
                  Paid
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {invoice.line_items.map((item, idx) => (
                <tr key={idx}>
                  <td className="px-gutter-lg py-gutter-md text-body-sm text-on-surface">
                    {item.description}
                    {item.transaction_ref && (
                      <span className="block font-mono text-mono-sm text-on-surface-variant">
                        Ref: {item.transaction_ref}
                      </span>
                    )}
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-right text-body-sm tabular-nums">
                    {formatCurrency(item.amount_due, invoice.currency)}
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-right font-title text-title-sm text-success tabular-nums">
                    {formatCurrency(item.amount_paid, invoice.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between pt-gutter-sm border-t border-outline-variant">
          <span className="font-title text-title-md text-on-surface">
            Invoice Total: {formatCurrency(invoice.amount, invoice.currency)}
          </span>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-md hover:bg-surface-container-low"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Print / PDF
          </button>
        </div>
      </div>
    )}
  </Modal>
);

