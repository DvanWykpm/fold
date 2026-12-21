import type { LucideIcon } from 'lucide-react';
import { FoldMascot } from '../brand/FoldMascot.tsx';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-k-border bg-k-surface px-6 py-16 text-center">
      <FoldMascot pose="empty" size={76} />
      <h3 className="mt-4 text-sm font-semibold text-k-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-k-ink-2">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
