import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { FOLD_EASE } from '../../lib/motion.ts';

export type FigureVariant = 'display' | 'primary' | 'secondary' | 'table';

interface FinancialFigureProps {
  cents: number;
  variant?: FigureVariant;
  showPlus?: boolean;
  parensForNegative?: boolean;
  semantic?: boolean;
  /** Subtle optical split dims currency symbol and decimal cents like Stripe / Mercury. */
  opticalSplit?: boolean;
  /** Animate smoothly on value change (cross-fade + micro settle, no odometer clutter). */
  animateChange?: boolean;
  className?: string;
}

function splitZarParts(cents: number, showPlus: boolean, parensForNegative: boolean) {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  let prefix = '';
  let suffix = '';
  if (isNeg) {
    if (parensForNegative) {
      prefix = '(';
      suffix = ')';
    } else {
      prefix = '− ';
    }
  } else if (showPlus && safe > 0) {
    prefix = '+ ';
  }

  return { prefix, currency: 'R', whole: grouped, frac, suffix, isNeg };
}

/**
 * FOLD's signature financial number renderer.
 * Pairs Instrument Sans optical display figures with Geist Mono tabular alignment.
 */
export function FinancialFigure({
  cents,
  variant = 'table',
  showPlus = false,
  parensForNegative = false,
  semantic = false,
  opticalSplit,
  animateChange = false,
  className = '',
}: FinancialFigureProps) {
  const shouldSplit = opticalSplit ?? (variant === 'display' || variant === 'primary');
  const parts = splitZarParts(cents, showPlus, parensForNegative);

  const tone = semantic
    ? cents > 0
      ? 'text-k-pos'
      : cents < 0
        ? 'text-k-neg'
        : 'text-k-ink'
    : '';

  const baseClass =
    variant === 'display'
      ? 'fig-display text-[36px] sm:text-[48px]'
      : variant === 'primary'
        ? 'fig-primary text-[24px] sm:text-[26px]'
        : variant === 'secondary'
          ? 'fig-secondary text-[16px]'
          : 'fig-table';

  const content = shouldSplit ? (
    <span className="inline-flex items-baseline whitespace-nowrap">
      {parts.prefix && (
        <span
          className={`mr-[0.06em] font-medium ${
            variant === 'display' ? 'text-[0.68em]' : 'text-[0.8em]'
          } ${parts.isNeg && semantic ? 'text-k-neg' : 'text-k-ink-2'}`}
        >
          {parts.prefix}
        </span>
      )}
      <span
        className={`mr-[0.14em] font-medium tracking-normal text-k-ink-muted ${
          variant === 'display' ? 'text-[0.58em]' : 'text-[0.68em]'
        }`}
      >
        {parts.currency}
      </span>
      <span>{parts.whole}</span>
      <span
        className={`font-medium text-k-ink-muted ${
          variant === 'display' ? 'text-[0.58em] ml-[0.02em]' : 'text-[0.72em]'
        }`}
      >
        .{parts.frac}
      </span>
      {parts.suffix && (
        <span
          className={`ml-[0.04em] font-medium text-k-ink-muted ${
            variant === 'display' ? 'text-[0.64em]' : 'text-[0.78em]'
          }`}
        >
          {parts.suffix}
        </span>
      )}
    </span>
  ) : (
    <span className="whitespace-nowrap">
      {parts.prefix}
      {parts.currency} {parts.whole}.{parts.frac}
      {parts.suffix}
    </span>
  );

  if (!animateChange) {
    return <span className={`${baseClass} ${tone} ${className}`}>{content}</span>;
  }

  return (
    <span className={`relative inline-block overflow-hidden align-baseline ${baseClass} ${tone} ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={cents}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: FOLD_EASE }}
          className="inline-block"
        >
          {content}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

interface PercentageDeltaProps {
  value: number;
  label?: string;
  invert?: boolean;
  className?: string;
}

export function PercentageDelta({
  value,
  label,
  invert = false,
  className = '',
}: PercentageDeltaProps) {
  const positive = value > 0;
  const negative = value < 0;
  const good = invert ? negative : positive;
  const bad = invert ? positive : negative;

  const tone = good ? 'text-k-pos' : bad ? 'text-k-neg' : 'text-k-ink-muted';
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  const formatted = `${positive ? '+' : ''}${value.toFixed(2)}%`;

  return (
    <span className={`fig-delta inline-flex items-center gap-1 whitespace-nowrap ${tone} ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      <span>{formatted}</span>
      {label && <span className="text-k-ink-muted font-sans font-normal text-xs">{label}</span>}
    </span>
  );
}
