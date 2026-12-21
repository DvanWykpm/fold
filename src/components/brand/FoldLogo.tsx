import { motion } from 'motion/react';
import { FOLD_EASE, FOLD_SPRING } from '../../lib/motion.ts';

export type FoldLogoVariant =
  | 'cobalt'
  | 'monochrome-dark'
  | 'monochrome-light'
  | 'ivory'
  | 'vermilion';

interface FoldMarkProps {
  size?: number;
  variant?: FoldLogoVariant;
  animated?: boolean;
  /** Increment to replay the layered paper-fold entrance animation. */
  replayKey?: number;
  className?: string;
}

const PALETTES: Record<
  FoldLogoVariant,
  { top: string; stem: string; mid: string; shadow: string }
> = {
  cobalt: {
    top: '#527FFF',
    stem: '#1C4ED8',
    mid: '#1C4ED8',
    shadow: '#0F3299',
  },
  vermilion: {
    top: '#EE7B60',
    stem: '#D24A2E',
    mid: '#D24A2E',
    shadow: '#972E1A',
  },
  'monochrome-dark': {
    top: '#3B404B',
    stem: '#101217',
    mid: '#101217',
    shadow: '#050608',
  },
  'monochrome-light': {
    top: '#FFFFFF',
    stem: '#E2DFD7',
    mid: '#F4F2EC',
    shadow: '#B2AEA4',
  },
  ivory: {
    top: '#FFFFFF',
    stem: '#F4F2EC',
    mid: '#E6E2D8',
    shadow: '#C2BDB1',
  },
};

/**
 * Refined geometric folded-paper F symbol for FOLD.
 * Consistent 14° fold angle shared across logo, graphic motifs, and mascot.
 */
export function FoldMark({
  size = 28,
  variant = 'cobalt',
  animated = false,
  replayKey,
  className = '',
}: FoldMarkProps) {
  const p = PALETTES[variant];

  if (animated) {
    return (
      <motion.span
        key={replayKey}
        className={`inline-flex items-center justify-center shrink-0 ${className}`}
        whileHover={{ scale: 1.05 }}
        transition={FOLD_SPRING}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Vertical structural spine */}
          <motion.path
            d="M9 11.5L20 17.2V39.5L9 44.5V11.5Z"
            fill={p.stem}
            initial={{ opacity: 0, scaleY: 0.4, transformOrigin: '9px 44.5px' }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.36, ease: FOLD_EASE }}
          />
          {/* Secondary folded crossbar */}
          <motion.path
            d="M9 24.5L34.5 18.1L36.5 27.6L11 34L9 24.5Z"
            fill={p.mid}
            initial={{ opacity: 0, x: -8, scaleX: 0.6, transformOrigin: '9px 29px' }}
            animate={{ opacity: 1, x: 0, scaleX: 1 }}
            transition={{ duration: 0.38, delay: 0.09, ease: FOLD_EASE }}
          />
          {/* Upper folded ribbon plane */}
          <motion.path
            d="M9 11.5L39 4L41 13.8L11 21.3L9 11.5Z"
            fill={p.top}
            initial={{ opacity: 0, x: -10, y: -3, scaleX: 0.55, transformOrigin: '9px 16px' }}
            animate={{ opacity: 1, x: 0, y: 0, scaleX: 1 }}
            transition={{ duration: 0.42, delay: 0.16, ease: FOLD_EASE }}
          />
          {/* Crisp inner crease shadow */}
          <motion.path
            d="M9 24.5L20 29.1V39.5L9 44.5V24.5Z"
            fill={p.shadow}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3, delay: 0.24, ease: FOLD_EASE }}
          />
        </svg>
      </motion.span>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M9 11.5L20 17.2V39.5L9 44.5V11.5Z" fill={p.stem} />
      <path d="M9 24.5L34.5 18.1L36.5 27.6L11 34L9 24.5Z" fill={p.mid} />
      <path d="M9 11.5L39 4L41 13.8L11 21.3L9 11.5Z" fill={p.top} />
      <path d="M9 24.5L20 29.1V39.5L9 44.5V24.5Z" fill={p.shadow} />
    </svg>
  );
}

interface FoldWordmarkProps {
  variant?: FoldLogoVariant;
  tone?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  animated?: boolean;
  className?: string;
}

export function FoldWordmark({
  variant = 'cobalt',
  tone = 'dark',
  size = 'md',
  animated = false,
  className = '',
}: FoldWordmarkProps) {
  const markSize = size === 'sm' ? 20 : size === 'lg' ? 38 : 25;
  const textClass =
    size === 'sm'
      ? 'text-[15px] tracking-[0.075em]'
      : size === 'lg'
        ? 'text-[30px] tracking-[0.055em]'
        : 'text-[18px] tracking-[0.07em]';
  const colorClass = tone === 'light' ? 'text-[#F4F2EC]' : 'text-k-ink';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap ${className}`}>
      <FoldMark size={markSize} variant={variant} animated={animated} />
      <span className={`font-bold leading-none ${textClass} ${colorClass}`}>FOLD</span>
    </span>
  );
}

/**
 * Animated 3-stage logo transformation: Fold -> Focus -> Move.
 */
export function FoldMorphSequence() {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center justify-center gap-5 sm:gap-8">
        <motion.div
          whileHover={{ y: -3 }}
          transition={FOLD_SPRING}
          className="flex flex-col items-center gap-2.5"
        >
          <svg width="56" height="56" viewBox="0 0 48 48" fill="none" aria-label="Fold stage">
            <path d="M9 11.5L20 17.2V39.5L9 44.5V11.5Z" fill="#1C4ED8" />
            <path d="M9 24.5L34.5 18.1L36.5 27.6L11 34L9 24.5Z" fill="#1C4ED8" />
            <path d="M9 11.5L39 4L41 13.8L11 21.3L9 11.5Z" fill="#527FFF" />
            <path d="M9 24.5L20 29.1V39.5L9 44.5V24.5Z" fill="#0F3299" />
          </svg>
          <span className="text-[11px] font-medium text-k-ink-muted">Fold</span>
        </motion.div>

        <span className="text-k-ink-muted/60 text-sm" aria-hidden="true">→</span>

        <motion.div
          whileHover={{ y: -3 }}
          transition={FOLD_SPRING}
          className="flex flex-col items-center gap-2.5"
        >
          <svg width="56" height="56" viewBox="0 0 48 48" fill="none" aria-label="Focus stage">
            <path d="M7 22L40 9L43 17.5L10 30.5L7 22Z" fill="#527FFF" />
            <path d="M12 27.5L38 17.3L41 25L15 35.2L12 27.5Z" fill="#1C4ED8" />
            <path d="M18 33.5L33 27.5L35 33L20 39L18 33.5Z" fill="#0F3299" />
          </svg>
          <span className="text-[11px] font-medium text-k-ink-muted">Focus</span>
        </motion.div>

        <span className="text-k-ink-muted/60 text-sm" aria-hidden="true">→</span>

        <motion.div
          whileHover={{ y: -3 }}
          transition={FOLD_SPRING}
          className="flex flex-col items-center gap-2.5"
        >
          <svg width="56" height="56" viewBox="0 0 48 48" fill="none" aria-label="Move stage">
            <path d="M7 11L43 14L19 41L7 11Z" fill="#1C4ED8" />
            <path d="M7 11L27 25L19 41L7 11Z" fill="#0F3299" />
            <path d="M27 25L43 14L19 41L27 25Z" fill="#527FFF" />
          </svg>
          <span className="text-[11px] font-medium text-k-ink-muted">Move</span>
        </motion.div>
      </div>
      <div className="text-xs font-medium text-k-ink-2 tracking-wide">
        Fold. Focus. Move.
      </div>
    </div>
  );
}
