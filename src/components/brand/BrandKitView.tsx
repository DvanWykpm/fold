import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Copy, Globe, Play } from 'lucide-react';
import { toast } from 'sonner';
import { FOLD_SPRING } from '../../lib/motion.ts';
import { FoldMark, FoldMorphSequence, FoldWordmark } from './FoldLogo.tsx';
import { FoldMascot, type FoldMascotPose } from './FoldMascot.tsx';
import { FinancialFigure, PercentageDelta } from '../ui/FinancialFigure.tsx';
import { PageHeader } from '../ui/PageHeader.tsx';

interface BrandKitViewProps {
  cashCents: number;
  onReturnDashboard: () => void;
  onOpenMarketing: () => void;
}

type ColourDirectionId = 'editorial' | 'precision' | 'industrial';

const COLOUR_DIRECTIONS: Record<
  ColourDirectionId,
  {
    name: string;
    selected?: boolean;
    summary: string;
    canvas: string;
    rail: string;
    surface: string;
    ink: string;
    accent: string;
    secondary: string;
    muted: string;
    swatches: { name: string; role: string; hex: string; ink: string }[];
  }
> = {
  editorial: {
    name: 'A · Electric Editorial',
    selected: true,
    summary:
      'Selected for FOLD. Pairs warm chalk surfaces and deep ink rails with electric cobalt and restrained mineral vermilion for unmistakable editorial authority.',
    canvas: '#F4F2EC',
    rail: '#101217',
    surface: '#FDFCFA',
    ink: '#101217',
    accent: '#1C4ED8',
    secondary: '#D24A2E',
    muted: '#686E7A',
    swatches: [
      { name: 'Electric Cobalt', role: 'Primary brand & focal actions', hex: '#1C4ED8', ink: '#FFFFFF' },
      { name: 'Deep Ink', role: 'Sidebar rail & primary ink', hex: '#101217', ink: '#F4F2EC' },
      { name: 'Warm Chalk', role: 'Primary light canvas', hex: '#F4F2EC', ink: '#101217' },
      { name: 'Mineral Vermilion', role: 'Payables, variance & caution', hex: '#D24A2E', ink: '#FFFFFF' },
      { name: 'Surface Paper', role: 'Card & table surface', hex: '#FDFCFA', ink: '#101217' },
      { name: 'Mineral Grey', role: 'Secondary labels & decimals', hex: '#686E7A', ink: '#FFFFFF' },
      { name: 'Balanced Emerald', role: 'Positive & reconciled states', hex: '#0D6847', ink: '#FFFFFF' },
      { name: 'Crimson Error', role: 'Overdue & validation errors', hex: '#B4232C', ink: '#FFFFFF' },
    ],
  },
  precision: {
    name: 'B · Modern Precision',
    summary:
      'Cool porcelain and midnight navy paired with ultramarine and crisp chartreuse. Strong developer-tool feel, slightly colder for editorial accounting.',
    canvas: '#F5F7FA',
    rail: '#0B1220',
    surface: '#FFFFFF',
    ink: '#0B1220',
    accent: '#2348F5',
    secondary: '#B8E827',
    muted: '#64748B',
    swatches: [
      { name: 'Vivid Ultramarine', role: 'Primary action', hex: '#2348F5', ink: '#FFFFFF' },
      { name: 'Midnight Navy', role: 'Rail & ink', hex: '#0B1220', ink: '#F5F7FA' },
      { name: 'Cool Porcelain', role: 'Canvas', hex: '#F5F7FA', ink: '#0B1220' },
      { name: 'Chartreuse', role: 'Highlight accent', hex: '#B8E827', ink: '#0B1220' },
    ],
  },
  industrial: {
    name: 'C · Contemporary Industrial',
    summary:
      'Graphite and warm stone with deep royal blue and burnt orange. Architectural and sturdy, slightly heavier contrast in dense ledgers.',
    canvas: '#F2EFE9',
    rail: '#141517',
    surface: '#FFFFFF',
    ink: '#141517',
    accent: '#1B3FA8',
    secondary: '#C95A2B',
    muted: '#74777E',
    swatches: [
      { name: 'Deep Royal', role: 'Primary action', hex: '#1B3FA8', ink: '#FFFFFF' },
      { name: 'Graphite', role: 'Rail & ink', hex: '#141517', ink: '#F2EFE9' },
      { name: 'Warm Stone', role: 'Canvas', hex: '#F2EFE9', ink: '#141517' },
      { name: 'Burnt Terracotta', role: 'Secondary accent', hex: '#C95A2B', ink: '#FFFFFF' },
    ],
  },
};

const MASCOT_POSES: { pose: FoldMascotPose; title: string; usage: string }[] = [
  { pose: 'balanced', title: 'Balanced', usage: 'Dashboard balance check when accounts reconcile.' },
  { pose: 'empty', title: 'Empty', usage: 'Empty tables, search misses, and onboarding states.' },
  { pose: 'hint', title: 'Hint', usage: 'Quiet reminders like unmatched bank statement lines.' },
  { pose: 'alert', title: 'Alert', usage: 'Overdue invoices or Trial Balance variances.' },
];

const SPECIMEN_AMOUNTS = [
  { label: 'Cash Position', cents: 41275000, delta: 12.5 },
  { label: 'Annual Revenue', cents: 128452075, delta: 15.0 },
  { label: 'Payables Open', cents: 9213000, delta: -3.25 },
  { label: 'Variance Adjustment', cents: -1425050, delta: -3.25 },
] as const;

export function BrandKitView({
  cashCents,
  onReturnDashboard,
  onOpenMarketing,
}: BrandKitViewProps) {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [direction, setDirection] = useState<ColourDirectionId>('editorial');
  const [replayKey, setReplayKey] = useState(0);

  const activeDir = COLOUR_DIRECTIONS[direction];

  function copyHex(hex: string) {
    navigator.clipboard?.writeText(hex).catch(() => {});
    setCopiedHex(hex);
    toast.success(`Copied ${hex}`);
    setTimeout(() => setCopiedHex(null), 1500);
  }

  return (
    <div className="animate-lz-fade space-y-8">
      <PageHeader
        title="Brand Identity System"
        description="Art-directed visual system for FOLD — dedicated financial number typography, 3 explored colour directions, signature paper-fold motion, and logo craft."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMarketing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-k-border bg-k-surface px-3.5 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5" />
              View Product Site
            </button>
            <button
              type="button"
              onClick={onReturnDashboard}
              className="inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
            >
              Dashboard
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        }
      />

      {/* Primary Hero Lockup & Animated Logo Replay */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 fold-crease-bg rounded-2xl border border-k-border bg-[#F4F2EC] text-[#101217] p-8 sm:p-10 flex flex-col justify-between gap-8">
          <div className="flex items-center justify-between gap-4">
            <FoldWordmark variant="cobalt" tone="dark" size="lg" animated />
            <button
              type="button"
              onClick={() => setReplayKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFDACE] bg-white px-3 py-1.5 text-xs font-medium text-[#101217] hover:border-[#1C4ED8] transition-colors"
            >
              <Play className="h-3 w-3 text-[#1C4ED8]" />
              Replay Fold
            </button>
          </div>
          <div className="space-y-2">
            <h3 className="text-3xl sm:text-4xl font-bold tracking-[-0.035em] leading-[1.06] text-balance">
              Know where the business stands.
            </h3>
            <p className="text-sm text-[#464B56]">
              Modern accounting. Serious business.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#101217] border-t border-[#DFDACE] pt-4">
            <FoldMark size={20} variant="cobalt" animated replayKey={replayKey} />
            <span>Clarity.</span>
            <span className="text-[#595F6B]" aria-hidden="true">·</span>
            <span>Control.</span>
            <span className="text-[#595F6B]" aria-hidden="true">·</span>
            <span>Growth.</span>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-k-border bg-k-surface p-8 flex flex-col justify-center items-center gap-5 k-card-shadow">
          <div className="text-xs font-medium text-k-ink-muted">Interactive Origami Mark</div>
          <div className="py-2">
            <FoldMark size={72} variant="cobalt" animated replayKey={replayKey} />
          </div>
          <FoldMorphSequence />
        </div>
      </section>

      {/* Dedicated Financial Number Typography Specimen */}
      <section className="rounded-2xl border border-k-border bg-k-surface p-6 sm:p-8 space-y-6 k-card-shadow">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-k-border-subtle pb-4">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Financial Number Typography</h3>
            <p className="mt-0.5 text-xs text-k-ink-muted">
              Optical split styling on Instrument Sans (Display &amp; Primary) paired with Geist Mono tabular numerals (Tables, Codes, References).
            </p>
          </div>
          <div className="fig-meta">
            tnum · lnum · zero · ss01
          </div>
        </div>

        {/* Display Hero Specimen */}
        <div className="rounded-xl bg-k-surface-alt/60 p-6 flex flex-wrap items-baseline justify-between gap-4 border border-k-border-subtle">
          <div>
            <div className="text-[11px] font-medium text-k-ink-muted mb-1">Display Financial Figure · 48px Instrument Sans</div>
            <FinancialFigure cents={41275000} variant="display" />
          </div>
          <PercentageDelta value={12.5} label="vs prior period" />
        </div>

        {/* Alignment Matrix for requested SA realistic amounts */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-k-border text-[11px] font-medium text-k-ink-muted">
                <th className="py-2.5 pr-4">Role / Sample</th>
                <th className="py-2.5 px-4 text-right">Primary (Optical Split)</th>
                <th className="py-2.5 px-4 text-right">Table Amount (Geist Mono)</th>
                <th className="py-2.5 pl-4 text-right">Percentage Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-k-border-subtle">
              {SPECIMEN_AMOUNTS.map((row) => (
                <tr key={row.label}>
                  <td className="py-3.5 pr-4 text-xs font-medium text-k-ink">{row.label}</td>
                  <td className="py-3.5 px-4 text-right">
                    <FinancialFigure cents={row.cents} variant="primary" semantic={row.cents < 0} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <FinancialFigure cents={row.cents} variant="table" semantic={row.cents < 0} />
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <PercentageDelta value={row.delta} />
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-3.5 pr-4 text-xs font-medium text-k-ink">Live Workspace Cash</td>
                <td className="py-3.5 px-4 text-right">
                  <FinancialFigure cents={cashCents} variant="primary" />
                </td>
                <td className="py-3.5 px-4 text-right">
                  <FinancialFigure cents={cashCents} variant="table" />
                </td>
                <td className="py-3.5 pl-4 text-right fig-code text-k-ink-muted">GL 1000</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 3-Direction Colour Identity Exploration */}
      <section className="rounded-2xl border border-k-border bg-k-surface p-6 sm:p-8 space-y-6 k-card-shadow">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Colour System Exploration</h3>
            <p className="mt-0.5 text-xs text-k-ink-muted">
              Three art-directed FOLD palettes evaluated side-by-side. Electric Editorial is applied live across the workspace.
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Colour identity directions"
            className="inline-flex rounded-xl bg-k-surface-alt p-1 border border-k-border"
          >
            {(Object.keys(COLOUR_DIRECTIONS) as ColourDirectionId[]).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={direction === id}
                onClick={() => setDirection(id)}
                className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  direction === id ? 'text-k-ink' : 'text-k-ink-2 hover:text-k-ink'
                }`}
              >
                {direction === id && (
                  <motion.span
                    layoutId="fold-direction-tab"
                    transition={FOLD_SPRING}
                    className="absolute inset-0 rounded-lg bg-k-surface shadow-sm"
                  />
                )}
                <span className="relative z-10">{COLOUR_DIRECTIONS[id].name.split(' · ')[1]}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Live miniature palette preview */}
        <div
          className="rounded-2xl overflow-hidden border border-k-border grid grid-cols-1 md:grid-cols-12"
          style={{ backgroundColor: activeDir.canvas, color: activeDir.ink }}
        >
          <div className="md:col-span-3 p-5 flex flex-col justify-between gap-5" style={{ backgroundColor: activeDir.rail, color: '#F4F2EC' }}>
            <FoldWordmark variant="cobalt" tone="light" size="sm" />
            <div className="space-y-1.5 text-xs opacity-75">
              <div>Dashboard</div>
              <div>Invoices</div>
              <div>Reconciliation</div>
            </div>
            <div className="rounded-lg px-3 py-1.5 text-[11px] font-semibold text-center text-white" style={{ backgroundColor: activeDir.accent }}>
              New Invoice
            </div>
          </div>
          <div className="md:col-span-9 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold">
                {activeDir.name}
                {activeDir.selected && (
                  <span className="ml-2 text-xs font-medium" style={{ color: activeDir.accent }}>
                    · Selected Production Palette
                  </span>
                )}
              </div>
              <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: activeDir.secondary }} />
            </div>
            <p className="text-xs max-w-xl leading-relaxed" style={{ color: activeDir.muted }}>
              {activeDir.summary}
            </p>
            <div className="rounded-xl p-4 flex items-center justify-between border" style={{ backgroundColor: activeDir.surface, borderColor: 'rgba(16,18,23,0.08)' }}>
              <div>
                <div className="text-[11px]" style={{ color: activeDir.muted }}>Net Cash Position</div>
                <div className="text-xl font-semibold tracking-tight tabular-nums">R 412,750.00</div>
              </div>
              <div className="h-2 w-28 rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(16,18,23,0.08)' }}>
                <div className="h-full w-2/3 rounded-full" style={{ backgroundColor: activeDir.accent }} />
              </div>
            </div>
          </div>
        </div>

        {/* Swatches for active direction */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {activeDir.swatches.map((s) => (
            <button
              key={`${direction}-${s.hex}`}
              type="button"
              onClick={() => copyHex(s.hex)}
              className="group text-left rounded-xl border border-k-border overflow-hidden hover:border-k-accent/60 transition-colors"
            >
              <div
                className="h-16 p-3 flex items-start justify-between"
                style={{ backgroundColor: s.hex, color: s.ink }}
              >
                <span className="fig-code font-semibold">{s.hex}</span>
                {copiedHex === s.hex ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5 opacity-0 group-hover:opacity-80 transition-opacity" />
                )}
              </div>
              <div className="p-3 bg-k-surface">
                <div className="text-xs font-semibold text-k-ink">{s.name}</div>
                <div className="mt-0.5 text-[11px] text-k-ink-muted">{s.role}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Motion Language & Character */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Signature Motion Spec</h3>
            <p className="mt-0.5 text-xs text-k-ink-muted">
              Crisp paper-fold easing with zero decorative bounce. Full `prefers-reduced-motion` support.
            </p>
          </div>
          <div className="divide-y divide-k-border-subtle text-xs">
            <div className="flex justify-between py-2.5">
              <span className="text-k-ink-2">Fold Ease Curve</span>
              <span className="fig-code text-k-ink">[0.22, 1, 0.36, 1]</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-k-ink-2">Routine Response</span>
              <span className="fig-code text-k-ink">140ms – 220ms</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-k-ink-2">Spring Detent</span>
              <span className="fig-code text-k-ink">k=420 · d=34</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-k-ink-2">Figure Transition</span>
              <span className="fig-code text-k-ink">Cross-fade + 8px settle</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Refined Fold Character</h3>
            <p className="mt-0.5 text-xs text-k-ink-muted">
              Shares the logo’s exact 14° fold angle. Reserved strictly for empty states, balance summaries, and onboarding.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {MASCOT_POSES.map((item) => (
              <div
                key={item.pose}
                className="rounded-xl border border-k-border bg-k-surface-alt/50 p-4 flex flex-col items-center text-center gap-2"
              >
                <FoldMascot pose={item.pose} size={68} />
                <div className="text-xs font-semibold text-k-ink">{item.title}</div>
                <div className="text-[11px] text-k-ink-muted leading-snug">{item.usage}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
