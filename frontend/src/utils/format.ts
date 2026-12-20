export function formatCurrency(amount: number, currency = 'INR'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const upper = currency.toUpperCase();
  if (upper === 'INR') {
    return `₹${Math.round(safeAmount).toLocaleString('en-IN')}`;
  }
  if (upper === 'USD') {
    return `$${Math.round(safeAmount).toLocaleString('en-US')}`;
  }
  if (upper === 'EUR') {
    return `€${Math.round(safeAmount).toLocaleString('en-IE')}`;
  }
  return `${upper} ${Math.round(safeAmount).toLocaleString('en-US')}`;
}

export function formatPercent(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const roundedInt = Math.round(safe);
  if (Math.abs(safe - roundedInt) < 0.05) {
    return `${roundedInt}%`;
  }
  return `${Number(safe.toFixed(1))}%`;
}

export function formatShortDate(value?: string | null): string {
  if (!value) return 'TBD';
  const parsed = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

export function formatRelativeTime(value?: string | null): string {
  if (!value) return '';
  const parsed = new Date(value.endsWith('Z') ? value : `${value}Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return formatShortDate(value);
}

export function extractErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return fallback;
}

