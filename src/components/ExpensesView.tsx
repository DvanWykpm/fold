import { useMemo, useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import type { Expense, PlatformState, TaxBasis } from '../domain/entities.ts';
import {
  formatZaDate,
  formatZar,
  getOrgAccounts,
  getOrgTaxCodes,
  parseZarToCents,
  splitTaxAmount,
} from '../accounting/index.ts';
import { recordDirectExpense } from '../application/index.ts';
import { SIMULATION_DATE_ISO } from '../lib/simulation.ts';
import { DataTable, type DataTableColumn } from './DataTable.tsx';
import { PageHeader } from './ui/PageHeader.tsx';
import { DetailDrawer } from './ui/DetailDrawer.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { CurrencyDisplay } from './ui/CurrencyDisplay.tsx';
import { StatusText } from './StatusText.tsx';

interface ExpensesViewProps {
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  openCreateDrawer: boolean;
  onToggleCreateDrawer: (open: boolean) => void;
  onStateChange: (nextState: PlatformState) => void;
  onSelectJournal: (journalId: string) => void;
}

export function ExpensesView({
  state,
  organisationId,
  actorUserId,
  openCreateDrawer,
  onToggleCreateDrawer,
  onStateChange,
  onSelectJournal,
}: ExpensesViewProps) {
  const org = state.organisations.find((o) => o.id === organisationId)!;
  const expenseAccounts = useMemo(
    () => getOrgAccounts(state, organisationId).filter((a) => a.type === 'EXPENSE'),
    [state, organisationId],
  );
  const taxCodes = useMemo(
    () => getOrgTaxCodes(state.taxCodes, organisationId).filter((t) => t.active),
    [state.taxCodes, organisationId],
  );
  const defaultTaxId = taxCodes.find((t) => t.isDefault)?.id ?? taxCodes[0]?.id ?? '';

  const [date, setDate] = useState(SIMULATION_DATE_ISO);
  const [payeeName, setPayeeName] = useState('');
  const [description, setDescription] = useState('');
  const [accountCode, setAccountCode] = useState('5100');
  const [taxCodeId, setTaxCodeId] = useState(defaultTaxId);
  const [taxBasis, setTaxBasis] = useState<TaxBasis>('INCLUSIVE');
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const expenses = useMemo(
    () =>
      state.expenses
        .filter((e) => e.organisationId === organisationId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)),
    [state.expenses, organisationId],
  );

  const previewSplit = useMemo(() => {
    const cents = parseZarToCents(amountText);
    const tc = taxCodes.find((t) => t.id === taxCodeId);
    if (!cents || cents <= 0 || !tc) return null;
    try {
      return splitTaxAmount(cents, tc, taxBasis, org.taxRegime, date);
    } catch {
      return null;
    }
  }, [amountText, taxCodes, taxCodeId, taxBasis, org.taxRegime, date]);

  const totalSpent = expenses.reduce((s, e) => s + e.totalCents, 0);

  const columns: DataTableColumn<Expense>[] = [
    {
      id: 'number',
      header: 'Reference',
      sortable: true,
      sortValue: (e) => e.number,
      searchValue: (e) => e.number,
      exportValue: (e) => e.number,
      render: (e) => {
        const j = e.journalId ? state.journals.find((x) => x.id === e.journalId) : undefined;
        return (
          <div>
            <div className="font-mono text-xs font-medium text-k-ink">{e.number}</div>
            {j && (
              <button
                type="button"
                onClick={() => onSelectJournal(j.id)}
                className="font-mono text-[11px] text-k-ink-muted underline underline-offset-2 hover:text-k-ink"
              >
                {j.reference}
              </button>
            )}
          </div>
        );
      },
    },
    {
      id: 'date',
      header: 'Date',
      sortable: true,
      sortValue: (e) => e.date,
      exportValue: (e) => e.date,
      render: (e) => <span className="font-mono text-xs text-k-ink-2">{formatZaDate(e.date)}</span>,
    },
    {
      id: 'payee',
      header: 'Payee & Description',
      sortable: true,
      sortValue: (e) => e.payeeName,
      searchValue: (e) => `${e.payeeName} ${e.description}`,
      exportValue: (e) => `${e.payeeName} - ${e.description}`,
      render: (e) => (
        <div>
          <div className="text-sm font-medium text-k-ink">{e.payeeName}</div>
          <div className="text-xs text-k-ink-muted">{e.description}</div>
        </div>
      ),
    },
    {
      id: 'account',
      header: 'Account',
      exportValue: (e) => e.expenseAccountCode,
      render: (e) => <span className="font-mono text-xs text-k-ink-2">{e.expenseAccountCode}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      render: (e) => <StatusText status={e.status} />,
    },
    {
      id: 'tax',
      header: 'VAT / Tax',
      align: 'right',
      exportValue: (e) => (e.taxCents / 100).toFixed(2),
      render: (e) => <CurrencyDisplay cents={e.taxCents} className="text-xs text-k-ink-2" />,
    },
    {
      id: 'total',
      header: 'Total',
      align: 'right',
      sortable: true,
      sortValue: (e) => e.totalCents,
      exportValue: (e) => (e.totalCents / 100).toFixed(2),
      render: (e) => <CurrencyDisplay cents={e.totalCents} className="text-xs font-medium text-k-ink" />,
    },
  ];

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amountCents = parseZarToCents(amountText);
    if (!amountCents || amountCents <= 0) {
      setError('Enter a valid amount greater than R 0.00.');
      return;
    }
    try {
      const res = recordDirectExpense(state, {
        organisationId,
        actorUserId,
        date,
        payeeName,
        description,
        expenseAccountCode: accountCode,
        taxCodeId,
        taxBasis,
        amountCents,
      });
      onStateChange(res.state);
      toast.success(`Posted expense ${res.expense.number} (${res.journal.reference})`);
      setPayeeName('');
      setDescription('');
      setAmountText('');
      onToggleCreateDrawer(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record expense.');
    }
  }

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title="Expenses"
        description="Record immediate card, EFT, or petty cash expenses directly against Bank 1000 with automated tax splitting."
        meta={`${expenses.length} recorded · Total ${formatZar(totalSpent)}`}
        actions={
          <button
            type="button"
            onClick={() => onToggleCreateDrawer(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Expense
          </button>
        }
      />

      {expenses.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No direct expenses recorded"
          description="Supplier bills on credit live under Purchases → Bills. Use Expenses for immediate cash or card payments."
          actionLabel="Record First Expense"
          onAction={() => onToggleCreateDrawer(true)}
        />
      ) : (
        <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
          <DataTable
            rows={expenses}
            columns={columns}
            searchPlaceholder="Search payee, reference, description…"
            exportFilename={`${org.id}-expenses.csv`}
          />
        </div>
      )}

      <DetailDrawer
        open={openCreateDrawer}
        title="Record Direct Expense"
        subtitle="Posts DR Expense (+ Input VAT) / CR Bank 1000 via the accounting engine."
        widthClass="max-w-md"
        onClose={() => onToggleCreateDrawer(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Date</span>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs font-mono focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Amount (ZAR)</span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-right fig-table focus:border-k-accent focus:outline-none"
              />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-k-ink-2">Payee / Merchant</span>
            <input
              type="text"
              required
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
              placeholder="e.g. BrightClean Office Services"
              className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm focus:border-k-accent focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-k-ink-2">Description</span>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Monthly studio cleaning"
              className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm focus:border-k-accent focus:outline-none"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-k-ink-2">Expense Account</span>
            <select
              value={accountCode}
              onChange={(e) => setAccountCode(e.target.value)}
              className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-xs focus:border-k-accent focus:outline-none"
            >
              {expenseAccounts.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Tax Code</span>
              <select
                value={taxCodeId}
                onChange={(e) => setTaxCodeId(e.target.value)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-2.5 py-2 text-xs focus:border-k-accent focus:outline-none"
              >
                {taxCodes.map((tc) => (
                  <option key={tc.id} value={tc.id}>
                    {tc.code} ({(tc.rateBps / 100).toFixed(0)}%)
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Tax Basis</span>
              <select
                value={taxBasis}
                onChange={(e) => setTaxBasis(e.target.value as TaxBasis)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-2.5 py-2 text-xs focus:border-k-accent focus:outline-none"
              >
                <option value="INCLUSIVE">Inclusive</option>
                <option value="EXCLUSIVE">Exclusive</option>
              </select>
            </label>
          </div>

          {previewSplit && (
            <div className="rounded-xl border border-k-border bg-k-surface-alt p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between text-k-ink-2">
                <span>Net expense</span>
                <CurrencyDisplay cents={previewSplit.netCents} />
              </div>
              <div className="flex justify-between text-k-ink-2">
                <span>Input tax ({previewSplit.effectiveRateBps / 100}%)</span>
                <CurrencyDisplay cents={previewSplit.taxCents} />
              </div>
              <div className="flex justify-between border-t border-k-border pt-1.5 font-semibold text-k-ink">
                <span>Paid from Bank 1000</span>
                <CurrencyDisplay cents={previewSplit.grossCents} />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-k-neg bg-k-neg-bg px-3 py-2 text-xs text-k-neg">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4 border-t border-k-border">
            <button
              type="button"
              onClick={() => onToggleCreateDrawer(false)}
              className="rounded-xl border border-k-border bg-k-surface px-4 py-2 text-xs font-medium hover:border-k-border-strong transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors"
            >
              Post Expense
            </button>
          </div>
        </form>
      </DetailDrawer>
    </div>
  );
}
