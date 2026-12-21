import { useMemo, useState } from 'react';
import { Plus, Users, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Customer, PlatformState, Supplier } from '../domain/entities.ts';
import { formatZar } from '../accounting/index.ts';
import { createCustomer, createSupplier, getOrgCustomers, getOrgSuppliers } from '../application/index.ts';
import { DataTable, type DataTableColumn } from './DataTable.tsx';
import { PageHeader } from './ui/PageHeader.tsx';
import { DetailDrawer } from './ui/DetailDrawer.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { CurrencyDisplay } from './ui/CurrencyDisplay.tsx';

interface ContactsViewProps {
  mode: 'CUSTOMER' | 'SUPPLIER';
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  openCreateDrawer: boolean;
  onToggleCreateDrawer: (open: boolean) => void;
  onStateChange: (nextState: PlatformState) => void;
}

type ContactRow = (Customer | Supplier) & {
  docCount: number;
  openBalanceCents: number;
  totalBilledCents: number;
};

export function ContactsView({
  mode,
  state,
  organisationId,
  actorUserId,
  openCreateDrawer,
  onToggleCreateDrawer,
  onStateChange,
}: ContactsViewProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [termsDays, setTermsDays] = useState('14');
  const [error, setError] = useState<string | null>(null);

  const isCustomer = mode === 'CUSTOMER';

  const rows = useMemo<ContactRow[]>(() => {
    if (isCustomer) {
      return getOrgCustomers(state, organisationId).map((c) => {
        const docs = state.invoices.filter(
          (i) => i.organisationId === organisationId && i.customerId === c.id && i.kind === 'INVOICE',
        );
        const openBalanceCents = docs
          .filter((d) => d.status === 'POSTED' || d.status === 'PARTIALLY_PAID')
          .reduce((s, d) => s + (d.totalCents - d.amountPaidCents - d.creditedCents), 0);
        const totalBilledCents = docs
          .filter((d) => ['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(d.status))
          .reduce((s, d) => s + d.totalCents, 0);
        return { ...c, docCount: docs.length, openBalanceCents, totalBilledCents };
      });
    }
    return getOrgSuppliers(state, organisationId).map((s) => {
      const docs = state.bills.filter(
        (b) => b.organisationId === organisationId && b.supplierId === s.id,
      );
      const openBalanceCents = docs
        .filter((d) => d.status === 'POSTED' || d.status === 'PARTIALLY_PAID')
        .reduce((sum, d) => sum + (d.totalCents - d.amountPaidCents - d.creditedCents), 0);
      const totalBilledCents = docs
        .filter((d) => ['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(d.status))
        .reduce((sum, d) => sum + d.totalCents, 0);
      return { ...s, docCount: docs.length, openBalanceCents, totalBilledCents };
    });
  }, [state, organisationId, isCustomer]);

  const columns: DataTableColumn<ContactRow>[] = [
    {
      id: 'code',
      header: 'Code',
      sortable: true,
      sortValue: (r) => r.code,
      searchValue: (r) => r.code,
      exportValue: (r) => r.code,
      render: (r) => <span className="font-mono text-xs text-k-ink-2">{r.code}</span>,
    },
    {
      id: 'name',
      header: isCustomer ? 'Customer' : 'Supplier',
      sortable: true,
      sortValue: (r) => r.name,
      searchValue: (r) => `${r.name} ${r.email ?? ''} ${r.vatNumber ?? ''}`,
      exportValue: (r) => r.name,
      render: (r) => (
        <div>
          <div className="text-sm font-medium text-k-ink">{r.name}</div>
          <div className="text-xs text-k-ink-muted">
            {r.email ?? 'No email'}
            {r.phone ? ` · ${r.phone}` : ''}
          </div>
        </div>
      ),
    },
    {
      id: 'vat',
      header: 'VAT Number',
      searchValue: (r) => r.vatNumber ?? '',
      exportValue: (r) => r.vatNumber ?? '',
      render: (r) => (
        <span className="font-mono text-xs text-k-ink-2">{r.vatNumber ?? '—'}</span>
      ),
    },
    {
      id: 'terms',
      header: 'Terms',
      sortable: true,
      sortValue: (r) => r.defaultTermsDays,
      exportValue: (r) => `${r.defaultTermsDays} days`,
      render: (r) => <span className="text-xs text-k-ink-2">{r.defaultTermsDays} days</span>,
    },
    {
      id: 'total',
      header: isCustomer ? 'Total Invoiced' : 'Total Billed',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalBilledCents,
      exportValue: (r) => (r.totalBilledCents / 100).toFixed(2),
      render: (r) => <CurrencyDisplay cents={r.totalBilledCents} className="text-xs text-k-ink-2" />,
    },
    {
      id: 'open',
      header: isCustomer ? 'Open AR' : 'Open AP',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.openBalanceCents,
      exportValue: (r) => (r.openBalanceCents / 100).toFixed(2),
      render: (r) => (
        <CurrencyDisplay
          cents={r.openBalanceCents}
          className={`text-xs font-medium ${r.openBalanceCents > 0 ? 'text-k-warn' : 'text-k-ink'}`}
        />
      ),
    },
  ];

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const terms = Math.max(0, Number(termsDays) || 14);
      if (isCustomer) {
        const res = createCustomer(state, {
          organisationId,
          actorUserId,
          name,
          email,
          phone,
          vatNumber,
          defaultTermsDays: terms,
        });
        onStateChange(res.state);
        toast.success(`Added customer ${res.customer.name}`);
      } else {
        const res = createSupplier(state, {
          organisationId,
          actorUserId,
          name,
          email,
          phone,
          vatNumber,
          defaultTermsDays: terms,
        });
        onStateChange(res.state);
        toast.success(`Added supplier ${res.supplier.name}`);
      }
      setName('');
      setEmail('');
      setPhone('');
      setVatNumber('');
      setTermsDays('14');
      onToggleCreateDrawer(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact.');
    }
  }

  const totalOpen = rows.reduce((s, r) => s + r.openBalanceCents, 0);

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title={isCustomer ? 'Customers' : 'Suppliers'}
        description={
          isCustomer
            ? 'Practice clients and orthodontists with VAT metadata and real-time receivable balances.'
            : 'Service vendors and software providers with tax metadata and open payable balances.'
        }
        meta={`${rows.length} total · Open ${formatZar(totalOpen)}`}
        actions={
          <button
            type="button"
            onClick={() => onToggleCreateDrawer(true)}
            className="inline-flex items-center gap-1.5 bg-k-accent px-3.5 py-2 text-xs font-semibold text-k-accent-ink hover:bg-k-accent-hover transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New {isCustomer ? 'Customer' : 'Supplier'}
          </button>
        }
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={isCustomer ? Users : Building2}
          title={`No ${isCustomer ? 'customers' : 'suppliers'} yet`}
          description={`Add your first ${isCustomer ? 'customer to start issuing tax invoices' : 'supplier to track bills and input VAT'}.`}
          actionLabel={`Add ${isCustomer ? 'Customer' : 'Supplier'}`}
          onAction={() => onToggleCreateDrawer(true)}
        />
      ) : (
        <div className="border border-k-border bg-k-surface p-5">
          <DataTable
            rows={rows}
            columns={columns}
            searchPlaceholder={`Search ${isCustomer ? 'customers' : 'suppliers'}, email, VAT…`}
            exportFilename={`fold-${isCustomer ? 'customers' : 'suppliers'}.csv`}
            pageSize={10}
          />
        </div>
      )}

      <DetailDrawer
        open={openCreateDrawer}
        title={`New ${isCustomer ? 'Customer' : 'Supplier'}`}
        subtitle="Tax details are automatically snapshotted onto future invoices and bills."
        widthClass="max-w-md"
        onClose={() => onToggleCreateDrawer(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-k-ink-2">Legal / Practice Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isCustomer ? 'e.g. ClearAlign Orthodontics (Pty) Ltd' : 'e.g. BrightClean Services'}
              className="w-full border border-k-border px-3 py-2 text-sm focus:border-k-border-strong focus:outline-none"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="accounts@..."
                className="w-full border border-k-border px-3 py-2 text-xs focus:border-k-border-strong focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Phone</span>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+27 ..."
                className="w-full border border-k-border px-3 py-2 text-xs focus:border-k-border-strong focus:outline-none"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">SA VAT Number</span>
              <input
                type="text"
                value={vatNumber}
                onChange={(e) => setVatNumber(e.target.value)}
                placeholder="4XXXXXXXXX"
                className="w-full border border-k-border px-3 py-2 text-xs font-mono focus:border-k-border-strong focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Default Terms (days)</span>
              <input
                type="number"
                min="0"
                max="120"
                value={termsDays}
                onChange={(e) => setTermsDays(e.target.value)}
                className="w-full border border-k-border px-3 py-2 text-xs font-mono focus:border-k-border-strong focus:outline-none"
              />
            </label>
          </div>
          {error && (
            <div className="border border-k-neg bg-k-neg-bg px-3 py-2 text-xs text-k-neg">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-4 border-t border-k-border">
            <button
              type="button"
              onClick={() => onToggleCreateDrawer(false)}
              className="border border-k-border px-4 py-2 text-xs font-medium text-k-ink hover:border-k-border-strong"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-k-accent px-4 py-2 text-xs font-semibold text-k-accent-ink hover:bg-k-accent-hover"
            >
              Save {isCustomer ? 'Customer' : 'Supplier'}
            </button>
          </div>
        </form>
      </DetailDrawer>
    </div>
  );
}
