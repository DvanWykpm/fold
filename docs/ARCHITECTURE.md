# FOLD — System Architecture & Engineering Specification

> Modern accounting. Serious business. — *Know where the business stands.*  
> Storage compatibility note: `PLATFORM_STORAGE_KEY` remains `ledgerza_platform_state_v2` so existing saved browser records carry over intact.

## 1. Domain Boundaries

```
src/
  domain/           Canonical 18 financial entities, RBAC permissions, shared errors
  accounting/       Authoritative double-entry engine (zero DOM / React dependencies)
    money.ts        BigInt-backed integer-cent arithmetic, ZAR & en-ZA date formatting
    tax.ts          Configurable, jurisdiction-aware TaxCode calculation engine
    periods.ts      FinancialPeriod open / closed / locked posting guards
    posting.ts      Balanced journal validation, idempotency, reversals, optimistic concurrency
    reports.ts      Ledger-derived Trial Balance, P&L, Balance Sheet, Cash Flow, VAT Summary
  application/      Application services orchestrating operational workflows -> accounting engine
    audit.ts        Append-only AuditLog writer & query helper
    contacts.ts     Customer, Supplier, TaxCode, FinancialPeriod, Organisation regime services
    documents.ts    Invoices, Credit Notes, Bills, Expenses & lifecycle transitions
    payments.ts     Payment & multi-document allocation (partial & full settlements)
    banking.ts      Multi-account idempotent bank CSV import & AR/AP/journal reconciliation
    seed.ts         Deterministic multi-organisation South African seed dataset
  infrastructure/   Persistence adapters & multi-tenant organisation scoping
    repository.ts   AccountingRepository interface, InMemoryRepository, LocalStorageRepository
  components/       FOLD React presentation layer (Warm Ivory light & Charcoal dark themes)
    brand/          FoldLogo SVG mark/wordmark/morph, FoldMascot, BrandKitView
    layout/         ApplicationSidebar (deep charcoal rail), Topbar, CommandPalette
    ui/             PageHeader, MetricCard, CurrencyDisplay, EmptyState, ConfirmDialog, DetailDrawer
    MarketingView.tsx  Public editorial landing page with live workspace preview
    DataTable.tsx   Reusable sorting, search, column visibility, selection, bulk actions, pagination, CSV export
    StatusText.tsx  Unboxed typographic status indicator for all lifecycle states
    JournalDrawer.tsx
    DashboardView.tsx
    InvoicesBillsView.tsx
    BankRecView.tsx
    ReportsView.tsx
    ContactsView.tsx
    ExpensesView.tsx
    AccountingViews.tsx
    SettingsView.tsx
```

## 2. Authoritative Accounting Rules

- **Integer Cents Only**: All monetary values are stored as safe integer cents (`1 ZAR = 100 cents`). Ratio calculations (`splitTaxAmount`, `multiplyQuantityCents`) use `BigInt` half-up rounding to prevent floating-point drift.
- **Double-Entry Invariant**: A `Journal` cannot post unless `sum(debitCents) === sum(creditCents)`, `totalDebitCents > 0`, every line is strictly debit OR credit (never both), and every amount is non-negative.
- **Immutability & Reversals**: Posted `Journal` and `JournalEntry` rows are never edited or deleted. Corrections append an opposing `POSTED` journal with swapped debits and credits linked via `reversesJournalId` / `reversedByJournalId`.
- **Single Source of Truth**: Trial Balance, Profit & Loss, Balance Sheet, Cash Flow Statement, and VAT/Tax Summary strictly aggregate posted/reversed `JournalEntry` lines. Operational documents (`Invoice`, `Bill`, `Expense`, `Payment`) never mutate account balances directly.
- **Idempotency & Concurrency**: Journal postings accept `idempotencyKey` and `expectedLedgerVersion` (incremented per organisation on every commit). Bank CSV imports deduplicate by `(organisationId, bankAccountId, externalId)`.
- **Financial Period Control**: Posting is rejected unless an `OPEN` `FinancialPeriod` covers the journal date. `LOCKED` periods are permanently immutable.
- **Multi-Tenancy & RBAC**: Every record carries `organisationId`. Service methods assert `Role -> Permission` checks (`OWNER`, `ACCOUNTANT`, `APPROVER`, `BOOKKEEPER`, `VIEWER`) scoped to the active organisation.

## 3. Canonical 18 Financial Entities

`Organisation`, `User`, `Customer`, `Supplier`, `Account`, `Journal`, `JournalEntry`, `Invoice` (incl. `CREDIT_NOTE`), `InvoiceLine`, `Bill`, `BillLine`, `Payment` (with `PaymentAllocation[]`), `Expense`, `BankAccount`, `BankTransaction`, `TaxCode`, `FinancialPeriod`, `AuditLog`.

## 4. Database Migration Path (PostgreSQL / Drizzle)

Current persistence uses `LocalStorageRepository` (schema v2) behind the `AccountingRepository` interface so the prototype runs immediately without external credentials. When moving to a hosted PostgreSQL backend:

1. Map the 18 entities to relational tables with composite unique constraints:
   - `UNIQUE (organisation_id, code)` on `accounts`, `tax_codes`, `customers`, `suppliers`
   - `UNIQUE (organisation_id, idempotency_key)` on `journals`, `invoices`, `bills`, `payments`
   - `UNIQUE (organisation_id, bank_account_id, external_id)` on `bank_transactions`
2. Store monetary columns as `BIGINT` (cents), never `FLOAT`/`DOUBLE`.
3. Add a PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `journal_entries` rejecting mutations to posted ledger lines.
4. Execute `postJournal` inside `BEGIN ... SELECT ledger_version FROM organisations WHERE id = $1 FOR UPDATE ... COMMIT`.
5. Enforce PostgreSQL Row-Level Security (RLS) keyed on `current_setting('app.organisation_id')`.
6. Move all permission checks and recalculation into authenticated server-side Express/API routes (never trusting client-submitted totals).

## 5. Implementation Status

- **Implemented & Tested**: 18-entity model, pure accounting engine, BigInt ZAR/tax math, configurable TaxCodes, FinancialPeriod locking, full document lifecycle, partial payments, credit notes, direct expenses, multi-account idempotent bank CSV import, Trial Balance, P&L, Balance Sheet, Cash Flow, VAT Summary, multi-org tenant switching, append-only AuditLog, reusable DataTable, automated test suite (`npm test`).
- **Deferred (requires backend infrastructure)**: Hosted PostgreSQL database, real user authentication (JWT/sessions/OAuth), server-side Express posting API, background queues, document OCR/extraction (Docling/PaddleOCR), AI accounting assistant, automated SARS eFiling exports.
