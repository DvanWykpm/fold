/**
 * Deterministic Automated Test Suite — FOLD Accounting Foundation
 * Run with: npm test (tsx --test tests/accounting.test.ts)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBalanceSheet,
  computeCashFlowStatement,
  computeDashboardMetrics,
  computeProfitAndLoss,
  computeTaxSummary,
  computeTrialBalance,
  formatZaDate,
  formatZar,
  journalsToCsv,
  multiplyQuantityCents,
  parseZarToCents,
  postJournal,
  splitTaxAmount,
  trialBalanceToCsv,
} from '../src/accounting/index.ts';
import {
  APEX_ORG_ID,
  APEX_USER_ID,
  CAPE_ORG_ID,
  CAPE_USER_ID,
  SAMPLE_BANK_CSV_IMPORT,
  createBill,
  createInvoice,
  createTaxCode,
  getOrgAuditLogs,
  importBankCsv,
  issueCreditNoteForInvoice,
  matchBankTransactionToDocument,
  postInvoiceToLedger,
  recordDirectExpense,
  recordPayment,
  reverseJournalWithAudit,
  setFinancialPeriodStatus,
  transitionInvoiceLifecycle,
} from '../src/application/index.ts';
import { DomainError } from '../src/domain/entities.ts';
import { getScopedOrgSnapshot } from '../src/infrastructure/index.ts';

test('1. Decimal-safe money parsing, multiplication, and ZAR/date formatting', () => {
  assert.equal(parseZarToCents('R 28,750.00'), 2875000);
  assert.equal(parseZarToCents('-1150.5'), -115050);
  assert.equal(parseZarToCents('0.14'), 14);
  assert.equal(multiplyQuantityCents(3, 3333), 9999);
  assert.equal(multiplyQuantityCents(1.5, 1000), 1500);
  assert.equal(formatZar(10000000), 'R 100,000.00');
  assert.equal(formatZar(-115000), '-R 1,150.00');
  assert.equal(formatZaDate('2026-03-05'), '05 Mar 2026');
});

test('2. Balanced journal entry posts immutably and advances ledgerVersion', () => {
  const seed = createInitialSeed();
  const initialVersion = getOrg(seed, APEX_ORG_ID).ledgerVersion;

  const res = postJournal(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-20',
    memo: 'Office equipment purchase on account',
    sourceType: 'MANUAL',
    expectedLedgerVersion: initialVersion,
    entries: [
      { accountCode: '1500', description: 'Scanner hardware', debitCents: 1200000, creditCents: 0 },
      { accountCode: '2000', description: 'Equipment vendor payable', debitCents: 0, creditCents: 1200000 },
    ],
  });

  assert.equal(res.deduplicated, false);
  assert.equal(res.journal.status, 'POSTED');
  assert.equal(res.journal.totalDebitCents, 1200000);
  assert.equal(res.journal.totalCreditCents, 1200000);
  assert.equal(getOrg(res.state, APEX_ORG_ID).ledgerVersion, initialVersion + 1);
  assert.equal(computeBalanceSheet(res.state, APEX_ORG_ID).isBalanced, true);
});

test('3. Unbalanced, negative, and dual-sided journal entries are rejected', () => {
  const seed = createInitialSeed();

  assert.throws(
    () =>
      postJournal(seed, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        date: '2026-03-20',
        memo: 'Unbalanced test',
        sourceType: 'MANUAL',
        entries: [
          { accountCode: '5000', description: 'Dr', debitCents: 1000, creditCents: 0 },
          { accountCode: '1000', description: 'Cr', debitCents: 0, creditCents: 999 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'JOURNAL_INVALID',
  );

  assert.throws(
    () =>
      postJournal(seed, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        date: '2026-03-20',
        memo: 'Negative test',
        sourceType: 'MANUAL',
        entries: [
          { accountCode: '5000', description: 'Dr', debitCents: -100, creditCents: 0 },
          { accountCode: '1000', description: 'Cr', debitCents: 0, creditCents: -100 },
        ],
      }),
    DomainError,
  );

  assert.throws(
    () =>
      postJournal(seed, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        date: '2026-03-20',
        memo: 'Dual debit/credit test',
        sourceType: 'MANUAL',
        entries: [
          { accountCode: '5000', description: 'Both', debitCents: 100, creditCents: 100 },
          { accountCode: '1000', description: 'Zero', debitCents: 0, creditCents: 0 },
        ],
      }),
    DomainError,
  );
});

test('4. Invoice lifecycle (DRAFT -> SUBMITTED -> APPROVED -> POSTED) generates balanced journal', () => {
  const seed = createInitialSeed();

  const created = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'BrightAlign Ortho',
    issueDate: '2026-03-18',
    dueDate: '2026-04-02',
    taxBasis: 'EXCLUSIVE',
    initialStatus: 'DRAFT',
    lines: [
      {
        description: 'Setup & migration consulting',
        accountCode: '4100',
        quantity: 1,
        unitPriceCents: 1000000, // R 10,000.00 excl -> R 11,500.00 incl
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  assert.equal(created.invoice.status, 'DRAFT');
  assert.equal(created.journal, undefined);
  assert.equal(computeDashboardMetrics(created.state, APEX_ORG_ID).accountsReceivableCents, 0);

  const submitted = transitionInvoiceLifecycle(created.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: created.invoice.id,
    toStatus: 'SUBMITTED',
  });
  assert.equal(submitted.invoice.status, 'SUBMITTED');

  const approved = transitionInvoiceLifecycle(submitted.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: created.invoice.id,
    toStatus: 'APPROVED',
  });
  assert.equal(approved.invoice.status, 'APPROVED');

  const posted = postInvoiceToLedger(approved.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: created.invoice.id,
  });
  assert.equal(posted.invoice.status, 'POSTED');
  assert.equal(posted.invoice.subtotalCents, 1000000);
  assert.equal(posted.invoice.taxTotalCents, 150000);
  assert.equal(posted.invoice.totalCents, 1150000);
  assert.equal(computeDashboardMetrics(posted.state, APEX_ORG_ID).accountsReceivableCents, 1150000);
  assert.equal(computeTrialBalance(posted.state, APEX_ORG_ID).isBalanced, true);
});

test('5. Partial payments and full payment allocation update AR and lifecycle accurately', () => {
  const seed = createInitialSeed();

  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Partial Test Practice',
    issueDate: '2026-03-19',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 1150000, // R 11,500.00
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  const pay1 = recordPayment(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    direction: 'INBOUND',
    date: '2026-03-22',
    allocations: [{ targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 500000 }],
  });

  const invAfter1 = pay1.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(invAfter1.status, 'PARTIALLY_PAID');
  assert.equal(invAfter1.amountPaidCents, 500000);
  assert.equal(computeDashboardMetrics(pay1.state, APEX_ORG_ID).accountsReceivableCents, 650000);

  // Overpayment must fail
  assert.throws(
    () =>
      recordPayment(pay1.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        direction: 'INBOUND',
        date: '2026-03-23',
        allocations: [{ targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 700000 }],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'OVERPAYMENT',
  );

  const pay2 = recordPayment(pay1.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    direction: 'INBOUND',
    date: '2026-03-25',
    allocations: [{ targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 650000 }],
  });
  const invAfter2 = pay2.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(invAfter2.status, 'PAID');
  assert.equal(computeDashboardMetrics(pay2.state, APEX_ORG_ID).accountsReceivableCents, 0);
  assert.equal(computeBalanceSheet(pay2.state, APEX_ORG_ID).isBalanced, true);
});

test('6. Credit note reverses revenue, output VAT, and Accounts Receivable cleanly', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Credit Test Ortho',
    issueDate: '2026-03-19',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Overbilled retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 230000, // R 2,300 incl -> R 2,000 net + R 300 VAT
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  const beforeCn = computeDashboardMetrics(inv.state, APEX_ORG_ID);
  const cn = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-20',
    description: 'Billing adjustment credit note',
  });
  const afterCn = computeDashboardMetrics(cn.state, APEX_ORG_ID);

  assert.equal(cn.creditNote.kind, 'CREDIT_NOTE');
  assert.equal(afterCn.accountsReceivableCents, beforeCn.accountsReceivableCents - 230000);
  assert.equal(afterCn.revenueYtdCents, beforeCn.revenueYtdCents - 200000);
  assert.equal(afterCn.vatControlCents, beforeCn.vatControlCents - 30000);
  assert.equal(computeBalanceSheet(cn.state, APEX_ORG_ID).isBalanced, true);
});

test('7. Journal reversal leaves original lines immutable and nets balance to zero', () => {
  const seed = createInitialSeed();
  const posted = postJournal(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-21',
    memo: 'Erroneous admin accrual',
    sourceType: 'MANUAL',
    entries: [
      { accountCode: '5200', description: 'Error', debitCents: 80000, creditCents: 0 },
      { accountCode: '2000', description: 'Error AP', debitCents: 0, creditCents: 80000 },
    ],
  });

  const rev = reverseJournalWithAudit(posted.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: posted.journal.id,
    date: '2026-03-21',
  });

  const origAfter = rev.state.journals.find((j) => j.id === posted.journal.id)!;
  assert.equal(origAfter.status, 'REVERSED');
  assert.equal(origAfter.entries[0].debitCents, 80000); // untouched!
  assert.equal(rev.reversal.reversesJournalId, origAfter.id);
  assert.equal(rev.reversal.entries[0].creditCents, 80000);
  assert.equal(computeDashboardMetrics(rev.state, APEX_ORG_ID).accountsPayableCents, 115000);

  // Cannot reverse twice
  assert.throws(
    () =>
      reverseJournalWithAudit(rev.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        journalId: posted.journal.id,
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'ALREADY_REVERSED',
  );
});

test('8. Configurable TaxCodes support custom rates and Turnover Tax overrides to 0%', () => {
  const seed = createInitialSeed();
  const custom = createTaxCode(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    code: 'VAT16',
    name: 'Hypothetical 16% Rate',
    ratePercent: 16,
    scope: 'BOTH',
    category: 'STANDARD',
    taxControlAccountCode: '2200',
    effectiveFrom: '2026-03-01',
  });

  const incl = splitTaxAmount(116000, custom.taxCode, 'INCLUSIVE', 'STANDARD_VAT', '2026-03-10');
  assert.equal(incl.netCents, 100000);
  assert.equal(incl.taxCents, 16000);
  assert.equal(incl.grossCents, 116000);

  const excl = splitTaxAmount(100000, custom.taxCode, 'EXCLUSIVE', 'STANDARD_VAT', '2026-03-10');
  assert.equal(excl.netCents, 100000);
  assert.equal(excl.taxCents, 16000);
  assert.equal(excl.grossCents, 116000);

  const turnover = splitTaxAmount(100000, custom.taxCode, 'EXCLUSIVE', 'TURNOVER_TAX', '2026-03-10');
  assert.equal(turnover.taxCents, 0);
  assert.equal(turnover.grossCents, 100000);
});

test('9. Seed dataset produces exact Trial Balance, P&L, Balance Sheet, Cash Flow, and VAT Summary', () => {
  const seed = createInitialSeed();
  const metrics = computeDashboardMetrics(seed, APEX_ORG_ID);
  assert.equal(metrics.cashCents, 12875000);
  assert.equal(metrics.accountsReceivableCents, 0);
  assert.equal(metrics.accountsPayableCents, 115000);
  assert.equal(metrics.vatControlCents, 360000);
  assert.equal(metrics.netProfitYtdCents, 2400000);

  const tb = computeTrialBalance(seed, APEX_ORG_ID);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalClosingDebitCents, 12975000);
  assert.equal(tb.totalClosingCreditCents, 12975000);

  const pnl = computeProfitAndLoss(seed, APEX_ORG_ID);
  assert.equal(pnl.totalRevenueCents, 2500000);
  assert.equal(pnl.totalExpensesCents, 100000);
  assert.equal(pnl.netProfitCents, 2400000);

  const bs = computeBalanceSheet(seed, APEX_ORG_ID);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.totalAssetsCents, 12875000);
  assert.equal(bs.liabilitiesPlusEquityCents, 12875000);

  const cf = computeCashFlowStatement(seed, APEX_ORG_ID);
  assert.equal(cf.financingTotalCents, 10000000);
  assert.equal(cf.operatingTotalCents, 2875000);
  assert.equal(cf.closingCashCents, 12875000);

  const tax = computeTaxSummary(seed, APEX_ORG_ID);
  assert.equal(tax.totalOutputTaxCents, 375000);
  assert.equal(tax.totalInputTaxCents, 15000);
  assert.equal(tax.netTaxPayableCents, 360000);
});

test('10. Idempotency deduplicates repeated journal postings and CSV bank imports', () => {
  const seed = createInitialSeed();
  const cmd = {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-22',
    memo: 'Idempotent expense test',
    sourceType: 'MANUAL' as const,
    idempotencyKey: 'idem-key-123',
    entries: [
      { accountCode: '5300', description: 'Bank fee', debitCents: 15000, creditCents: 0 },
      { accountCode: '1000', description: 'Bank out', debitCents: 0, creditCents: 15000 },
    ],
  };

  const first = postJournal(seed, cmd);
  assert.equal(first.deduplicated, false);
  const second = postJournal(first.state, cmd);
  assert.equal(second.deduplicated, true);
  assert.equal(second.journal.id, first.journal.id);
  assert.equal(second.state.journals.length, first.state.journals.length);

  // Bank CSV import skips FNB-20260312-001 (already imported in seed)
  const imp = importBankCsv(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: SAMPLE_BANK_CSV_IMPORT,
  });
  assert.equal(imp.skippedDuplicateIds.length, 1);
  assert.equal(imp.skippedDuplicateIds[0], 'FNB-20260312-001');
  assert.equal(imp.imported.length, 3);
  assert.equal(imp.errors.length, 0);

  // Re-importing again skips all 4 rows
  const imp2 = importBankCsv(imp.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: SAMPLE_BANK_CSV_IMPORT,
  });
  assert.equal(imp2.imported.length, 0);
  assert.equal(imp2.skippedDuplicateIds.length, 4);
});

test('11. Concurrent posting guard rejects stale expectedLedgerVersion', () => {
  const seed = createInitialSeed();
  const baseVersion = getOrg(seed, APEX_ORG_ID).ledgerVersion;

  const first = postJournal(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-22',
    memo: 'First concurrent write',
    sourceType: 'MANUAL',
    expectedLedgerVersion: baseVersion,
    entries: [
      { accountCode: '5300', description: 'Fee 1', debitCents: 1000, creditCents: 0 },
      { accountCode: '1000', description: 'Cash', debitCents: 0, creditCents: 1000 },
    ],
  });

  assert.throws(
    () =>
      postJournal(first.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        date: '2026-03-22',
        memo: 'Stale concurrent write',
        sourceType: 'MANUAL',
        expectedLedgerVersion: baseVersion,
        entries: [
          { accountCode: '5300', description: 'Fee 2', debitCents: 2000, creditCents: 0 },
          { accountCode: '1000', description: 'Cash', debitCents: 0, creditCents: 2000 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'CONCURRENCY_CONFLICT',
  );
});

test('12. Financial period controls block posting to CLOSED or LOCKED periods', () => {
  const seed = createInitialSeed();
  const closed = setFinancialPeriodStatus(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    periodId: `${APEX_ORG_ID}:per-2026-q1`,
    status: 'CLOSED',
  });

  assert.throws(
    () =>
      postJournal(closed.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        date: '2026-03-29',
        memo: 'Blocked closed period entry',
        sourceType: 'MANUAL',
        entries: [
          { accountCode: '5300', description: 'Fee', debitCents: 500, creditCents: 0 },
          { accountCode: '1000', description: 'Cash', debitCents: 0, creditCents: 500 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'PERIOD_NOT_OPEN',
  );

  const locked = setFinancialPeriodStatus(closed.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    periodId: `${APEX_ORG_ID}:per-2026-q1`,
    status: 'LOCKED',
  });

  assert.throws(
    () =>
      setFinancialPeriodStatus(locked.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        periodId: `${APEX_ORG_ID}:per-2026-q1`,
        status: 'OPEN',
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'PERIOD_LOCKED_IMMUTABLE',
  );
});

test('13. Organisation data isolation prevents cross-tenant leakage and cross-org writes', () => {
  const seed = createInitialSeed();
  const apexSnap = getScopedOrgSnapshot(seed, APEX_ORG_ID);
  const capeSnap = getScopedOrgSnapshot(seed, CAPE_ORG_ID);

  assert.equal(apexSnap.journals.length, 6);
  assert.equal(capeSnap.journals.length, 1);
  assert.equal(computeDashboardMetrics(seed, CAPE_ORG_ID).cashCents, 2500000);
  assert.equal(computeDashboardMetrics(seed, APEX_ORG_ID).cashCents, 12875000);
  assert.equal(capeSnap.invoices.length, 0);

  // User belonging to Cape Smiles cannot post to Apex Ortho
  assert.throws(
    () =>
      postJournal(seed, {
        organisationId: APEX_ORG_ID,
        actorUserId: CAPE_USER_ID,
        date: '2026-03-22',
        memo: 'Cross-org attempt',
        sourceType: 'MANUAL',
        entries: [
          { accountCode: '5300', description: 'Fee', debitCents: 100, creditCents: 0 },
          { accountCode: '1000', description: 'Cash', debitCents: 0, creditCents: 100 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'UNAUTHORIZED',
  );
});

test('14. Direct expenses and bank matching emit traceable append-only AuditLog entries', () => {
  const seed = createInitialSeed();
  const initialLogs = getOrgAuditLogs(seed, APEX_ORG_ID).length;

  const exp = recordDirectExpense(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-24',
    payeeName: 'BrightClean Office Services',
    description: 'March cleaning service',
    expenseAccountCode: '5100',
    taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
    taxBasis: 'INCLUSIVE',
    amountCents: 69000,
  });

  const bill = createBill(exp.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    supplierName: 'AdminCo',
    issueDate: '2026-03-25',
    dueDate: '2026-04-05',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Compliance filing',
        accountCode: '5400',
        quantity: 1,
        unitPriceCents: 115000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  const bnk = importBankCsv(bill.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: `date,description,amount,external_id\n2026-03-26,EFT AdminCo,-1150.00,FNB-TEST-ADMINCO`,
  });

  const matched = matchBankTransactionToDocument(bnk.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankTransactionId: bnk.imported[0].id,
    targetType: 'BILL',
    targetId: bill.bill.id,
  });

  const logs = getOrgAuditLogs(matched.state, APEX_ORG_ID);
  assert.ok(logs.length >= initialLogs + 4);
  assert.ok(logs.some((l) => l.action === 'EXPENSE_POSTED'));
  assert.ok(logs.some((l) => l.action === 'BANK_TXN_MATCHED'));
  assert.equal(computeBalanceSheet(matched.state, APEX_ORG_ID).isBalanced, true);
});

test('15. Duplicate invoice/bill allocations validate cumulatively and sum accurately', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Split Allocation Practice',
    issueDate: '2026-03-19',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 100000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  // Two entries each <= 100000 but together 120000 > 100000 must fail
  assert.throws(
    () =>
      recordPayment(inv.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        direction: 'INBOUND',
        date: '2026-03-22',
        allocations: [
          { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 60000 },
          { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 60000 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'OVERPAYMENT',
  );

  // Valid split summing to exact open balance updates invoice and GL AR consistently
  const paid = recordPayment(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    direction: 'INBOUND',
    date: '2026-03-22',
    allocations: [
      { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 40000 },
      { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 60000 },
    ],
  });
  const updatedInv = paid.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(updatedInv.amountPaidCents, 100000);
  assert.equal(updatedInv.status, 'PAID');
  assert.equal(computeDashboardMetrics(paid.state, APEX_ORG_ID).accountsReceivableCents, 0);

  // Same guarantee for supplier bills
  const bill = createBill(paid.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    supplierName: 'Split Supplier',
    issueDate: '2026-03-20',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Consumables',
        accountCode: '5100',
        quantity: 1,
        unitPriceCents: 80000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  assert.throws(
    () =>
      recordPayment(bill.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        direction: 'OUTBOUND',
        date: '2026-03-23',
        allocations: [
          { targetType: 'BILL', targetId: bill.bill.id, amountCents: 50000 },
          { targetType: 'BILL', targetId: bill.bill.id, amountCents: 50000 },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'OVERPAYMENT',
  );

  const billPaid = recordPayment(bill.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    direction: 'OUTBOUND',
    date: '2026-03-23',
    allocations: [
      { targetType: 'BILL', targetId: bill.bill.id, amountCents: 30000 },
      { targetType: 'BILL', targetId: bill.bill.id, amountCents: 50000 },
    ],
  });
  const updatedBill = billPaid.state.bills.find((b) => b.id === bill.bill.id)!;
  assert.equal(updatedBill.amountPaidCents, 80000);
  assert.equal(updatedBill.status, 'PAID');
});

test('16. Credit notes and reversals adjust gross Output/Input VAT without cross-contamination', () => {
  const seed = createInitialSeed();
  const baseTax = computeTaxSummary(seed, APEX_ORG_ID);

  // Invoice (R 2,300 incl -> R 300 output VAT) + full credit note -> net zero change on both sides
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'VAT Neutral Ortho',
    issueDate: '2026-03-20',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Service fee',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 230000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  const afterInv = computeTaxSummary(inv.state, APEX_ORG_ID);
  assert.equal(afterInv.totalOutputTaxCents, baseTax.totalOutputTaxCents + 30000);
  assert.equal(afterInv.totalInputTaxCents, baseTax.totalInputTaxCents);

  const cn = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-21',
  });
  const afterCn = computeTaxSummary(cn.state, APEX_ORG_ID);
  assert.equal(afterCn.totalOutputTaxCents, baseTax.totalOutputTaxCents);
  assert.equal(afterCn.totalInputTaxCents, baseTax.totalInputTaxCents);

  // Reversing a bill reduces Input VAT and never touches Output VAT
  const bill = createBill(cn.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    supplierName: 'VAT Bill Test',
    issueDate: '2026-03-22',
    dueDate: '2026-04-05',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Supplies',
        accountCode: '5100',
        quantity: 1,
        unitPriceCents: 115000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  const revBill = reverseJournalWithAudit(bill.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: bill.journal!.id,
    date: '2026-03-22',
  });
  const afterBillRev = computeTaxSummary(revBill.state, APEX_ORG_ID);
  assert.equal(afterBillRev.totalOutputTaxCents, baseTax.totalOutputTaxCents);
  assert.equal(afterBillRev.totalInputTaxCents, baseTax.totalInputTaxCents);

  // Reversing an invoice reduces Output VAT and never touches Input VAT
  const inv2 = createInvoice(revBill.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'VAT Reversal Ortho',
    issueDate: '2026-03-22',
    dueDate: '2026-04-05',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Consultation',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 115000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  const revInv2 = reverseJournalWithAudit(inv2.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: inv2.journal!.id,
    date: '2026-03-22',
  });
  const afterInvRev = computeTaxSummary(revInv2.state, APEX_ORG_ID);
  assert.equal(afterInvRev.totalOutputTaxCents, baseTax.totalOutputTaxCents);
  assert.equal(afterInvRev.totalInputTaxCents, baseTax.totalInputTaxCents);
});

test('17. Bank CSV imports avoid ID collisions across bank accounts and punctuation', () => {
  const seed = createInitialSeed();
  const secondBank = {
    id: `${APEX_ORG_ID}:bank-savings`,
    organisationId: APEX_ORG_ID,
    code: 'BNK-02',
    name: 'FNB Business Reserve',
    bankName: 'FNB',
    accountNumberMasked: '•••• 9001',
    ledgerAccountCode: '1010',
    currency: 'ZAR' as const,
    active: true,
    createdAt: '2026-03-01T00:00:00.000Z',
  };
  const withTwoBanks: PlatformState = {
    ...seed,
    bankAccounts: [...seed.bankAccounts, secondBank],
  };

  const csvPunct = `date,description,amount,external_id\n2026-03-20,Line A,100.00,TXN/01\n2026-03-20,Line B,200.00,TXN.01`;
  const imp1 = importBankCsv(withTwoBanks, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: csvPunct,
  });
  assert.equal(imp1.imported.length, 2);
  assert.notEqual(imp1.imported[0].id, imp1.imported[1].id);

  // Same external_id imported into a different bank account gets a distinct ID
  const imp2 = importBankCsv(imp1.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankAccountId: secondBank.id,
    csvText: `date,description,amount,external_id\n2026-03-20,Line A Reserve,100.00,TXN/01`,
  });
  assert.equal(imp2.imported.length, 1);
  assert.notEqual(imp2.imported[0].id, imp1.imported[0].id);
});

test('18. reverseJournalWithAudit syncs linked invoices, credit notes, bills, payments, and bank lines', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Sync Test Ortho',
    issueDate: '2026-03-19',
    dueDate: '2026-04-02',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 230000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });

  // Partial credit note, then reverse credit note -> parent invoice creditedCents drops back to 0
  const cn = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-20',
    amountCents: 50000,
  });
  assert.equal(cn.state.invoices.find((i) => i.id === inv.invoice.id)!.creditedCents, 50000);
  const revCn = reverseJournalWithAudit(cn.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: cn.journal!.id,
    date: '2026-03-20',
  });
  assert.equal(revCn.state.invoices.find((i) => i.id === cn.creditNote.id)!.status, 'REVERSED');
  const parentAfterCnRev = revCn.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(parentAfterCnRev.creditedCents, 0);
  assert.equal(parentAfterCnRev.status, 'POSTED');

  // Import bank line, match to invoice, then reverse payment journal -> invoice open again & bank tx UNRECONCILED
  const bnk = importBankCsv(revCn.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: `date,description,amount,external_id\n2026-03-21,EFT Sync Ortho,2300.00,FNB-SYNC-01`,
  });
  const matched = matchBankTransactionToDocument(bnk.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankTransactionId: bnk.imported[0].id,
    targetType: 'INVOICE',
    targetId: inv.invoice.id,
  });
  assert.equal(matched.state.invoices.find((i) => i.id === inv.invoice.id)!.status, 'PAID');
  const revPay = reverseJournalWithAudit(matched.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: matched.journal.id,
    date: '2026-03-21',
  });
  const invAfterPayRev = revPay.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(invAfterPayRev.amountPaidCents, 0);
  assert.equal(invAfterPayRev.status, 'POSTED');
  const txnAfterRev = revPay.state.bankTransactions.find((t) => t.id === bnk.imported[0].id)!;
  assert.equal(txnAfterRev.status, 'UNRECONCILED');
  assert.equal(txnAfterRev.matchedJournalId, undefined);
});

test('19. Two draft credit notes cannot over-credit an invoice, and multi-line credits preserve accounts/tax codes', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'MultiLine Ortho',
    issueDate: '2026-03-19',
    dueDate: '2026-04-02',
    taxBasis: 'EXCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer (VAT 15%)',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 100000, // 115000 gross
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
      {
        description: 'Exempt fee (0%)',
        accountCode: '4100',
        quantity: 1,
        unitPriceCents: 50000, // 50000 gross
        taxCodeId: `${APEX_ORG_ID}:tax-exempt`,
      },
    ],
  });

  // Two draft credit notes of R 1,000 each on a R 1,650 invoice
  const draft1 = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-20',
    amountCents: 100000,
    postImmediately: false,
  });
  const draft2 = issueCreditNoteForInvoice(draft1.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-20',
    amountCents: 100000,
    postImmediately: false,
  });

  // Partial credit preserves both lines and sums exactly to 100000
  assert.equal(draft1.creditNote.lines.length, 2);
  assert.equal(draft1.creditNote.lines[0].accountCode, '4000');
  assert.equal(draft1.creditNote.lines[1].accountCode, '4100');
  assert.equal(draft1.creditNote.totalCents, 100000);

  const post1 = postInvoiceToLedger(draft2.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: draft1.creditNote.id,
  });
  assert.throws(
    () =>
      postInvoiceToLedger(post1.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        invoiceId: draft2.creditNote.id,
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'CREDIT_EXCEEDS_INVOICE',
  );

  // Full credit preserves exact line tax codes & amounts verbatim
  const fullCn = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-21',
  });
  assert.equal(fullCn.creditNote.lines.length, 2);
  assert.equal(fullCn.creditNote.subtotalCents, inv.invoice.subtotalCents);
  assert.equal(fullCn.creditNote.taxTotalCents, inv.invoice.taxTotalCents);
  assert.equal(fullCn.creditNote.totalCents, inv.invoice.totalCents);
});

test('20. computeDashboardMetrics sums all CASH accounts, matching Cash Flow Statement', () => {
  const seed = createInitialSeed();
  const secondCashAccount = {
    id: `${APEX_ORG_ID}:acc-1010`,
    organisationId: APEX_ORG_ID,
    code: '1010',
    name: 'Reserve Call Account',
    type: 'ASSET' as const,
    normalBalance: 'DEBIT' as const,
    category: 'Current Asset',
    cashFlowCategory: 'CASH' as const,
    isSystem: false,
    active: true,
    createdAt: '2026-03-01T00:00:00.000Z',
  };
  const withReserve: PlatformState = {
    ...seed,
    accounts: [...seed.accounts, secondCashAccount],
  };
  const transfer = postJournal(withReserve, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-25',
    memo: 'Transfer to reserve account',
    sourceType: 'CAPITAL',
    entries: [
      { accountCode: '1010', description: 'Deposit to reserve', debitCents: 2500000, creditCents: 0 },
      { accountCode: '3000', description: 'Owner contribution', debitCents: 0, creditCents: 2500000 },
    ],
  });
  const metrics = computeDashboardMetrics(transfer.state, APEX_ORG_ID);
  const cf = computeCashFlowStatement(transfer.state, APEX_ORG_ID);
  assert.equal(metrics.cashCents, 12875000 + 2500000);
  assert.equal(metrics.cashCents, cf.closingCashCents);
});

test('21. Money edge cases guard overflow and reject quantities beyond 4 decimals', () => {
  assert.equal(parseZarToCents('9999999999999999999999.99'), null);
  assert.equal(parseZarToCents('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  assert.equal(parseZarToCents('90071992547409.92'), null);
  assert.throws(
    () => multiplyQuantityCents(1.12345, 1000),
    (err: unknown) => err instanceof DomainError && err.code === 'INVALID_QUANTITY',
  );
  assert.equal(multiplyQuantityCents(1.1234, 10000), 11234);
});

test('22. CSV exports neutralize spreadsheet formulas while keeping negative numbers intact', () => {
  const seed = createInitialSeed();
  const flagged = postJournal(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-25',
    memo: 'CSV safety test',
    sourceType: 'MANUAL',
    entries: [
      { accountCode: '5300', description: '=cmd|" /C calc"!A0', debitCents: 100, creditCents: 0 },
      { accountCode: '1000', description: '+SUM(1,2)', debitCents: 0, creditCents: 100 },
    ],
  });
  const csv = journalsToCsv(flagged.state, APEX_ORG_ID);
  assert.ok(csv.includes(`"'=cmd|"" /C calc""!A0"`));
  assert.ok(csv.includes(`'+SUM(1,2)`));

  const tbCsv = trialBalanceToCsv(computeTrialBalance(flagged.state, APEX_ORG_ID));
  assert.ok(tbCsv.includes('Code,Account,Type'));
});

/* Local helpers */
import { createInitialPlatformState } from '../src/application/seed.ts';
import type { PlatformState } from '../src/domain/entities.ts';

function createInitialSeed(): PlatformState {
  return createInitialPlatformState();
}

function getOrg(state: PlatformState, orgId: string) {
  return state.organisations.find((o) => o.id === orgId)!;
}
