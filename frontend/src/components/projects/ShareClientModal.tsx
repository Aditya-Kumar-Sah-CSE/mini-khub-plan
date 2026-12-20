import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Link2, ShieldOff } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import type { ShareTokenCreated, ShareTokenSummary } from '../../types/buildflow';
import { extractErrorMessage, formatShortDate } from '../../utils/format';
import { Modal } from '../common/Modal';

interface ShareClientModalProps {
  isOpen: boolean;
  projectId: number;
  projectName: string;
  shareLinks: ShareTokenSummary[];
  initialCreatedToken?: ShareTokenCreated | null;
  onClose: () => void;
  onUpdated: () => void;
}

export const ShareClientModal: React.FC<ShareClientModalProps> = ({
  isOpen,
  projectId,
  projectName,
  shareLinks,
  initialCreatedToken,
  onClose,
  onUpdated,
}) => {
  const [label, setLabel] = useState('Primary Client Link');
  const [expiryDays, setExpiryDays] = useState(30);
  const [latestToken, setLatestToken] = useState<ShareTokenCreated | null>(
    initialCreatedToken ?? null
  );
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const created = await apiClient.createShareLink(projectId, {
        label: label.trim() || 'Client Workspace Link',
        expires_in_days: expiryDays,
      });
      setLatestToken(created);
      onUpdated();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to generate share link.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (tokenId: number) => {
    setError(null);
    setBusy(true);
    try {
      await apiClient.revokeShareLink(tokenId);
      if (latestToken?.id === tokenId) setLatestToken(null);
      onUpdated();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to revoke share link.'));
    } finally {
      setBusy(false);
    }
  };

  const fullUrl = latestToken ? `${origin}${latestToken.share_path}` : '';

  const copyLatestUrl = async () => {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS test contexts
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title="Private Client Workspace Links"
      subtitle={`${projectName} · No client login required; tokens are stored hashed`}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      headerIcon={<Link2 className="w-4 h-4" aria-hidden="true" />}
    >
      <div className="p-gutter-xl flex flex-col gap-gutter-xl">
        {error && (
          <div className="p-gutter-md rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm">
            {error}
          </div>
        )}

        {latestToken && (
          <div className="p-gutter-lg rounded-lg bg-surface-container-low border border-secondary/40 flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-title text-title-sm text-primary">
                New Private Link Ready (shown once)
              </span>
              <span className="font-label text-label-sm text-secondary">
                Expires {formatShortDate(latestToken.expires_at)}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-gutter-sm">
              <code className="flex-1 px-gutter-md py-gutter-sm rounded bg-surface-container-lowest border border-outline-variant font-mono text-mono-sm text-secondary break-all">
                {fullUrl}
              </code>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={copyLatestUrl}
                  className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={latestToken.share_path}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary-container"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open View
                </a>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-12 gap-gutter-md items-end">
          <label className="sm:col-span-6 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Link Label</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface"
            />
          </label>
          <label className="sm:col-span-3 flex flex-col gap-1">
            <span className="font-label text-label-sm text-on-surface-variant">Expires (Days)</span>
            <input
              type="number"
              min="1"
              max="365"
              value={expiryDays}
              onChange={(e) => setExpiryDays(Number(e.target.value || 30))}
              className="px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface tabular-nums"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-3 px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container"
          >
            {busy ? 'Working...' : 'Generate Token'}
          </button>
        </form>

        <div className="flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-sm text-on-surface">Issued Access Tokens</h3>
          {shareLinks.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">No share tokens generated yet.</p>
          ) : (
            <div className="border border-outline-variant rounded-lg divide-y divide-outline-variant">
              {shareLinks.map((tok) => (
                <div
                  key={tok.id}
                  className="p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"
                >
                  <div>
                    <div className="flex items-center gap-gutter-sm">
                      <span className="font-title text-title-sm text-on-surface">{tok.label}</span>
                      <code className="font-mono text-mono-sm text-on-surface-variant bg-surface-container-low px-1.5 py-0.5 rounded-sm">
                        {tok.token_prefix}
                      </code>
                      <span
                        className={`px-1.5 py-0.5 rounded font-label text-label-sm ${
                          tok.is_active
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {tok.revoked_at ? 'Revoked' : tok.is_active ? 'Active' : 'Expired'}
                      </span>
                    </div>
                    <p className="text-body-sm text-on-surface-variant mt-0.5 tabular-nums">
                      Created {formatShortDate(tok.created_at)}
                      {tok.expires_at ? ` · Expires ${formatShortDate(tok.expires_at)}` : ''}
                      {tok.last_accessed_at
                        ? ` · Last viewed ${formatShortDate(tok.last_accessed_at)}`
                        : ''}
                    </p>
                  </div>
                  {tok.is_active && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRevoke(tok.id)}
                      className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-error/40 text-error font-label text-label-sm hover:bg-error-container/30 shrink-0"
                    >
                      <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

