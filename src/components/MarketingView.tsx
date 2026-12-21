import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  Landmark,
  Layers,
  MapPin,
  Receipt,
  Scale,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import foldArchLight from '../assets/images/fold_arch_light_1797847292566.jpg';
import foldArchDark from '../assets/images/fold_arch_dark_1797847291815.jpg';
import type { PlatformState } from '../domain/entities.ts';
import {
  computeBalanceSheet,
  computeDashboardMetrics,
  computeProfitAndLoss,
  computeTrialBalance,
  formatZaDate,
  formatZar,
} from '../accounting/index.ts';
import type { AppRoute } from '../types/navigation.ts';
import { FoldMark, FoldMorphSequence, FoldWordmark } from './brand/FoldLogo.tsx';
import { FoldMascot } from './brand/FoldMascot.tsx';
import { FinancialFigure } from './ui/FinancialFigure.tsx';
import { StatusText } from './StatusText.tsx';

interface MarketingViewProps {
  state: PlatformState;
  organisationId: string;
  onEnterWorkspace: (route?: AppRoute) => void;
}

type PreviewTab = 'overview' | 'ledger' | 'invoices';

export function MarketingView({
  state,
  organisationId,
  onEnterWorkspace,
}: MarketingViewProps) {
  const [previewTab, setPreviewTab] = useState<PreviewTab>('overview');

  const org = state.organisations.find((o) => o.id === organisationId) ?? state.organisations[0];
  const metrics = useMemo(() => computeDashboardMetrics(state, org.id), [state, org.id]);
  const pnl = useMemo(() => computeProfitAndLoss(state, org.id), [state, org.id]);
  const bs = useMemo(() => computeBalanceSheet(state, org.id), [state, org.id]);
  const tb = useMemo(() => computeTrialBalance(state, org.id), [state, org.id]);

  const sampleInvoices = useMemo(
    () =>
      state.invoices
        .filter((i) => i.organisationId === org.id && i.kind === 'INVOICE')
        .slice(0, 4),
    [state.invoices, org.id],
  );

  const sampleJournals = useMemo(
    () =>
      state.journals
        .filter((j) => j.organisationId === org.id)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 4),
    [state.journals, org.id],
  );

  return (
    <div className="min-h-screen bg-k-canvas text-k-ink flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-k-border bg-k-canvas/95 backdrop-blur">
        <div className="max-w-[1280px] mx-auto px-6 md:px-10 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="shrink-0 whitespace-nowrap"
            aria-label="FOLD Home"
          >
            <FoldWordmark variant="cobalt" tone="dark" size="md" animated />
          </button>

          {/* Zone 2: 4 concise single-line links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7 text-sm font-medium text-k-ink-2">
            <a href="#product" className="hover:text-k-ink transition-colors whitespace-nowrap shrink-0">
              Product
            </a>
            <a href="#advantage" className="hover:text-k-ink transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#south-africa" className="hover:text-k-ink transition-colors whitespace-nowrap shrink-0">
              South Africa
            </a>
            <button
              type="button"
              onClick={() => onEnterWorkspace('brand-lab')}
              className="hover:text-k-ink transition-colors whitespace-nowrap shrink-0"
            >
              Brand Kit
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onEnterWorkspace('overview')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-k-ink px-4 py-2 text-xs font-semibold text-k-canvas hover:bg-k-accent hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Open Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero Split */}
        <section className="max-w-[1280px] mx-auto px-6 md:px-10 py-14 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <div className="text-xs font-medium text-k-accent-text tracking-wide">
                South African accounting platform
              </div>
              <h1 className="text-[clamp(2.5rem,5.4vw,4.5rem)] font-bold tracking-[-0.04em] leading-[1.03] text-k-ink text-balance">
                Know where the business stands.
              </h1>
              <p className="text-lg md:text-xl text-k-ink-2 leading-relaxed max-w-xl">
                Modern accounting. Serious business. A calm, double-entry financial workspace uniting invoicing, banking, VAT control, and real-time reporting.
              </p>
            </div>

            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('overview')}
                  className="inline-flex items-center gap-2 rounded-xl bg-k-accent px-6 py-3 text-sm font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
                >
                  Open Live Workspace
                  <ArrowRight className="h-4 w-4" />
                </button>
                <a
                  href="#product"
                  className="inline-flex items-center gap-2 rounded-xl border border-k-border-control bg-k-surface px-5 py-3 text-sm font-medium text-k-ink hover:border-k-ink transition-colors whitespace-nowrap"
                >
                  Inspect Product
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-k-ink-muted border-t border-k-border pt-5">
                <span>Clarity.</span>
                <span aria-hidden="true">·</span>
                <span>Control.</span>
                <span aria-hidden="true">·</span>
                <span>Growth.</span>
                <span aria-hidden="true">·</span>
                <span>ZAR &amp; 15% VAT ready</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-k-border bg-[#101217] min-h-[360px] lg:min-h-[460px]">
            <img
              src={foldArchLight}
              alt="Monochrome architectural facade bisected by a cobalt structural steel line"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#101217]/90 via-[#101217]/40 to-transparent p-6 text-white">
              <div className="text-xs font-medium text-white/85">Structure built for precision</div>
              <div className="mt-1 text-base font-semibold">Fold. Focus. Move.</div>
            </div>
          </div>
        </section>

        {/* Live Interactive Product Preview (Real Workspace Data) */}
        <section id="product" className="max-w-[1280px] mx-auto px-6 md:px-10 py-10 md:py-14">
          <div className="rounded-3xl border border-k-border bg-k-surface p-5 sm:p-8 k-card-shadow space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-k-border-subtle pb-4">
              <div>
                <div className="text-xs font-medium text-k-ink-muted">Live workspace preview · {org.name}</div>
                <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-k-ink">
                  Every view derived directly from posted ledger lines
                </h2>
              </div>

              <div
                role="tablist"
                aria-label="Workspace preview sections"
                className="inline-flex rounded-xl bg-k-canvas p-1 border border-k-border"
              >
                {(
                  [
                    ['overview', 'Overview'],
                    ['ledger', 'Journals'],
                    ['invoices', 'Invoices'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    id={`preview-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={previewTab === id}
                    aria-controls={`preview-panel-${id}`}
                    onClick={() => setPreviewTab(id)}
                    className={`relative rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      previewTab === id ? 'text-k-ink' : 'text-k-ink-muted hover:text-k-ink'
                    }`}
                  >
                    {previewTab === id && (
                      <motion.span
                        layoutId="marketing-preview-tab"
                        className="absolute inset-0 rounded-lg bg-k-surface shadow-sm"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {previewTab === 'overview' && (
              <div
                id="preview-panel-overview"
                role="tabpanel"
                aria-labelledby="preview-tab-overview"
                className="grid grid-cols-1 md:grid-cols-3 gap-5"
              >
                <div className="rounded-2xl bg-[#101217] text-[#F4F2EC] p-6 flex flex-col justify-between gap-4">
                  <div className="text-xs text-[#9DA3B1]">Net Cash Position · Cash Accounts</div>
                  <FinancialFigure
                    cents={metrics.cashCents}
                    variant="primary"
                    className="text-[#F4F2EC] [&_span]:text-current/75"
                  />
                  <div className="text-xs text-[#8EB0FF]">
                    {bs.isBalanced ? 'Balance sheet balanced' : 'Check balance sheet'}
                  </div>
                </div>
                <div className="rounded-2xl bg-k-surface-alt p-6 flex flex-col justify-between gap-4 border border-k-border-subtle">
                  <div className="text-xs text-k-ink-muted">Receivables · GL 1200</div>
                  <FinancialFigure cents={metrics.accountsReceivableCents} variant="primary" className="text-k-ink" />
                  <div className="h-1.5 rounded-full bg-k-border overflow-hidden">
                    <div className="h-full w-2/3 rounded-full bg-k-accent" />
                  </div>
                </div>
                <div className="rounded-2xl bg-k-surface-alt p-6 flex flex-col justify-between gap-4 border border-k-border-subtle">
                  <div className="text-xs text-k-ink-muted">Net Profit · P&amp;L</div>
                  <FinancialFigure
                    cents={pnl.netProfitCents}
                    variant="primary"
                    parensForNegative
                    className="text-k-ink"
                  />
                  <div className="text-xs text-k-ink-2">
                    Trial balance {tb.isBalanced ? 'in equilibrium' : 'variance flagged'}
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'ledger' && (
              <div
                id="preview-panel-ledger"
                role="tabpanel"
                aria-labelledby="preview-tab-ledger"
                className="overflow-x-auto"
              >
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-k-border text-xs font-medium text-k-ink-muted">
                      <th className="py-2.5 pr-4">Date</th>
                      <th className="py-2.5 pr-4">Reference</th>
                      <th className="py-2.5 pr-4">Description</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 pl-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-k-border-subtle">
                    {sampleJournals.map((j) => (
                      <tr key={j.id}>
                        <td className="py-3 pr-4 fig-meta text-k-ink-muted whitespace-nowrap">{formatZaDate(j.date)}</td>
                        <td className="py-3 pr-4 fig-ref text-k-ink whitespace-nowrap">{j.reference}</td>
                        <td className="py-3 pr-4 text-sm text-k-ink">{j.memo}</td>
                        <td className="py-3 px-4 text-right fig-table font-semibold text-k-ink whitespace-nowrap">{formatZar(j.totalDebitCents)}</td>
                        <td className="py-3 pl-4 text-right"><StatusText status={j.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {previewTab === 'invoices' && (
              <div
                id="preview-panel-invoices"
                role="tabpanel"
                aria-labelledby="preview-tab-invoices"
                className="overflow-x-auto"
              >
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-k-border text-xs font-medium text-k-ink-muted">
                      <th className="py-2.5 pr-4">Invoice</th>
                      <th className="py-2.5 pr-4">Customer</th>
                      <th className="py-2.5 pr-4">Due Date</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                      <th className="py-2.5 pl-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-k-border-subtle">
                    {sampleInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 pr-4 fig-ref text-k-ink whitespace-nowrap">{inv.number}</td>
                        <td className="py-3 pr-4 text-sm text-k-ink">{inv.customerName}</td>
                        <td className="py-3 pr-4 fig-meta text-k-ink-muted whitespace-nowrap">{formatZaDate(inv.dueDate)}</td>
                        <td className="py-3 px-4 text-right fig-table font-semibold text-k-ink whitespace-nowrap">{formatZar(inv.totalCents)}</td>
                        <td className="py-3 pl-4 text-right"><StatusText status={inv.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-k-border-subtle pt-4 text-xs text-k-ink-muted">
              <span>Data shown comes directly from your current local workspace.</span>
              <button
                type="button"
                onClick={() => onEnterWorkspace(previewTab === 'ledger' ? 'journals' : previewTab === 'invoices' ? 'invoices' : 'overview')}
                className="inline-flex items-center gap-1 font-semibold text-k-accent-text hover:underline"
              >
                Open full view <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* The Fold Advantage */}
        <section id="advantage" className="max-w-[1280px] mx-auto px-6 md:px-10 py-14 space-y-10">
          <div className="flex flex-wrap items-end justify-between gap-6 border-b border-k-border pb-6">
            <div className="space-y-2 max-w-xl">
              <div className="text-xs font-medium text-k-orange-text">The Fold Advantage</div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-k-ink text-balance">
                Built for serious books, designed for daily clarity.
              </h2>
            </div>
            <FoldMorphSequence />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-3">
              <Zap className="h-5 w-5 text-k-accent-text" />
              <h3 className="text-base font-semibold text-k-ink">Real-time financial visibility</h3>
              <p className="text-sm text-k-ink-2 leading-relaxed">
                Cash position, receivables, payables, and profit update straight from posted double-entry journals — never stale spreadsheet exports.
              </p>
            </div>
            <div className="space-y-3">
              <Layers className="h-5 w-5 text-k-accent-text" />
              <h3 className="text-base font-semibold text-k-ink">Strict accounting engine</h3>
              <p className="text-sm text-k-ink-2 leading-relaxed">
                Integer-cent BigInt arithmetic, immutable reversals, idempotent bank imports, financial period locks, and append-only audit logs.
              </p>
            </div>
            <div id="south-africa" className="space-y-3">
              <MapPin className="h-5 w-5 text-k-accent-text" />
              <h3 className="text-base font-semibold text-k-ink">Built for South Africa</h3>
              <p className="text-sm text-k-ink-2 leading-relaxed">
                Native ZAR formatting, configurable 15% Standard VAT and 0% Turnover Tax regimes, and VAT Control reporting ready for practitioner review.
              </p>
            </div>
          </div>

          {/* Core Modules Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
            {[
              { icon: Receipt, title: 'Invoicing & Bills', copy: 'Draft, approve, post, allocate partial payments, and issue credit notes.' },
              { icon: Landmark, title: 'Bank Reconciliation', copy: 'Import bank CSV feeds with duplicate skipping and match against AR/AP.' },
              { icon: Scale, title: 'Financial Reports', copy: 'Trial Balance, P&L, Balance Sheet, Cash Flow, and VAT summaries.' },
              { icon: ShieldCheck, title: 'Multi-Organisation', copy: 'Isolated tenant workspaces with period locking and role permissions.' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-2.5">
                  <Icon className="h-4 w-4 text-k-ink" />
                  <h4 className="text-sm font-semibold text-k-ink">{item.title}</h4>
                  <p className="text-xs text-k-ink-2 leading-relaxed">{item.copy}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Dark Charcoal Architectural Feature Card */}
        <section className="max-w-[1280px] mx-auto px-6 md:px-10 py-8">
          <div className="relative rounded-3xl overflow-hidden bg-[#101217] text-[#F4F2EC] min-h-[340px] flex items-end">
            <img
              src={foldArchDark}
              alt="Dark folded architectural metal planes with a subtle mineral vermilion edge"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-80"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#101217]/95 via-[#101217]/70 to-transparent" />
            <div className="relative z-10 p-8 sm:p-12 md:p-14 max-w-xl space-y-5">
              <FoldMark size={34} variant="cobalt" />
              <div className="text-xs font-medium tracking-[0.12em] uppercase text-[#9DA3B1]">FOLD</div>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.06] text-balance">
                Business, in balance.
              </h2>
              <p className="text-sm text-[#D1D5DE] leading-relaxed">
                Explore the live accounting workspace using the seeded South African organisations — everything runs locally in your browser with zero setup required.
              </p>
              <button
                type="button"
                onClick={() => onEnterWorkspace('overview')}
                className="inline-flex items-center gap-2 rounded-xl bg-k-accent px-5 py-3 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors"
              >
                Launch Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Quiet Mascot Band */}
        <section className="max-w-[1280px] mx-auto px-6 md:px-10 py-14 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <FoldMascot pose="balanced" size={84} />
            <div>
              <div className="text-base font-semibold text-k-ink">You’re all balanced.</div>
              <div className="text-xs text-k-ink-muted mt-0.5 max-w-sm">
                A quiet nod when your ledger balances, bank feeds reconcile, and periods stay closed.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onEnterWorkspace('report-trial-balance')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-k-border-control bg-k-surface px-4 py-2.5 text-xs font-semibold text-k-ink hover:border-k-ink transition-colors"
            >
              <BookOpen className="h-3.5 w-3.5" />
              View Trial Balance
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('brand-lab')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-k-border-control bg-k-surface px-4 py-2.5 text-xs font-semibold text-k-ink hover:border-k-ink transition-colors"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              Open Brand Kit
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-k-border bg-k-surface-alt">
        <div className="max-w-[1280px] mx-auto px-6 md:px-10 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-k-ink-muted">
          <FoldWordmark variant="monochrome-dark" tone="dark" size="sm" />
          <span>FOLD is a working creative brand direction. Prototype runs locally in browser storage.</span>
          <button
            type="button"
            onClick={() => onEnterWorkspace('overview')}
            className="font-semibold text-k-ink hover:text-k-accent-text transition-colors"
          >
            Enter Workspace →
          </button>
        </div>
      </footer>
    </div>
  );
}
