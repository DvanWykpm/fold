import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileText,
  Landmark,
  Plus,
  Receipt,
  Scale,
  Wallet,
} from 'lucide-react';
import type { PlatformState } from '../domain/entities.ts';
import {
  computeCashFlowStatement,
  computeDashboardMetrics,
  computeProfitAndLoss,
  formatZaDate,
  formatZar,
  getOrgAccounts,
} from '../accounting/index.ts';
import type { AppRoute, QuickCreateAction } from '../types/navigation.ts';
import type { ThemeMode } from '../types/theme.ts';
import { FOLD_DETENT, foldCardVariants } from '../lib/motion.ts';
import { SIMULATION_DATE_ISO } from '../lib/simulation.ts';
import { FoldMascot } from './brand/FoldMascot.tsx';
import { FinancialFigure, PercentageDelta } from './ui/FinancialFigure.tsx';
import { StatusText } from './StatusText.tsx';

interface DashboardViewProps {
  state: PlatformState;
  organisationId: string;
  theme: ThemeMode;
  onSelectJournal: (journalId: string) => void;
  onNavigate: (route: AppRoute) => void;
  onQuickCreate: (action: QuickCreateAction) => void;
}

type DatePreset = 'all' | 'mar-2026' | 'q1-fy26';

export function DashboardView({
  state,
  organisationId,
  theme,
  onSelectJournal,
  onNavigate,
  onQuickCreate,
}: DashboardViewProps) {
  const [datePreset, setDatePreset] = useState<DatePreset>('all');

  const range = useMemo<{ from?: string; to?: string; label: string }>(() => {
    if (datePreset === 'mar-2026') {
      return { from: '2026-03-01', to: '2026-03-31', label: 'Mar 2026' };
    }
    if (datePreset === 'q1-fy26') {
      return { from: '2026-03-01', to: '2026-05-31', label: 'Q1 FY26' };
    }
    return { label: 'All Posted' };
  }, [datePreset]);

  const org = state.organisations.find((o) => o.id === organisationId)!;
  const metrics = useMemo(() => computeDashboardMetrics(state, organisationId), [state, organisationId]);
  const pnl = useMemo(
    () => computeProfitAndLoss(state, organisationId, range.from, range.to),
    [state, organisationId, range],
  );
  const cashFlow = useMemo(
    () => computeCashFlowStatement(state, organisationId, range.from, range.to),
    [state, organisationId, range],
  );

  // Cash balance curve derived strictly from posted Bank 1000 journal entries
  const cashSeries = useMemo(() => {
    const accounts = getOrgAccounts(state, organisationId);
    const cashCodes = new Set(accounts.filter((a) => a.cashFlowCategory === 'CASH').map((a) => a.code));

    const journals = state.journals
      .filter((j) => j.organisationId === organisationId && j.status !== 'DRAFT')
      .filter((j) => (!range.from || j.date >= range.from) && (!range.to || j.date <= range.to))
      .sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));

    let running = cashFlow.openingCashCents;
    const points: { label: string; fullDate: string; balance: number }[] = [];

    for (const j of journals) {
      let delta = 0;
      for (const e of j.entries) {
        if (cashCodes.has(e.accountCode)) delta += e.debitCents - e.creditCents;
      }
      if (delta === 0) continue;
      running += delta;
      points.push({
        label: formatZaDate(j.date).slice(0, 6),
        fullDate: formatZaDate(j.date),
        balance: running / 100,
      });
    }

    return points;
  }, [state, organisationId, range, cashFlow.openingCashCents]);

  // Revenue vs Expenses series derived from posted ledger lines
  const revExpSeries = useMemo(() => {
    const accounts = getOrgAccounts(state, organisationId);
    const revCodes = new Set(accounts.filter((a) => a.type === 'REVENUE').map((a) => a.code));
    const expCodes = new Set(accounts.filter((a) => a.type === 'EXPENSE').map((a) => a.code));
    const buckets = new Map<string, { label: string; revenue: number; expenses: number }>();

    const journals = state.journals
      .filter((j) => j.organisationId === organisationId && j.status !== 'DRAFT')
      .filter((j) => (!range.from || j.date >= range.from) && (!range.to || j.date <= range.to))
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const j of journals) {
      let revDelta = 0;
      let expDelta = 0;
      for (const e of j.entries) {
        if (revCodes.has(e.accountCode)) revDelta += e.creditCents - e.debitCents;
        if (expCodes.has(e.accountCode)) expDelta += e.debitCents - e.creditCents;
      }
      if (revDelta === 0 && expDelta === 0) continue;
      const cur = buckets.get(j.date) ?? {
        label: formatZaDate(j.date).slice(0, 6),
        revenue: 0,
        expenses: 0,
      };
      cur.revenue += revDelta;
      cur.expenses += expDelta;
      buckets.set(j.date, cur);
    }

    return Array.from(buckets.values()).map((b) => ({
      label: b.label,
      revenue: b.revenue / 100,
      expenses: b.expenses / 100,
    }));
  }, [state, organisationId, range]);

  const todayIso = SIMULATION_DATE_ISO;

  const orgInvoices = useMemo(
    () => state.invoices.filter((i) => i.organisationId === organisationId && i.kind === 'INVOICE'),
    [state.invoices, organisationId],
  );
  const openInvoices = useMemo(
    () =>
      orgInvoices
        .filter((i) => i.status === 'POSTED' || i.status === 'PARTIALLY_PAID')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [orgInvoices],
  );
  const overdueInvoices = openInvoices.filter((i) => i.dueDate < todayIso);

  const orgBills = useMemo(
    () => state.bills.filter((b) => b.organisationId === organisationId),
    [state.bills, organisationId],
  );
  const openBills = orgBills.filter((b) => b.status === 'POSTED' || b.status === 'PARTIALLY_PAID');

  const orgBankTx = useMemo(
    () => state.bankTransactions.filter((t) => t.organisationId === organisationId),
    [state.bankTransactions, organisationId],
  );
  const unmatchedBankCount = orgBankTx.filter((t) => t.status === 'UNRECONCILED').length;
  const reconciledBankCount = orgBankTx.length - unmatchedBankCount;

  const draftDocCount =
    orgInvoices.filter((i) => ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(i.status)).length +
    orgBills.filter((b) => ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(b.status)).length;

  const recentJournals = useMemo(
    () =>
      state.journals
        .filter((j) => j.organisationId === organisationId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.reference.localeCompare(a.reference))
        .slice(0, 6),
    [state.journals, organisationId],
  );

  // Real progress bar ratios derived from actual invoices and bills
  const postedInvoicedTotal = orgInvoices
    .filter((i) => ['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(i.status))
    .reduce((acc, i) => acc + i.totalCents, 0);
  const collectedRatio =
    postedInvoicedTotal > 0
      ? Math.min(100, Math.round(((postedInvoicedTotal - metrics.accountsReceivableCents) / postedInvoicedTotal) * 100))
      : 0;

  const postedBilledTotal = orgBills
    .filter((b) => ['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(b.status))
    .reduce((acc, b) => acc + b.totalCents, 0);
  const payablesOpenRatio =
    postedBilledTotal > 0
      ? Math.min(100, Math.round((metrics.accountsPayableCents / postedBilledTotal) * 100))
      : 0;

  // Real Account Health breakdown (computed strictly from actual ledger/record checks)
  const health = useMemo(() => {
    const accounts = getOrgAccounts(state, organisationId);
    const periods = state.financialPeriods.filter((p) => p.organisationId === organisationId);
    const openPeriodCount = periods.filter((p) => p.status === 'OPEN').length;

    let healthy = 0;
    let watch = 0;
    let action = 0;

    // 1. Double-entry balance integrity
    if (metrics.isBalanced) healthy += 1;
    else action += 1;

    // 2. Bank transaction reconciliation state
    healthy += reconciledBankCount;
    if (unmatchedBankCount > 0) watch += unmatchedBankCount;

    // 3. Invoice collection health
    const paidCount = orgInvoices.filter((i) => i.status === 'PAID').length;
    const currentOpenInv = openInvoices.length - overdueInvoices.length;
    healthy += paidCount + currentOpenInv;
    action += overdueInvoices.length;

    // 4. Bills awaiting settlement
    const paidBills = orgBills.filter((b) => b.status === 'PAID').length;
    healthy += paidBills;
    if (openBills.length > 0) watch += openBills.length;

    // 5. Draft/pending approval documents
    if (draftDocCount > 0) watch += draftDocCount;

    // 6. Active chart & open periods
    if (openPeriodCount > 0) healthy += 1;
    if (accounts.length > 0) healthy += 1;

    const total = Math.max(1, healthy + watch + action);
    const pct = Math.round((healthy / total) * 100);
    return { healthy, watch, action, pct, total };
  }, [
    state,
    organisationId,
    metrics.isBalanced,
    reconciledBankCount,
    unmatchedBankCount,
    orgInvoices,
    openInvoices.length,
    overdueInvoices.length,
    orgBills,
    openBills.length,
    draftDocCount,
  ]);

  const netChangePositive = cashFlow.netCashChangeCents >= 0;
  const chartColors = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        primary: '#1c4ed8',
        secondary: '#d24a2e',
        grid: '#e4e0d5',
        tick: '#595f6b',
        tooltipBg: '#101217',
        tooltipInk: '#f4f2ec',
        tooltipMuted: '#aeb3be',
      };
    }
    const styles = window.getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
    return {
      primary: v('--fold-chart-primary', '#1c4ed8'),
      secondary: v('--fold-chart-secondary', '#d24a2e'),
      grid: v('--fold-chart-grid', '#e4e0d5'),
      tick: v('--fold-ink-muted', '#595f6b'),
      tooltipBg: v('--fold-chart-tooltip-bg', '#101217'),
      tooltipInk: v('--fold-chart-tooltip-ink', '#f4f2ec'),
      tooltipMuted: v('--fold-chart-tooltip-muted', '#aeb3be'),
    };
    // Re-read resolved tokens whenever theme toggles
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
  const { primary: chartPrimary, secondary: chartSecondary, grid: chartGrid, tick: chartTick, tooltipBg, tooltipInk, tooltipMuted } = chartColors;
  const openingCash = cashFlow.openingCashCents;
  const cashDeltaPct =
    openingCash > 0 ? (cashFlow.netCashChangeCents / openingCash) * 100 : null;

  const summaryPose = !metrics.isBalanced || overdueInvoices.length > 0 ? 'alert' : unmatchedBankCount > 0 ? 'hint' : 'balanced';
  const summaryMessage = !metrics.isBalanced
    ? `Trial Balance difference of ${formatZar(metrics.differenceCents)} detected. Review your journal entries.`
    : overdueInvoices.length > 0
      ? `${overdueInvoices.length} customer invoice${overdueInvoices.length === 1 ? ' is' : 's are'} past due. Review receivables to keep cash moving.`
      : unmatchedBankCount > 0
        ? `Your accounts are balanced. ${unmatchedBankCount} bank line${unmatchedBankCount === 1 ? ' is' : 's are'} ready to reconcile.`
        : 'Everything looks balanced for this period. All imported bank lines are matched.';

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const healthyDash = (health.healthy / health.total) * circumference;

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      className="space-y-6"
    >
      {/* Top Row: Business Overview Hero + Receivables / Payables Stack */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Primary Cash Overview + Interactive Area Chart */}
        <motion.div
          variants={foldCardVariants}
          custom={0}
          className="xl:col-span-8 fold-crease-bg rounded-2xl border border-k-border bg-k-surface p-6 sm:p-7 flex flex-col justify-between gap-6 k-card-shadow"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-k-ink-2">
                <h1 className="text-sm font-medium text-k-ink-2">Business Overview</h1>
                <span className="text-k-ink-muted" aria-hidden="true">·</span>
                <span className="text-xs text-k-ink-muted">{org.name}</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-3.5">
                <FinancialFigure
                  cents={metrics.cashCents}
                  variant="display"
                  animateChange
                  className="text-k-ink"
                />
                {cashDeltaPct !== null ? (
                  <PercentageDelta value={cashDeltaPct} label={range.label} />
                ) : (
                  <span
                    className={`fig-delta inline-flex items-center gap-1 ${
                      netChangePositive ? 'text-k-pos' : 'text-k-neg'
                    }`}
                  >
                    {netChangePositive ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {formatZar(cashFlow.netCashChangeCents, { showPlus: true })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-k-ink-muted">
                <span>Net Cash Position</span>
                <span className="fig-code">(GL 1000)</span>
                <span aria-hidden="true">·</span>
                <span>{org.taxRegime === 'STANDARD_VAT' ? 'Standard VAT 15%' : 'Turnover Tax 0%'}</span>
                <span aria-hidden="true">·</span>
                <span className={metrics.isBalanced ? 'text-k-pos font-medium' : 'text-k-neg font-medium'}>
                  {metrics.isBalanced ? 'Ledger balanced' : 'Out of balance'}
                </span>
              </div>
            </div>

            {/* Interactive Date Range Selector */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-k-border bg-k-surface-alt p-1 text-xs shrink-0">
              <Calendar className="h-3.5 w-3.5 text-k-ink-muted ml-1.5 mr-0.5 hidden sm:inline" />
              {(
                [
                  ['all', 'All Posted'],
                  ['mar-2026', 'Mar 2026'],
                  ['q1-fy26', 'Q1 FY26'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDatePreset(id)}
                  className={`relative rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    datePreset === id ? 'text-k-ink' : 'text-k-ink-2 hover:text-k-ink'
                  }`}
                >
                  {datePreset === id && (
                    <motion.span
                      layoutId="fold-range-pill"
                      transition={FOLD_DETENT}
                      className="absolute inset-0 rounded-lg bg-k-surface shadow-sm border border-k-border/60"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {cashSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl border border-dashed border-k-border text-xs text-k-ink-muted">
              No bank ledger movements recorded in this period.
            </div>
          ) : (
            <div
              className="h-60 w-full"
              role="img"
              aria-label={`Cash balance trend chart for ${range.label}. Current cash balance ${formatZar(metrics.cashCents)}.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={cashSeries} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="foldCashArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={chartPrimary} stopOpacity={theme === 'dark' ? 0.28 : 0.18} />
                      <stop offset="95%" stopColor={chartPrimary} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={chartGrid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: chartTick }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartTick }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tickFormatter={(v) => `R${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value: unknown) => [formatZar(Math.round(Number(value) * 100)), 'Cash Balance']}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullDate ?? ''}
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      border: 'none',
                      borderRadius: '10px',
                      color: tooltipInk,
                      fontSize: '12px',
                      padding: '8px 12px',
                      fontFamily: 'Geist Mono, IBM Plex Mono, monospace',
                      boxShadow: '0 10px 26px rgba(16,18,23,0.24)',
                    }}
                    itemStyle={{ color: tooltipInk, fontWeight: 600 }}
                    labelStyle={{ color: tooltipMuted, fontSize: '11px', marginBottom: '2px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="balance"
                    stroke={chartPrimary}
                    strokeWidth={2.25}
                    activeDot={{ r: 5, fill: chartPrimary, stroke: '#FFFFFF', strokeWidth: 2 }}
                    fill="url(#foldCashArea)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </motion.div>

        {/* Right: Stacked Receivables, Payables & Period Profit */}
        <motion.div
          variants={foldCardVariants}
          custom={1}
          className="xl:col-span-4 flex flex-col gap-4 justify-between"
        >
          {/* Receivables */}
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="group flex-1 text-left rounded-2xl border border-k-border bg-k-surface p-6 hover:border-k-accent/50 transition-colors flex flex-col justify-between k-card-shadow"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-k-ink-muted">
                Receivables <span className="fig-code ml-1">1200</span>
              </span>
              <ArrowUpRight className="h-4 w-4 text-k-ink-muted group-hover:text-k-accent-text transition-colors" />
            </div>
            <div className="mt-3">
              <FinancialFigure
                cents={metrics.accountsReceivableCents}
                variant="primary"
                animateChange
                className="text-k-ink"
              />
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <span className={overdueInvoices.length > 0 ? 'text-k-neg font-medium' : 'text-k-pos font-medium'}>
                  {overdueInvoices.length > 0
                    ? `${overdueInvoices.length} overdue`
                    : `${collectedRatio}% collected`}
                </span>
                <span className="text-k-ink-muted" aria-hidden="true">·</span>
                <span className="text-k-ink-muted">{openInvoices.length} open</span>
              </div>
            </div>
            <div className="mt-4 h-1.5 w-full rounded-full bg-k-surface-alt overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(postedInvoicedTotal > 0 ? 6 : 0, collectedRatio)}%` }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-k-accent"
              />
            </div>
          </button>

          {/* Payables */}
          <button
            type="button"
            onClick={() => onNavigate('bills')}
            className="group flex-1 text-left rounded-2xl border border-k-border bg-k-surface p-6 hover:border-k-orange/60 transition-colors flex flex-col justify-between k-card-shadow"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-k-ink-muted">
                Payables <span className="fig-code ml-1">2000</span>
              </span>
              <ArrowUpRight className="h-4 w-4 text-k-ink-muted group-hover:text-k-orange-text transition-colors" />
            </div>
            <div className="mt-3">
              <FinancialFigure
                cents={metrics.accountsPayableCents}
                variant="primary"
                animateChange
                className="text-k-ink"
              />
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <span className="text-k-orange-text font-medium">
                  {metrics.openBillCount} open bill{metrics.openBillCount === 1 ? '' : 's'}
                </span>
                <span className="text-k-ink-muted" aria-hidden="true">·</span>
                <span className="text-k-ink-muted">{payablesOpenRatio}% unpaid</span>
              </div>
            </div>
            <div className="mt-4 h-1.5 w-full rounded-full bg-k-surface-alt overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(postedBilledTotal > 0 ? 6 : 0, payablesOpenRatio)}%` }}
                transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-k-orange"
              />
            </div>
          </button>

          {/* Period Net Profit Strip */}
          <button
            type="button"
            onClick={() => onNavigate('report-pnl')}
            className="group text-left rounded-2xl border border-k-border bg-k-surface p-5 hover:border-k-accent/50 transition-colors k-card-shadow"
          >
            <div className="flex items-center justify-between gap-2 text-xs text-k-ink-muted">
              <span>Net Profit ({range.label})</span>
              <FinancialFigure
                cents={pnl.netProfitCents}
                variant="secondary"
                parensForNegative
                semantic
                animateChange
              />
            </div>
            <div className="mt-2 flex items-center justify-between fig-meta">
              <span>Rev {formatZar(pnl.totalRevenueCents)}</span>
              <span>Exp {formatZar(pnl.totalExpensesCents)}</span>
            </div>
          </button>
        </motion.div>
      </section>

      {/* Middle Row: Recent Transactions + Account Health Donut + Ledger Summary (with Fold Mascot) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Recent Transactions */}
        <div className="lg:col-span-6 rounded-2xl border border-k-border bg-k-surface p-6 flex flex-col k-card-shadow">
          <div className="flex items-center justify-between pb-4 border-b border-k-border-subtle">
            <h3 className="text-base font-semibold text-k-ink">Recent Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('journals')}
              className="inline-flex items-center gap-1 text-xs font-medium text-k-ink-2 hover:text-k-accent-text transition-colors whitespace-nowrap"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border-subtle text-[11px] font-medium text-k-ink-muted">
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 pl-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-k-border-subtle">
                {recentJournals.map((j) => (
                  <tr
                    key={j.id}
                    tabIndex={0}
                    onClick={() => onSelectJournal(j.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectJournal(j.id);
                      }
                    }}
                    className="hover:bg-k-surface-alt/70 focus-visible:bg-k-surface-alt/70 cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-3 fig-meta text-k-ink-muted whitespace-nowrap">
                      {formatZaDate(j.date)}
                    </td>
                    <td className="py-3 pr-3 max-w-[210px]">
                      <div className="text-[13px] font-medium text-k-ink truncate">{j.memo}</div>
                      <div className="fig-ref text-k-ink-muted">{j.reference}</div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <FinancialFigure cents={j.totalDebitCents} variant="table" className="font-medium text-k-ink" />
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <StatusText status={j.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Account Health Donut */}
        <div className="lg:col-span-3 rounded-2xl border border-k-border bg-k-surface p-6 flex flex-col justify-between k-card-shadow">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Account Health</h3>
            <p className="mt-0.5 text-xs text-k-ink-muted">Derived from live ledger checks</p>
          </div>

          <div className="my-5 flex items-center justify-center">
            <div className="relative flex h-36 w-36 items-center justify-center">
              <svg
                width="144"
                height="144"
                viewBox="0 0 128 128"
                className="-rotate-90"
                role="img"
                aria-label={`Account health score ${health.pct} percent: ${health.healthy} healthy, ${health.watch} watch, ${health.action} action required.`}
              >
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke="var(--k-surface-alt)"
                  strokeWidth="12"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke="var(--k-ink)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${healthyDash} ${circumference}`}
                  className="transition-all duration-500"
                />
              </svg>
              <span className="absolute font-sans text-2xl font-bold tracking-[-0.03em] text-k-ink tabular-nums">
                {health.pct}%
              </span>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-k-ink-2">
                <span className="h-2 w-2 rounded-full bg-k-pos" aria-hidden="true" />
                Healthy
              </span>
              <span className="font-mono font-semibold text-k-ink tabular-nums">{health.healthy}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-k-ink-2">
                <span className="h-2 w-2 rounded-full bg-k-orange" aria-hidden="true" />
                Watch
              </span>
              <span className="font-mono font-semibold text-k-ink tabular-nums">{health.watch}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-k-ink-2">
                <span className="h-2 w-2 rounded-full bg-k-neg" aria-hidden="true" />
                Action
              </span>
              <span className="font-mono font-semibold text-k-ink tabular-nums">{health.action}</span>
            </div>
          </div>
        </div>

        {/* Ledger Summary Card (with FOLD geometric character) */}
        <div className="lg:col-span-3 fold-assistant-surface relative rounded-2xl border border-k-border p-6 flex flex-col justify-between overflow-hidden k-card-shadow">
          <div className="relative z-10 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-k-ink">
              {metrics.isBalanced ? (
                <CheckCircle2 className="h-4 w-4 text-k-accent-text shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-k-neg shrink-0" />
              )}
              <span>Balance Check</span>
            </div>
            <p className="text-[13px] leading-relaxed text-k-ink-2">
              {summaryMessage}
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('report-trial-balance')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-k-surface border border-k-border px-3.5 py-2 text-xs font-semibold text-k-ink hover:border-k-accent transition-colors whitespace-nowrap k-card-shadow"
              >
                View Reports <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex justify-end -mb-3 -mr-2 pointer-events-none select-none">
            <FoldMascot pose={summaryPose} size={86} />
          </div>
        </div>
      </section>

      {/* Bottom Row: Revenue vs Operating Expenses + Business Insights & Quick Actions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl border border-k-border bg-k-surface p-6 k-card-shadow">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <div>
              <h3 className="text-base font-semibold text-k-ink">Revenue vs. Expenses</h3>
              <p className="text-xs text-k-ink-muted">
                Posted operating activity by journal date ({range.label})
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-k-ink-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-k-accent" aria-hidden="true" />
                Revenue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-k-orange" aria-hidden="true" />
                Expenses
              </span>
            </div>
          </div>
          {revExpSeries.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl border border-dashed border-k-border text-xs text-k-ink-muted">
              No revenue or expense entries posted in this period.
            </div>
          ) : (
            <div
              className="h-56 w-full"
              role="img"
              aria-label={`Revenue versus expenses bar chart for ${range.label}. Revenue ${formatZar(pnl.totalRevenueCents)}, expenses ${formatZar(pnl.totalExpensesCents)}.`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revExpSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={chartGrid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: chartTick }}
                    axisLine={false}
                    tickLine={false}
                    width={58}
                    tickFormatter={(v) => `R${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatZar(Math.round(Number(value) * 100)),
                      name === 'revenue' ? 'Revenue' : 'Expenses',
                    ]}
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      border: 'none',
                      borderRadius: '10px',
                      color: tooltipInk,
                      fontSize: '12px',
                      fontFamily: 'Geist Mono, IBM Plex Mono, monospace',
                      boxShadow: '0 10px 26px rgba(16,18,23,0.24)',
                    }}
                  />
                  <Bar dataKey="revenue" fill={chartPrimary} radius={[6, 6, 0, 0]} maxBarSize={34} />
                  <Bar dataKey="expenses" fill={chartSecondary} radius={[6, 6, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-k-border bg-k-surface p-6 flex flex-col justify-between gap-5 k-card-shadow">
          <div>
            <h3 className="text-base font-semibold text-k-ink">Business Insights</h3>
            <p className="text-xs text-k-ink-muted">Live items derived from your ledger</p>
            <div className="mt-4 divide-y divide-k-border-subtle">
              <button
                type="button"
                onClick={() => onNavigate('bank-rec')}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-k-surface-alt/70 px-1.5 rounded-lg transition-colors"
              >
                <div>
                  <div className="text-[13px] font-medium text-k-ink">Bank Reconciliation</div>
                  <div className={`text-xs ${unmatchedBankCount > 0 ? 'text-k-orange-text' : 'text-k-pos'}`}>
                    {unmatchedBankCount > 0
                      ? `${unmatchedBankCount} unmatched statement line${unmatchedBankCount === 1 ? '' : 's'}`
                      : 'All imported bank transactions matched'}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-k-ink-muted shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('report-tax')}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-k-surface-alt/70 px-1.5 rounded-lg transition-colors"
              >
                <div>
                  <div className="text-[13px] font-medium text-k-ink">VAT Control (GL 2200)</div>
                  <div className="fig-table text-xs text-k-ink-muted">
                    Balance {formatZar(metrics.vatControlCents)}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-k-ink-muted shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate(overdueInvoices.length > 0 ? 'invoices' : 'bills')}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-k-surface-alt/70 px-1.5 rounded-lg transition-colors"
              >
                <div>
                  <div className="text-[13px] font-medium text-k-ink">Pending Documents</div>
                  <div className="text-xs text-k-ink-muted">
                    {draftDocCount} draft or review document{draftDocCount === 1 ? '' : 's'}
                    {overdueInvoices.length > 0 ? ` · ${overdueInvoices.length} overdue` : ''}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-k-ink-muted shrink-0" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onQuickCreate('invoice')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-k-accent px-3 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Invoice
            </button>
            <button
              type="button"
              onClick={() => onQuickCreate('bill')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-3 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <Receipt className="h-3.5 w-3.5" />
              Bill
            </button>
            <button
              type="button"
              onClick={() => onQuickCreate('expense')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-3 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <Wallet className="h-3.5 w-3.5" />
              Expense
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bank-rec')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-3 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <Landmark className="h-3.5 w-3.5" />
              Reconcile
            </button>
            <button
              type="button"
              onClick={() => onQuickCreate('journal')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-3 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Journal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('report-pnl')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-k-border bg-k-surface-alt px-3 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              <Scale className="h-3.5 w-3.5" />
              Reports
            </button>
          </div>
        </div>
      </section>
    </motion.div>
  );
}
