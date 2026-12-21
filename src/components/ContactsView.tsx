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
import { FinancialFigure } from './ui/FinancialFigure.tsx';
import { Button } from './ui/Button.tsx';
import { Field, Input } from './ui/Field.tsx';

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
      render: (r) => <span className="fig-code text-k-ink-2">{r.code}</span>,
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
          <div className="text-[13px] font-medium text-k-ink">{r.name}</div>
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
        <span className="fig-ref text-k-ink-2">{r.vatNumber ?? '—'}</span>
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
      render: (r) => <FinancialFigure cents={r.totalBilledCents} variant="table" className="text-k-ink-2" />,
    },
    {
      id: 'open',
      header: isCustomer ? 'Open AR' : 'Open AP',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.openBalanceCents,
      exportValue: (r) => (r.openBalanceCents / 100).toFixed(2),
      render: (r) => (
        <FinancialFigure
          cents={r.openBalanceCents}
          variant="table"
          className={`font-semibold ${r.openBalanceCents > 0 ? 'text-k-orange-text' : 'text-k-ink'}`}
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
    <div className="animate-fold-fade space-y-6">
      <PageHeader
        title={isCustomer ? 'Customers' : 'Suppliers'}
        description={
          isCustomer
            ? 'Practice clients and orthodontists with VAT metadata and real-time receivable balances.'
            : 'Service vendors and software providers with tax metadata and open payable balances.'
        }
        meta={`${rows.length} total · Open ${formatZar(totalOpen)}`}
        actions={
          <Button variant="primary" onClick={() => onToggleCreateDrawer(true)}>
            <Plus className="h-3.5 w-3.5" />
            New {isCustomer ? 'Customer' : 'Supplier'}
          </Button>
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
        <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
          <DataTable
            rows={rows}
            columns={columns}
            searchPlaceholder={`Search ${isCustomer ? 'customers' : 'suppliers'}, email, VAT…`}
            exportFilename={`fold-${isCustomer ? 'customers' : 'suppliers'}.csv`}
            pageSize={10}
            getRowLabel={(r) => r.name}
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
          <Field label="Legal / Practice Name">
            {(props) => (
              <Input
                {...props}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isCustomer ? 'e.g. ClearAlign Orthodontics (Pty) Ltd' : 'e.g. BrightClean Services'}
              />
            )}
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Email">
              {(props) => (
                <Input
                  {...props}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="accounts@..."
                />
              )}
            </Field>
            <Field label="Phone">
              {(props) => (
                <Input
                  {...props}
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+27 ..."
                />
              )}
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="SA VAT Number">
              {(props) => (
                <Input
                  {...props}
                  type="text"
                  value={vatNumber}
                  onChange={(e) => setVatNumber(e.target.value)}
                  placeholder="4XXXXXXXXX"
                  className="fig-ref"
                />
              )}
            </Field>
            <Field label="Default Terms (days)">
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min="0"
                  max="120"
                  value={termsDays}
                  onChange={(e) => setTermsDays(e.target.value)}
                  className="fig-table"
                />
              )}
            </Field>
          </div>
          {error && (
            <div role="alert" className="rounded-xl border border-k-neg bg-k-neg-bg px-3.5 py-2.5 text-xs text-k-neg">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-4 border-t border-k-border">
            <Button variant="secondary" onClick={() => onToggleCreateDrawer(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save {isCustomer ? 'Customer' : 'Supplier'}
            </Button>
          </div>
        </form>
      </DetailDrawer>
    </div>
  );
}
