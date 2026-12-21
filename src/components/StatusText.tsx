interface StatusTextProps {
  status: string;
}

const LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  POSTED: 'Posted',
  PARTIALLY_PAID: 'Partial',
  PAID: 'Paid',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  REVERSED: 'Reversed',
  RECONCILED: 'Matched',
  UNRECONCILED: 'Unmatched',
  OPEN: 'Open',
  CLOSED: 'Closed',
  LOCKED: 'Locked',
};

export function StatusText({ status }: StatusTextProps) {
  const tone =
    status === 'PAID' || status === 'RECONCILED' || status === 'OPEN'
      ? { dot: 'bg-k-pos', text: 'text-k-pos' }
      : status === 'SUBMITTED' ||
          status === 'PARTIALLY_PAID' ||
          status === 'UNRECONCILED' ||
          status === 'CLOSED'
        ? { dot: 'bg-k-orange', text: 'text-k-orange-text' }
        : status === 'REJECTED' || status === 'CANCELLED'
          ? { dot: 'bg-k-neg', text: 'text-k-neg' }
          : status === 'POSTED' || status === 'APPROVED' || status === 'LOCKED'
            ? { dot: 'bg-k-accent', text: 'text-k-ink' }
            : { dot: 'bg-k-ink-muted', text: 'text-k-ink-muted' };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${tone.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${tone.dot}`} aria-hidden="true" />
      <span>{LABELS[status] ?? status.replace(/_/g, ' ')}</span>
    </span>
  );
}
