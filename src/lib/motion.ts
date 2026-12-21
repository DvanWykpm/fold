/**
 * FOLD Signature Motion Language
 * Inspired by crisp folded paper settling into exact alignment —
 * fast initial response, zero cartoonish bounce, compositor-only properties.
 */

export const FOLD_EASE = [0.22, 1, 0.36, 1] as const;
export const FOLD_EXIT_EASE = [0.4, 0, 1, 1] as const;

export const FOLD_DURATION = {
  fast: 0.14,
  base: 0.22,
  slow: 0.36,
  fold: 0.52,
} as const;

export const FOLD_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.9,
};

export const FOLD_DETENT = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 38,
};

export const foldCardVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: FOLD_DURATION.slow,
      delay: Math.min(i * 0.045, 0.22),
      ease: FOLD_EASE,
    },
  }),
};

export const foldPanelVariants = {
  hidden: { opacity: 0, scale: 0.985, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: FOLD_DURATION.base, ease: FOLD_EASE },
  },
  exit: {
    opacity: 0,
    scale: 0.985,
    y: 4,
    transition: { duration: FOLD_DURATION.fast, ease: FOLD_EXIT_EASE },
  },
};

export const foldRowVariants = {
  hidden: { opacity: 0, x: -4 },
  visible: (i: number = 0) => ({
    opacity: 1,
    x: 0,
    transition: {
      duration: 0.2,
      delay: Math.min(i * 0.028, 0.18),
      ease: FOLD_EASE,
    },
  }),
};
