import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface FeatureListPaginationProps {
  totalItems: number;
  isMobile: boolean;
  page: number;
  pageSize: number | 'all';
  mobileExpanded: boolean;
  mobileLimit?: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number | 'all') => void;
  onToggleMobileExpanded: () => void;
  itemLabel?: string;
}

function getPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export const FeatureListPagination: React.FC<FeatureListPaginationProps> = ({
  totalItems,
  isMobile,
  page,
  pageSize,
  mobileExpanded,
  mobileLimit = 5,
  onPageChange,
  onPageSizeChange,
  onToggleMobileExpanded,
  itemLabel = 'features',
}) => {
  if (totalItems === 0) return null;

  if (isMobile) {
    if (totalItems <= mobileLimit) return null;
    return (
      <div className="pt-gutter-sm">
        <button
          type="button"
          onClick={onToggleMobileExpanded}
          className="w-full py-2.5 px-gutter-md rounded-lg border border-outline-variant bg-surface-container-lowest text-secondary font-label text-label-md hover:bg-surface-container-low transition-colors"
        >
          {mobileExpanded
            ? `Show less (first ${mobileLimit})`
            : `See all (${totalItems} ${itemLabel})`}
        </button>
      </div>
    );
  }

  if (totalItems <= 10 && pageSize === 10) return null;

  const numericSize = pageSize === 'all' ? totalItems : pageSize;
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalItems / numericSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * numericSize + 1;
  const endIdx = Math.min(totalItems, safePage * numericSize);
  const pageNumbers = getPageNumbers(safePage, totalPages);

  return (
    <nav
      aria-label={`${itemLabel} pagination`}
      className="flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-sm border-t border-outline-variant/60 text-body-sm text-on-surface-variant"
    >
      <div className="flex flex-wrap items-center gap-gutter-sm tabular-nums">
        <span>
          Showing <strong className="text-on-surface">{startIdx}–{endIdx}</strong> of{' '}
          <strong className="text-on-surface">{totalItems}</strong> {itemLabel}
        </span>
        <select
          aria-label={`Items per page for ${itemLabel}`}
          value={pageSize === 'all' ? 'all' : String(pageSize)}
          onChange={(e) => {
            const val = e.target.value;
            onPageSizeChange(val === 'all' ? 'all' : Number(val));
          }}
          className="px-gutter-sm py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface"
        >
          <option value="10">10 / page</option>
          <option value="20">20 / page</option>
          <option value="50">50 / page</option>
          <option value="all">Show all</option>
        </select>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1 tabular-nums">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Prev
          </button>

          {pageNumbers.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1.5 text-on-surface-variant">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                aria-current={entry === safePage ? 'page' : undefined}
                onClick={() => onPageChange(entry)}
                className={`min-w-8 h-8 px-2 rounded font-label text-label-sm transition-colors ${
                  entry === safePage
                    ? 'bg-primary text-on-primary'
                    : 'border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                }`}
              >
                {entry}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low disabled:opacity-40"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
};

