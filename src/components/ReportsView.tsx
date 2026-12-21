import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { PlatformState } from '../domain/entities.ts';
import {
  computeBalanceSheet,
  computeCashFlowStatement,
  computeProfitAndLoss,
  computeTaxSummary,
  computeTrialBalance,
  formatZaDate,
  formatZar,
  trialBalanceToCsv,
} from '../accounting/index.ts';
import { downloadTextFile } from '../lib/storage.ts';
import { FoldMark } from './brand/FoldLogo.tsx';
import { PageHeader } from './ui/PageHeader.tsx';

export type ReportTab = 'trial-balance' | 'pnl' | 'balance-sheet' | 'cash-flow' | 'tax-summary';

interface ReportsViewProps {
  state: PlatformState;
  organisationId: string;
  activeTab: ReportTab;
  onChangeTab: (tab: ReportTab) => void;
  onDrillAccount: (accountCode: string) => void;
}

export function ReportsView({
  state,
  organisationId,
  activeTab,
  onChangeTab,
  onDrillAccount,
}: ReportsViewProps) {
  const [asOfDate, setAsOfDate] = useState('');
  const [fromDate, setFromDate] = useState('');

  const org = state.organisations.find((o) => o.id === organisationId)!;

  const trialBalance = useMemo(
    () => computeTrialBalance(state, organisationId, asOfDate || undefined),
    [state, organisationId, asOfDate],
  );
  const pnl = useMemo(
    () => computeProfitAndLoss(state, organisationId, fromDate || undefined, asOfDate || undefined),
    [state, organisationId, fromDate, asOfDate],
  );
  const balanceSheet = useMemo(
    () => computeBalanceSheet(state, organisationId, asOfDate || undefined),
    [state, organisationId, asOfDate],
  );
  const cashFlow = useMemo(
    () => computeCashFlowStatement(state, organisationId, fromDate || undefined, asOfDate || undefined),
    [state, organisationId, fromDate, asOfDate],
  );
  const taxSummary = useMemo(
    () => computeTaxSummary(state, organisationId, fromDate || undefined, asOfDate || undefined),
    [state, organisationId, fromDate, asOfDate],
  );

  const showRange = activeTab === 'pnl' || activeTab === 'cash-flow' || activeTab === 'tax-summary';

  const statusCheck =
    activeTab === 'trial-balance'
      ? {
          ok: trialBalance.isBalanced,
          text: `${trialBalance.isBalanced ? 'Balanced' : 'Out of Balance'} · Diff ${formatZar(trialBalance.differenceCents)}`,
        }
      : activeTab === 'balance-sheet'
        ? {
            ok: balanceSheet.isBalanced,
            text: `${balanceSheet.isBalanced ? 'Balanced' : 'Out of Balance'} · Diff ${formatZar(balanceSheet.differenceCents)}`,
          }
        : activeTab === 'pnl'
          ? {
              ok: balanceSheet.isBalanced,
              text: `Net Profit ${formatZar(pnl.netProfitCents, { parensForNegative: true })}`,
            }
          : activeTab === 'cash-flow'
            ? { ok: true, text: `Closing Cash ${formatZar(cashFlow.closingCashCents)}` }
            : {
                ok: true,
                text: `Net VAT ${taxSummary.netTaxPayableCents >= 0 ? 'Payable' : 'Refundable'} ${formatZar(Math.abs(taxSummary.netTaxPayableCents))}`,
              };

  const reportTitle =
    activeTab === 'trial-balance'
      ? 'Trial Balance'
      : activeTab === 'pnl'
        ? 'Statement of Profit & Loss'
        : activeTab === 'balance-sheet'
          ? 'Balance Sheet'
          : activeTab === 'cash-flow'
            ? 'Statement of Cash Flows (Direct)'
            : 'VAT / Tax Control Summary';

  return (
    <div className="animate-lz-fade space-y-6">
      <div className="no-print">
        <PageHeader
          title={reportTitle}
          description={`${org.name} · Derived strictly from posted general ledger entries (${org.baseCurrency}). Click any account row to drill down into the General Ledger.`}
          meta={
            <span
              className={`font-mono font-semibold ${
                statusCheck.ok ? 'text-k-pos' : 'text-k-neg'
              }`}
            >
              {statusCheck.text}
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-k-border bg-k-surface px-3.5 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(`${org.id}-trial-balance.csv`, trialBalanceToCsv(trialBalance))
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export TB CSV
              </button>
            </div>
          }
        />

        {/* Report Switcher & Date Range Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-k-border pb-3">
          <div className="flex flex-wrap items-center gap-5">
            {(
              [
                ['trial-balance', 'Trial Balance'],
                ['pnl', 'Profit & Loss'],
                ['balance-sheet', 'Balance Sheet'],
                ['cash-flow', 'Cash Flow'],
                ['tax-summary', 'VAT / Tax Summary'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTab(id)}
                className={`pb-3 -mb-[13px] text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === id
                    ? 'border-k-accent text-k-ink'
                    : 'border-transparent text-k-ink-muted hover:text-k-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {showRange && (
              <label className="flex items-center gap-1.5 text-k-ink-2">
                <span>From</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-xl border border-k-border bg-k-surface px-2.5 py-1.5 font-mono text-xs text-k-ink focus:border-k-accent focus:outline-none"
                />
              </label>
            )}
            <label className="flex items-center gap-1.5 text-k-ink-2">
              <span>{showRange ? 'To' : 'As of'}</span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="rounded-xl border border-k-border bg-k-surface px-2.5 py-1.5 font-mono text-xs text-k-ink focus:border-k-accent focus:outline-none"
              />
            </label>
            {(fromDate || asOfDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setAsOfDate('');
                }}
                className="text-k-ink-muted underline underline-offset-4 hover:text-k-ink"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Printable Report Surface */}
      <div className="print-report rounded-2xl border border-k-border bg-k-surface p-6 sm:p-8 space-y-6 k-card-shadow">
        <div className="hidden print:flex items-center justify-between gap-4 border-b border-k-border-strong pb-4">
          <div>
            <div className="text-lg font-bold text-k-ink">{org.name}</div>
            <div className="text-sm text-k-ink-2">
              {reportTitle} · {org.baseCurrency} · {asOfDate ? `As of ${formatZaDate(asOfDate)}` : 'All posted periods'}
            </div>
          </div>
          <div className="flex items-center gap-2.5 text-right">
            <div>
              <div className="text-xs font-bold tracking-[0.08em] text-k-ink">FOLD</div>
              <div className="text-[10px] text-k-ink-muted">Know where the business stands.</div>
            </div>
            <FoldMark size={24} variant="cobalt" />
          </div>
        </div>

        {/* Trial Balance */}
        {activeTab === 'trial-balance' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border-strong text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-3 pr-4">Code</th>
                  <th className="py-3 pr-4">Account</th>
                  <th className="py-3 pr-4">Type</th>
                  <th className="py-3 px-4 text-right">Debit Turnover</th>
                  <th className="py-3 px-4 text-right">Credit Turnover</th>
                  <th className="py-3 px-4 text-right">Closing Debit</th>
                  <th className="py-3 pl-4 text-right">Closing Credit</th>
                </tr>
              </thead>
              <tbody>
                {trialBalance.rows.map((row) => (
                  <tr
                    key={row.account.code}
                    tabIndex={0}
                    onClick={() => onDrillAccount(row.account.code)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onDrillAccount(row.account.code);
                      }
                    }}
                    className="border-b border-k-border-subtle hover:bg-k-surface-alt focus-visible:bg-k-surface-alt cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-4 fig-code font-medium text-k-ink">
                      {row.account.code}
                    </td>
                    <td className="py-3 pr-4 text-sm text-k-ink underline-offset-4 hover:underline">
                      {row.account.name}
                    </td>
                    <td className="py-3 pr-4 text-xs text-k-ink-muted">{row.account.type}</td>
                    <td className="py-3 px-4 text-right fig-table text-k-ink-muted whitespace-nowrap">
                      {row.debitTurnoverCents > 0 ? formatZar(row.debitTurnoverCents) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right fig-table text-k-ink-muted whitespace-nowrap">
                      {row.creditTurnoverCents > 0 ? formatZar(row.creditTurnoverCents) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right fig-table font-medium text-k-ink whitespace-nowrap">
                      {row.closingDebitCents > 0 ? formatZar(row.closingDebitCents) : '—'}
                    </td>
                    <td className="py-3 pl-4 text-right fig-table font-medium text-k-ink whitespace-nowrap">
                      {row.closingCreditCents > 0 ? formatZar(row.closingCreditCents) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-k-border-strong double-rule-bottom text-xs font-semibold text-k-ink bg-k-surface-alt">
                  <td colSpan={3} className="py-3.5 pl-1">
                    Totals
                  </td>
                  <td className="py-3.5 px-4 text-right fig-table font-semibold whitespace-nowrap text-k-ink-2">
                    {formatZar(trialBalance.totalDebitTurnoverCents)}
                  </td>
                  <td className="py-3.5 px-4 text-right fig-table font-semibold whitespace-nowrap text-k-ink-2">
                    {formatZar(trialBalance.totalCreditTurnoverCents)}
                  </td>
                  <td className="py-3.5 px-4 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(trialBalance.totalClosingDebitCents)}
                  </td>
                  <td className="py-3.5 pl-4 text-right fig-table font-semibold whitespace-nowrap">
                    {formatZar(trialBalance.totalClosingCreditCents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Profit & Loss */}
        {activeTab === 'pnl' && (
          <div className="max-w-3xl space-y-8">
            <StatementSection
              title="Revenue"
              lines={pnl.revenue}
              totalLabel="Total Revenue"
              totalCents={pnl.totalRevenueCents}
              emptyText="No posted revenue in this period."
              onDrillAccount={onDrillAccount}
            />
            <StatementSection
              title="Operating Expenses"
              lines={pnl.expenses}
              totalLabel="Total Operating Expenses"
              totalCents={pnl.totalExpensesCents}
              emptyText="No posted expenses in this period."
              onDrillAccount={onDrillAccount}
            />
            <div className="flex items-center justify-between border-t border-k-border-strong double-rule-bottom py-4 text-base font-semibold text-k-ink">
              <span>Net Profit / (Loss)</span>
              <span
                className={`font-mono tabular-nums ${
                  pnl.netProfitCents > 0
                    ? 'text-k-pos'
                    : pnl.netProfitCents < 0
                      ? 'text-k-neg'
                      : 'text-k-ink'
                }`}
              >
                {formatZar(pnl.netProfitCents, { parensForNegative: true })}
              </span>
            </div>
          </div>
        )}

        {/* Balance Sheet */}
        {activeTab === 'balance-sheet' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
            <StatementSection
              title="Assets"
              lines={balanceSheet.assets}
              totalLabel="Total Assets"
              totalCents={balanceSheet.totalAssetsCents}
              doubleRule
              emptyText="No asset balances recorded."
              onDrillAccount={onDrillAccount}
            />
            <div className="space-y-8">
              <StatementSection
                title="Liabilities"
                lines={balanceSheet.liabilities}
                totalLabel="Total Liabilities"
                totalCents={balanceSheet.totalLiabilitiesCents}
                emptyText="No liability balances recorded."
                onDrillAccount={onDrillAccount}
              />
              <StatementSection
                title="Equity"
                lines={balanceSheet.equity}
                totalLabel="Total Equity"
                totalCents={balanceSheet.totalEquityCents}
                emptyText="No equity balances recorded."
                onDrillAccount={onDrillAccount}
              />
              <div className="flex items-center justify-between border-t border-k-border-strong double-rule-bottom py-3.5 text-sm font-semibold text-k-ink">
                <span>Total Liabilities &amp; Equity</span>
                <span className="font-mono tabular-nums">
                  {formatZar(balanceSheet.liabilitiesPlusEquityCents)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Cash Flow Statement */}
        {activeTab === 'cash-flow' && (
          <div className="max-w-3xl space-y-8">
            <CashFlowSection
              title="Operating Activities"
              lines={cashFlow.operating}
              totalLabel="Net Cash from Operating Activities"
              totalCents={cashFlow.operatingTotalCents}
            />
            <CashFlowSection
              title="Investing Activities"
              lines={cashFlow.investing}
              totalLabel="Net Cash from Investing Activities"
              totalCents={cashFlow.investingTotalCents}
            />
            <CashFlowSection
              title="Financing Activities"
              lines={cashFlow.financing}
              totalLabel="Net Cash from Financing Activities"
              totalCents={cashFlow.financingTotalCents}
            />
            <div className="space-y-2 border-t border-k-border-strong double-rule-bottom py-4 text-sm">
              <div className="flex justify-between text-k-ink-2">
                <span>Opening Cash Balance</span>
                <span className="font-mono tabular-nums">{formatZar(cashFlow.openingCashCents)}</span>
              </div>
              <div className="flex justify-between text-k-ink-2">
                <span>Net Change in Cash</span>
                <span className="font-mono tabular-nums">
                  {formatZar(cashFlow.netCashChangeCents, { showPlus: true })}
                </span>
              </div>
              <div className="flex justify-between pt-2 text-base font-semibold text-k-ink">
                <span>Closing Cash Balance</span>
                <span className="font-mono tabular-nums">{formatZar(cashFlow.closingCashCents)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Tax / VAT Summary */}
        {activeTab === 'tax-summary' && (
          <div className="space-y-4">
            <p className="text-xs text-k-ink-muted max-w-2xl leading-relaxed">
              Derived strictly from posted Tax Control ledger entries tagged with configurable TaxCodes.
              Confirm formal filing obligations with a registered South African tax practitioner before submitting returns to SARS.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-k-border-strong text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                    <th className="py-3 pr-4">Tax Code</th>
                    <th className="py-3 pr-4">Description</th>
                    <th className="py-3 pr-4 text-right">Rate</th>
                    <th className="py-3 px-4 text-right">Output Tax (CR)</th>
                    <th className="py-3 px-4 text-right">Input Tax (DR)</th>
                    <th className="py-3 pl-4 text-right">Net Payable / (Refund)</th>
                  </tr>
                </thead>
                <tbody>
                  {taxSummary.rows.map((row) => (
                    <tr key={row.taxCode.id} className="border-b border-k-border-subtle">
                      <td className="py-3 pr-4 fig-code font-medium text-k-ink">
                        {row.taxCode.code}
                      </td>
                      <td className="py-3 pr-4 text-sm text-k-ink">{row.taxCode.name}</td>
                      <td className="py-3 pr-4 text-right fig-table text-k-ink-2">
                        {(row.taxCode.rateBps / 100).toFixed(2)}%
                      </td>
                      <td className="py-3 px-4 text-right fig-table text-k-ink">
                        {formatZar(row.outputTaxCents)}
                      </td>
                      <td className="py-3 px-4 text-right fig-table text-k-ink">
                        {formatZar(row.inputTaxCents)}
                      </td>
                      <td className="py-3 pl-4 text-right fig-table font-medium text-k-ink">
                        {formatZar(row.netTaxCents, { parensForNegative: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-k-border-strong double-rule-bottom text-xs font-semibold text-k-ink bg-k-surface-alt">
                    <td colSpan={3} className="py-3.5 pl-1">
                      Totals
                    </td>
                    <td className="py-3.5 px-4 text-right fig-table font-semibold">
                      {formatZar(taxSummary.totalOutputTaxCents)}
                    </td>
                    <td className="py-3.5 px-4 text-right fig-table font-semibold">
                      {formatZar(taxSummary.totalInputTaxCents)}
                    </td>
                    <td className="py-3.5 pl-4 text-right fig-table font-semibold">
                      {formatZar(taxSummary.netTaxPayableCents, { parensForNegative: true })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StatementSection({
  title,
  lines,
  totalLabel,
  totalCents,
  doubleRule = false,
  emptyText,
  onDrillAccount,
}: {
  title: string;
  lines: readonly { accountCode: string; accountName: string; amountCents: number }[];
  totalLabel: string;
  totalCents: number;
  doubleRule?: boolean;
  emptyText: string;
  onDrillAccount: (code: string) => void;
}) {
  return (
    <div>
      <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted pb-2 border-b border-k-border">
        {title}
      </h3>
      {lines.length === 0 ? (
        <div className="py-4 text-xs text-k-ink-muted">{emptyText}</div>
      ) : (
        <div className="divide-y divide-k-border-subtle">
          {lines.map((line) => (
            <button
              key={line.accountCode}
              type="button"
              onClick={() => onDrillAccount(line.accountCode)}
              className="flex w-full items-center justify-between py-2.5 text-sm hover:bg-k-surface-alt transition-colors text-left px-1"
            >
              <div className="flex items-baseline gap-3 min-w-0">
                <span className="font-mono text-xs text-k-ink-muted w-10 shrink-0">
                  {line.accountCode}
                </span>
                <span className="text-k-ink truncate">{line.accountName}</span>
              </div>
              <span className="font-mono text-xs text-k-ink tabular-nums whitespace-nowrap pl-4">
                {formatZar(line.amountCents, { parensForNegative: true })}
              </span>
            </button>
          ))}
        </div>
      )}
      <div
        className={`flex items-center justify-between border-t border-k-border-strong py-3 text-sm font-semibold text-k-ink ${
          doubleRule ? 'double-rule-bottom' : ''
        }`}
      >
        <span>{totalLabel}</span>
        <span className="font-mono tabular-nums">
          {formatZar(totalCents, { parensForNegative: true })}
        </span>
      </div>
    </div>
  );
}

function CashFlowSection({
  title,
  lines,
  totalLabel,
  totalCents,
}: {
  title: string;
  lines: readonly { label: string; journalRef: string; date: string; amountCents: number }[];
  totalLabel: string;
  totalCents: number;
}) {
  return (
    <div>
      <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted pb-2 border-b border-k-border">
        {title}
      </h3>
      {lines.length === 0 ? (
        <div className="py-4 text-xs text-k-ink-muted">No cash movements in this category.</div>
      ) : (
        <div className="divide-y divide-k-border-subtle">
          {lines.map((line, i) => (
            <div
              key={`${line.journalRef}-${line.amountCents}-${i}`}
              className="flex items-center justify-between py-2.5 text-sm gap-4"
            >
              <div className="min-w-0">
                <div className="text-k-ink truncate">{line.label}</div>
                <div className="text-[11px] font-mono text-k-ink-muted">
                  {line.journalRef} · {formatZaDate(line.date)}
                </div>
              </div>
              <span className="font-mono text-xs text-k-ink tabular-nums whitespace-nowrap">
                {formatZar(line.amountCents, { showPlus: true })}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between border-t border-k-border-strong py-3 text-sm font-semibold text-k-ink">
        <span>{totalLabel}</span>
        <span className="font-mono tabular-nums">
          {formatZar(totalCents, { showPlus: true })}
        </span>
      </div>
    </div>
  );
}
