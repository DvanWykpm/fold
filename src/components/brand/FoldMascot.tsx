import { motion } from 'motion/react';
import { FOLD_SPRING } from '../../lib/motion.ts';

export type FoldMascotPose = 'balanced' | 'empty' | 'hint' | 'alert';

interface FoldMascotProps {
  pose?: FoldMascotPose;
  size?: number;
  className?: string;
}

/**
 * Minimal geometric folded-paper figure sharing FOLD's exact 14° crease angle.
 * Uses CSS theme tokens (--fold-mascot-*) for true light and dark mode parity.
 */
export function FoldMascot({ pose = 'balanced', size = 64, className = '' }: FoldMascotProps) {
  const crease =
    pose === 'alert' ? '#D24A2E' : pose === 'empty' ? '#686E7A' : '#1C4ED8';
  const creaseLight =
    pose === 'alert' ? '#EE8A73' : pose === 'empty' ? '#9EA4B0' : '#527FFF';
  const creaseDark =
    pose === 'alert' ? '#972E1A' : pose === 'empty' ? '#494E58' : '#0F3299';
  const tilt = pose === 'hint' ? -5 : pose === 'alert' ? 4 : 0;

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      initial={false}
      animate={{ rotate: tilt }}
      whileHover={{ y: -2, rotate: tilt === 0 ? -2.5 : tilt }}
      transition={FOLD_SPRING}
      aria-hidden="true"
    >
      {/* Subtle grounded contact shadow */}
      <ellipse cx="47" cy="86" rx="20" ry="3" fill="var(--fold-mascot-ink)" opacity="0.12" />

      {/* Rear folded tail plane */}
      <path d="M56 60L74 82L53 80L48 64Z" fill="var(--fold-mascot-tail)" />
      <path d="M56 60L74 82L63 81L54 66Z" fill="var(--fold-mascot-tail-shade)" />

      {/* Origami body shell */}
      <path
        d="M36 42L62 46L53 82L28 80L36 42Z"
        fill="var(--fold-mascot-body)"
        stroke="var(--fold-mascot-stroke)"
        strokeWidth="1"
      />
      {/* Signature FOLD vertical crease */}
      <path d="M39 46L49 48L43 81L36 80L39 46Z" fill={crease} />
      <path d="M49 48L55 49L48 81L43 81L49 48Z" fill={creaseLight} />
      <path d="M36 80L43 81L41 68L36 80Z" fill={creaseDark} opacity="0.85" />

      {/* Head facet */}
      <path
        d="M30 23L58 16L68 36L44 47L24 38L30 23Z"
        fill="var(--fold-mascot-head)"
        stroke="var(--fold-mascot-stroke)"
        strokeWidth="1"
      />
      {/* Left ear fold */}
      <path
        d="M30 23L32 8L43 19.7L30 23Z"
        fill="var(--fold-mascot-shade)"
        stroke="var(--fold-mascot-stroke)"
        strokeWidth="1"
      />
      {/* Right ear fold */}
      <path
        d="M58 16L65.5 5.5L63.5 23L58 16Z"
        fill="var(--fold-mascot-body)"
        stroke="var(--fold-mascot-stroke)"
        strokeWidth="1"
      />
      {/* Right facet shade */}
      <path d="M58 16L68 36L44 47L51 27L58 16Z" fill="var(--fold-mascot-shade)" />

      {/* Minimal optical expressions */}
      {pose === 'alert' ? (
        <>
          <rect x="34" y="30" width="3.4" height="3.4" rx="0.6" fill="var(--fold-mascot-ink)" />
          <rect x="46" y="27.5" width="3.4" height="3.4" rx="0.6" fill="var(--fold-mascot-ink)" />
          <line x1="39.5" y1="38" x2="45.5" y2="36.5" stroke="#D24A2E" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : pose === 'empty' ? (
        <>
          <line x1="33" y1="32" x2="38" y2="30.8" stroke="var(--fold-mascot-ink)" strokeWidth="1.7" strokeLinecap="round" />
          <line x1="45" y1="29.5" x2="50" y2="28.3" stroke="var(--fold-mascot-ink)" strokeWidth="1.7" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="35.5" cy="31" r="2.1" fill="var(--fold-mascot-ink)" />
          <circle cx="48" cy="28" r="2.1" fill="var(--fold-mascot-ink)" />
          {pose === 'hint' && (
            <path d="M40 37L44.5 35.8" stroke={crease} strokeWidth="1.8" strokeLinecap="round" />
          )}
        </>
      )}
    </motion.svg>
  );
}
