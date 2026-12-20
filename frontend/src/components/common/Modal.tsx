import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  headerBadge?: React.ReactNode;
  headerIcon?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-xl',
  headerBadge,
  headerIcon,
  footer,
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-primary/35 flex items-center justify-center p-2 sm:p-gutter-xl overflow-y-auto"
    >
      <div
        className={`w-full ${maxWidthClass} bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg overflow-hidden my-auto max-h-[94vh] sm:max-h-[92vh] flex flex-col`}
      >
        <header className="px-gutter-md sm:px-gutter-xl py-gutter-md sm:py-gutter-lg border-b border-outline-variant flex items-center justify-between gap-gutter-sm sm:gap-gutter-md bg-surface-container-lowest shrink-0">
          <div className="flex items-center gap-gutter-md min-w-0">
            {headerIcon && (
              <span className="w-9 h-9 rounded bg-primary text-on-primary flex items-center justify-center shrink-0">
                {headerIcon}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-gutter-sm flex-wrap">
                <h2 className="font-headline text-headline-md text-on-surface">{title}</h2>
                {headerBadge}
              </div>
              {subtitle && <p className="text-body-sm text-on-surface-variant mt-0.5">{subtitle}</p>}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="inline-flex items-center justify-center w-9 h-9 rounded border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors duration-state-change shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="overflow-y-auto flex-1">{children}</div>

        {footer && (
          <footer className="px-gutter-md sm:px-gutter-xl py-gutter-sm sm:py-gutter-md border-t border-outline-variant bg-surface shrink-0">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
};

