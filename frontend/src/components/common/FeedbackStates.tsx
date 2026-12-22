import React from 'react';
import { AlertCircle, CheckCircle2, FolderOpen, RefreshCw } from 'lucide-react';

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="flex flex-col gap-gutter-lg animate-pulse" aria-busy="true" aria-label="Loading">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="h-24 bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl"
        >
          <div className="h-3 w-24 bg-surface-container rounded mb-3" />
          <div className="h-6 w-20 bg-surface-container-low rounded" />
        </div>
      ))}
    </div>
    <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl flex flex-col gap-gutter-md">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 bg-surface-container-low rounded" />
      ))}
    </div>
  </div>
);

export const ErrorBanner: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = 'Unable to load data', message, onRetry }) => (
  <div
    role="alert"
    className="bg-surface-container-lowest border border-error/40 rounded-lg p-gutter-xl flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
  >
    <div className="flex items-start gap-gutter-md">
      <AlertCircle className="w-5 h-5 text-error shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <p className="font-title text-title-sm text-error">{title}</p>
        <p className="text-body-sm text-on-surface-variant mt-0.5">{message}</p>
      </div>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-md hover:bg-surface-container-low transition-colors duration-state-change shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        Retry
      </button>
    )}
  </div>
);

export const ToastBanner: React.FC<{
  message: string | null;
  tone?: 'success' | 'error';
  onDismiss?: () => void;
}> = ({ message, tone = 'success', onDismiss }) => {
  if (!message) return null;
  const isErr = tone === 'error';
  return (
    <div
      role="status"
      className={`px-gutter-lg py-gutter-md rounded-lg border flex items-center justify-between gap-gutter-md text-body-md ${
        isErr
          ? 'bg-error-container/50 border-error/30 text-on-error-container'
          : 'bg-success-container/60 border-success/30 text-on-success-container'
      }`}
    >
      <div className="flex items-center gap-gutter-sm">
        {isErr ? (
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="font-label text-label-sm underline"
        >
          Dismiss
        </button>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="bg-surface-container-lowest border border-dashed border-outline-variant rounded-lg p-section text-center flex flex-col items-center gap-gutter-md">
    <span className="w-10 h-10 rounded-lg bg-surface-container-low text-on-surface-variant flex items-center justify-center">
      <FolderOpen className="w-5 h-5" aria-hidden="true" />
    </span>
    <div>
      <h3 className="font-title text-title-md text-on-surface">{title}</h3>
      <p className="text-body-sm text-on-surface-variant mt-1 max-w-md">{description}</p>
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container transition-colors duration-state-change"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-surface flex items-center justify-center p-gutter-xl">
          <div className="max-w-lg w-full">
            <ErrorBanner
              message={this.state.errorMessage}
              onRetry={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
            />
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

