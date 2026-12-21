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
  escapeCsvCell,
  formatZaDate,
  formatZar,
  multiplyQuantityCents,
  parseZarToCents,
  postJournal,
  splitTaxAmount,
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

test('15. Duplicate allocations to the same invoice validate cumulatively and sum cleanly', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Split Alloc Practice',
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

  // Two allocations that individually fit but cumulatively exceed R 1,000.00 must fail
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

  // Two valid split allocations summing to R 1,000.00 must mark invoice PAID and match GL
  const pay = recordPayment(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    direction: 'INBOUND',
    date: '2026-03-22',
    allocations: [
      { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 40000 },
      { targetType: 'INVOICE', targetId: inv.invoice.id, amountCents: 60000 },
    ],
  });

  const updated = pay.state.invoices.find((i) => i.id === inv.invoice.id)!;
  assert.equal(updated.amountPaidCents, 100000);
  assert.equal(updated.status, 'PAID');
  assert.equal(computeDashboardMetrics(pay.state, APEX_ORG_ID).accountsReceivableCents, 0);
});

test('16. VAT summary reduces original output/input totals on credit notes and reversals', () => {
  const seed = createInitialSeed();
  const baseTax = computeTaxSummary(seed, APEX_ORG_ID);

  // Invoice R 2,300 incl (R 300 output VAT) + full credit note should leave output AND input unchanged
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'VAT Netting Test',
    issueDate: '2026-03-20',
    dueDate: '2026-04-03',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Service',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 230000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  const afterCn = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-21',
  });
  const taxAfterCn = computeTaxSummary(afterCn.state, APEX_ORG_ID);
  assert.equal(taxAfterCn.totalOutputTaxCents, baseTax.totalOutputTaxCents);
  assert.equal(taxAfterCn.totalInputTaxCents, baseTax.totalInputTaxCents);
  assert.equal(taxAfterCn.netTaxPayableCents, baseTax.netTaxPayableCents);

  // Reversing a posted bill reduces input VAT instead of inflating output VAT
  const bill = createBill(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    supplierName: 'VAT Bill Test',
    issueDate: '2026-03-20',
    dueDate: '2026-04-03',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Tooling',
        accountCode: '5000',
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
    date: '2026-03-21',
  });
  const taxAfterBillRev = computeTaxSummary(revBill.state, APEX_ORG_ID);
  assert.equal(taxAfterBillRev.totalOutputTaxCents, baseTax.totalOutputTaxCents);
  assert.equal(taxAfterBillRev.totalInputTaxCents, baseTax.totalInputTaxCents);
  assert.equal(taxAfterBillRev.netTaxPayableCents, baseTax.netTaxPayableCents);
});

test('17. Bank CSV import IDs stay unique across bank accounts and punctuation-differing externalIds', () => {
  const seed = createInitialSeed();
  const withSecondBank = {
    ...seed,
    bankAccounts: [
      ...seed.bankAccounts,
      {
        id: `${APEX_ORG_ID}:bnk-savings`,
        organisationId: APEX_ORG_ID,
        code: 'FNB-SAV',
        name: 'FNB Business Savings',
        bankName: 'First National Bank',
        accountNumberMasked: '•••• 9912',
        ledgerAccountCode: '1000',
        currency: 'ZAR' as const,
        active: true,
        createdAt: '2026-03-01T08:00:00.000Z',
      },
    ],
  };

  const imp1 = importBankCsv(withSecondBank, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankAccountId: `${APEX_ORG_ID}:bnk-main`,
    csvText: `date,description,amount,external_id\n2026-03-24,Row A,100.00,TXN/01\n2026-03-24,Row B,200.00,TXN.01`,
  });
  const imp2 = importBankCsv(imp1.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankAccountId: `${APEX_ORG_ID}:bnk-savings`,
    csvText: `date,description,amount,external_id\n2026-03-24,Row C,300.00,TXN/01`,
  });

  const ids = imp2.state.bankTransactions.map((t) => t.id);
  assert.equal(imp1.imported.length, 2);
  assert.equal(imp2.imported.length, 1);
  assert.equal(new Set(ids).size, ids.length);
});

test('18. Reversing journals syncs linked invoices, bills, expenses, payments, and bank transactions', () => {
  const seed = createInitialSeed();
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Reversal Sync Co',
    issueDate: '2026-03-20',
    dueDate: '2026-04-03',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 115000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  const bnk = importBankCsv(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: `date,description,amount,external_id\n2026-03-22,EFT Reversal Sync,1150.00,FNB-REV-001`,
  });
  const matched = matchBankTransactionToDocument(bnk.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankTransactionId: bnk.imported[0].id,
    targetType: 'INVOICE',
    targetId: inv.invoice.id,
  });

  // Cannot reverse invoice while payment is still active
  assert.throws(
    () =>
      reverseJournalWithAudit(matched.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        journalId: inv.journal!.id,
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'DOCUMENT_HAS_SETTLEMENTS',
  );

  // Reverse the payment journal -> invoice returns to POSTED and bank row returns to UNRECONCILED
  const revPay = reverseJournalWithAudit(matched.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: matched.journal.id,
  });
  const invAfterPayRev = revPay.state.invoices.find((i) => i.id === inv.invoice.id)!;
  const txnAfterPayRev = revPay.state.bankTransactions.find((t) => t.id === bnk.imported[0].id)!;
  assert.equal(invAfterPayRev.status, 'POSTED');
  assert.equal(invAfterPayRev.amountPaidCents, 0);
  assert.equal(txnAfterPayRev.status, 'UNRECONCILED');
  assert.equal(txnAfterPayRev.matchedJournalId, undefined);

  // Now reversing the invoice journal marks the invoice REVERSED
  const revInv = reverseJournalWithAudit(revPay.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: inv.journal!.id,
  });
  assert.equal(revInv.state.invoices.find((i) => i.id === inv.invoice.id)!.status, 'REVERSED');
  assert.equal(computeBalanceSheet(revInv.state, APEX_ORG_ID).isBalanced, true);
});

test('19. Credit note posting re-validates remaining balance, splits multi-line invoices, and blocks duplicate numbers', () => {
  const seed = createInitialSeed();

  // Duplicate custom number rejected
  assert.throws(
    () =>
      createInvoice(seed, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        customerName: 'Dup Check',
        number: 'INV-2026-001',
        issueDate: '2026-03-20',
        dueDate: '2026-04-03',
        taxBasis: 'INCLUSIVE',
        lines: [
          {
            description: 'Dup',
            accountCode: '4000',
            quantity: 1,
            unitPriceCents: 10000,
            taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
          },
        ],
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'DUPLICATE_DOCUMENT_NUMBER',
  );

  // Multi-line invoice with mixed revenue accounts & tax codes
  const inv = createInvoice(seed, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerName: 'Multi-Line Client',
    issueDate: '2026-03-20',
    dueDate: '2026-04-03',
    taxBasis: 'EXCLUSIVE',
    initialStatus: 'POSTED',
    lines: [
      {
        description: 'Retainer (VAT 15%)',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 100000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
      {
        description: 'Exempt fee',
        accountCode: '4100',
        quantity: 1,
        unitPriceCents: 100000,
        taxCodeId: `${APEX_ORG_ID}:tax-exempt`,
      },
    ],
  });

  // Two draft credit notes for the full invoice total
  const cn1 = issueCreditNoteForInvoice(inv.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-21',
    postImmediately: false,
  });
  assert.equal(cn1.creditNote.lines.length, 2);
  assert.equal(cn1.creditNote.lines[0].accountCode, '4000');
  assert.equal(cn1.creditNote.lines[1].accountCode, '4100');

  const cn2 = issueCreditNoteForInvoice(cn1.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: inv.invoice.id,
    issueDate: '2026-03-21',
    postImmediately: false,
  });

  const posted1 = postInvoiceToLedger(cn2.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    invoiceId: cn1.creditNote.id,
  });
  assert.throws(
    () =>
      postInvoiceToLedger(posted1.state, {
        organisationId: APEX_ORG_ID,
        actorUserId: APEX_USER_ID,
        invoiceId: cn2.creditNote.id,
      }),
    (err: unknown) => err instanceof DomainError && err.code === 'CREDIT_EXCEEDS_INVOICE',
  );
});

test('20. Dashboard cashCents aggregates all CASH accounts to match Cash Flow Statement', () => {
  const seed = createInitialSeed();
  const withSecondCash = {
    ...seed,
    accounts: [
      ...seed.accounts,
      {
        id: `${APEX_ORG_ID}:acc-1010`,
        organisationId: APEX_ORG_ID,
        code: '1010',
        name: 'Bank — Savings Call Account',
        type: 'ASSET' as const,
        normalBalance: 'DEBIT' as const,
        category: 'Current Asset',
        cashFlowCategory: 'CASH' as const,
        isSystem: false,
        active: true,
        createdAt: '2026-03-01T08:00:00.000Z',
      },
    ],
  };

  const deposited = postJournal(withSecondCash, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-25',
    memo: 'Additional owner capital into savings',
    sourceType: 'CAPITAL',
    entries: [
      { accountCode: '1010', description: 'Savings deposit', debitCents: 500000, creditCents: 0 },
      { accountCode: '3000', description: 'Owner equity', debitCents: 0, creditCents: 500000 },
    ],
  });

  const metrics = computeDashboardMetrics(deposited.state, APEX_ORG_ID);
  const cf = computeCashFlowStatement(deposited.state, APEX_ORG_ID);
  assert.equal(metrics.cashCents, cf.closingCashCents);
  assert.equal(metrics.cashCents, 13375000);
});

test('21. CSV formula neutralization and BigInt parseZarToCents bounds', () => {
  assert.equal(escapeCsvCell('=cmd|"/c calc"!A0'), `"'=cmd|""/c calc""!A0"`);
  assert.equal(escapeCsvCell('+1+1'), `'+1+1`);
  assert.equal(escapeCsvCell('-SUM(A1:A2)'), `'-SUM(A1:A2)`);
  assert.equal(escapeCsvCell('@IMPORTXML()'), `'@IMPORTXML()`);
  assert.equal(escapeCsvCell('-1150.00'), '-1150.00');
  assert.equal(escapeCsvCell(-1150), '-1150');
  assert.equal(parseZarToCents('9999999999999999999999.99'), null);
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
