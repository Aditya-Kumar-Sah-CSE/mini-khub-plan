export interface SliceOptions {
  isMobile: boolean;
  page: number;
  pageSize: number | 'all';
  mobileExpanded: boolean;
  mobileLimit?: number;
}

export function sliceVisibleItems<T>(items: T[], opts: SliceOptions): T[] {
  const mobileLimit = opts.mobileLimit ?? 5;
  if (opts.isMobile) {
    return opts.mobileExpanded ? items : items.slice(0, mobileLimit);
  }
  if (opts.pageSize === 'all') {
    return items;
  }
  const totalPages = Math.max(1, Math.ceil(items.length / opts.pageSize));
  const safePage = Math.min(Math.max(1, opts.page), totalPages);
  const start = (safePage - 1) * opts.pageSize;
  return items.slice(start, start + opts.pageSize);
}

