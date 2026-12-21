/**
 * Canonical Domain Model — FOLD Accounting Platform
 *
 * Defines the 18 core financial entities with strict organisation-level tenancy
 * (`organisationId`), integer-cent monetary typing (`Cents`), and clear separation
 * between operational documents and immutable posted accounting records.
 */

export type Cents = number;
export type IsoDate = string; // YYYY-MM-DD
export type IsoTimestamp = string; // ISO-8601 UTC

export type TaxRegime = 'STANDARD_VAT' | 'TURNOVER_TAX';
export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';
export type CashFlowCategory = 'OPERATING' | 'INVESTING' | 'FINANCING' | 'CASH';

export type Role = 'OWNER' | 'ACCOUNTANT' | 'BOOKKEEPER' | 'APPROVER' | 'VIEWER';

export type Permission =
  | 'ledger:read'
  | 'journal:post'
  | 'journal:reverse'
  | 'document:create'
  | 'document:submit'
  | 'document:approve'
  | 'document:post'
  | 'document:cancel'
  | 'payment:record'
  | 'bank:import'
  | 'bank:reconcile'
  | 'period:manage'
  | 'tax:manage'
  | 'contact:manage'
  | 'org:manage';

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: [
    'ledger:read',
    'journal:post',
    'journal:reverse',
    'document:create',
    'document:submit',
    'document:approve',
    'document:post',
    'document:cancel',
    'payment:record',
    'bank:import',
    'bank:reconcile',
    'period:manage',
    'tax:manage',
    'contact:manage',
    'org:manage',
  ],
  ACCOUNTANT: [
    'ledger:read',
    'journal:post',
    'journal:reverse',
    'document:create',
    'document:submit',
    'document:approve',
    'document:post',
    'document:cancel',
    'payment:record',
    'bank:import',
    'bank:reconcile',
    'period:manage',
    'tax:manage',
    'contact:manage',
  ],
  APPROVER: [
    'ledger:read',
    'document:approve',
    'document:post',
    'document:cancel',
    'contact:manage',
  ],
  BOOKKEEPER: [
    'ledger:read',
    'document:create',
    'document:submit',
    'payment:record',
    'bank:import',
    'bank:reconcile',
    'contact:manage',
  ],
  VIEWER: ['ledger:read'],
};

/* 1. Organisation */
export interface Organisation {
  id: string;
  name: string;
  tradingName?: string;
  registrationNumber?: string;
  taxReferenceNumber?: string;
  vatNumber?: string;
  jurisdiction: string; // e.g. "ZA"
  baseCurrency: 'ZAR';
  taxRegime: TaxRegime;
  fiscalYearStartMonth: number; // 1–12 (March = 3 for standard SA tax year)
  locale: string; // e.g. "en-ZA"
  ledgerVersion: number; // optimistic concurrency control version incremented on every posting
  createdAt: IsoTimestamp;
}

/* 2. User */
export interface User {
  id: string;
  organisationId: string;
  email: string;
  fullName: string;
  role: Role;
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 3. Customer */
export interface Customer {
  id: string;
  organisationId: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  vatNumber?: string;
  taxReferenceNumber?: string;
  billingAddress?: string;
  defaultTermsDays: number;
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 4. Supplier */
export interface Supplier {
  id: string;
  organisationId: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  vatNumber?: string;
  taxReferenceNumber?: string;
  paymentAddress?: string;
  defaultTermsDays: number;
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 5. Account */
export interface Account {
  id: string;
  organisationId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  category: string;
  cashFlowCategory: CashFlowCategory;
  isSystem: boolean;
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 6. Journal (immutable header / transaction envelope) */
export type JournalStatus = 'DRAFT' | 'POSTED' | 'REVERSED';
export type JournalSourceType =
  | 'MANUAL'
  | 'CAPITAL'
  | 'INVOICE'
  | 'CREDIT_NOTE'
  | 'BILL'
  | 'EXPENSE'
  | 'PAYMENT'
  | 'BANK_EXPENSE'
  | 'BANK_RECEIPT'
  | 'REVERSAL'
  | 'ADJUSTMENT';

export interface Journal {
  id: string;
  organisationId: string;
  reference: string;
  date: IsoDate;
  periodId: string;
  memo: string;
  sourceType: JournalSourceType;
  sourceId?: string;
  status: JournalStatus;
  idempotencyKey?: string;
  entries: readonly JournalEntry[];
  totalDebitCents: Cents;
  totalCreditCents: Cents;
  reversesJournalId?: string;
  reversedByJournalId?: string;
  postedByUserId: string;
  createdAt: IsoTimestamp;
  postedAt?: IsoTimestamp;
}

/* 7. JournalEntry (immutable individual debit/credit ledger line) */
export interface JournalEntry {
  id: string;
  organisationId: string;
  journalId: string;
  accountId: string;
  accountCode: string;
  description: string;
  debitCents: Cents;
  creditCents: Cents;
  taxCodeId?: string;
  taxAmountCents?: Cents;
  createdAt: IsoTimestamp;
}

/* Shared lifecycle statuses for operational documents */
export type TransactionLifecycleStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'POSTED'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'CANCELLED'
  | 'REJECTED'
  | 'REVERSED';

export type TaxBasis = 'INCLUSIVE' | 'EXCLUSIVE';

/* 8. Invoice (also supports CREDIT_NOTE via documentKind) */
export type InvoiceKind = 'INVOICE' | 'CREDIT_NOTE';

export interface Invoice {
  id: string;
  organisationId: string;
  kind: InvoiceKind;
  number: string;
  customerId: string;
  customerName: string; // denormalised snapshot at issue time
  customerVatNumber?: string;
  relatedInvoiceId?: string; // populated for CREDIT_NOTE
  issueDate: IsoDate;
  dueDate: IsoDate;
  taxBasis: TaxBasis;
  status: TransactionLifecycleStatus;
  notes?: string;
  lines: readonly InvoiceLine[];
  subtotalCents: Cents;
  taxTotalCents: Cents;
  totalCents: Cents;
  amountPaidCents: Cents;
  creditedCents: Cents;
  journalId?: string;
  idempotencyKey?: string;
  rejectionReason?: string;
  submittedAt?: IsoTimestamp;
  approvedAt?: IsoTimestamp;
  approvedByUserId?: string;
  postedAt?: IsoTimestamp;
  paidAt?: IsoTimestamp;
  cancelledAt?: IsoTimestamp;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/* 9. InvoiceLine */
export interface InvoiceLine {
  id: string;
  organisationId: string;
  invoiceId: string;
  description: string;
  accountCode: string;
  quantity: number;
  unitPriceCents: Cents;
  taxCodeId: string;
  netCents: Cents;
  taxCents: Cents;
  grossCents: Cents;
}

/* 10. Bill */
export type BillKind = 'BILL' | 'SUPPLIER_CREDIT';

export interface Bill {
  id: string;
  organisationId: string;
  kind: BillKind;
  number: string;
  supplierId: string;
  supplierName: string;
  supplierVatNumber?: string;
  supplierReference?: string;
  relatedBillId?: string;
  issueDate: IsoDate;
  dueDate: IsoDate;
  taxBasis: TaxBasis;
  status: TransactionLifecycleStatus;
  notes?: string;
  lines: readonly BillLine[];
  subtotalCents: Cents;
  taxTotalCents: Cents;
  totalCents: Cents;
  amountPaidCents: Cents;
  creditedCents: Cents;
  journalId?: string;
  idempotencyKey?: string;
  rejectionReason?: string;
  submittedAt?: IsoTimestamp;
  approvedAt?: IsoTimestamp;
  approvedByUserId?: string;
  postedAt?: IsoTimestamp;
  paidAt?: IsoTimestamp;
  cancelledAt?: IsoTimestamp;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/* 11. BillLine */
export interface BillLine {
  id: string;
  organisationId: string;
  billId: string;
  description: string;
  accountCode: string;
  quantity: number;
  unitPriceCents: Cents;
  taxCodeId: string;
  netCents: Cents;
  taxCents: Cents;
  grossCents: Cents;
}

/* 12. Payment */
export type PaymentDirection = 'INBOUND' | 'OUTBOUND';
export type PaymentMethod = 'EFT' | 'CARD' | 'DEBIT_ORDER' | 'CASH' | 'OTHER';

export interface PaymentAllocation {
  targetType: 'INVOICE' | 'BILL';
  targetId: string;
  targetNumber: string;
  amountCents: Cents;
}

export interface Payment {
  id: string;
  organisationId: string;
  reference: string;
  direction: PaymentDirection;
  method: PaymentMethod;
  date: IsoDate;
  bankAccountId: string;
  counterpartyName: string;
  amountCents: Cents;
  allocations: readonly PaymentAllocation[];
  journalId: string;
  bankTransactionId?: string;
  idempotencyKey?: string;
  notes?: string;
  createdAt: IsoTimestamp;
}

/* 13. Expense (direct cash/card/petty-cash expense document) */
export interface Expense {
  id: string;
  organisationId: string;
  number: string;
  date: IsoDate;
  supplierId?: string;
  payeeName: string;
  description: string;
  expenseAccountCode: string;
  paidFromAccountCode: string; // e.g. Bank 1000
  taxCodeId: string;
  taxBasis: TaxBasis;
  netCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  status: TransactionLifecycleStatus;
  journalId?: string;
  idempotencyKey?: string;
  createdAt: IsoTimestamp;
  postedAt?: IsoTimestamp;
}

/* 14. BankAccount */
export interface BankAccount {
  id: string;
  organisationId: string;
  code: string;
  name: string;
  bankName: string;
  accountNumberMasked: string;
  ledgerAccountCode: string; // links to Account (e.g. 1000)
  currency: 'ZAR';
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 15. BankTransaction */
export type BankTransactionStatus = 'UNRECONCILED' | 'RECONCILED' | 'IGNORED';

export interface BankTransaction {
  id: string;
  organisationId: string;
  bankAccountId: string;
  externalId: string;
  date: IsoDate;
  description: string;
  amountCents: Cents; // positive = inflow, negative = outflow
  status: BankTransactionStatus;
  matchedPaymentId?: string;
  matchedDocumentType?: 'INVOICE' | 'BILL';
  matchedDocumentId?: string;
  matchedJournalId?: string;
  reconciledAt?: IsoTimestamp;
  importedAt: IsoTimestamp;
}

/* 16. TaxCode (configurable, jurisdiction-aware) */
export type TaxScope = 'SALES' | 'PURCHASES' | 'BOTH';
export type TaxCategory = 'STANDARD' | 'ZERO_RATED' | 'EXEMPT' | 'OUT_OF_SCOPE';

export interface TaxCode {
  id: string;
  organisationId: string;
  code: string; // e.g. "VAT15", "VAT0", "EXEMPT", "OUT"
  name: string;
  description: string;
  jurisdiction: string; // e.g. "ZA"
  rateBps: number; // basis points: 1500 = 15.00%
  scope: TaxScope;
  category: TaxCategory;
  taxControlAccountCode: string; // e.g. 2200
  effectiveFrom: IsoDate;
  effectiveTo?: IsoDate;
  isDefault: boolean;
  active: boolean;
  createdAt: IsoTimestamp;
}

/* 17. FinancialPeriod */
export type FinancialPeriodStatus = 'OPEN' | 'CLOSED' | 'LOCKED';

export interface FinancialPeriod {
  id: string;
  organisationId: string;
  name: string; // e.g. "FY 2026/27 — March 2026"
  startDate: IsoDate;
  endDate: IsoDate;
  fiscalYear: string; // e.g. "2026/27"
  status: FinancialPeriodStatus;
  closedAt?: IsoTimestamp;
  closedByUserId?: string;
  lockedAt?: IsoTimestamp;
  lockedByUserId?: string;
  createdAt: IsoTimestamp;
}

/* 18. AuditLog (append-only immutable trail) */
export type AuditEntityType =
  | 'ORGANISATION'
  | 'USER'
  | 'CUSTOMER'
  | 'SUPPLIER'
  | 'ACCOUNT'
  | 'JOURNAL'
  | 'INVOICE'
  | 'BILL'
  | 'PAYMENT'
  | 'EXPENSE'
  | 'BANK_ACCOUNT'
  | 'BANK_TRANSACTION'
  | 'TAX_CODE'
  | 'FINANCIAL_PERIOD';

export interface AuditLog {
  id: string;
  organisationId: string;
  actorUserId: string;
  actorName: string;
  action: string; // e.g. "JOURNAL_POSTED", "INVOICE_SUBMITTED", "PERIOD_LOCKED"
  entityType: AuditEntityType;
  entityId: string;
  entityReference?: string;
  summary: string;
  metadata?: Readonly<Record<string, string | number | boolean | null>>;
  timestamp: IsoTimestamp;
}

/* Domain Errors */
export class DomainError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

/* Multi-tenant platform state envelope */
export interface PlatformCounters {
  journal: number;
  invoice: number;
  creditNote: number;
  bill: number;
  expense: number;
  payment: number;
  audit: number;
}

export interface PlatformState {
  schemaVersion: number;
  activeOrganisationId: string;
  activeUserId: string;
  organisations: readonly Organisation[];
  users: readonly User[];
  customers: readonly Customer[];
  suppliers: readonly Supplier[];
  accounts: readonly Account[];
  taxCodes: readonly TaxCode[];
  financialPeriods: readonly FinancialPeriod[];
  bankAccounts: readonly BankAccount[];
  journals: readonly Journal[];
  invoices: readonly Invoice[];
  bills: readonly Bill[];
  payments: readonly Payment[];
  expenses: readonly Expense[];
  bankTransactions: readonly BankTransaction[];
  auditLogs: readonly AuditLog[];
  countersByOrg: Readonly<Record<string, PlatformCounters>>;
}
