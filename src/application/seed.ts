/**
 * Deterministic Multi-Organisation South African Seed Dataset.
 *
 * Primary org:  Apex Ortho Admin (Pty) Ltd — exact 5-entry SA seed dataset:
 *   1. Owner capital contribution: R 100,000.00
 *   2. Orthodontist retainer invoice INV-2026-001: R 28,750.00 incl. 15% VAT
 *   3. Software subscription bill BILL-2026-001: R 1,150.00 incl. 15% VAT
 *   4. Bank receipt matched to INV-2026-001: R 28,750.00 (RECONCILED & PAID)
 *   5. Reversal test: duplicate stationery accrual JNL-0005 reversed by opposing JNL-0006
 *
 * Secondary org: Cape Smiles Advisory (Pty) Ltd — Turnover Tax isolated tenant
 *   demonstrating strict organisation-level data isolation across accounts, journals, and reports.
 */

import type {
  Account,
  BankAccount,
  CashFlowCategory,
  FinancialPeriod,
  NormalBalance,
  Organisation,
  PlatformState,
  TaxCode,
  User,
  AccountType,
} from '../domain/entities.ts';
import { postJournal } from '../accounting/posting.ts';
import { appendAuditLog } from './audit.ts';
import { createCustomer, createSupplier } from './contacts.ts';
import { createBill, createInvoice, reverseJournalWithAudit } from './documents.ts';
import { importBankCsv, matchBankTransactionToDocument } from './banking.ts';

export const APEX_ORG_ID = 'org-apex-ortho';
export const CAPE_ORG_ID = 'org-cape-smiles';
export const APEX_USER_ID = 'usr-apex-owner';
export const CAPE_USER_ID = 'usr-cape-owner';

export const SAMPLE_BANK_CSV_IMPORT = `date,description,amount,external_id
2026-03-12,EFT Deposit — SmileLine Orthodontics INV-2026-001,28750.00,FNB-20260312-001
2026-03-18,Debit Order — CloudDent Systems SA BILL-2026-001,-1150.00,FNB-20260318-002
2026-03-20,Card Payment — BrightClean Office Services,-690.00,FNB-20260320-003
2026-03-25,Monthly Account Fee — FNB Business Cheque,-185.00,FNB-20260325-004`;

const DEFAULT_ACCOUNTS: readonly {
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  category: string;
  cashFlowCategory: CashFlowCategory;
}[] = [
  { code: '1000', name: 'Bank — Business Cheque', type: 'ASSET', normalBalance: 'DEBIT', category: 'Current Asset', cashFlowCategory: 'CASH' },
  { code: '1200', name: 'Accounts Receivable', type: 'ASSET', normalBalance: 'DEBIT', category: 'Current Asset', cashFlowCategory: 'OPERATING' },
  { code: '1500', name: 'Office Equipment', type: 'ASSET', normalBalance: 'DEBIT', category: 'Non-Current Asset', cashFlowCategory: 'INVESTING' },
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', normalBalance: 'CREDIT', category: 'Current Liability', cashFlowCategory: 'OPERATING' },
  { code: '2200', name: 'VAT Control (SARS)', type: 'LIABILITY', normalBalance: 'CREDIT', category: 'Current Liability', cashFlowCategory: 'OPERATING' },
  { code: '3000', name: 'Owner Capital', type: 'EQUITY', normalBalance: 'CREDIT', category: 'Equity', cashFlowCategory: 'FINANCING' },
  { code: '3100', name: 'Retained Earnings', type: 'EQUITY', normalBalance: 'CREDIT', category: 'Equity', cashFlowCategory: 'FINANCING' },
  { code: '4000', name: 'Retainer Services Revenue', type: 'REVENUE', normalBalance: 'CREDIT', category: 'Operating Revenue', cashFlowCategory: 'OPERATING' },
  { code: '4100', name: 'Consulting & Setup Revenue', type: 'REVENUE', normalBalance: 'CREDIT', category: 'Operating Revenue', cashFlowCategory: 'OPERATING' },
  { code: '5000', name: 'Software Subscriptions', type: 'EXPENSE', normalBalance: 'DEBIT', category: 'Operating Expense', cashFlowCategory: 'OPERATING' },
  { code: '5100', name: 'Cleaning & Facilities', type: 'EXPENSE', normalBalance: 'DEBIT', category: 'Operating Expense', cashFlowCategory: 'OPERATING' },
  { code: '5200', name: 'Administration & Office', type: 'EXPENSE', normalBalance: 'DEBIT', category: 'Operating Expense', cashFlowCategory: 'OPERATING' },
  { code: '5300', name: 'Bank Charges', type: 'EXPENSE', normalBalance: 'DEBIT', category: 'Operating Expense', cashFlowCategory: 'OPERATING' },
  { code: '5400', name: 'Accounting & Compliance', type: 'EXPENSE', normalBalance: 'DEBIT', category: 'Operating Expense', cashFlowCategory: 'OPERATING' },
];

function buildOrgAccounts(orgId: string, ts: string): Account[] {
  return DEFAULT_ACCOUNTS.map((a) => ({
    id: `${orgId}:acc-${a.code}`,
    organisationId: orgId,
    ...a,
    isSystem: true,
    active: true,
    createdAt: ts,
  }));
}

function buildOrgTaxCodes(orgId: string, ts: string): TaxCode[] {
  return [
    {
      id: `${orgId}:tax-vat15`,
      organisationId: orgId,
      code: 'VAT15',
      name: 'Standard VAT (15%)',
      description: 'South African standard-rated supply / input tax',
      jurisdiction: 'ZA',
      rateBps: 1500,
      scope: 'BOTH',
      category: 'STANDARD',
      taxControlAccountCode: '2200',
      effectiveFrom: '2018-04-01',
      isDefault: true,
      active: true,
      createdAt: ts,
    },
    {
      id: `${orgId}:tax-vat0`,
      organisationId: orgId,
      code: 'VAT0',
      name: 'Zero-Rated (0%)',
      description: 'Zero-rated taxable supply',
      jurisdiction: 'ZA',
      rateBps: 0,
      scope: 'BOTH',
      category: 'ZERO_RATED',
      taxControlAccountCode: '2200',
      effectiveFrom: '2018-04-01',
      isDefault: false,
      active: true,
      createdAt: ts,
    },
    {
      id: `${orgId}:tax-exempt`,
      organisationId: orgId,
      code: 'EXEMPT',
      name: 'Exempt / Out of Scope',
      description: 'Non-VAT / exempt financial services or bank fees',
      jurisdiction: 'ZA',
      rateBps: 0,
      scope: 'BOTH',
      category: 'EXEMPT',
      taxControlAccountCode: '2200',
      effectiveFrom: '2018-04-01',
      isDefault: false,
      active: true,
      createdAt: ts,
    },
  ];
}

function buildOrgPeriods(orgId: string, ts: string): FinancialPeriod[] {
  return [
    {
      id: `${orgId}:per-2026-q1`,
      organisationId: orgId,
      name: 'FY 2026/27 — Period 1 (Mar 2026)',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      fiscalYear: '2026/27',
      status: 'OPEN',
      createdAt: ts,
    },
    {
      id: `${orgId}:per-2026-q2`,
      organisationId: orgId,
      name: 'FY 2026/27 — Period 2 (Apr–Jun 2026)',
      startDate: '2026-04-01',
      endDate: '2026-06-30',
      fiscalYear: '2026/27',
      status: 'OPEN',
      createdAt: ts,
    },
    {
      id: `${orgId}:per-2026-h2`,
      organisationId: orgId,
      name: 'FY 2026/27 — Remainder (Jul 2026–Feb 2027)',
      startDate: '2026-07-01',
      endDate: '2027-02-28',
      fiscalYear: '2026/27',
      status: 'OPEN',
      createdAt: ts,
    },
  ];
}

export function createInitialPlatformState(): PlatformState {
  const ts = '2026-03-01T08:00:00.000Z';

  const organisations: Organisation[] = [
    {
      id: APEX_ORG_ID,
      name: 'Apex Ortho Admin (Pty) Ltd',
      tradingName: 'Apex Ortho Admin',
      registrationNumber: '2024/118492/07',
      taxReferenceNumber: '9102483175',
      vatNumber: '4420319874',
      jurisdiction: 'ZA',
      baseCurrency: 'ZAR',
      taxRegime: 'STANDARD_VAT',
      fiscalYearStartMonth: 3,
      locale: 'en-ZA',
      ledgerVersion: 0,
      createdAt: ts,
    },
    {
      id: CAPE_ORG_ID,
      name: 'Cape Smiles Advisory (Pty) Ltd',
      tradingName: 'Cape Smiles Advisory',
      registrationNumber: '2025/204910/07',
      taxReferenceNumber: '9301857412',
      jurisdiction: 'ZA',
      baseCurrency: 'ZAR',
      taxRegime: 'TURNOVER_TAX',
      fiscalYearStartMonth: 3,
      locale: 'en-ZA',
      ledgerVersion: 0,
      createdAt: ts,
    },
  ];

  const users: User[] = [
    {
      id: APEX_USER_ID,
      organisationId: APEX_ORG_ID,
      email: 'finance@apexortho.co.za',
      fullName: 'D. van Wyk',
      role: 'OWNER',
      active: true,
      createdAt: ts,
    },
    {
      id: CAPE_USER_ID,
      organisationId: CAPE_ORG_ID,
      email: 'admin@capesmiles.co.za',
      fullName: 'D. van Wyk',
      role: 'OWNER',
      active: true,
      createdAt: ts,
    },
  ];

  const bankAccounts: BankAccount[] = [
    {
      id: `${APEX_ORG_ID}:bnk-main`,
      organisationId: APEX_ORG_ID,
      code: 'FNB-CHQ',
      name: 'FNB Business Cheque',
      bankName: 'First National Bank',
      accountNumberMasked: '•••• 4821',
      ledgerAccountCode: '1000',
      currency: 'ZAR',
      active: true,
      createdAt: ts,
    },
    {
      id: `${CAPE_ORG_ID}:bnk-main`,
      organisationId: CAPE_ORG_ID,
      code: 'STD-CHQ',
      name: 'Standard Bank Operating',
      bankName: 'Standard Bank',
      accountNumberMasked: '•••• 7730',
      ledgerAccountCode: '1000',
      currency: 'ZAR',
      active: true,
      createdAt: ts,
    },
  ];

  let state: PlatformState = {
    schemaVersion: 2,
    activeOrganisationId: APEX_ORG_ID,
    activeUserId: APEX_USER_ID,
    organisations,
    users,
    customers: [],
    suppliers: [],
    accounts: [...buildOrgAccounts(APEX_ORG_ID, ts), ...buildOrgAccounts(CAPE_ORG_ID, ts)],
    taxCodes: [...buildOrgTaxCodes(APEX_ORG_ID, ts), ...buildOrgTaxCodes(CAPE_ORG_ID, ts)],
    financialPeriods: [...buildOrgPeriods(APEX_ORG_ID, ts), ...buildOrgPeriods(CAPE_ORG_ID, ts)],
    bankAccounts,
    journals: [],
    invoices: [],
    bills: [],
    payments: [],
    expenses: [],
    bankTransactions: [],
    auditLogs: [],
    countersByOrg: {},
  };

  /* -------------------- Apex Ortho Admin (Pty) Ltd -------------------- */
  // Seed Customer & Supplier with SA tax metadata
  const smileLine = createCustomer(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    name: 'SmileLine Orthodontics (Pty) Ltd',
    email: 'accounts@smileline.co.za',
    vatNumber: '4180293841',
    defaultTermsDays: 15,
    timestamp: ts,
  });
  state = smileLine.state;

  const cloudDent = createSupplier(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    name: 'CloudDent Systems SA',
    email: 'billing@clouddent.co.za',
    vatNumber: '4750112980',
    defaultTermsDays: 14,
    timestamp: ts,
  });
  state = cloudDent.state;

  // 1. Owner Capital Contribution: R 100,000.00
  const capRes = postJournal(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-01',
    memo: 'Initial owner capital contribution',
    sourceType: 'CAPITAL',
    idempotencyKey: 'seed:apex:capital-1',
    timestamp: '2026-03-01T08:05:00.000Z',
    entries: [
      {
        accountCode: '1000',
        description: 'Owner capital deposit (FNB Business Cheque)',
        debitCents: 10000000,
        creditCents: 0,
      },
      {
        accountCode: '3000',
        description: 'Issued share capital & founding equity',
        debitCents: 0,
        creditCents: 10000000,
      },
    ],
  });
  state = appendAuditLog(capRes.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    action: 'JOURNAL_POSTED',
    entityType: 'JOURNAL',
    entityId: capRes.journal.id,
    entityReference: capRes.journal.reference,
    summary: 'Posted initial owner capital contribution (R 100,000.00)',
    timestamp: '2026-03-01T08:05:00.000Z',
  });

  // 2. Orthodontist Retainer Invoice INV-2026-001: R 28,750.00 incl. 15% VAT
  const invRes = createInvoice(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    customerId: smileLine.customer.id,
    issueDate: '2026-03-05',
    dueDate: '2026-03-20',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    notes: 'Non-clinical practice administration, billing cycle & reception retainer — March 2026.',
    idempotencyKey: 'seed:apex:inv-001',
    timestamp: '2026-03-05T09:15:00.000Z',
    lines: [
      {
        description: 'Monthly orthodontic practice management retainer',
        accountCode: '4000',
        quantity: 1,
        unitPriceCents: 2875000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  state = invRes.state;

  // 3. Software Subscription Bill BILL-2026-001: R 1,150.00 incl. 15% VAT
  const billRes = createBill(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    supplierId: cloudDent.supplier.id,
    supplierReference: 'CD-2026-03-882',
    issueDate: '2026-03-08',
    dueDate: '2026-03-22',
    taxBasis: 'INCLUSIVE',
    initialStatus: 'POSTED',
    notes: 'Practice billing & scheduling SaaS licence — March 2026.',
    idempotencyKey: 'seed:apex:bill-001',
    timestamp: '2026-03-08T10:30:00.000Z',
    lines: [
      {
        description: 'Cloud practice administration software subscription',
        accountCode: '5000',
        quantity: 1,
        unitPriceCents: 115000,
        taxCodeId: `${APEX_ORG_ID}:tax-vat15`,
      },
    ],
  });
  state = billRes.state;

  // 4. Bank Receipt Matched to INV-2026-001 (R 28,750.00)
  const bnkRes = importBankCsv(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    csvText: `date,description,amount,external_id\n2026-03-12,EFT Deposit — SmileLine Orthodontics INV-2026-001,28750.00,FNB-20260312-001`,
    timestamp: '2026-03-12T14:00:00.000Z',
  });
  state = bnkRes.state;

  state = matchBankTransactionToDocument(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    bankTransactionId: bnkRes.imported[0].id,
    targetType: 'INVOICE',
    targetId: invRes.invoice.id,
    timestamp: '2026-03-12T14:05:00.000Z',
  }).state;

  // 5. Reversal Test: duplicate stationery accrual JNL-0005 + opposing reversal JNL-0006
  const errRes = postJournal(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    date: '2026-03-15',
    memo: 'Stationery accrual (reversal test — duplicate posting)',
    sourceType: 'MANUAL',
    idempotencyKey: 'seed:apex:err-accrual',
    timestamp: '2026-03-15T11:00:00.000Z',
    entries: [
      {
        accountCode: '5200',
        description: 'Duplicate courier & office stationery accrual',
        debitCents: 50000,
        creditCents: 0,
      },
      {
        accountCode: '2000',
        description: 'Pending stationery vendor clearing',
        debitCents: 0,
        creditCents: 50000,
      },
    ],
  });
  state = appendAuditLog(errRes.state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    action: 'JOURNAL_POSTED',
    entityType: 'JOURNAL',
    entityId: errRes.journal.id,
    entityReference: errRes.journal.reference,
    summary: 'Posted stationery accrual (reversal test)',
    timestamp: '2026-03-15T11:00:00.000Z',
  });

  state = reverseJournalWithAudit(state, {
    organisationId: APEX_ORG_ID,
    actorUserId: APEX_USER_ID,
    journalId: errRes.journal.id,
    date: '2026-03-15',
    memo: 'Reversal of JNL-0005: remove duplicate stationery accrual',
    idempotencyKey: 'seed:apex:rev-err-accrual',
    timestamp: '2026-03-15T11:10:00.000Z',
  }).state;

  /* -------------------- Cape Smiles Advisory (Pty) Ltd (isolated tenant) -------------------- */
  const capeCap = postJournal(state, {
    organisationId: CAPE_ORG_ID,
    actorUserId: CAPE_USER_ID,
    date: '2026-03-02',
    memo: 'Opening capital — Cape Smiles Advisory',
    sourceType: 'CAPITAL',
    idempotencyKey: 'seed:cape:capital-1',
    timestamp: '2026-03-02T09:00:00.000Z',
    entries: [
      {
        accountCode: '1000',
        description: 'Standard Bank opening deposit',
        debitCents: 2500000,
        creditCents: 0,
      },
      {
        accountCode: '3000',
        description: 'Founder equity contribution',
        debitCents: 0,
        creditCents: 2500000,
      },
    ],
  });
  state = appendAuditLog(capeCap.state, {
    organisationId: CAPE_ORG_ID,
    actorUserId: CAPE_USER_ID,
    action: 'JOURNAL_POSTED',
    entityType: 'JOURNAL',
    entityId: capeCap.journal.id,
    entityReference: capeCap.journal.reference,
    summary: 'Posted opening capital (R 25,000.00)',
    timestamp: '2026-03-02T09:00:00.000Z',
  });

  return state;
}
