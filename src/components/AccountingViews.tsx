import { useMemo, useState } from 'react';
import { ArrowRight, Landmark, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type {
  AuditLog,
  FinancialPeriodStatus,
  Journal,
  PlatformState,
} from '../domain/entities.ts';
import {
  computeTrialBalance,
  formatZaDate,
  getOrgAccounts,
  getOrgPeriods,
  journalsToCsv,
} from '../accounting/index.ts';
import { getOrgAuditLogs, setFinancialPeriodStatus } from '../application/index.ts';
import { downloadTextFile } from '../lib/storage.ts';
import { DataTable, type DataTableColumn } from './DataTable.tsx';
import { PageHeader } from './ui/PageHeader.tsx';
import { CurrencyDisplay } from './ui/CurrencyDisplay.tsx';
import { FinancialFigure } from './ui/FinancialFigure.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { StatusText } from './StatusText.tsx';

/* 1. Banking Overview */
export function BankingOverviewView({
  state,
  organisationId,
  onOpenReconciliation,
}: {
  state: PlatformState;
  organisationId: string;
  onOpenReconciliation: () => void;
}) {
  const bankAccounts = state.bankAccounts.filter((b) => b.organisationId === organisationId);
  const tb = useMemo(() => computeTrialBalance(state, organisationId), [state, organisationId]);

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Banking"
        description="Connected bank accounts mapped to general ledger cash accounts with live reconciliation progress."
        actions={
          <button
            type="button"
            onClick={onOpenReconciliation}
            className="rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
          >
            Open Reconciliation
          </button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {bankAccounts.map((acc) => {
          const ledgerBalance =
            tb.rows.find((r) => r.account.code === acc.ledgerAccountCode)?.signedBalanceCents ?? 0;
          const txns = state.bankTransactions.filter(
            (t) => t.organisationId === organisationId && t.bankAccountId === acc.id,
          );
          const statementSum = txns.reduce((s, t) => s + t.amountCents, 0);
          const unmatched = txns.filter((t) => t.status === 'UNRECONCILED').length;
          const matched = txns.filter((t) => t.status === 'RECONCILED').length;

          return (
            <div key={acc.id} className="rounded-2xl border border-k-border bg-k-surface p-6 space-y-5 k-card-shadow">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-k-border bg-k-surface-alt">
                    <Landmark className="h-4 w-4 text-k-accent-text" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-k-ink">{acc.name}</div>
                    <div className="fig-meta mt-0.5 text-k-ink-muted">
                      {acc.bankName} · {acc.accountNumberMasked} · <span className="fig-code">GL {acc.ledgerAccountCode}</span>
                    </div>
                  </div>
                </div>
                <span className="fig-code text-[10px] text-k-ink-muted uppercase">{acc.currency}</span>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-k-border-subtle pt-4">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                    Ledger Balance
                  </div>
                  <div className="mt-1.5">
                    <FinancialFigure cents={ledgerBalance} variant="secondary" className="text-k-ink" />
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                    Imported Statement Net
                  </div>
                  <div className="mt-1.5">
                    <FinancialFigure cents={statementSum} variant="secondary" className="text-k-ink-2" />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-k-border-subtle pt-4 text-xs">
                <div className="text-k-ink-2">
                  {matched} reconciled ·{' '}
                  <span className={unmatched > 0 ? 'font-semibold text-k-orange-text' : 'text-k-pos font-medium'}>
                    {unmatched} unmatched
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenReconciliation}
                  className="inline-flex items-center gap-1 font-semibold text-k-accent-text hover:opacity-75 transition-opacity"
                >
                  Reconcile <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 2. Chart of Accounts */
export function ChartOfAccountsView({
  state,
  organisationId,
  onDrillAccount,
}: {
  state: PlatformState;
  organisationId: string;
  onDrillAccount: (accountCode: string) => void;
}) {
  const accounts = useMemo(() => getOrgAccounts(state, organisationId), [state, organisationId]);
  const tb = useMemo(() => computeTrialBalance(state, organisationId), [state, organisationId]);
  const balanceMap = useMemo(
    () => new Map(tb.rows.map((r) => [r.account.code, r.signedBalanceCents])),
    [tb],
  );

  const rows = accounts.map((a) => ({
    ...a,
    balanceCents: balanceMap.get(a.code) ?? 0,
  }));

  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'code',
      header: 'Code',
      sortable: true,
      sortValue: (r) => r.code,
      searchValue: (r) => r.code,
      exportValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs font-semibold text-k-ink">{r.code}</span>,
    },
    {
      id: 'name',
      header: 'Account Name',
      sortable: true,
      sortValue: (r) => r.name,
      searchValue: (r) => `${r.name} ${r.category}`,
      exportValue: (r) => r.name,
      render: (r) => (
        <div>
          <div className="text-sm font-medium text-k-ink">{r.name}</div>
          <div className="text-xs text-k-ink-muted">{r.category}</div>
        </div>
      ),
    },
    {
      id: 'type',
      header: 'Type',
      sortable: true,
      sortValue: (r) => r.type,
      exportValue: (r) => r.type,
      render: (r) => <span className="text-xs text-k-ink-2">{r.type}</span>,
    },
    {
      id: 'cashFlow',
      header: 'Cash Flow',
      exportValue: (r) => r.cashFlowCategory,
      render: (r) => <span className="font-mono text-[11px] text-k-ink-muted">{r.cashFlowCategory}</span>,
    },
    {
      id: 'normal',
      header: 'Normal',
      exportValue: (r) => r.normalBalance,
      render: (r) => <span className="font-mono text-[11px] text-k-ink-muted">{r.normalBalance}</span>,
    },
    {
      id: 'balance',
      header: 'Balance',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.balanceCents,
      exportValue: (r) => (r.balanceCents / 100).toFixed(2),
      render: (r) => <CurrencyDisplay cents={r.balanceCents} className="text-xs font-medium text-k-ink" />,
    },
  ];

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Chart of Accounts"
        description="Structured South African services chart of accounts. Click any row to inspect its posted General Ledger movements."
        meta={`${accounts.length} accounts`}
      />
      <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
        <DataTable
          rows={rows}
          columns={columns}
          searchPlaceholder="Search account code or name…"
          exportFilename={`${organisationId}-chart-of-accounts.csv`}
          onRowClick={(r) => onDrillAccount(r.code)}
          pageSize={20}
        />
      </div>
    </div>
  );
}

/* 3. Journal Entries Register */
export function JournalEntriesView({
  state,
  organisationId,
  onSelectJournal,
  onOpenManualJournal,
}: {
  state: PlatformState;
  organisationId: string;
  onSelectJournal: (journalId: string) => void;
  onOpenManualJournal: () => void;
}) {
  const journals = useMemo(
    () =>
      state.journals
        .filter((j) => j.organisationId === organisationId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.reference.localeCompare(a.reference)),
    [state.journals, organisationId],
  );

  const columns: DataTableColumn<Journal>[] = [
    {
      id: 'date',
      header: 'Date',
      sortable: true,
      sortValue: (j) => `${j.date}-${j.reference}`,
      searchValue: (j) => j.date,
      exportValue: (j) => j.date,
      render: (j) => <span className="font-mono text-xs text-k-ink-2">{formatZaDate(j.date)}</span>,
    },
    {
      id: 'reference',
      header: 'Journal',
      sortable: true,
      sortValue: (j) => j.reference,
      searchValue: (j) => j.reference,
      exportValue: (j) => j.reference,
      render: (j) => <span className="font-mono text-xs font-semibold text-k-ink">{j.reference}</span>,
    },
    {
      id: 'memo',
      header: 'Description',
      sortable: true,
      sortValue: (j) => j.memo,
      searchValue: (j) => `${j.memo} ${j.entries.map((e) => e.accountCode).join(' ')}`,
      exportValue: (j) => j.memo,
      render: (j) => (
        <div>
          <div className="text-sm text-k-ink">{j.memo}</div>
          <div className="mt-0.5 text-[11px] font-mono text-k-ink-muted">
            {j.entries.map((e) => `${e.debitCents > 0 ? 'DR' : 'CR'} ${e.accountCode}`).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      id: 'source',
      header: 'Source',
      sortable: true,
      sortValue: (j) => j.sourceType,
      exportValue: (j) => j.sourceType,
      render: (j) => <span className="text-xs text-k-ink-2">{j.sourceType.replace(/_/g, ' ')}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (j) => j.status,
      render: (j) => <StatusText status={j.status} />,
    },
    {
      id: 'amount',
      header: 'Amount',
      align: 'right',
      sortable: true,
      sortValue: (j) => j.totalDebitCents,
      exportValue: (j) => (j.totalDebitCents / 100).toFixed(2),
      render: (j) => <CurrencyDisplay cents={j.totalDebitCents} className="text-xs font-medium text-k-ink" />,
    },
  ];

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Journal Entries"
        description="Immutable double-entry ledger transactions. Click any entry to inspect lines, audit history, or post an opposing reversal."
        meta={`${journals.length} entries`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadTextFile(`${organisationId}-ledger.csv`, journalsToCsv(state, organisationId))}
              className="rounded-xl border border-k-border bg-k-surface px-3.5 py-2 text-xs font-medium text-k-ink hover:border-k-accent/60 transition-colors whitespace-nowrap"
            >
              Export All Lines
            </button>
            <button
              type="button"
              onClick={onOpenManualJournal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Journal
            </button>
          </div>
        }
      />

      <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
        <DataTable
          rows={journals}
          columns={columns}
          searchPlaceholder="Search journal ref, memo, account…"
          exportFilename={`${organisationId}-journals.csv`}
          onRowClick={(j) => onSelectJournal(j.id)}
          pageSize={12}
        />
      </div>
    </div>
  );
}

/* 4. General Ledger (Account line-by-line drill-down) */
export function GeneralLedgerView({
  state,
  organisationId,
  initialAccountCode,
  onSelectJournal,
}: {
  state: PlatformState;
  organisationId: string;
  initialAccountCode: string;
  onSelectJournal: (journalId: string) => void;
}) {
  const accounts = useMemo(() => getOrgAccounts(state, organisationId), [state, organisationId]);
  const [accountFilter, setAccountFilter] = useState(initialAccountCode || 'ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const lines = useMemo(() => {
    const out: {
      id: string;
      journalId: string;
      journalRef: string;
      date: string;
      status: Journal['status'];
      accountCode: string;
      accountName: string;
      description: string;
      debitCents: number;
      creditCents: number;
    }[] = [];

    const accountMap = new Map(accounts.map((a) => [a.code, a]));
    const journals = state.journals
      .filter((j) => j.organisationId === organisationId && j.status !== 'DRAFT')
      .filter((j) => (!fromDate || j.date >= fromDate) && (!toDate || j.date <= toDate))
      .sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));

    for (const j of journals) {
      for (const e of j.entries) {
        if (accountFilter !== 'ALL' && e.accountCode !== accountFilter) continue;
        out.push({
          id: e.id,
          journalId: j.id,
          journalRef: j.reference,
          date: j.date,
          status: j.status,
          accountCode: e.accountCode,
          accountName: accountMap.get(e.accountCode)?.name ?? e.accountCode,
          description: e.description,
          debitCents: e.debitCents,
          creditCents: e.creditCents,
        });
      }
    }
    return out;
  }, [state.journals, organisationId, accounts, accountFilter, fromDate, toDate]);

  const totalDr = lines.reduce((s, l) => s + l.debitCents, 0);
  const totalCr = lines.reduce((s, l) => s + l.creditCents, 0);

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="General Ledger"
        description="Complete posted debit and credit line detail derived from immutable JournalEntry records."
        meta={`${lines.length} ledger lines`}
      />

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-k-border bg-k-surface p-4 k-card-shadow">
        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="rounded-xl border border-k-border bg-k-surface-alt px-3 py-1.5 text-xs focus:border-k-accent focus:outline-none"
        >
          <option value="ALL">All Accounts</option>
          {accounts.map((a) => (
            <option key={a.code} value={a.code}>
              {a.code} — {a.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="rounded-xl border border-k-border bg-k-surface-alt px-2.5 py-1.5 text-xs font-mono focus:border-k-accent focus:outline-none"
        />
        <span className="text-xs text-k-ink-muted">to</span>
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="rounded-xl border border-k-border bg-k-surface-alt px-2.5 py-1.5 text-xs font-mono focus:border-k-accent focus:outline-none"
        />
        {(accountFilter !== 'ALL' || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setAccountFilter('ALL');
              setFromDate('');
              setToDate('');
            }}
            className="text-xs text-k-accent-text underline underline-offset-4 hover:opacity-75"
          >
            Reset filters
          </button>
        )}
      </div>

      <div className="rounded-2xl border border-k-border bg-k-surface overflow-x-auto k-card-shadow">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-k-border-strong text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Journal</th>
              <th className="py-3 px-4">Account</th>
              <th className="py-3 px-4">Description</th>
              <th className="py-3 px-4 text-right">Debit</th>
              <th className="py-3 px-4 text-right">Credit</th>
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-xs text-k-ink-muted">
                  No posted ledger lines match the selected filters.
                </td>
              </tr>
            ) : (
              lines.map((line) => (
                <tr
                  key={line.id}
                  tabIndex={0}
                  onClick={() => onSelectJournal(line.journalId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectJournal(line.journalId);
                    }
                  }}
                  className="border-b border-k-border-subtle hover:bg-k-surface-alt focus-visible:bg-k-surface-alt cursor-pointer text-xs"
                >
                  <td className="py-2.5 px-4 fig-meta text-k-ink-2 whitespace-nowrap">
                    {formatZaDate(line.date)}
                  </td>
                  <td className="py-2.5 px-4 fig-ref font-medium text-k-ink whitespace-nowrap">
                    {line.journalRef}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <span className="fig-code font-medium text-k-ink">{line.accountCode}</span>
                    <span className="ml-2 text-k-ink-muted">{line.accountName}</span>
                  </td>
                  <td className="py-2.5 px-4 text-k-ink">{line.description}</td>
                  <td className="py-2.5 px-4 text-right">
                    {line.debitCents > 0 ? <CurrencyDisplay cents={line.debitCents} /> : <span className="text-k-ink-muted">—</span>}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {line.creditCents > 0 ? <CurrencyDisplay cents={line.creditCents} /> : <span className="text-k-ink-muted">—</span>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-k-border-strong double-rule-bottom text-xs font-semibold bg-k-surface-alt">
              <td colSpan={4} className="py-3 px-4">Totals</td>
              <td className="py-3 px-4 text-right"><CurrencyDisplay cents={totalDr} /></td>
              <td className="py-3 px-4 text-right"><CurrencyDisplay cents={totalCr} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/* 5. Financial Periods */
export function FinancialPeriodsView({
  state,
  organisationId,
  actorUserId,
  onStateChange,
}: {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  onStateChange: (nextState: PlatformState) => void;
}) {
  const periods = useMemo(() => getOrgPeriods(state.financialPeriods, organisationId), [state.financialPeriods, organisationId]);
  const [lockCandidateId, setLockCandidateId] = useState<string | null>(null);

  function transition(periodId: string, status: FinancialPeriodStatus) {
    try {
      const res = setFinancialPeriodStatus(state, {
        organisationId,
        actorUserId,
        periodId,
        status,
      });
      onStateChange(res.state);
      toast.success(`${res.period.name} is now ${status}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update period.');
    }
  }

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Financial Periods"
        description="Enforce posting discipline across South African fiscal year periods. Journals cannot be posted into CLOSED or LOCKED periods."
      />

      <div className="rounded-2xl border border-k-border bg-k-surface divide-y divide-k-border-subtle overflow-hidden k-card-shadow">
        {periods.map((p) => {
          const jCount = state.journals.filter((j) => j.periodId === p.id).length;
          return (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
              <div>
                <div className="text-sm font-semibold text-k-ink">{p.name}</div>
                <div className="mt-1 fig-meta text-k-ink-muted">
                  {formatZaDate(p.startDate)} — {formatZaDate(p.endDate)} · {jCount} posted journal{jCount === 1 ? '' : 's'}
                </div>
              </div>
              <div className="flex items-center gap-4">
                <StatusText status={p.status} />
                {p.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() => transition(p.id, 'CLOSED')}
                    className="rounded-xl border border-k-border-strong bg-k-surface px-3.5 py-1.5 text-xs font-medium hover:bg-k-hover transition-colors"
                  >
                    Close Period
                  </button>
                )}
                {p.status === 'CLOSED' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => transition(p.id, 'OPEN')}
                      className="rounded-xl border border-k-border bg-k-surface px-3.5 py-1.5 text-xs font-medium hover:border-k-border-strong transition-colors"
                    >
                      Reopen
                    </button>
                    <button
                      type="button"
                      onClick={() => setLockCandidateId(p.id)}
                      className="rounded-xl bg-k-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors"
                    >
                      Lock Permanently
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(lockCandidateId)}
        title="Permanently lock financial period?"
        description="Once locked, this period cannot be reopened and no future journals or reversals can be posted within its date range."
        confirmLabel="Lock Period"
        destructive
        onCancel={() => setLockCandidateId(null)}
        onConfirm={() => {
          if (lockCandidateId) transition(lockCandidateId, 'LOCKED');
          setLockCandidateId(null);
        }}
      />
    </div>
  );
}

/* 6. Activity / Audit Log */
export function AuditLogView({
  state,
  organisationId,
  title = 'Activity & Audit Log',
}: {
  state: PlatformState;
  organisationId: string;
  title?: string;
}) {
  const logs = useMemo(() => getOrgAuditLogs(state, organisationId), [state, organisationId]);
  const [entityFilter, setEntityFilter] = useState('ALL');

  const filtered = useMemo(
    () => (entityFilter === 'ALL' ? logs : logs.filter((l) => l.entityType === entityFilter)),
    [logs, entityFilter],
  );

  const entityTypes = useMemo(() => Array.from(new Set(logs.map((l) => l.entityType))).sort(), [logs]);

  const columns: DataTableColumn<AuditLog>[] = [
    {
      id: 'timestamp',
      header: 'Timestamp',
      sortable: true,
      sortValue: (l) => l.timestamp,
      exportValue: (l) => l.timestamp,
      render: (l) => (
        <span className="font-mono text-[11px] text-k-ink-2 tabular-nums whitespace-nowrap">
          {l.timestamp.replace('T', ' ').slice(0, 19)}
        </span>
      ),
    },
    {
      id: 'action',
      header: 'Action',
      sortable: true,
      sortValue: (l) => l.action,
      searchValue: (l) => `${l.action} ${l.entityReference ?? ''}`,
      exportValue: (l) => l.action,
      render: (l) => <span className="font-mono text-[11px] font-medium text-k-ink">{l.action}</span>,
    },
    {
      id: 'entity',
      header: 'Entity',
      sortable: true,
      sortValue: (l) => l.entityType,
      exportValue: (l) => `${l.entityType} ${l.entityReference ?? ''}`,
      render: (l) => (
        <span className="text-xs text-k-ink-2 whitespace-nowrap">
          {l.entityType}
          {l.entityReference && <span className="ml-1.5 font-mono text-k-ink">{l.entityReference}</span>}
        </span>
      ),
    },
    {
      id: 'summary',
      header: 'Summary',
      searchValue: (l) => l.summary,
      exportValue: (l) => l.summary,
      render: (l) => <span className="text-xs text-k-ink">{l.summary}</span>,
    },
    {
      id: 'actor',
      header: 'Actor',
      sortable: true,
      sortValue: (l) => l.actorName,
      searchValue: (l) => l.actorName,
      exportValue: (l) => l.actorName,
      render: (l) => <span className="text-xs text-k-ink-2">{l.actorName}</span>,
    },
  ];

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title={title}
        description="Append-only record of every accounting action, lifecycle change, tax update, and bank reconciliation."
        meta={`${filtered.length} events`}
      />
      <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
        <DataTable
          rows={filtered}
          columns={columns}
          searchPlaceholder="Search action, reference, summary…"
          exportFilename={`${organisationId}-audit-log.csv`}
          pageSize={15}
          toolbarExtra={
            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="rounded-xl border border-k-border bg-k-surface-alt px-3 py-1.5 text-xs focus:border-k-accent focus:outline-none"
            >
              <option value="ALL">All Entities</option>
              {entityTypes.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          }
        />
      </div>
    </div>
  );
}
