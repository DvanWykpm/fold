/**
 * Ledger-Derived Financial Reports — Single Source of Financial Truth.
 *
 * Every report strictly aggregates posted + reversed JournalEntry lines belonging
 * to the specified `organisationId`. Operational documents are never read directly
 * to compute financial statement balances.
 */

import type {
  Account,
  Cents,
  IsoDate,
  PlatformState,
  TaxCode,
} from '../domain/entities.ts';
import { getOrgAccounts } from './posting.ts';

export interface AccountBalanceRow {
  account: Account;
  debitTurnoverCents: Cents;
  creditTurnoverCents: Cents;
  signedBalanceCents: Cents; // positive in account's normal balance direction
  closingDebitCents: Cents;
  closingCreditCents: Cents;
}

export function aggregateAccountBalances(
  state: PlatformState,
  organisationId: string,
  opts?: { fromDate?: IsoDate; toDate?: IsoDate },
): AccountBalanceRow[] {
  const accounts = getOrgAccounts(state, organisationId);
  const buckets = new Map<string, { dr: Cents; cr: Cents }>();
  for (const a of accounts) {
    buckets.set(a.code, { dr: 0, cr: 0 });
  }

  for (const journal of state.journals) {
    if (journal.organisationId !== organisationId) continue;
    if (journal.status === 'DRAFT') continue;
    if (opts?.fromDate && journal.date < opts.fromDate) continue;
    if (opts?.toDate && journal.date > opts.toDate) continue;

    for (const entry of journal.entries) {
      const bucket = buckets.get(entry.accountCode);
      if (!bucket) continue;
      bucket.dr += entry.debitCents;
      bucket.cr += entry.creditCents;
    }
  }

  return accounts.map((account) => {
    const { dr, cr } = buckets.get(account.code)!;
    const rawNet = dr - cr;
    return {
      account,
      debitTurnoverCents: dr,
      creditTurnoverCents: cr,
      signedBalanceCents: account.normalBalance === 'DEBIT' ? rawNet : -rawNet,
      closingDebitCents: rawNet > 0 ? rawNet : 0,
      closingCreditCents: rawNet < 0 ? -rawNet : 0,
    };
  });
}

/* 1. Trial Balance */
export interface TrialBalanceReport {
  organisationId: string;
  asOfDate?: IsoDate;
  rows: AccountBalanceRow[];
  totalDebitTurnoverCents: Cents;
  totalCreditTurnoverCents: Cents;
  totalClosingDebitCents: Cents;
  totalClosingCreditCents: Cents;
  differenceCents: Cents;
  isBalanced: boolean;
}

export function computeTrialBalance(
  state: PlatformState,
  organisationId: string,
  asOfDate?: IsoDate,
): TrialBalanceReport {
  const rows = aggregateAccountBalances(state, organisationId, { toDate: asOfDate }).filter(
    (r) => r.debitTurnoverCents > 0 || r.creditTurnoverCents > 0,
  );

  let totalDebitTurnoverCents = 0;
  let totalCreditTurnoverCents = 0;
  let totalClosingDebitCents = 0;
  let totalClosingCreditCents = 0;

  for (const r of rows) {
    totalDebitTurnoverCents += r.debitTurnoverCents;
    totalCreditTurnoverCents += r.creditTurnoverCents;
    totalClosingDebitCents += r.closingDebitCents;
    totalClosingCreditCents += r.closingCreditCents;
  }

  const differenceCents = totalClosingDebitCents - totalClosingCreditCents;
  return {
    organisationId,
    asOfDate,
    rows,
    totalDebitTurnoverCents,
    totalCreditTurnoverCents,
    totalClosingDebitCents,
    totalClosingCreditCents,
    differenceCents,
    isBalanced: differenceCents === 0 && totalDebitTurnoverCents === totalCreditTurnoverCents,
  };
}

/* 2. Profit & Loss */
export interface ReportLine {
  accountCode: string;
  accountName: string;
  amountCents: Cents;
}

export interface ProfitAndLossReport {
  organisationId: string;
  fromDate?: IsoDate;
  toDate?: IsoDate;
  revenue: ReportLine[];
  expenses: ReportLine[];
  totalRevenueCents: Cents;
  totalExpensesCents: Cents;
  netProfitCents: Cents;
}

export function computeProfitAndLoss(
  state: PlatformState,
  organisationId: string,
  fromDate?: IsoDate,
  toDate?: IsoDate,
): ProfitAndLossReport {
  const agg = aggregateAccountBalances(state, organisationId, { fromDate, toDate });
  const revenue: ReportLine[] = [];
  const expenses: ReportLine[] = [];
  let totalRevenueCents = 0;
  let totalExpensesCents = 0;

  for (const r of agg) {
    if (r.account.type === 'REVENUE' && r.signedBalanceCents !== 0) {
      revenue.push({
        accountCode: r.account.code,
        accountName: r.account.name,
        amountCents: r.signedBalanceCents,
      });
      totalRevenueCents += r.signedBalanceCents;
    } else if (r.account.type === 'EXPENSE' && r.signedBalanceCents !== 0) {
      expenses.push({
        accountCode: r.account.code,
        accountName: r.account.name,
        amountCents: r.signedBalanceCents,
      });
      totalExpensesCents += r.signedBalanceCents;
    }
  }

  return {
    organisationId,
    fromDate,
    toDate,
    revenue,
    expenses,
    totalRevenueCents,
    totalExpensesCents,
    netProfitCents: totalRevenueCents - totalExpensesCents,
  };
}

/* 3. Balance Sheet */
export interface BalanceSheetReport {
  organisationId: string;
  asOfDate?: IsoDate;
  assets: ReportLine[];
  liabilities: ReportLine[];
  equity: ReportLine[];
  currentYearEarningsCents: Cents;
  totalAssetsCents: Cents;
  totalLiabilitiesCents: Cents;
  totalEquityCents: Cents;
  liabilitiesPlusEquityCents: Cents;
  differenceCents: Cents;
  isBalanced: boolean;
}

export function computeBalanceSheet(
  state: PlatformState,
  organisationId: string,
  asOfDate?: IsoDate,
): BalanceSheetReport {
  const agg = aggregateAccountBalances(state, organisationId, { toDate: asOfDate });
  const pnl = computeProfitAndLoss(state, organisationId, undefined, asOfDate);

  const assets: ReportLine[] = [];
  const liabilities: ReportLine[] = [];
  const equity: ReportLine[] = [];

  let totalAssetsCents = 0;
  let totalLiabilitiesCents = 0;
  let totalEquityCents = 0;

  for (const r of agg) {
    if (r.account.type === 'ASSET' && (r.signedBalanceCents !== 0 || r.debitTurnoverCents > 0)) {
      assets.push({
        accountCode: r.account.code,
        accountName: r.account.name,
        amountCents: r.signedBalanceCents,
      });
      totalAssetsCents += r.signedBalanceCents;
    } else if (r.account.type === 'LIABILITY' && (r.signedBalanceCents !== 0 || r.creditTurnoverCents > 0)) {
      liabilities.push({
        accountCode: r.account.code,
        accountName: r.account.name,
        amountCents: r.signedBalanceCents,
      });
      totalLiabilitiesCents += r.signedBalanceCents;
    } else if (r.account.type === 'EQUITY' && r.signedBalanceCents !== 0) {
      equity.push({
        accountCode: r.account.code,
        accountName: r.account.name,
        amountCents: r.signedBalanceCents,
      });
      totalEquityCents += r.signedBalanceCents;
    }
  }

  equity.push({
    accountCode: '3900',
    accountName: 'Current Year Earnings (YTD)',
    amountCents: pnl.netProfitCents,
  });
  totalEquityCents += pnl.netProfitCents;

  const liabilitiesPlusEquityCents = totalLiabilitiesCents + totalEquityCents;
  const differenceCents = totalAssetsCents - liabilitiesPlusEquityCents;

  return {
    organisationId,
    asOfDate,
    assets,
    liabilities,
    equity,
    currentYearEarningsCents: pnl.netProfitCents,
    totalAssetsCents,
    totalLiabilitiesCents,
    totalEquityCents,
    liabilitiesPlusEquityCents,
    differenceCents,
    isBalanced: differenceCents === 0,
  };
}

/* 4. Cash Flow Statement (Direct Method derived from cash ledger movements) */
export interface CashFlowLine {
  label: string;
  journalRef: string;
  date: IsoDate;
  amountCents: Cents;
}

export interface CashFlowReport {
  organisationId: string;
  fromDate?: IsoDate;
  toDate?: IsoDate;
  operating: CashFlowLine[];
  investing: CashFlowLine[];
  financing: CashFlowLine[];
  operatingTotalCents: Cents;
  investingTotalCents: Cents;
  financingTotalCents: Cents;
  netCashChangeCents: Cents;
  openingCashCents: Cents;
  closingCashCents: Cents;
}

export function computeCashFlowStatement(
  state: PlatformState,
  organisationId: string,
  fromDate?: IsoDate,
  toDate?: IsoDate,
): CashFlowReport {
  const accounts = getOrgAccounts(state, organisationId);
  const accountMap = new Map(accounts.map((a) => [a.code, a]));
  const cashCodes = new Set(accounts.filter((a) => a.cashFlowCategory === 'CASH').map((a) => a.code));

  const operating: CashFlowLine[] = [];
  const investing: CashFlowLine[] = [];
  const financing: CashFlowLine[] = [];

  let openingCashCents = 0;

  for (const journal of state.journals) {
    if (journal.organisationId !== organisationId) continue;
    if (journal.status === 'DRAFT') continue;
    if (toDate && journal.date > toDate) continue;

    let cashDelta = 0;
    for (const e of journal.entries) {
      if (cashCodes.has(e.accountCode)) {
        cashDelta += e.debitCents - e.creditCents;
      }
    }
    if (cashDelta === 0) continue;

    if (fromDate && journal.date < fromDate) {
      openingCashCents += cashDelta;
      continue;
    }

    // Classify using the primary non-cash offset account.
    const nonCashEntries = journal.entries.filter((e) => !cashCodes.has(e.accountCode));
    let category: 'OPERATING' | 'INVESTING' | 'FINANCING' = 'OPERATING';
    if (nonCashEntries.length > 0) {
      const primary = nonCashEntries.reduce((best, cur) =>
        cur.debitCents + cur.creditCents > best.debitCents + best.creditCents ? cur : best,
      );
      const offsetAcc = accountMap.get(primary.accountCode);
      if (offsetAcc?.cashFlowCategory === 'INVESTING') category = 'INVESTING';
      else if (offsetAcc?.cashFlowCategory === 'FINANCING') category = 'FINANCING';
    }

    const line: CashFlowLine = {
      label: journal.memo,
      journalRef: journal.reference,
      date: journal.date,
      amountCents: cashDelta,
    };
    if (category === 'INVESTING') investing.push(line);
    else if (category === 'FINANCING') financing.push(line);
    else operating.push(line);
  }

  const operatingTotalCents = operating.reduce((s, l) => s + l.amountCents, 0);
  const investingTotalCents = investing.reduce((s, l) => s + l.amountCents, 0);
  const financingTotalCents = financing.reduce((s, l) => s + l.amountCents, 0);
  const netCashChangeCents = operatingTotalCents + investingTotalCents + financingTotalCents;

  return {
    organisationId,
    fromDate,
    toDate,
    operating,
    investing,
    financing,
    operatingTotalCents,
    investingTotalCents,
    financingTotalCents,
    netCashChangeCents,
    openingCashCents,
    closingCashCents: openingCashCents + netCashChangeCents,
  };
}

/* 5. Tax / VAT Return Summary (derived from ledger VAT control lines & TaxCodes) */
export interface TaxSummaryRow {
  taxCode: TaxCode;
  outputTaxCents: Cents; // credited to tax control (sales / invoices minus credit notes)
  inputTaxCents: Cents; // debited to tax control (purchases / bills / expenses)
  netTaxCents: Cents; // output - input (> 0 payable to tax authority, < 0 refundable)
}

export interface TaxSummaryReport {
  organisationId: string;
  fromDate?: IsoDate;
  toDate?: IsoDate;
  rows: TaxSummaryRow[];
  totalOutputTaxCents: Cents;
  totalInputTaxCents: Cents;
  netTaxPayableCents: Cents;
}

export function computeTaxSummary(
  state: PlatformState,
  organisationId: string,
  fromDate?: IsoDate,
  toDate?: IsoDate,
): TaxSummaryReport {
  const taxCodes = state.taxCodes.filter((tc) => tc.organisationId === organisationId);
  const controlCodes = new Set(taxCodes.map((tc) => tc.taxControlAccountCode));
  const buckets = new Map<string, { output: Cents; input: Cents }>();

  for (const tc of taxCodes) {
    buckets.set(tc.id, { output: 0, input: 0 });
  }

  const journalById = new Map(state.journals.map((j) => [j.id, j]));
  const resolveEffectiveSourceType = (journalId: string) => {
    const visited = new Set<string>();
    let current = journalById.get(journalId);
    while (current && current.sourceType === 'REVERSAL' && current.reversesJournalId && !visited.has(current.id)) {
      visited.add(current.id);
      current = journalById.get(current.reversesJournalId);
    }
    return current?.sourceType;
  };

  for (const journal of state.journals) {
    if (journal.organisationId !== organisationId) continue;
    if (journal.status === 'DRAFT') continue;
    if (fromDate && journal.date < fromDate) continue;
    if (toDate && journal.date > toDate) continue;

    const effectiveSource = resolveEffectiveSourceType(journal.id);

    for (const entry of journal.entries) {
      if (!controlCodes.has(entry.accountCode)) continue;
      if (!entry.taxCodeId) continue;
      const bucket = buckets.get(entry.taxCodeId);
      if (!bucket) continue;

      if (effectiveSource === 'INVOICE' || effectiveSource === 'CREDIT_NOTE' || effectiveSource === 'BANK_RECEIPT') {
        bucket.output += entry.creditCents - entry.debitCents;
      } else if (effectiveSource === 'BILL' || effectiveSource === 'EXPENSE' || effectiveSource === 'BANK_EXPENSE') {
        bucket.input += entry.debitCents - entry.creditCents;
      } else {
        bucket.output += entry.creditCents;
        bucket.input += entry.debitCents;
      }
    }
  }

  const rows: TaxSummaryRow[] = taxCodes.map((tc) => {
    const b = buckets.get(tc.id)!;
    return {
      taxCode: tc,
      outputTaxCents: b.output,
      inputTaxCents: b.input,
      netTaxCents: b.output - b.input,
    };
  });

  const totalOutputTaxCents = rows.reduce((s, r) => s + r.outputTaxCents, 0);
  const totalInputTaxCents = rows.reduce((s, r) => s + r.inputTaxCents, 0);

  return {
    organisationId,
    fromDate,
    toDate,
    rows,
    totalOutputTaxCents,
    totalInputTaxCents,
    netTaxPayableCents: totalOutputTaxCents - totalInputTaxCents,
  };
}

/* Dashboard KPI Aggregation */
export interface DashboardMetrics {
  cashCents: Cents;
  accountsReceivableCents: Cents;
  accountsPayableCents: Cents;
  vatControlCents: Cents;
  netProfitYtdCents: Cents;
  revenueYtdCents: Cents;
  expensesYtdCents: Cents;
  netCashChangeCents: Cents;
  isBalanced: boolean;
  differenceCents: Cents;
  unreconciledBankCount: number;
  openInvoiceCount: number;
  openBillCount: number;
  draftDocumentCount: number;
}

export function computeDashboardMetrics(
  state: PlatformState,
  organisationId: string,
): DashboardMetrics {
  const agg = aggregateAccountBalances(state, organisationId);
  const byCode = new Map(agg.map((r) => [r.account.code, r.signedBalanceCents]));
  const pnl = computeProfitAndLoss(state, organisationId);
  const bs = computeBalanceSheet(state, organisationId);
  const cf = computeCashFlowStatement(state, organisationId);

  const orgInvoices = state.invoices.filter((i) => i.organisationId === organisationId);
  const orgBills = state.bills.filter((b) => b.organisationId === organisationId);

  const cashCents = agg
    .filter((r) => r.account.cashFlowCategory === 'CASH')
    .reduce((sum, r) => sum + r.signedBalanceCents, 0);

  return {
    cashCents,
    accountsReceivableCents: byCode.get('1200') ?? 0,
    accountsPayableCents: byCode.get('2000') ?? 0,
    vatControlCents: byCode.get('2200') ?? 0,
    netProfitYtdCents: pnl.netProfitCents,
    revenueYtdCents: pnl.totalRevenueCents,
    expensesYtdCents: pnl.totalExpensesCents,
    netCashChangeCents: cf.netCashChangeCents,
    isBalanced: bs.isBalanced,
    differenceCents: bs.differenceCents,
    unreconciledBankCount: state.bankTransactions.filter(
      (t) => t.organisationId === organisationId && t.status === 'UNRECONCILED',
    ).length,
    openInvoiceCount: orgInvoices.filter(
      (i) => i.kind === 'INVOICE' && (i.status === 'POSTED' || i.status === 'PARTIALLY_PAID'),
    ).length,
    openBillCount: orgBills.filter(
      (b) => b.kind === 'BILL' && (b.status === 'POSTED' || b.status === 'PARTIALLY_PAID'),
    ).length,
    draftDocumentCount:
      orgInvoices.filter((i) => i.status === 'DRAFT' || i.status === 'SUBMITTED' || i.status === 'APPROVED').length +
      orgBills.filter((b) => b.status === 'DRAFT' || b.status === 'SUBMITTED' || b.status === 'APPROVED').length,
  };
}

/* CSV Serialization Helpers */
export function escapeCsvCell(value: string | number): string {
  const s = String(value);
  const isFormula =
    /^[=+@\t\r]/.test(s) || (s.startsWith('-') && !/^-\d+(?:\.\d+)?$/.test(s));
  const safe = isFormula ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function trialBalanceToCsv(report: TrialBalanceReport): string {
  const lines = ['Code,Account,Type,Debit Turnover (ZAR),Credit Turnover (ZAR),Closing Debit (ZAR),Closing Credit (ZAR)'];
  for (const r of report.rows) {
    lines.push(
      [
        r.account.code,
        escapeCsvCell(r.account.name),
        r.account.type,
        (r.debitTurnoverCents / 100).toFixed(2),
        (r.creditTurnoverCents / 100).toFixed(2),
        (r.closingDebitCents / 100).toFixed(2),
        (r.closingCreditCents / 100).toFixed(2),
      ].join(','),
    );
  }
  lines.push(
    [
      '',
      'Totals',
      '',
      (report.totalDebitTurnoverCents / 100).toFixed(2),
      (report.totalCreditTurnoverCents / 100).toFixed(2),
      (report.totalClosingDebitCents / 100).toFixed(2),
      (report.totalClosingCreditCents / 100).toFixed(2),
    ].join(','),
  );
  return lines.join('\n');
}

export function journalsToCsv(state: PlatformState, organisationId: string): string {
  const lines = ['Journal,Date,Status,Source,Account Code,Description,Debit (ZAR),Credit (ZAR)'];
  for (const j of state.journals) {
    if (j.organisationId !== organisationId) continue;
    for (const e of j.entries) {
      lines.push(
        [
          j.reference,
          j.date,
          j.status,
          j.sourceType,
          e.accountCode,
          escapeCsvCell(e.description),
          (e.debitCents / 100).toFixed(2),
          (e.creditCents / 100).toFixed(2),
        ].join(','),
      );
    }
  }
  return lines.join('\n');
}
