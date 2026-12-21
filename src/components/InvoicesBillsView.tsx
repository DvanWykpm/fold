import { useMemo, useState } from 'react';
import { ArrowRight, FileMinus2, FileText, Plus, Receipt, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  Bill,
  Invoice,
  PlatformState,
  TaxBasis,
  TransactionLifecycleStatus,
} from '../domain/entities.ts';
import {
  computeTaxableLine,
  formatZaDate,
  formatZar,
  getOrgAccounts,
  getOrgTaxCodes,
  getTodayIsoDate,
  parseZarToCents,
} from '../accounting/index.ts';
import {
  createBill,
  createInvoice,
  getOrgAuditLogs,
  getOrgCustomers,
  getOrgSuppliers,
  issueCreditNoteForInvoice,
  postBillToLedger,
  postInvoiceToLedger,
  recordPayment,
  transitionBillLifecycle,
  transitionInvoiceLifecycle,
} from '../application/index.ts';
import { DataTable, type DataTableColumn } from './DataTable.tsx';
import { PageHeader } from './ui/PageHeader.tsx';
import { DetailDrawer } from './ui/DetailDrawer.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { CurrencyDisplay } from './ui/CurrencyDisplay.tsx';
import { FinancialFigure } from './ui/FinancialFigure.tsx';
import { StatusText } from './StatusText.tsx';

export type DocumentsViewMode = 'invoices' | 'credit-notes' | 'bills';

interface InvoicesBillsViewProps {
  mode: DocumentsViewMode;
  state: PlatformState;
  organisationId: string;
  actorUserId: string;
  showComposer: boolean;
  onToggleComposer: (open: boolean) => void;
  onStateChange: (nextState: PlatformState) => void;
  onSelectJournal: (journalId: string) => void;
}

type DocKind = 'INVOICE' | 'BILL';

interface DraftLine {
  key: string;
  description: string;
  accountCode: string;
  quantityText: string;
  unitPriceText: string;
  taxCodeId: string;
}

interface UnifiedDocRow {
  id: string;
  docType: 'INVOICE' | 'CREDIT_NOTE' | 'BILL';
  number: string;
  contactName: string;
  contactVatNumber?: string;
  summary: string;
  issueDate: string;
  dueDate: string;
  status: TransactionLifecycleStatus;
  subtotalCents: number;
  taxTotalCents: number;
  totalCents: number;
  amountPaidCents: number;
  creditedCents: number;
  openCents: number;
  journalId?: string;
  rawInvoice?: Invoice;
  rawBill?: Bill;
}

export function InvoicesBillsView({
  mode,
  state,
  organisationId,
  actorUserId,
  showComposer,
  onToggleComposer,
  onStateChange,
  onSelectJournal,
}: InvoicesBillsViewProps) {
  const org = state.organisations.find((o) => o.id === organisationId)!;
  const orgTaxCodes = useMemo(
    () => getOrgTaxCodes(state.taxCodes, organisationId).filter((t) => t.active),
    [state.taxCodes, organisationId],
  );
  const defaultTaxCodeId = orgTaxCodes.find((t) => t.isDefault)?.id ?? orgTaxCodes[0]?.id ?? '';
  const revenueAccounts = useMemo(
    () => getOrgAccounts(state, organisationId).filter((a) => a.type === 'REVENUE'),
    [state, organisationId],
  );
  const expenseAccounts = useMemo(
    () => getOrgAccounts(state, organisationId).filter((a) => a.type === 'EXPENSE'),
    [state, organisationId],
  );
  const customers = useMemo(() => getOrgCustomers(state, organisationId), [state, organisationId]);
  const suppliers = useMemo(() => getOrgSuppliers(state, organisationId), [state, organisationId]);

  const initialDocKind: DocKind = mode === 'bills' ? 'BILL' : 'INVOICE';
  const [statusFilter, setStatusFilter] = useState<'ALL' | TransactionLifecycleStatus>('ALL');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [payingDocId, setPayingDocId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(() => getTodayIsoDate());
  const [payAmountText, setPayAmountText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'reject'; row: UnifiedDocRow }
    | { kind: 'credit'; row: UnifiedDocRow }
    | null
  >(null);

  // Composer state
  const [docType, setDocType] = useState<DocKind>(initialDocKind);
  const [contactName, setContactName] = useState('');
  const [contactVat, setContactVat] = useState('');
  const [issueDate, setIssueDate] = useState(() => getTodayIsoDate());
  const [dueDate, setDueDate] = useState(() => getTodayIsoDate(new Date(Date.now() + 14 * 86_400_000)));
  const [taxBasis, setTaxBasis] = useState<TaxBasis>('INCLUSIVE');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    {
      key: 'l-1',
      description: '',
      accountCode: initialDocKind === 'INVOICE' ? '4000' : '5000',
      quantityText: '1',
      unitPriceText: '',
      taxCodeId: defaultTaxCodeId,
    },
  ]);

  const activeAccounts = docType === 'INVOICE' ? revenueAccounts : expenseAccounts;

  const modeRows = useMemo<UnifiedDocRow[]>(() => {
    const invRows: UnifiedDocRow[] = state.invoices
      .filter((i) => i.organisationId === organisationId)
      .map((i) => ({
        id: i.id,
        docType: i.kind,
        number: i.number,
        contactName: i.customerName,
        contactVatNumber: i.customerVatNumber,
        summary: i.lines[0]?.description ?? '',
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        status: i.status,
        subtotalCents: i.subtotalCents,
        taxTotalCents: i.taxTotalCents,
        totalCents: i.totalCents,
        amountPaidCents: i.amountPaidCents,
        creditedCents: i.creditedCents,
        openCents:
          i.kind === 'CREDIT_NOTE'
            ? 0
            : Math.max(0, i.totalCents - i.amountPaidCents - i.creditedCents),
        journalId: i.journalId,
        rawInvoice: i,
      }));

    const billRows: UnifiedDocRow[] = state.bills
      .filter((b) => b.organisationId === organisationId)
      .map((b) => ({
        id: b.id,
        docType: 'BILL',
        number: b.number,
        contactName: b.supplierName,
        contactVatNumber: b.supplierVatNumber,
        summary: b.lines[0]?.description ?? '',
        issueDate: b.issueDate,
        dueDate: b.dueDate,
        status: b.status,
        subtotalCents: b.subtotalCents,
        taxTotalCents: b.taxTotalCents,
        totalCents: b.totalCents,
        amountPaidCents: b.amountPaidCents,
        creditedCents: b.creditedCents,
        openCents: Math.max(0, b.totalCents - b.amountPaidCents - b.creditedCents),
        journalId: b.journalId,
        rawBill: b,
      }));

    const pool =
      mode === 'invoices'
        ? invRows.filter((r) => r.docType === 'INVOICE')
        : mode === 'credit-notes'
          ? invRows.filter((r) => r.docType === 'CREDIT_NOTE')
          : billRows;

    return pool.sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number));
  }, [state.invoices, state.bills, organisationId, mode]);

  const filteredRows = useMemo(
    () => modeRows.filter((r) => (statusFilter === 'ALL' ? true : r.status === statusFilter)),
    [modeRows, statusFilter],
  );

  const selectedDoc = useMemo(
    () => (selectedDocId ? (modeRows.find((r) => r.id === selectedDocId) ?? null) : null),
    [selectedDocId, modeRows],
  );

  const selectedDocPayments = useMemo(() => {
    if (!selectedDoc) return [];
    return state.payments.filter(
      (p) =>
        p.organisationId === organisationId &&
        p.allocations.some((a) => a.targetId === selectedDoc.id),
    );
  }, [state.payments, organisationId, selectedDoc]);

  const selectedDocAudit = useMemo(() => {
    if (!selectedDoc) return [];
    return getOrgAuditLogs(state, organisationId, {
      entityType: selectedDoc.docType === 'BILL' ? 'BILL' : 'INVOICE',
      entityId: selectedDoc.id,
    });
  }, [state, organisationId, selectedDoc]);

  const summary = useMemo(() => {
    let openCents = 0;
    let totalCents = 0;
    let pendingCount = 0;
    for (const r of modeRows) {
      if (['POSTED', 'PARTIALLY_PAID'].includes(r.status)) openCents += r.openCents;
      if (['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(r.status)) totalCents += r.totalCents;
      if (['DRAFT', 'SUBMITTED', 'APPROVED'].includes(r.status)) pendingCount++;
    }
    return { openCents, totalCents, pendingCount };
  }, [modeRows]);

  const previewTotals = useMemo(() => {
    let subtotalCents = 0;
    let taxTotalCents = 0;
    let totalCents = 0;
    try {
      for (const l of lines) {
        const unit = parseZarToCents(l.unitPriceText);
        const qty = Number(l.quantityText);
        const tc = orgTaxCodes.find((t) => t.id === l.taxCodeId);
        if (!tc || unit === null || unit <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
        const split = computeTaxableLine({
          quantity: qty,
          unitPriceCents: unit,
          taxCode: tc,
          taxBasis,
          regime: org.taxRegime,
          asOfDate: issueDate,
        });
        subtotalCents += split.netCents;
        taxTotalCents += split.taxCents;
        totalCents += split.grossCents;
      }
      return { subtotalCents, taxTotalCents, totalCents };
    } catch {
      return null;
    }
  }, [lines, orgTaxCodes, taxBasis, org.taxRegime, issueDate]);

  function switchDocType(nextType: DocKind) {
    setDocType(nextType);
    const defaultAcc = nextType === 'INVOICE' ? '4000' : '5000';
    setLines((prev) => prev.map((l) => ({ ...l, accountCode: defaultAcc })));
    setActionError(null);
  }

  function addLine() {
    setLines((prev) => [
      ...prev,
      {
        key: String(Date.now() + Math.random()),
        description: '',
        accountCode: docType === 'INVOICE' ? '4000' : '5200',
        quantityText: '1',
        unitPriceText: '',
        taxCodeId: defaultTaxCodeId,
      },
    ]);
  }

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setActionError(null);
  }

  function removeLine(key: string) {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  function handleSave(initialStatus: 'DRAFT' | 'SUBMITTED' | 'POSTED') {
    setActionError(null);
    const parsedLines = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const unitCents = parseZarToCents(l.unitPriceText);
      const qty = Number(l.quantityText);
      if (!Number.isFinite(qty) || qty <= 0) {
        setActionError(`Line ${i + 1}: enter a valid quantity > 0.`);
        return;
      }
      if (unitCents === null || unitCents <= 0) {
        setActionError(`Line ${i + 1}: enter a valid unit price > R 0.00.`);
        return;
      }
      parsedLines.push({
        description:
          l.description.trim() ||
          (docType === 'INVOICE' ? 'Retainer services' : 'Supplier service'),
        accountCode: l.accountCode,
        quantity: qty,
        unitPriceCents: unitCents,
        taxCodeId: l.taxCodeId,
      });
    }

    try {
      if (docType === 'INVOICE') {
        const res = createInvoice(state, {
          organisationId,
          actorUserId,
          customerName: contactName,
          customerVatNumber: contactVat || undefined,
          issueDate,
          dueDate,
          taxBasis,
          notes,
          initialStatus,
          lines: parsedLines,
        });
        onStateChange(res.state);
        toast.success(
          res.journal
            ? `Posted ${res.invoice.number} via ${res.journal.reference}`
            : `Saved ${res.invoice.number} as ${res.invoice.status}`,
        );
      } else {
        const res = createBill(state, {
          organisationId,
          actorUserId,
          supplierName: contactName,
          supplierVatNumber: contactVat || undefined,
          issueDate,
          dueDate,
          taxBasis,
          notes,
          initialStatus,
          lines: parsedLines,
        });
        onStateChange(res.state);
        toast.success(
          res.journal
            ? `Posted ${res.bill.number} via ${res.journal.reference}`
            : `Saved ${res.bill.number} as ${res.bill.status}`,
        );
      }
      setContactName('');
      setContactVat('');
      setNotes('');
      setLines([
        {
          key: String(Date.now()),
          description: '',
          accountCode: docType === 'INVOICE' ? '4000' : '5000',
          quantityText: '1',
          unitPriceText: '',
          taxCodeId: defaultTaxCodeId,
        },
      ]);
      onToggleComposer(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save document.';
      setActionError(msg);
      toast.error(msg);
    }
  }

  function runAction(fn: () => { next: PlatformState; message: string }) {
    setActionError(null);
    try {
      const res = fn();
      onStateChange(res.next);
      toast.success(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed.';
      setActionError(msg);
      toast.error(msg);
    }
  }

  function handleRecordPayment(row: UnifiedDocRow) {
    const amountCents = parseZarToCents(payAmountText);
    if (amountCents === null || amountCents <= 0) {
      toast.error('Enter a valid positive payment amount.');
      return;
    }
    runAction(() => {
      const res = recordPayment(state, {
        organisationId,
        actorUserId,
        direction: row.docType === 'BILL' ? 'OUTBOUND' : 'INBOUND',
        date: payDate,
        allocations: [
          {
            targetType: row.docType === 'BILL' ? 'BILL' : 'INVOICE',
            targetId: row.id,
            amountCents,
          },
        ],
      });
      setPayingDocId(null);
      return {
        next: res.state,
        message: `Allocated ${formatZar(amountCents)} via ${res.payment.reference} (${res.journal.reference}).`,
      };
    });
  }

  const pageMeta =
    mode === 'invoices'
      ? {
          title: 'Invoices',
          description:
            'Customer tax invoices with draft-to-posted approval workflow, payment allocation, and credit note reversals.',
          ctaLabel: 'New Invoice',
          emptyIcon: FileText,
          emptyTitle: 'No customer invoices yet',
          emptyDesc: 'Create your first invoice to post revenue, accounts receivable, and output VAT.',
          primaryMetricLabel: 'Open Receivables (AR · 1200)',
          secondaryMetricLabel: 'Total Invoiced',
        }
      : mode === 'credit-notes'
        ? {
            title: 'Credit Notes',
            description:
              'Customer credit notes issued against posted invoices. Credit notes reverse revenue and output VAT without mutating history.',
            ctaLabel: null,
            emptyIcon: FileMinus2,
            emptyTitle: 'No credit notes issued',
            emptyDesc: 'To issue a credit note, open a posted invoice under Sales → Invoices and click Credit.',
            primaryMetricLabel: 'Total Credited',
            secondaryMetricLabel: 'Credit Note Count',
          }
        : {
            title: 'Bills',
            description:
              'Supplier tax invoices and accounts payable workflow with line-level input VAT and payment settlement.',
            ctaLabel: 'New Bill',
            emptyIcon: Receipt,
            emptyTitle: 'No supplier bills yet',
            emptyDesc: 'Record a supplier bill to track accounts payable and claimable input VAT.',
            primaryMetricLabel: 'Open Payables (AP · 2000)',
            secondaryMetricLabel: 'Total Billed',
          };

  const columns: DataTableColumn<UnifiedDocRow>[] = [
    {
      id: 'number',
      header: 'Number',
      sortable: true,
      sortValue: (r) => r.number,
      searchValue: (r) => r.number,
      exportValue: (r) => r.number,
      render: (r) => {
        const journal = r.journalId ? state.journals.find((j) => j.id === r.journalId) : undefined;
        return (
          <div className="whitespace-nowrap">
            <div className="font-mono text-xs font-semibold text-k-ink">{r.number}</div>
            {journal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectJournal(journal.id);
                }}
                className="font-mono text-[11px] text-k-ink-muted underline underline-offset-2 hover:text-k-ink"
              >
                {journal.reference}
              </button>
            )}
          </div>
        );
      },
    },
    {
      id: 'contact',
      header: mode === 'bills' ? 'Supplier' : 'Customer',
      sortable: true,
      sortValue: (r) => r.contactName,
      searchValue: (r) => `${r.contactName} ${r.summary} ${r.contactVatNumber ?? ''}`,
      exportValue: (r) => r.contactName,
      render: (r) => (
        <div>
          <div className="text-sm font-medium text-k-ink">{r.contactName}</div>
          <div className="text-xs text-k-ink-muted truncate max-w-[240px]">
            {r.summary}
            {r.contactVatNumber ? ` · VAT ${r.contactVatNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      id: 'issueDate',
      header: 'Issued',
      sortable: true,
      sortValue: (r) => r.issueDate,
      exportValue: (r) => r.issueDate,
      render: (r) => (
        <div className="font-mono text-xs text-k-ink-2 tabular-nums whitespace-nowrap">
          <div>{formatZaDate(r.issueDate)}</div>
          <div className="text-[10px] text-k-ink-muted">Due {formatZaDate(r.dueDate)}</div>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.status,
      exportValue: (r) => r.status,
      render: (r) => (
        <div>
          <StatusText status={r.status} />
          {(r.status === 'PARTIALLY_PAID' || (r.creditedCents > 0 && r.openCents > 0)) && (
            <div className="mt-0.5 font-mono text-[10px] text-k-warn">
              Open {formatZar(r.openCents)}
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'net',
      header: 'Net',
      align: 'right',
      defaultVisible: false,
      sortable: true,
      sortValue: (r) => r.subtotalCents,
      exportValue: (r) => (r.subtotalCents / 100).toFixed(2),
      render: (r) => <CurrencyDisplay cents={r.subtotalCents} className="text-xs text-k-ink-2" />,
    },
    {
      id: 'tax',
      header: 'Tax',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.taxTotalCents,
      exportValue: (r) => (r.taxTotalCents / 100).toFixed(2),
      render: (r) => <CurrencyDisplay cents={r.taxTotalCents} className="text-xs text-k-ink-2" />,
    },
    {
      id: 'total',
      header: 'Total',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalCents,
      exportValue: (r) => (r.totalCents / 100).toFixed(2),
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-k-ink tabular-nums whitespace-nowrap">
          {r.docType === 'CREDIT_NOTE' ? `(${formatZar(r.totalCents)})` : formatZar(r.totalCents)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Workflow',
      align: 'right',
      render: (row) => (
        <div
          className="inline-flex items-center justify-end gap-2.5 text-xs whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          {payingDocId === row.id ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="rounded-lg border border-k-border bg-k-surface px-1.5 py-1 text-[11px] font-mono w-28"
              />
              <input
                type="text"
                value={payAmountText}
                onChange={(e) => setPayAmountText(e.target.value)}
                placeholder="Amount"
                className="rounded-lg border border-k-border bg-k-surface px-1.5 py-1 text-[11px] fig-table text-right w-20"
              />
              <button
                type="button"
                onClick={() => handleRecordPayment(row)}
                className="rounded-lg bg-k-accent text-white px-2.5 py-1 text-[11px] font-semibold hover:bg-k-accent-hover transition-colors"
              >
                Post
              </button>
              <button
                type="button"
                onClick={() => setPayingDocId(null)}
                className="text-[11px] text-k-ink-muted hover:text-k-ink"
              >
                Cancel
              </button>
            </div>
          ) : row.status === 'DRAFT' ? (
            <>
              <button
                type="button"
                onClick={() =>
                  runAction(() => {
                    if (row.docType === 'BILL') {
                      const res = transitionBillLifecycle(state, {
                        organisationId,
                        actorUserId,
                        billId: row.id,
                        toStatus: 'SUBMITTED',
                      });
                      return { next: res.state, message: `${row.number} submitted for approval.` };
                    }
                    const res = transitionInvoiceLifecycle(state, {
                      organisationId,
                      actorUserId,
                      invoiceId: row.id,
                      toStatus: 'SUBMITTED',
                    });
                    return { next: res.state, message: `${row.number} submitted for approval.` };
                  })
                }
                className="text-k-ink-2 hover:text-k-ink"
              >
                Submit
              </button>
              <button
                type="button"
                onClick={() =>
                  runAction(() => {
                    if (row.docType === 'BILL') {
                      const res = postBillToLedger(state, {
                        organisationId,
                        actorUserId,
                        billId: row.id,
                      });
                      return {
                        next: res.state,
                        message: `Posted ${row.number} via ${res.journal.reference}.`,
                      };
                    }
                    const res = postInvoiceToLedger(state, {
                      organisationId,
                      actorUserId,
                      invoiceId: row.id,
                    });
                    return {
                      next: res.state,
                      message: `Posted ${row.number} via ${res.journal.reference}.`,
                    };
                  })
                }
                className="font-semibold text-k-ink underline underline-offset-4 hover:opacity-65"
              >
                Post
              </button>
            </>
          ) : row.status === 'SUBMITTED' ? (
            <>
              <button
                type="button"
                onClick={() =>
                  runAction(() => {
                    if (row.docType === 'BILL') {
                      const res = transitionBillLifecycle(state, {
                        organisationId,
                        actorUserId,
                        billId: row.id,
                        toStatus: 'APPROVED',
                      });
                      return { next: res.state, message: `${row.number} approved.` };
                    }
                    const res = transitionInvoiceLifecycle(state, {
                      organisationId,
                      actorUserId,
                      invoiceId: row.id,
                      toStatus: 'APPROVED',
                    });
                    return { next: res.state, message: `${row.number} approved.` };
                  })
                }
                className="font-semibold text-k-ink underline underline-offset-4"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => setPendingConfirm({ kind: 'reject', row })}
                className="text-k-neg hover:opacity-75"
              >
                Reject
              </button>
            </>
          ) : row.status === 'APPROVED' ? (
            <button
              type="button"
              onClick={() =>
                runAction(() => {
                  if (row.docType === 'BILL') {
                    const res = postBillToLedger(state, {
                      organisationId,
                      actorUserId,
                      billId: row.id,
                    });
                    return {
                      next: res.state,
                      message: `Posted ${row.number} via ${res.journal.reference}.`,
                    };
                  }
                  const res = postInvoiceToLedger(state, {
                    organisationId,
                    actorUserId,
                    invoiceId: row.id,
                  });
                  return {
                    next: res.state,
                    message: `Posted ${row.number} via ${res.journal.reference}.`,
                  };
                })
              }
              className="font-semibold text-k-ink underline underline-offset-4 hover:opacity-65"
            >
              Post to Ledger
            </button>
          ) : (row.status === 'POSTED' || row.status === 'PARTIALLY_PAID') &&
            (row.docType === 'INVOICE' || row.docType === 'BILL') ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setPayingDocId(row.id);
                  setPayDate(getTodayIsoDate());
                  setPayAmountText((row.openCents / 100).toFixed(2));
                }}
                className="font-semibold text-k-ink underline underline-offset-4 hover:opacity-65"
              >
                {row.docType === 'INVOICE' ? 'Receive' : 'Pay'}
              </button>
              {row.docType === 'INVOICE' && (
                <button
                  type="button"
                  onClick={() => setPendingConfirm({ kind: 'credit', row })}
                  className="text-k-ink-2 hover:text-k-ink"
                >
                  Credit
                </button>
              )}
            </>
          ) : (
            <span className="text-k-ink-muted">{row.status === 'PAID' ? 'Settled' : 'View'}</span>
          )}
        </div>
      ),
    },
  ];

  const bulkActions = [
    {
      label: 'Submit selected drafts',
      onAction: (selected: UnifiedDocRow[], clear: () => void) => {
        runAction(() => {
          let next = state;
          let count = 0;
          for (const row of selected) {
            if (row.status !== 'DRAFT') continue;
            if (row.docType === 'BILL') {
              next = transitionBillLifecycle(next, {
                organisationId,
                actorUserId,
                billId: row.id,
                toStatus: 'SUBMITTED',
              }).state;
            } else {
              next = transitionInvoiceLifecycle(next, {
                organisationId,
                actorUserId,
                invoiceId: row.id,
                toStatus: 'SUBMITTED',
              }).state;
            }
            count++;
          }
          clear();
          return { next, message: `Submitted ${count} draft document(s).` };
        });
      },
    },
    {
      label: 'Post selected',
      onAction: (selected: UnifiedDocRow[], clear: () => void) => {
        runAction(() => {
          let next = state;
          let count = 0;
          for (const row of selected) {
            if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(row.status)) continue;
            if (row.docType === 'BILL') {
              next = postBillToLedger(next, {
                organisationId,
                actorUserId,
                billId: row.id,
              }).state;
            } else {
              next = postInvoiceToLedger(next, {
                organisationId,
                actorUserId,
                invoiceId: row.id,
              }).state;
            }
            count++;
          }
          clear();
          return { next, message: `Posted ${count} document(s) to the general ledger.` };
        });
      },
    },
  ];

  const selectedDocLines = selectedDoc?.rawInvoice?.lines ?? selectedDoc?.rawBill?.lines ?? [];
  const selectedDocJournal = selectedDoc?.journalId
    ? state.journals.find((j) => j.id === selectedDoc.journalId)
    : undefined;

  return (
    <div className="animate-lz-fade space-y-6">
      <PageHeader
        title={pageMeta.title}
        description={pageMeta.description}
        meta={`${modeRows.length} document${modeRows.length === 1 ? '' : 's'}`}
        actions={
          pageMeta.ctaLabel && (
            <button
              type="button"
              onClick={() => {
                switchDocType(mode === 'bills' ? 'BILL' : 'INVOICE');
                onToggleComposer(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-k-accent px-4 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {pageMeta.ctaLabel}
            </button>
          )
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 rounded-2xl border border-k-border bg-k-surface divide-y sm:divide-y-0 sm:divide-x divide-k-border-subtle overflow-hidden k-card-shadow">
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            {pageMeta.primaryMetricLabel}
          </div>
          <div className="mt-2">
            <FinancialFigure
              cents={mode === 'credit-notes' ? summary.totalCents : summary.openCents}
              variant="primary"
              className="text-k-ink"
            />
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            {pageMeta.secondaryMetricLabel}
          </div>
          <div className="mt-2">
            {mode === 'credit-notes' ? (
              <span className="fig-primary text-k-ink">{modeRows.length}</span>
            ) : (
              <FinancialFigure cents={summary.totalCents} variant="primary" className="text-k-ink" />
            )}
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
            In Workflow (Draft / Review)
          </div>
          <div className="mt-2 fig-primary text-k-ink">
            {summary.pendingCount}
          </div>
        </div>
      </div>

      {/* Inline Document Composer */}
      {showComposer && mode !== 'credit-notes' && (
        <section
          className="animate-lz-fade rounded-2xl border border-k-border bg-k-surface p-6 sm:p-7 space-y-6 k-card-shadow"
          aria-label="Create invoice or bill"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-k-border-subtle pb-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="inline-flex rounded-xl border border-k-border bg-k-surface-alt p-1">
                <button
                  type="button"
                  onClick={() => switchDocType('INVOICE')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    docType === 'INVOICE'
                      ? 'bg-k-surface text-k-ink shadow-sm'
                      : 'text-k-ink-2 hover:text-k-ink'
                  }`}
                >
                  Customer Invoice
                </button>
                <button
                  type="button"
                  onClick={() => switchDocType('BILL')}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    docType === 'BILL'
                      ? 'bg-k-surface text-k-ink shadow-sm'
                      : 'text-k-ink-2 hover:text-k-ink'
                  }`}
                >
                  Supplier Bill
                </button>
              </div>
              <span className="text-xs text-k-ink-muted">
                {org.taxRegime === 'STANDARD_VAT'
                  ? 'Configurable TaxCodes active'
                  : 'Turnover Tax active · tax computed at 0%'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onToggleComposer(false)}
              aria-label="Close composer"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-k-ink-2 hover:bg-k-hover"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-k-ink-2">
                {docType === 'INVOICE' ? 'Customer' : 'Supplier'}
              </span>
              <input
                type="text"
                list="fold-contact-list"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={docType === 'INVOICE' ? 'Select or enter practice' : 'Select or enter vendor'}
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm focus:border-k-accent focus:outline-none"
              />
              <datalist id="fold-contact-list">
                {(docType === 'INVOICE' ? customers : suppliers).map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">VAT No. (optional)</span>
              <input
                type="text"
                value={contactVat}
                onChange={(e) => setContactVat(e.target.value)}
                placeholder="4XXXXXXXXX"
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm font-mono focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Issue Date</span>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm font-mono focus:border-k-accent focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-k-ink-2">Due Date</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-k-border bg-k-surface px-3 py-2 text-sm font-mono focus:border-k-accent focus:outline-none"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="text-xs font-medium uppercase tracking-[0.06em] text-k-ink-muted">
              Line Items
            </div>
            <div className="inline-flex rounded-xl border border-k-border bg-k-surface-alt p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setTaxBasis('INCLUSIVE')}
                className={`rounded-lg px-3 py-1 font-medium whitespace-nowrap transition-colors ${
                  taxBasis === 'INCLUSIVE' ? 'bg-k-surface text-k-ink shadow-sm' : 'text-k-ink-2'
                }`}
              >
                Amounts incl. tax
              </button>
              <button
                type="button"
                onClick={() => setTaxBasis('EXCLUSIVE')}
                className={`rounded-lg px-3 py-1 font-medium whitespace-nowrap transition-colors ${
                  taxBasis === 'EXCLUSIVE' ? 'bg-k-surface text-k-ink shadow-sm' : 'text-k-ink-2'
                }`}
              >
                Amounts excl. tax
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border-t border-k-border-strong">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-k-border text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                  <th className="py-2.5 pr-2">Description</th>
                  <th className="py-2.5 px-2">Account</th>
                  <th className="py-2.5 px-2 text-right">Qty</th>
                  <th className="py-2.5 px-2 text-right">Unit Price (ZAR)</th>
                  <th className="py-2.5 px-2">Tax Code</th>
                  <th className="py-2.5 pl-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.key} className="border-b border-k-border-subtle">
                    <td className="py-2 pr-2">
                      <input
                        type="text"
                        value={line.description}
                        onChange={(e) => updateLine(line.key, { description: e.target.value })}
                        placeholder={docType === 'INVOICE' ? 'Retainer fee' : 'Software / services'}
                        className="w-full min-w-[200px] border border-k-border px-2.5 py-1.5 text-xs focus:border-k-border-strong focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <select
                        value={line.accountCode}
                        onChange={(e) => updateLine(line.key, { accountCode: e.target.value })}
                        className="w-full min-w-[180px] border border-k-border bg-k-surface px-2 py-1.5 text-xs focus:border-k-border-strong focus:outline-none"
                      >
                        {activeAccounts.map((a) => (
                          <option key={a.code} value={a.code}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={line.quantityText}
                        onChange={(e) => updateLine(line.key, { quantityText: e.target.value })}
                        className="w-16 border border-k-border px-2 py-1.5 text-right font-mono text-xs tabular-nums focus:border-k-border-strong focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.unitPriceText}
                        onChange={(e) => updateLine(line.key, { unitPriceText: e.target.value })}
                        placeholder="0.00"
                        className="w-28 border border-k-border px-2 py-1.5 text-right font-mono text-xs tabular-nums focus:border-k-border-strong focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <select
                        value={line.taxCodeId}
                        onChange={(e) => updateLine(line.key, { taxCodeId: e.target.value })}
                        className="border border-k-border bg-k-surface px-2 py-1.5 text-xs focus:border-k-border-strong focus:outline-none"
                      >
                        {orgTaxCodes.map((tc) => (
                          <option key={tc.id} value={tc.id}>
                            {tc.code} ({(tc.rateBps / 100).toFixed(0)}%)
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        disabled={lines.length <= 1}
                        aria-label="Remove line"
                        className="p-1 text-k-ink-muted hover:text-k-ink disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-2">
            <div className="space-y-4">
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-k-ink underline underline-offset-4 hover:opacity-70"
              >
                <Plus className="h-3.5 w-3.5" />
                Add line item
              </button>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-k-ink-2">Reference Note (optional)</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-k-border px-3 py-2 text-xs focus:border-k-border-strong focus:outline-none"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-k-border pt-4 lg:border-t-0 lg:pt-0 lg:pl-8 lg:border-l">
              <div className="flex justify-between text-xs text-k-ink-2">
                <span>Subtotal (excl. tax)</span>
                <CurrencyDisplay cents={previewTotals?.subtotalCents ?? 0} className="text-k-ink" />
              </div>
              <div className="flex justify-between text-xs text-k-ink-2">
                <span>
                  Tax ({org.taxRegime === 'TURNOVER_TAX' ? 'Turnover Tax 0%' : 'Configured TaxCode'})
                </span>
                <CurrencyDisplay cents={previewTotals?.taxTotalCents ?? 0} className="text-k-ink" />
              </div>
              <div className="flex justify-between border-t border-k-border-strong double-rule-bottom py-2.5 text-sm font-semibold text-k-ink">
                <span>Total (ZAR)</span>
                <CurrencyDisplay cents={previewTotals?.totalCents ?? 0} />
              </div>
            </div>
          </div>

          {actionError && (
            <div className="rounded-xl border border-k-neg bg-k-neg-bg px-4 py-3 text-xs text-k-neg">
              {actionError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-k-border-subtle pt-5">
            <button
              type="button"
              onClick={() => handleSave('DRAFT')}
              className="rounded-xl border border-k-border bg-k-surface px-4 py-2 text-xs font-medium text-k-ink hover:border-k-border-strong transition-colors"
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={() => handleSave('SUBMITTED')}
              className="rounded-xl border border-k-border-strong bg-k-surface px-4 py-2 text-xs font-medium text-k-ink hover:bg-k-hover transition-colors"
            >
              Submit for Approval
            </button>
            <button
              type="button"
              onClick={() => handleSave('POSTED')}
              className="rounded-xl bg-k-accent px-5 py-2 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors"
            >
              Post {docType === 'INVOICE' ? 'Invoice' : 'Bill'}
            </button>
          </div>
        </section>
      )}

      {/* Register Table or Empty State */}
      {modeRows.length === 0 ? (
        <EmptyState
          icon={pageMeta.emptyIcon}
          title={pageMeta.emptyTitle}
          description={pageMeta.emptyDesc}
          actionLabel={pageMeta.ctaLabel ?? undefined}
          onAction={
            pageMeta.ctaLabel
              ? () => {
                  switchDocType(mode === 'bills' ? 'BILL' : 'INVOICE');
                  onToggleComposer(true);
                }
              : undefined
          }
        />
      ) : (
        <div className="rounded-2xl border border-k-border bg-k-surface p-5 sm:p-6 k-card-shadow">
          <DataTable
            rows={filteredRows}
            columns={columns}
            selectable={mode !== 'credit-notes'}
            bulkActions={mode !== 'credit-notes' ? bulkActions : undefined}
            searchPlaceholder={`Search ${pageMeta.title.toLowerCase()}, contact, VAT…`}
            exportFilename={`${org.id}-${mode}.csv`}
            onRowClick={(r) => setSelectedDocId(r.id)}
            pageSize={10}
            toolbarExtra={
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TransactionLifecycleStatus)}
                className="rounded-xl border border-k-border bg-k-surface-alt px-3 py-1.5 text-xs text-k-ink focus:border-k-accent focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="DRAFT">Draft</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="APPROVED">Approved</option>
                <option value="POSTED">Posted</option>
                <option value="PARTIALLY_PAID">Partially Paid</option>
                <option value="PAID">Paid</option>
                <option value="REJECTED">Rejected</option>
              </select>
            }
          />
        </div>
      )}

      {/* Document Detail Drawer */}
      <DetailDrawer
        open={Boolean(selectedDoc)}
        kicker={
          selectedDoc && (
            <>
              <span className="font-mono font-semibold text-k-ink">{selectedDoc.number}</span>
              <span aria-hidden="true">·</span>
              <StatusText status={selectedDoc.status} />
            </>
          )
        }
        title={selectedDoc?.contactName ?? ''}
        subtitle={
          selectedDoc && (
            <span className="font-mono">
              Issued {formatZaDate(selectedDoc.issueDate)} · Due {formatZaDate(selectedDoc.dueDate)}
              {selectedDoc.contactVatNumber ? ` · VAT ${selectedDoc.contactVatNumber}` : ''}
            </span>
          )
        }
        onClose={() => setSelectedDocId(null)}
        footer={
          selectedDoc && (
            <>
              <div className="text-xs text-k-ink-muted">
                {selectedDocJournal ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDocId(null);
                      onSelectJournal(selectedDocJournal.id);
                    }}
                    className="inline-flex items-center gap-1 font-mono font-semibold text-k-ink underline underline-offset-4 hover:opacity-65"
                  >
                    Inspect Journal {selectedDocJournal.reference}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                ) : (
                  'Unposted operational document'
                )}
              </div>
              <div className="flex items-center gap-2">
                {selectedDoc.docType === 'INVOICE' &&
                  (selectedDoc.status === 'POSTED' || selectedDoc.status === 'PARTIALLY_PAID') && (
                    <button
                      type="button"
                      onClick={() => setPendingConfirm({ kind: 'credit', row: selectedDoc })}
                      className="rounded-xl border border-k-border bg-k-surface px-3.5 py-1.5 text-xs font-medium text-k-ink hover:border-k-border-strong transition-colors"
                    >
                      Issue Credit Note
                    </button>
                  )}
                {(selectedDoc.status === 'POSTED' || selectedDoc.status === 'PARTIALLY_PAID') &&
                  selectedDoc.docType !== 'CREDIT_NOTE' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayingDocId(selectedDoc.id);
                        setPayDate(getTodayIsoDate());
                        setPayAmountText((selectedDoc.openCents / 100).toFixed(2));
                        setSelectedDocId(null);
                      }}
                      className="rounded-xl bg-k-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-k-accent-hover transition-colors"
                    >
                      {selectedDoc.docType === 'INVOICE' ? 'Record Receipt' : 'Record Payment'}
                    </button>
                  )}
              </div>
            </>
          )
        }
      >
        {selectedDoc && (
          <div className="space-y-6">
            {/* Summary Metrics */}
            <div className="grid grid-cols-3 gap-4 border-b border-k-border pb-5 text-xs">
              <div>
                <div className="text-k-ink-muted">Total</div>
                <CurrencyDisplay
                  cents={selectedDoc.totalCents}
                  className="mt-1 block text-base font-semibold text-k-ink"
                />
              </div>
              <div>
                <div className="text-k-ink-muted">Paid / Credited</div>
                <CurrencyDisplay
                  cents={selectedDoc.amountPaidCents + selectedDoc.creditedCents}
                  className="mt-1 block text-base font-semibold text-k-pos"
                />
              </div>
              <div>
                <div className="text-k-ink-muted">Open Balance</div>
                <CurrencyDisplay
                  cents={selectedDoc.openCents}
                  className={`mt-1 block text-base font-semibold ${
                    selectedDoc.openCents > 0 ? 'text-k-warn' : 'text-k-ink'
                  }`}
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                Line Items
              </h3>
              <table className="w-full text-left border-collapse text-xs border-t border-k-border-strong">
                <thead>
                  <tr className="border-b border-k-border text-[10px] uppercase tracking-[0.06em] text-k-ink-muted">
                    <th className="py-2 pr-2">Description</th>
                    <th className="py-2 px-2">Acc</th>
                    <th className="py-2 px-2 text-right">Net</th>
                    <th className="py-2 px-2 text-right">Tax</th>
                    <th className="py-2 pl-2 text-right">Gross</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-k-border-subtle">
                  {selectedDocLines.map((line) => (
                    <tr key={line.id}>
                      <td className="py-2.5 pr-2 text-k-ink">
                        <div>{line.description}</div>
                        <div className="text-[10px] font-mono text-k-ink-muted">
                          Qty {line.quantity} × {formatZar(line.unitPriceCents)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-k-ink-2">{line.accountCode}</td>
                      <td className="py-2.5 px-2 text-right">
                        <CurrencyDisplay cents={line.netCents} className="text-k-ink-2" />
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <CurrencyDisplay cents={line.taxCents} className="text-k-ink-2" />
                      </td>
                      <td className="py-2.5 pl-2 text-right font-medium text-k-ink">
                        <CurrencyDisplay cents={line.grossCents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-k-border-strong double-rule-bottom font-semibold text-k-ink">
                    <td colSpan={2} className="py-2.5">
                      Totals
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <CurrencyDisplay cents={selectedDoc.subtotalCents} />
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <CurrencyDisplay cents={selectedDoc.taxTotalCents} />
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <CurrencyDisplay cents={selectedDoc.totalCents} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Payment History */}
            <div className="space-y-2 border-t border-k-border pt-5">
              <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                Payment Allocations ({selectedDocPayments.length})
              </h3>
              {selectedDocPayments.length === 0 ? (
                <div className="text-xs text-k-ink-muted">No payments allocated yet.</div>
              ) : (
                <div className="divide-y divide-k-border-subtle">
                  {selectedDocPayments.map((p) => {
                    const alloc = p.allocations.find((a) => a.targetId === selectedDoc.id);
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-4 py-2 text-xs">
                        <div>
                          <div className="font-mono font-medium text-k-ink">{p.reference}</div>
                          <div className="text-[11px] text-k-ink-muted">
                            {formatZaDate(p.date)} · {p.method}
                          </div>
                        </div>
                        <CurrencyDisplay
                          cents={alloc?.amountCents ?? p.amountCents}
                          className="font-medium text-k-pos"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Audit Trail */}
            <div className="space-y-2 border-t border-k-border pt-5">
              <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-k-ink-muted">
                Audit Trail ({selectedDocAudit.length})
              </h3>
              {selectedDocAudit.length === 0 ? (
                <div className="text-xs text-k-ink-muted">No audit events recorded for this document.</div>
              ) : (
                <div className="divide-y divide-k-border-subtle">
                  {selectedDocAudit.map((log) => (
                    <div key={log.id} className="py-2 text-xs flex flex-wrap justify-between gap-2">
                      <span className="text-k-ink">{log.summary}</span>
                      <span className="font-mono text-[10px] text-k-ink-muted">
                        {log.actorName} · {log.timestamp.slice(0, 10)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DetailDrawer>

      {/* Confirm Reject / Credit Note */}
      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={
          pendingConfirm?.kind === 'credit'
            ? `Issue credit note for ${pendingConfirm.row.number}?`
            : `Reject ${pendingConfirm?.row.number}?`
        }
        description={
          pendingConfirm?.kind === 'credit'
            ? 'This creates and posts an opposing credit note reversing revenue, receivables, and output VAT. Posted history remains immutable.'
            : 'This marks the submitted document as rejected so it cannot be posted without review.'
        }
        confirmLabel={pendingConfirm?.kind === 'credit' ? 'Issue & Post Credit Note' : 'Reject Document'}
        destructive={pendingConfirm?.kind === 'reject'}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (!pendingConfirm) return;
          const { kind, row } = pendingConfirm;
          setPendingConfirm(null);
          if (kind === 'credit') {
            runAction(() => {
              const res = issueCreditNoteForInvoice(state, {
                organisationId,
                actorUserId,
                invoiceId: row.id,
                issueDate: getTodayIsoDate(),
              });
              return {
                next: res.state,
                message: `Issued & posted credit note ${res.creditNote.number} against ${row.number}.`,
              };
            });
          } else {
            runAction(() => {
              if (row.docType === 'BILL') {
                const res = transitionBillLifecycle(state, {
                  organisationId,
                  actorUserId,
                  billId: row.id,
                  toStatus: 'REJECTED',
                  reason: 'Needs correction',
                });
                return { next: res.state, message: `${row.number} rejected.` };
              }
              const res = transitionInvoiceLifecycle(state, {
                organisationId,
                actorUserId,
                invoiceId: row.id,
                toStatus: 'REJECTED',
                reason: 'Needs correction',
              });
              return { next: res.state, message: `${row.number} rejected.` };
            });
          }
        }}
      />
    </div>
  );
}
