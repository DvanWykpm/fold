import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileUp,
  Landmark,
  Search,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import type { BankTransaction, PlatformState } from '../domain/entities.ts';
import {
  computeTrialBalance,
  formatZaDate,
  formatZar,
  getOrgAccounts,
  getOrgTaxCodes,
  splitTaxAmount,
} from '../accounting/index.ts';
import {
  type BankImportSummary,
  SAMPLE_BANK_CSV_IMPORT,
  importBankCsv,
  matchBankTransactionToDocument,
  reconcileBankTransactionWithJournal,
} from '../application/index.ts';
import { PageHeader } from './ui/PageHeader.tsx';
import { CurrencyDisplay } from './ui/CurrencyDisplay.tsx';
import { FinancialFigure } from './ui/FinancialFigure.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { StatusText } from './StatusText.tsx';

interface BankRecViewProps {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  defaultOpenImport?: boolean;
  onStateChange: (nextState: PlatformState) => void;
  onSelectJournal: (journalId: string) => void;
}

export function BankRecView({
  state,
  organisationId,
  actorUserId,
  defaultOpenImport = false,
  onStateChange,
  onSelectJournal,
}: BankRecViewProps) {
  const org = state.organisations.find((o) => o.id === organisationId)!;
  const orgBankAccounts = useMemo(
    () => state.bankAccounts.filter((b) => b.organisationId === organisationId && b.active),
    [state.bankAccounts, organisationId],
  );
  const [selectedBankId, setSelectedBankId] = useState<string>(orgBankAccounts[0]?.id ?? '');
  const activeBankAccount =
    orgBankAccounts.find((b) => b.id === selectedBankId) ?? orgBankAccounts[0];

  const orgTaxCodes = useMemo(
    () => getOrgTaxCodes(state.taxCodes, organisationId).filter((t) => t.active),
    [state.taxCodes, organisationId],
  );
  const defaultTaxCodeId =
    orgTaxCodes.find((t) => t.isDefault)?.id ?? orgTaxCodes[0]?.id ?? '';
  const exemptTaxCodeId =
    orgTaxCodes.find((t) => t.rateBps === 0)?.id ?? defaultTaxCodeId;

  const [importOpen, setImportOpen] = useState(defaultOpenImport);
  const [csvText, setCsvText] = useState('');
  const [importSummary, setImportSummary] = useState<Omit<BankImportSummary, 'state'> | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'UNRECONCILED' | 'RECONCILED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionMode, setActionMode] = useState<'match' | 'journal'>('match');
  const [journalAccountCode, setJournalAccountCode] = useState<string>('5100');
  const [journalTaxCodeId, setJournalTaxCodeId] = useState<string>(defaultTaxCodeId);
  const [journalDesc, setJournalDesc] = useState('');
  const [error, setError] = useState<string | null>(null);

  const bankTxns = useMemo(
    () =>
      state.bankTransactions
        .filter((t) => t.organisationId === organisationId)
        .filter((t) => (activeBankAccount ? t.bankAccountId === activeBankAccount.id : true))
        .sort((a, b) => b.date.localeCompare(a.date) || b.externalId.localeCompare(a.externalId)),
    [state.bankTransactions, organisationId, activeBankAccount],
  );

  const [selectedTxnId, setSelectedTxnId] = useState<string | null>(() => {
    const firstUnrec = bankTxns.find((t) => t.status === 'UNRECONCILED');
    return firstUnrec?.id ?? bankTxns[0]?.id ?? null;
  });

  const trialBalance = useMemo(
    () => computeTrialBalance(state, organisationId),
    [state, organisationId],
  );

  const ledgerBalanceCents = activeBankAccount
    ? (trialBalance.rows.find((r) => r.account.code === activeBankAccount.ledgerAccountCode)
        ?.signedBalanceCents ?? 0)
    : 0;
  const statementBalanceCents = useMemo(
    () => bankTxns.reduce((sum, t) => sum + t.amountCents, 0),
    [bankTxns],
  );
  const reconciliationDiffCents = ledgerBalanceCents - statementBalanceCents;

  const visibleTxns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bankTxns
      .filter((t) => (filter === 'ALL' ? true : t.status === filter))
      .filter((t) =>
        !q
          ? true
          : t.description.toLowerCase().includes(q) ||
            t.externalId.toLowerCase().includes(q) ||
            t.date.includes(q),
      );
  }, [bankTxns, filter, searchQuery]);

  const selectedTxn =
    bankTxns.find((t) => t.id === selectedTxnId) ?? visibleTxns[0] ?? null;

  const unreconciledCount = bankTxns.filter((t) => t.status === 'UNRECONCILED').length;
  const reconciledCount = bankTxns.filter((t) => t.status === 'RECONCILED').length;

  const offsetAccounts = useMemo(
    () =>
      getOrgAccounts(state, organisationId).filter(
        (a) => a.code !== (activeBankAccount?.ledgerAccountCode ?? '1000') && a.code !== '2200',
      ),
    [state, organisationId, activeBankAccount],
  );

  function findCandidateDocs(txn: BankTransaction) {
    const abs = Math.abs(txn.amountCents);
    if (txn.amountCents > 0) {
      return state.invoices
        .filter((i) => i.organisationId === organisationId && i.kind === 'INVOICE')
        .filter((i) => i.status === 'POSTED' || i.status === 'PARTIALLY_PAID')
        .filter((i) => i.totalCents - i.amountPaidCents - i.creditedCents >= abs)
        .map((i) => ({
          targetType: 'INVOICE' as const,
          id: i.id,
          number: i.number,
          contact: i.customerName,
          openCents: i.totalCents - i.amountPaidCents - i.creditedCents,
          dueDate: i.dueDate,
        }))
        .sort((a, b) => (a.openCents === abs ? -1 : b.openCents === abs ? 1 : a.dueDate.localeCompare(b.dueDate)));
    }
    return state.bills
      .filter((b) => b.organisationId === organisationId)
      .filter((b) => b.status === 'POSTED' || b.status === 'PARTIALLY_PAID')
      .filter((b) => b.totalCents - b.amountPaidCents - b.creditedCents >= abs)
      .map((b) => ({
        targetType: 'BILL' as const,
        id: b.id,
        number: b.number,
        contact: b.supplierName,
        openCents: b.totalCents - b.amountPaidCents - b.creditedCents,
        dueDate: b.dueDate,
      }))
      .sort((a, b) => (a.openCents === abs ? -1 : b.openCents === abs ? 1 : a.dueDate.localeCompare(b.dueDate)));
  }

  function selectTransaction(txn: BankTransaction) {
    setSelectedTxnId(txn.id);
    setJournalDesc(txn.description);
    setError(null);

    if (txn.status === 'UNRECONCILED') {
      const exact = findCandidateDocs(txn).some((d) => d.openCents === Math.abs(txn.amountCents));
      setActionMode(exact ? 'match' : 'journal');

      if (txn.amountCents < 0) {
        const lower = txn.description.toLowerCase();
        if (lower.includes('fee') || lower.includes('bank')) {
          setJournalAccountCode('5300');
          setJournalTaxCodeId(exemptTaxCodeId);
        } else if (lower.includes('clean')) {
          setJournalAccountCode('5100');
          setJournalTaxCodeId(org.taxRegime === 'STANDARD_VAT' ? defaultTaxCodeId : exemptTaxCodeId);
        } else {
          setJournalAccountCode('5200');
          setJournalTaxCodeId(org.taxRegime === 'STANDARD_VAT' ? defaultTaxCodeId : exemptTaxCodeId);
        }
      } else {
        setJournalAccountCode('4000');
        setJournalTaxCodeId(org.taxRegime === 'STANDARD_VAT' ? defaultTaxCodeId : exemptTaxCodeId);
      }
    }
  }

  function handleImport() {
    setError(null);
    const result = importBankCsv(state, {
      organisationId,
      actorUserId,
      bankAccountId: activeBankAccount?.id,
      csvText,
    });
    onStateChange(result.state);
    setImportSummary({
      imported: result.imported,
      skippedDuplicateIds: result.skippedDuplicateIds,
      errors: result.errors,
    });
    if (result.imported.length > 0) {
      toast.success(
        `Imported ${result.imported.length} line${result.imported.length === 1 ? '' : 's'}` +
          (result.skippedDuplicateIds.length > 0
            ? ` (${result.skippedDuplicateIds.length} duplicate${result.skippedDuplicateIds.length === 1 ? '' : 's'} skipped)`
            : ''),
      );
      selectTransaction(result.imported[0]);
    } else if (result.skippedDuplicateIds.length > 0) {
      toast.info(
        `All ${result.skippedDuplicateIds.length} line${result.skippedDuplicateIds.length === 1 ? '' : 's'} skipped as duplicates.`,
      );
    } else if (result.errors.length > 0) {
      toast.error(`CSV import reported ${result.errors.length} error(s).`);
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvText(reader.result);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleMatch(txn: BankTransaction, targetType: 'INVOICE' | 'BILL', targetId: string, docNumber: string) {
    setError(null);
    try {
      const res = matchBankTransactionToDocument(state, {
        organisationId,
        actorUserId,
        bankTransactionId: txn.id,
        targetType,
        targetId,
      });
      onStateChange(res.state);
      toast.success(`Matched ${txn.externalId} to ${docNumber} and reconciled.`);
      const nextUnrec = res.state.bankTransactions.find(
        (t) =>
          t.organisationId === organisationId &&
          (!activeBankAccount || t.bankAccountId === activeBankAccount.id) &&
          t.status === 'UNRECONCILED',
      );
      if (nextUnrec) selectTransaction(nextUnrec);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to match bank line.';
      setError(message);
      toast.error(message);
    }
  }

  function handleCreateJournal(txn: BankTransaction) {
    setError(null);
    try {
      const effectiveTaxId =
        org.taxRegime === 'TURNOVER_TAX' ? exemptTaxCodeId : journalTaxCodeId;
      const res = reconcileBankTransactionWithJournal(state, {
        organisationId,
        actorUserId,
        bankTransactionId: txn.id,
        accountCode: journalAccountCode,
        taxCodeId: effectiveTaxId,
        description: journalDesc,
      });
      onStateChange(res.state);
      toast.success(`Posted ${res.journal.reference} and reconciled ${txn.externalId}.`);
      const nextUnrec = res.state.bankTransactions.find(
        (t) =>
          t.organisationId === organisationId &&
          (!activeBankAccount || t.bankAccountId === activeBankAccount.id) &&
          t.status === 'UNRECONCILED',
      );
      if (nextUnrec) selectTransaction(nextUnrec);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to post reconciliation journal.';
      setError(message);
      toast.error(message);
    }
  }

  const candidates =
    selectedTxn && selectedTxn.status === 'UNRECONCILED' ? findCandidateDocs(selectedTxn) : [];

  const taxPreview = useMemo(() => {
    if (!selectedTxn || selectedTxn.status !== 'UNRECONCILED') return null;
    const effectiveTaxId = org.taxRegime === 'TURNOVER_TAX' ? exemptTaxCodeId : journalTaxCodeId;
    const tc = orgTaxCodes.find((t) => t.id === effectiveTaxId);
    if (!tc) return null;
    try {
      return splitTaxAmount(
        Math.abs(selectedTxn.amountCents),
        tc,
        'INCLUSIVE',
        org.taxRegime,
        selectedTxn.date,
      );
    } catch {
      return null;
    }
  }, [selectedTxn, orgTaxCodes, journalTaxCodeId, exemptTaxCodeId, org.taxRegime]);

  const matchedDocNumber = selectedTxn?.matchedDocumentId
    ? (state.invoices.find((i) => i.id === selectedTxn.matchedDocumentId)?.number ??
       state.bills.find((b) => b.id === selectedTxn.matchedDocumentId)?.number)
    : undefined;
  const matchedJournal = selectedTxn?.matchedJournalId
    ? state.journals.find((j) => j.id === selectedTxn.matchedJournalId)
    : undefined;

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Bank Reconciliation"
        description="Import bank statements with idempotent duplicate detection, match open invoices or bills, or post direct cash journals."
        meta={`${unreconciledCount} unmatched · ${reconciledCount} reconciled`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {orgBankAccounts.length > 0 && (
              <select
                value={activeBankAccount?.id ?? ''}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs font-mono text-k-ink focus:border-k-accent focus:outline-none k-card-shadow"
                aria-label="Select bank account"
              >
                {orgBankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.accountNumberMasked})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                importOpen
                  ? 'border border-k-border-strong bg-k-surface text-k-ink'
                  : 'bg-k-accent text-white hover:bg-k-accent-hover'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              {importOpen ? 'Hide Importer' : 'Import CSV'}
            </button>
          </div>
        }
      />

      {/* Reconciliation Summary Bar */}
      <section
        className="grid grid-cols-1 sm:grid-cols-3 rounded-2xl border border-k-border bg-k-surface divide-y sm:divide-y-0 sm:divide-x divide-k-border-subtle overflow-hidden k-card-shadow"
        aria-label="Reconciliation summary"
      >
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            Imported Statement Net
          </div>
          <div className="mt-2">
            <FinancialFigure cents={statementBalanceCents} variant="primary" className="text-k-ink" />
          </div>
          <div className="mt-1.5 text-xs text-k-ink-muted">
            Sum of {bankTxns.length} imported statement line{bankTxns.length === 1 ? '' : 's'}
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            Ledger Balance · <span className="fig-code">GL {activeBankAccount?.ledgerAccountCode ?? '1000'}</span>
          </div>
          <div className="mt-2">
            <FinancialFigure cents={ledgerBalanceCents} variant="primary" className="text-k-ink" />
          </div>
          <div className="mt-1.5 text-xs text-k-ink-muted">
            Derived from posted cash journal lines
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            Difference (Ledger − Statement)
          </div>
          <div className="mt-2">
            <FinancialFigure
              cents={reconciliationDiffCents}
              variant="primary"
              parensForNegative
              className={reconciliationDiffCents === 0 ? 'text-k-pos' : 'text-k-orange-text'}
            />
          </div>
          <div className="mt-1.5 text-xs text-k-ink-muted">
            {reconciliationDiffCents === 0
              ? 'Statement and ledger balances agree'
              : 'Reflects opening capital or unimported bank lines'}
          </div>
        </div>
      </section>

      {/* Collapsible CSV Import Panel */}
      {importOpen && (
        <section
          className="animate-lz-fade rounded-2xl border border-k-border bg-k-surface p-6 space-y-4 k-card-shadow"
          aria-label="Import bank CSV"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-k-border pb-3">
            <div>
              <h3 className="text-sm font-semibold text-k-ink">Import Bank Statement CSV</h3>
              <p className="mt-0.5 text-xs text-k-ink-muted">
                Format: <span className="font-mono text-k-ink">date,description,amount,external_id</span>. Duplicates are skipped idempotently per bank account.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  setCsvText(SAMPLE_BANK_CSV_IMPORT);
                  setImportSummary(null);
                }}
                className="text-xs font-medium text-k-ink underline underline-offset-4 hover:opacity-65 whitespace-nowrap"
              >
                Load sample CSV
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-k-ink underline underline-offset-4 hover:opacity-65 cursor-pointer whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" />
                Upload file
                <input type="file" accept=".csv,text/csv" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
          </div>

          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={4}
            placeholder={`date,description,amount,external_id\n2026-03-18,Debit Order — CloudDent Systems SA,-1150.00,FNB-20260318-002`}
            className="w-full rounded-xl border border-k-border bg-k-surface-alt p-3.5 font-mono text-xs text-k-ink leading-relaxed focus:border-k-accent focus:bg-k-surface focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-k-ink-2">
              {importSummary && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="font-semibold text-k-pos">
                    {importSummary.imported.length} imported
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={importSummary.skippedDuplicateIds.length > 0 ? 'text-k-warn' : ''}>
                    {importSummary.skippedDuplicateIds.length} duplicate
                    {importSummary.skippedDuplicateIds.length === 1 ? '' : 's'} skipped
                  </span>
                  {importSummary.skippedDuplicateIds.length > 0 && (
                    <span className="fig-ref text-k-ink-muted">
                      ({importSummary.skippedDuplicateIds.join(', ')})
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleImport}
              disabled={!csvText.trim()}
              className="rounded-xl bg-k-accent px-5 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              Import Statement Lines
            </button>
          </div>

          {importSummary && importSummary.errors.length > 0 && (
            <div className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg space-y-1">
              {importSummary.errors.map((err, i) => (
                <div key={i}>{err}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Two-Panel Matcha-Inspired Reconciliation Workspace */}
      {bankTxns.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No bank statement lines imported yet"
          description="Import a CSV statement to start matching receipts and payments against open invoices and bills."
          actionLabel="Import Sample CSV"
          onAction={() => {
            setImportOpen(true);
            setCsvText(SAMPLE_BANK_CSV_IMPORT);
          }}
        />
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-k-border bg-k-surface min-h-[520px] overflow-hidden k-card-shadow">
          {/* Left Panel: Bank Statement Feed */}
          <div className="lg:col-span-5 flex flex-col border-b lg:border-b-0 lg:border-r border-k-border">
            <div className="p-4 border-b border-k-border space-y-3 bg-k-surface-alt">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-k-ink-muted" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter description, external ID, date…"
                  className="w-full rounded-xl border border-k-border bg-k-surface pl-8 pr-3 py-1.5 text-xs focus:border-k-accent focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-4 text-xs">
                {(
                  [
                    ['ALL', `All (${bankTxns.length})`],
                    ['UNRECONCILED', `Unmatched (${unreconciledCount})`],
                    ['RECONCILED', `Matched (${reconciledCount})`],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFilter(val)}
                    className={`pb-1 border-b-2 font-medium transition-colors whitespace-nowrap ${
                      filter === val
                        ? 'border-k-border-strong text-k-ink'
                        : 'border-transparent text-k-ink-muted hover:text-k-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[560px] divide-y divide-k-border-subtle">
              {visibleTxns.length === 0 ? (
                <div className="px-4 py-12 text-center text-xs text-k-ink-muted">
                  No statement lines match the current filter.
                </div>
              ) : (
                visibleTxns.map((txn) => {
                  const isSelected = selectedTxn?.id === txn.id;
                  return (
                    <button
                      key={txn.id}
                      type="button"
                      onClick={() => selectTransaction(txn)}
                      className={`w-full text-left px-4 py-3.5 transition-colors border-l-2 ${
                        isSelected
                          ? 'border-l-k-accent bg-k-hover'
                          : 'border-l-transparent hover:bg-k-surface-alt'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-k-ink leading-snug line-clamp-2">
                            {txn.description}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-k-ink-muted">
                            <span>{formatZaDate(txn.date)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{txn.externalId}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <CurrencyDisplay
                            cents={txn.amountCents}
                            showPlus
                            className={`text-xs font-semibold block ${
                              txn.amountCents > 0 ? 'text-k-pos' : 'text-k-ink'
                            }`}
                          />
                          <StatusText status={txn.status} />
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Panel: Selected Line Detail & Reconciliation Controls */}
          <div className="lg:col-span-7 flex flex-col p-6">
            {!selectedTxn ? (
              <div className="flex-1 flex items-center justify-center text-xs text-k-ink-muted">
                Select a bank statement line to inspect and reconcile.
              </div>
            ) : (
              <div className="space-y-6">
                {/* Line Summary Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-k-border pb-5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-mono text-k-ink-2">{selectedTxn.externalId}</span>
                      <span aria-hidden="true" className="text-k-border">·</span>
                      <span className="font-mono text-k-ink-2">{formatZaDate(selectedTxn.date)}</span>
                      <span aria-hidden="true" className="text-k-border">·</span>
                      <StatusText status={selectedTxn.status} />
                    </div>
                    <h3 className="text-base font-semibold text-k-ink">
                      {selectedTxn.description}
                    </h3>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                      {selectedTxn.amountCents > 0 ? 'Money In' : 'Money Out'}
                    </div>
                    <FinancialFigure
                      cents={selectedTxn.amountCents}
                      variant="secondary"
                      showPlus
                      className={`mt-1 block ${
                        selectedTxn.amountCents > 0 ? 'text-k-pos' : 'text-k-ink'
                      }`}
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg">
                    {error}
                  </div>
                )}

                {selectedTxn.status === 'RECONCILED' ? (
                  <div className="rounded-xl border border-k-border bg-k-surface-alt p-6 space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-k-pos">
                      <CheckCircle2 className="h-4 w-4" />
                      Transaction Reconciled
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="text-k-ink-muted">Matched Document</div>
                        <div className="mt-1 font-mono font-medium text-k-ink">
                          {matchedDocNumber ?? 'Direct ledger entry'}
                        </div>
                      </div>
                      <div>
                        <div className="text-k-ink-muted">Linked Journal</div>
                        <div className="mt-1">
                          {matchedJournal ? (
                            <button
                              type="button"
                              onClick={() => onSelectJournal(matchedJournal.id)}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-k-ink underline underline-offset-4 hover:opacity-65"
                            >
                              {matchedJournal.reference}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <span className="text-k-ink-muted">—</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {selectedTxn.reconciledAt && (
                      <div className="text-[11px] font-mono text-k-ink-muted border-t border-k-border pt-3">
                        Reconciled {selectedTxn.reconciledAt.replace('T', ' ').slice(0, 19)} UTC
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Action Tabs */}
                    <div className="flex items-center gap-6 border-b border-k-border text-xs">
                      <button
                        type="button"
                        onClick={() => setActionMode('match')}
                        className={`pb-2.5 -mb-px border-b-2 font-medium whitespace-nowrap transition-colors ${
                          actionMode === 'match'
                            ? 'border-k-border-strong text-k-ink'
                            : 'border-transparent text-k-ink-muted hover:text-k-ink'
                        }`}
                      >
                        Suggested Matches ({candidates.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionMode('journal')}
                        className={`pb-2.5 -mb-px border-b-2 font-medium whitespace-nowrap transition-colors ${
                          actionMode === 'journal'
                            ? 'border-k-border-strong text-k-ink'
                            : 'border-transparent text-k-ink-muted hover:text-k-ink'
                        }`}
                      >
                        Create {selectedTxn.amountCents < 0 ? 'Expense' : 'Receipt'} Journal
                      </button>
                    </div>

                    {actionMode === 'match' ? (
                      candidates.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-k-border bg-k-surface-alt p-6 text-center space-y-3">
                          <div className="text-xs text-k-ink-2">
                            No open {selectedTxn.amountCents > 0 ? 'customer invoices' : 'supplier bills'} cover{' '}
                            <span className="fig-table font-semibold text-k-ink">
                              {formatZar(Math.abs(selectedTxn.amountCents))}
                            </span>.
                          </div>
                          <button
                            type="button"
                            onClick={() => setActionMode('journal')}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-k-border-strong bg-k-surface px-4 py-2 text-xs font-medium text-k-ink hover:bg-k-inverse-bg hover:text-k-inverse-ink transition-colors"
                          >
                            Post Direct {selectedTxn.amountCents < 0 ? 'Expense' : 'Receipt'} Journal
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {candidates.map((doc) => {
                            const isExact = doc.openCents === Math.abs(selectedTxn.amountCents);
                            return (
                              <div
                                key={doc.id}
                                className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 transition-colors ${
                                  isExact
                                    ? 'border-k-accent/50 bg-k-surface-alt'
                                    : 'border-k-border bg-k-surface hover:border-k-accent/40'
                                }`}
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="fig-ref font-semibold text-k-ink">
                                      {doc.number}
                                    </span>
                                    {isExact && (
                                      <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-k-pos">
                                        Exact match
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-k-ink-2">{doc.contact}</div>
                                  <div className="fig-meta text-k-ink-muted">
                                    Due {formatZaDate(doc.dueDate)} · Open {formatZar(doc.openCents)}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleMatch(selectedTxn, doc.targetType, doc.id, doc.number)
                                  }
                                  className="rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
                                >
                                  Match &amp; Reconcile
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <div className="space-y-4">
                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-k-ink-2">Offset Account</span>
                          <select
                            value={journalAccountCode}
                            onChange={(e) => setJournalAccountCode(e.target.value)}
                            className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs focus:border-k-accent focus:outline-none"
                          >
                            {offsetAccounts.map((a) => (
                              <option key={a.code} value={a.code}>
                                {a.code} — {a.name} ({a.type})
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-k-ink-2">Journal Description</span>
                          <input
                            type="text"
                            value={journalDesc}
                            onChange={(e) => setJournalDesc(e.target.value)}
                            className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs focus:border-k-accent focus:outline-none"
                          />
                        </label>

                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-k-ink-2">Tax Code (amounts inclusive)</span>
                          <select
                            value={org.taxRegime === 'TURNOVER_TAX' ? exemptTaxCodeId : journalTaxCodeId}
                            disabled={org.taxRegime === 'TURNOVER_TAX'}
                            onChange={(e) => setJournalTaxCodeId(e.target.value)}
                            className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs disabled:bg-k-hover focus:border-k-accent focus:outline-none"
                          >
                            {orgTaxCodes.map((tc) => (
                              <option key={tc.id} value={tc.id}>
                                {tc.code} — {tc.name} ({(tc.rateBps / 100).toFixed(0)}%)
                              </option>
                            ))}
                          </select>
                        </label>

                        {taxPreview && (
                          <div className="rounded-xl border border-k-border bg-k-surface-alt p-4 text-xs space-y-1.5">
                            <div className="flex justify-between text-k-ink-2">
                              <span>Net amount</span>
                              <CurrencyDisplay cents={taxPreview.netCents} />
                            </div>
                            <div className="flex justify-between text-k-ink-2">
                              <span>Tax ({taxPreview.effectiveRateBps / 100}%)</span>
                              <CurrencyDisplay cents={taxPreview.taxCents} />
                            </div>
                            <div className="flex justify-between border-t border-k-border pt-2 font-semibold text-k-ink">
                              <span>Total posted against GL {activeBankAccount?.ledgerAccountCode ?? '1000'}</span>
                              <CurrencyDisplay cents={taxPreview.grossCents} />
                            </div>
                          </div>
                        )}

                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => handleCreateJournal(selectedTxn)}
                            className="rounded-xl bg-k-accent px-5 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
                          >
                            Post Journal &amp; Reconcile
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
