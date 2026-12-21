import { ArrowUpRight } from 'lucide-react';
import { FinancialFigure } from './FinancialFigure.tsx';

interface MetricCardProps {
  label: string;
  code?: string;
  value: React.ReactNode;
  sublabel?: string;
  accent?: 'neutral' | 'positive' | 'warning' | 'negative';
  onClick?: () => void;
}

export function MetricCard({
  label,
  code,
  value,
  sublabel,
  accent = 'neutral',
  onClick,
}: MetricCardProps) {
  const accentText =
    accent === 'positive'
      ? 'text-k-pos'
      : accent === 'warning'
        ? 'text-k-orange-text'
        : accent === 'negative'
          ? 'text-k-neg'
          : 'text-k-ink-2';

  const renderedValue =
    typeof value === 'number' ? (
      <FinancialFigure cents={value} variant="primary" className="text-k-ink" />
    ) : (
      <span className="fig-primary text-[22px] text-k-ink whitespace-nowrap">{value}</span>
    );

  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-k-ink-muted truncate">
          {label}
          {code ? <span className="fig-code ml-1.5">{code}</span> : null}
        </span>
        {onClick && (
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-k-ink-muted group-hover:text-k-accent-text group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
        )}
      </div>
      <div className="mt-2.5">{renderedValue}</div>
      {sublabel && <div className={`mt-1.5 text-xs truncate ${accentText}`}>{sublabel}</div>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group w-full text-left rounded-2xl border border-k-border bg-k-surface p-5 hover:border-k-accent/50 transition-colors min-w-0 k-card-shadow"
      >
        {inner}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-k-border bg-k-surface p-5 min-w-0 k-card-shadow">
      {inner}
    </div>
  );
}
