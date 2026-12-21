/**
 * Document Lifecycle & Accounting Integration Services:
 * - Invoices & Credit Notes (AR)
 * - Bills (AP)
 * - Direct Expenses
 *
 * Enforces the explicit state machine:
 *   DRAFT -> SUBMITTED -> APPROVED -> POSTED -> PARTIALLY_PAID -> PAID
 * Plus controlled CANCELLED, REJECTED, and REVERSED branches.
 *
 * Operational documents NEVER mutate account balances directly; posting generates
 * validated double-entry journals via `src/accounting/posting.ts`.
 */

import {
  type Bill,
  type BillLine,
  type Cents,
  DomainError,
  type Expense,
  type Invoice,
  type InvoiceKind,
  type InvoiceLine,
  type IsoDate,
  type Journal,
  type PlatformState,
  type TaxBasis,
  type TransactionLifecycleStatus,
} from '../domain/entities.ts';
import { isValidIsoDate } from '../accounting/money.ts';
import { computeTaxableLine, findTaxCodeOrThrow } from '../accounting/tax.ts';
import {
  type JournalEntryDraft,
  assertUserPermission,
  getOrgCounters,
  postJournal,
  reverseJournal,
} from '../accounting/posting.ts';
import { appendAuditLog } from './audit.ts';
import { createCustomer, createSupplier } from './contacts.ts';

export interface DocumentLineInput {
  description: string;
  accountCode: string;
  quantity: number;
  unitPriceCents: Cents;
  taxCodeId: string;
}

const ALLOWED_LIFECYCLE_TRANSITIONS: Record<TransactionLifecycleStatus, readonly TransactionLifecycleStatus[]> = {
  DRAFT: ['SUBMITTED', 'APPROVED', 'POSTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'POSTED', 'CANCELLED'],
  APPROVED: ['POSTED', 'REJECTED', 'CANCELLED'],
  POSTED: ['PARTIALLY_PAID', 'PAID', 'REVERSED'],
  PARTIALLY_PAID: ['PARTIALLY_PAID', 'PAID', 'REVERSED'],
  PAID: ['REVERSED'],
  REJECTED: ['DRAFT', 'CANCELLED'],
  CANCELLED: [],
  REVERSED: [],
};

export function canTransitionDocumentStatus(
  from: TransactionLifecycleStatus,
  to: TransactionLifecycleStatus,
): boolean {
  return ALLOWED_LIFECYCLE_TRANSITIONS[from].includes(to);
}

function getOrgOrThrow(state: PlatformState, organisationId: string) {
  const org = state.organisations.find((o) => o.id === organisationId);
  if (!org) throw new DomainError('ORG_NOT_FOUND', `Organisation "${organisationId}" not found.`);
  return org;
}

/* -------------------------------------------------------------------------- */
/* Invoices & Credit Notes                                                    */
/* -------------------------------------------------------------------------- */

export interface CreateInvoiceInput {
  organisationId: string;
  actorUserId: string;
  kind?: InvoiceKind;
  customerId?: string;
  customerName?: string; // auto-creates customer if customerId not provided
  customerVatNumber?: string;
  relatedInvoiceId?: string;
  issueDate: IsoDate;
  dueDate: IsoDate;
  taxBasis: TaxBasis;
  notes?: string;
  lines: readonly DocumentLineInput[];
  initialStatus?: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED';
  number?: string;
  idempotencyKey?: string;
  timestamp?: string;
}

export function createInvoice(
  state: PlatformState,
  input: CreateInvoiceInput,
): { state: PlatformState; invoice: Invoice; journal?: Journal; deduplicated: boolean } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'document:create');

  if (input.idempotencyKey) {
    const existing = state.invoices.find(
      (inv) =>
        inv.organisationId === input.organisationId && inv.idempotencyKey === input.idempotencyKey,
    );
    if (existing) {
      const existingJournal = existing.journalId
        ? state.journals.find((j) => j.id === existing.journalId)
        : undefined;
      return { state, invoice: existing, journal: existingJournal, deduplicated: true };
    }
  }

  const org = getOrgOrThrow(state, input.organisationId);
  if (!isValidIsoDate(input.issueDate) || !isValidIsoDate(input.dueDate)) {
    throw new DomainError('INVALID_DATE', 'Issue and due dates must be valid YYYY-MM-DD dates.');
  }
  if (input.lines.length === 0) {
    throw new DomainError('MISSING_LINES', 'At least one invoice line is required.');
  }

  const ts = input.timestamp ?? new Date().toISOString();
  let workingState = state;
  let customer = input.customerId
    ? workingState.customers.find(
        (c) => c.id === input.customerId && c.organisationId === input.organisationId,
      )
    : undefined;

  if (!customer) {
    const lookupName = input.customerName?.trim();
    if (!lookupName) {
      throw new DomainError('MISSING_CUSTOMER', 'Select or enter a customer name.');
    }
    customer = workingState.customers.find(
      (c) =>
        c.organisationId === input.organisationId &&
        c.name.toLowerCase() === lookupName.toLowerCase(),
    );
    if (!customer) {
      const created = createCustomer(workingState, {
        organisationId: input.organisationId,
        actorUserId: input.actorUserId,
        name: lookupName,
        vatNumber: input.customerVatNumber,
        timestamp: ts,
      });
      workingState = created.state;
      customer = created.customer;
    }
  }

  const kind: InvoiceKind = input.kind ?? 'INVOICE';
  const counters = getOrgCounters(workingState, input.organisationId);
  const seq = kind === 'INVOICE' ? counters.invoice + 1 : counters.creditNote + 1;
  const year = input.issueDate.slice(0, 4);
  const prefix = kind === 'INVOICE' ? 'INV' : 'CN';
  const number = input.number?.trim() || `${prefix}-${year}-${String(seq).padStart(3, '0')}`;
  const invoiceId = `${input.organisationId}:${number.toLowerCase()}`;
  if (
    workingState.invoices.some(
      (inv) => inv.organisationId === input.organisationId && inv.id === invoiceId,
    )
  ) {
    throw new DomainError(
      'DUPLICATE_DOCUMENT_NUMBER',
      `Document number "${number}" already exists in this organisation.`,
    );
  }

  let subtotalCents = 0;
  let taxTotalCents = 0;
  let totalCents = 0;

  const lines: InvoiceLine[] = input.lines.map((l, idx) => {
    const taxCode = findTaxCodeOrThrow(workingState.taxCodes, input.organisationId, l.taxCodeId);
    const split = computeTaxableLine({
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      taxCode,
      taxBasis: input.taxBasis,
      regime: org.taxRegime,
      asOfDate: input.issueDate,
    });
    subtotalCents += split.netCents;
    taxTotalCents += split.taxCents;
    totalCents += split.grossCents;
    return {
      id: `${invoiceId}:l${idx + 1}`,
      organisationId: input.organisationId,
      invoiceId,
      description: l.description.trim() || (kind === 'INVOICE' ? 'Services rendered' : 'Credit adjustment'),
      accountCode: l.accountCode,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      taxCodeId: taxCode.id,
      netCents: split.netCents,
      taxCents: split.taxCents,
      grossCents: split.grossCents,
    };
  });

  if (totalCents <= 0) {
    throw new DomainError('ZERO_DOCUMENT', 'Document total must be greater than R 0.00.');
  }

  // Validate credit note against linked invoice balance if provided
  if (kind === 'CREDIT_NOTE' && input.relatedInvoiceId) {
    const related = workingState.invoices.find(
      (i) => i.id === input.relatedInvoiceId && i.organisationId === input.organisationId,
    );
    if (!related) throw new DomainError('INVOICE_NOT_FOUND', 'Related invoice not found.');
    const remainingCreditable = related.totalCents - related.creditedCents;
    if (totalCents > remainingCreditable) {
      throw new DomainError(
        'CREDIT_EXCEEDS_INVOICE',
        `Credit note exceeds remaining creditable amount on ${related.number}.`,
      );
    }
  }

  const invoice: Invoice = {
    id: invoiceId,
    organisationId: input.organisationId,
    kind,
    number,
    customerId: customer.id,
    customerName: customer.name,
    customerVatNumber: customer.vatNumber ?? input.customerVatNumber,
    relatedInvoiceId: input.relatedInvoiceId,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    taxBasis: input.taxBasis,
    status: 'DRAFT',
    notes: input.notes?.trim() || undefined,
    lines,
    subtotalCents,
    taxTotalCents,
    totalCents,
    amountPaidCents: 0,
    creditedCents: 0,
    idempotencyKey: input.idempotencyKey,
    createdAt: ts,
    updatedAt: ts,
  };

  workingState = {
    ...workingState,
    invoices: [...workingState.invoices, invoice],
    countersByOrg: {
      ...workingState.countersByOrg,
      [input.organisationId]: {
        ...counters,
        invoice: kind === 'INVOICE' ? seq : counters.invoice,
        creditNote: kind === 'CREDIT_NOTE' ? seq : counters.creditNote,
      },
    },
  };

  workingState = appendAuditLog(workingState, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: kind === 'INVOICE' ? 'INVOICE_CREATED' : 'CREDIT_NOTE_CREATED',
    entityType: 'INVOICE',
    entityId: invoice.id,
    entityReference: invoice.number,
    summary: `Created draft ${kind === 'INVOICE' ? 'invoice' : 'credit note'} ${invoice.number} for ${invoice.customerName}`,
    metadata: { totalCents: invoice.totalCents },
    timestamp: ts,
  });

  const target = input.initialStatus ?? 'DRAFT';
  if (target === 'SUBMITTED') {
    const res = transitionInvoiceLifecycle(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      invoiceId: invoice.id,
      toStatus: 'SUBMITTED',
      timestamp: ts,
    });
    return { state: res.state, invoice: res.invoice, deduplicated: false };
  }
  if (target === 'APPROVED') {
    let next = transitionInvoiceLifecycle(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      invoiceId: invoice.id,
      toStatus: 'SUBMITTED',
      timestamp: ts,
    }).state;
    const res = transitionInvoiceLifecycle(next, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      invoiceId: invoice.id,
      toStatus: 'APPROVED',
      timestamp: ts,
    });
    return { state: res.state, invoice: res.invoice, deduplicated: false };
  }
  if (target === 'POSTED') {
    const res = postInvoiceToLedger(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      invoiceId: invoice.id,
      idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:post` : undefined,
      timestamp: ts,
    });
    return { state: res.state, invoice: res.invoice, journal: res.journal, deduplicated: false };
  }

  return { state: workingState, invoice, deduplicated: false };
}

export function transitionInvoiceLifecycle(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    invoiceId: string;
    toStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
    reason?: string;
    timestamp?: string;
  },
): { state: PlatformState; invoice: Invoice } {
  const perm =
    params.toStatus === 'SUBMITTED'
      ? 'document:submit'
      : params.toStatus === 'APPROVED' || params.toStatus === 'REJECTED'
        ? 'document:approve'
        : params.toStatus === 'CANCELLED'
          ? 'document:cancel'
          : 'document:create';
  assertUserPermission(state, params.organisationId, params.actorUserId, perm);

  const existing = state.invoices.find(
    (i) => i.id === params.invoiceId && i.organisationId === params.organisationId,
  );
  if (!existing) throw new DomainError('INVOICE_NOT_FOUND', 'Invoice not found.');
  if (!canTransitionDocumentStatus(existing.status, params.toStatus)) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `Cannot transition ${existing.number} from ${existing.status} to ${params.toStatus}.`,
    );
  }

  const ts = params.timestamp ?? new Date().toISOString();
  const updated: Invoice = {
    ...existing,
    status: params.toStatus,
    rejectionReason: params.toStatus === 'REJECTED' ? params.reason?.trim() || 'Returned for review' : undefined,
    submittedAt: params.toStatus === 'SUBMITTED' ? ts : existing.submittedAt,
    approvedAt: params.toStatus === 'APPROVED' ? ts : existing.approvedAt,
    approvedByUserId: params.toStatus === 'APPROVED' ? params.actorUserId : existing.approvedByUserId,
    cancelledAt: params.toStatus === 'CANCELLED' ? ts : existing.cancelledAt,
    updatedAt: ts,
  };

  let next: PlatformState = {
    ...state,
    invoices: state.invoices.map((i) => (i.id === updated.id ? updated : i)),
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: `INVOICE_${params.toStatus}`,
    entityType: 'INVOICE',
    entityId: updated.id,
    entityReference: updated.number,
    summary: `${updated.number} moved from ${existing.status} to ${params.toStatus}${params.reason ? ` (${params.reason})` : ''}`,
    timestamp: ts,
  });

  return { state: next, invoice: updated };
}

export function postInvoiceToLedger(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    invoiceId: string;
    idempotencyKey?: string;
    timestamp?: string;
  },
): { state: PlatformState; invoice: Invoice; journal: Journal; deduplicated: boolean } {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'document:post');

  const existing = state.invoices.find(
    (i) => i.id === params.invoiceId && i.organisationId === params.organisationId,
  );
  if (!existing) throw new DomainError('INVOICE_NOT_FOUND', 'Invoice not found.');

  if (existing.journalId && (existing.status === 'POSTED' || existing.status === 'PARTIALLY_PAID' || existing.status === 'PAID')) {
    const j = state.journals.find((x) => x.id === existing.journalId);
    if (j) return { state, invoice: existing, journal: j, deduplicated: true };
  }

  if (!canTransitionDocumentStatus(existing.status, 'POSTED')) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `Cannot post ${existing.number} from status ${existing.status}.`,
    );
  }

  const org = getOrgOrThrow(state, params.organisationId);
  const ts = params.timestamp ?? new Date().toISOString();

  // Recompute lines authoritatively from active tax codes (never trust precomputed client totals)
  let subtotalCents = 0;
  let taxTotalCents = 0;
  let totalCents = 0;
  const taxBuckets = new Map<string, { accountCode: string; taxCodeId: string; taxCodeLabel: string; cents: Cents }>();

  const verifiedLines: InvoiceLine[] = existing.lines.map((line) => {
    const tc = findTaxCodeOrThrow(state.taxCodes, params.organisationId, line.taxCodeId);
    const split = computeTaxableLine({
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      taxCode: tc,
      taxBasis: existing.taxBasis,
      regime: org.taxRegime,
      asOfDate: existing.issueDate,
    });
    subtotalCents += split.netCents;
    taxTotalCents += split.taxCents;
    totalCents += split.grossCents;

    if (split.taxCents > 0) {
      const prev = taxBuckets.get(tc.id);
      taxBuckets.set(tc.id, {
        accountCode: tc.taxControlAccountCode,
        taxCodeId: tc.id,
        taxCodeLabel: tc.code,
        cents: (prev?.cents ?? 0) + split.taxCents,
      });
    }

    return {
      ...line,
      netCents: split.netCents,
      taxCents: split.taxCents,
      grossCents: split.grossCents,
    };
  });

  const isCreditNote = existing.kind === 'CREDIT_NOTE';
  if (isCreditNote && existing.relatedInvoiceId) {
    const related = state.invoices.find(
      (i) => i.id === existing.relatedInvoiceId && i.organisationId === params.organisationId,
    );
    if (!related) {
      throw new DomainError('INVOICE_NOT_FOUND', 'Related invoice not found.');
    }
    if (!['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(related.status)) {
      throw new DomainError(
        'INVOICE_NOT_POSTED',
        `Cannot post credit note ${existing.number} against ${related.number} in status ${related.status}.`,
      );
    }
    const remainingCreditable = related.totalCents - related.creditedCents;
    if (totalCents > remainingCreditable) {
      throw new DomainError(
        'CREDIT_EXCEEDS_INVOICE',
        `Credit note ${existing.number} exceeds remaining creditable amount on ${related.number}.`,
      );
    }
  }
  const entries: JournalEntryDraft[] = [];

  if (!isCreditNote) {
    // Customer Invoice: DR 1200 AR / CR Revenue / CR 2200 VAT Control
    entries.push({
      accountCode: '1200',
      description: `${existing.number} — ${existing.customerName}`,
      debitCents: totalCents,
      creditCents: 0,
    });
    for (const l of verifiedLines) {
      entries.push({
        accountCode: l.accountCode,
        description: l.description,
        debitCents: 0,
        creditCents: l.netCents,
        taxCodeId: l.taxCodeId,
      });
    }
    for (const tb of taxBuckets.values()) {
      entries.push({
        accountCode: tb.accountCode,
        description: `Output tax ${tb.taxCodeLabel} (${existing.number})`,
        debitCents: 0,
        creditCents: tb.cents,
        taxCodeId: tb.taxCodeId,
        taxAmountCents: tb.cents,
      });
    }
  } else {
    // Credit Note: DR Revenue / DR 2200 VAT Control / CR 1200 AR
    for (const l of verifiedLines) {
      entries.push({
        accountCode: l.accountCode,
        description: `Credit: ${l.description}`,
        debitCents: l.netCents,
        creditCents: 0,
        taxCodeId: l.taxCodeId,
      });
    }
    for (const tb of taxBuckets.values()) {
      entries.push({
        accountCode: tb.accountCode,
        description: `Output tax reversal ${tb.taxCodeLabel} (${existing.number})`,
        debitCents: tb.cents,
        creditCents: 0,
        taxCodeId: tb.taxCodeId,
        taxAmountCents: -tb.cents,
      });
    }
    entries.push({
      accountCode: '1200',
      description: `Credit Note ${existing.number} — ${existing.customerName}`,
      debitCents: 0,
      creditCents: totalCents,
    });
  }

  const posted = postJournal(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    date: existing.issueDate,
    memo: `${isCreditNote ? 'Credit Note' : 'Invoice'} ${existing.number} — ${existing.customerName}`,
    sourceType: isCreditNote ? 'CREDIT_NOTE' : 'INVOICE',
    sourceId: existing.id,
    entries,
    idempotencyKey: params.idempotencyKey ?? `post:${existing.id}`,
    timestamp: ts,
  });

  const updatedInvoice: Invoice = {
    ...existing,
    lines: verifiedLines,
    subtotalCents,
    taxTotalCents,
    totalCents,
    status: isCreditNote ? 'PAID' : 'POSTED',
    journalId: posted.journal.id,
    postedAt: ts,
    approvedAt: existing.approvedAt ?? ts,
    approvedByUserId: existing.approvedByUserId ?? params.actorUserId,
    updatedAt: ts,
  };

  let nextInvoices = posted.state.invoices.map((i) =>
    i.id === updatedInvoice.id ? updatedInvoice : i,
  );

  // Apply credit note reduction to related invoice's creditedCents and status
  if (isCreditNote && existing.relatedInvoiceId) {
    nextInvoices = nextInvoices.map((inv) => {
      if (inv.id !== existing.relatedInvoiceId) return inv;
      const newCredited = inv.creditedCents + totalCents;
      const netOpen = inv.totalCents - inv.amountPaidCents - newCredited;
      const nextStatus: TransactionLifecycleStatus =
        netOpen <= 0 ? 'PAID' : inv.amountPaidCents > 0 || newCredited > 0 ? 'PARTIALLY_PAID' : inv.status;
      return {
        ...inv,
        creditedCents: newCredited,
        status: nextStatus,
        paidAt: netOpen <= 0 ? ts : inv.paidAt,
        updatedAt: ts,
      };
    });
  }

  let next: PlatformState = {
    ...posted.state,
    invoices: nextInvoices,
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: isCreditNote ? 'CREDIT_NOTE_POSTED' : 'INVOICE_POSTED',
    entityType: 'INVOICE',
    entityId: updatedInvoice.id,
    entityReference: updatedInvoice.number,
    summary: `Posted ${updatedInvoice.number} via ${posted.journal.reference}`,
    metadata: { journalRef: posted.journal.reference, totalCents },
    timestamp: ts,
  });

  return { state: next, invoice: updatedInvoice, journal: posted.journal, deduplicated: posted.deduplicated };
}

export function issueCreditNoteForInvoice(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    invoiceId: string;
    issueDate: IsoDate;
    description?: string;
    amountCents?: Cents; // defaults to full remaining open amount
    postImmediately?: boolean;
    idempotencyKey?: string;
    timestamp?: string;
  },
): { state: PlatformState; creditNote: Invoice; journal?: Journal } {
  const original = state.invoices.find(
    (i) => i.id === params.invoiceId && i.organisationId === params.organisationId,
  );
  if (!original || original.kind !== 'INVOICE') {
    throw new DomainError('INVOICE_NOT_FOUND', 'Original invoice not found.');
  }
  if (!['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(original.status)) {
    throw new DomainError('INVOICE_NOT_POSTED', 'Credit notes can only be issued for posted invoices.');
  }

  const maxCredit = original.totalCents - original.creditedCents;
  const targetGross = params.amountCents ?? Math.max(0, original.totalCents - original.amountPaidCents - original.creditedCents);
  if (targetGross <= 0 || targetGross > maxCredit) {
    throw new DomainError(
      'INVALID_CREDIT_AMOUNT',
      'Credit amount must be positive and not exceed the invoice balance.',
    );
  }

  const creditLines: DocumentLineInput[] = [];
  const originalGrossTotal = original.lines.reduce((sum, l) => sum + l.grossCents, 0);
  if (original.lines.length === 1 || originalGrossTotal <= 0) {
    const firstLine = original.lines[0];
    creditLines.push({
      description: params.description?.trim() || `Credit note for ${original.number}`,
      accountCode: firstLine.accountCode,
      quantity: 1,
      unitPriceCents: targetGross,
      taxCodeId: firstLine.taxCodeId,
    });
  } else {
    let remaining = targetGross;
    for (let i = 0; i < original.lines.length; i++) {
      const line = original.lines[i];
      const isLast = i === original.lines.length - 1;
      const share = isLast
        ? remaining
        : Number(
            (BigInt(targetGross) * BigInt(line.grossCents) + BigInt(originalGrossTotal) / 2n) /
              BigInt(originalGrossTotal),
          );
      remaining -= share;
      if (share <= 0) continue;
      creditLines.push({
        description: params.description?.trim()
          ? `${params.description.trim()} — ${line.description}`
          : `Credit: ${line.description} (${original.number})`,
        accountCode: line.accountCode,
        quantity: 1,
        unitPriceCents: share,
        taxCodeId: line.taxCodeId,
      });
    }
    if (remaining !== 0 && creditLines.length > 0) {
      const last = creditLines[creditLines.length - 1];
      creditLines[creditLines.length - 1] = {
        ...last,
        unitPriceCents: last.unitPriceCents + remaining,
      };
    }
  }

  const res = createInvoice(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    kind: 'CREDIT_NOTE',
    customerId: original.customerId,
    relatedInvoiceId: original.id,
    issueDate: params.issueDate,
    dueDate: params.issueDate,
    taxBasis: 'INCLUSIVE',
    notes: `Credit note against ${original.number}`,
    initialStatus: params.postImmediately === false ? 'DRAFT' : 'POSTED',
    idempotencyKey: params.idempotencyKey,
    timestamp: params.timestamp,
    lines: creditLines,
  });

  return { state: res.state, creditNote: res.invoice, journal: res.journal };
}

/* -------------------------------------------------------------------------- */
/* Supplier Bills                                                             */
/* -------------------------------------------------------------------------- */

export interface CreateBillInput {
  organisationId: string;
  actorUserId: string;
  supplierId?: string;
  supplierName?: string;
  supplierVatNumber?: string;
  supplierReference?: string;
  issueDate: IsoDate;
  dueDate: IsoDate;
  taxBasis: TaxBasis;
  notes?: string;
  lines: readonly DocumentLineInput[];
  initialStatus?: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED';
  number?: string;
  idempotencyKey?: string;
  timestamp?: string;
}

export function createBill(
  state: PlatformState,
  input: CreateBillInput,
): { state: PlatformState; bill: Bill; journal?: Journal; deduplicated: boolean } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'document:create');

  if (input.idempotencyKey) {
    const existing = state.bills.find(
      (b) => b.organisationId === input.organisationId && b.idempotencyKey === input.idempotencyKey,
    );
    if (existing) {
      const existingJournal = existing.journalId
        ? state.journals.find((j) => j.id === existing.journalId)
        : undefined;
      return { state, bill: existing, journal: existingJournal, deduplicated: true };
    }
  }

  const org = getOrgOrThrow(state, input.organisationId);
  if (!isValidIsoDate(input.issueDate) || !isValidIsoDate(input.dueDate)) {
    throw new DomainError('INVALID_DATE', 'Issue and due dates must be valid YYYY-MM-DD dates.');
  }
  if (input.lines.length === 0) {
    throw new DomainError('MISSING_LINES', 'At least one bill line is required.');
  }

  const ts = input.timestamp ?? new Date().toISOString();
  let workingState = state;
  let supplier = input.supplierId
    ? workingState.suppliers.find(
        (s) => s.id === input.supplierId && s.organisationId === input.organisationId,
      )
    : undefined;

  if (!supplier) {
    const lookupName = input.supplierName?.trim();
    if (!lookupName) throw new DomainError('MISSING_SUPPLIER', 'Select or enter a supplier name.');
    supplier = workingState.suppliers.find(
      (s) =>
        s.organisationId === input.organisationId &&
        s.name.toLowerCase() === lookupName.toLowerCase(),
    );
    if (!supplier) {
      const created = createSupplier(workingState, {
        organisationId: input.organisationId,
        actorUserId: input.actorUserId,
        name: lookupName,
        vatNumber: input.supplierVatNumber,
        timestamp: ts,
      });
      workingState = created.state;
      supplier = created.supplier;
    }
  }

  const counters = getOrgCounters(workingState, input.organisationId);
  const seq = counters.bill + 1;
  const year = input.issueDate.slice(0, 4);
  const number = input.number?.trim() || `BILL-${year}-${String(seq).padStart(3, '0')}`;
  const billId = `${input.organisationId}:${number.toLowerCase()}`;
  if (
    workingState.bills.some(
      (b) => b.organisationId === input.organisationId && b.id === billId,
    )
  ) {
    throw new DomainError(
      'DUPLICATE_DOCUMENT_NUMBER',
      `Document number "${number}" already exists in this organisation.`,
    );
  }

  let subtotalCents = 0;
  let taxTotalCents = 0;
  let totalCents = 0;

  const lines: BillLine[] = input.lines.map((l, idx) => {
    const taxCode = findTaxCodeOrThrow(workingState.taxCodes, input.organisationId, l.taxCodeId);
    const split = computeTaxableLine({
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      taxCode,
      taxBasis: input.taxBasis,
      regime: org.taxRegime,
      asOfDate: input.issueDate,
    });
    subtotalCents += split.netCents;
    taxTotalCents += split.taxCents;
    totalCents += split.grossCents;
    return {
      id: `${billId}:l${idx + 1}`,
      organisationId: input.organisationId,
      billId,
      description: l.description.trim() || 'Supplier expense',
      accountCode: l.accountCode,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      taxCodeId: taxCode.id,
      netCents: split.netCents,
      taxCents: split.taxCents,
      grossCents: split.grossCents,
    };
  });

  if (totalCents <= 0) {
    throw new DomainError('ZERO_DOCUMENT', 'Bill total must be greater than R 0.00.');
  }

  const bill: Bill = {
    id: billId,
    organisationId: input.organisationId,
    kind: 'BILL',
    number,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierVatNumber: supplier.vatNumber ?? input.supplierVatNumber,
    supplierReference: input.supplierReference?.trim() || undefined,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    taxBasis: input.taxBasis,
    status: 'DRAFT',
    notes: input.notes?.trim() || undefined,
    lines,
    subtotalCents,
    taxTotalCents,
    totalCents,
    amountPaidCents: 0,
    creditedCents: 0,
    idempotencyKey: input.idempotencyKey,
    createdAt: ts,
    updatedAt: ts,
  };

  workingState = {
    ...workingState,
    bills: [...workingState.bills, bill],
    countersByOrg: {
      ...workingState.countersByOrg,
      [input.organisationId]: {
        ...counters,
        bill: seq,
      },
    },
  };

  workingState = appendAuditLog(workingState, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'BILL_CREATED',
    entityType: 'BILL',
    entityId: bill.id,
    entityReference: bill.number,
    summary: `Created draft bill ${bill.number} from ${bill.supplierName}`,
    metadata: { totalCents: bill.totalCents },
    timestamp: ts,
  });

  const target = input.initialStatus ?? 'DRAFT';
  if (target === 'SUBMITTED') {
    const res = transitionBillLifecycle(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      billId: bill.id,
      toStatus: 'SUBMITTED',
      timestamp: ts,
    });
    return { state: res.state, bill: res.bill, deduplicated: false };
  }
  if (target === 'APPROVED') {
    const sub = transitionBillLifecycle(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      billId: bill.id,
      toStatus: 'SUBMITTED',
      timestamp: ts,
    }).state;
    const res = transitionBillLifecycle(sub, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      billId: bill.id,
      toStatus: 'APPROVED',
      timestamp: ts,
    });
    return { state: res.state, bill: res.bill, deduplicated: false };
  }
  if (target === 'POSTED') {
    const res = postBillToLedger(workingState, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      billId: bill.id,
      timestamp: ts,
    });
    return { state: res.state, bill: res.bill, journal: res.journal, deduplicated: false };
  }

  return { state: workingState, bill, deduplicated: false };
}

export function transitionBillLifecycle(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    billId: string;
    toStatus: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
    reason?: string;
    timestamp?: string;
  },
): { state: PlatformState; bill: Bill } {
  const perm =
    params.toStatus === 'SUBMITTED'
      ? 'document:submit'
      : params.toStatus === 'APPROVED' || params.toStatus === 'REJECTED'
        ? 'document:approve'
        : params.toStatus === 'CANCELLED'
          ? 'document:cancel'
          : 'document:create';
  assertUserPermission(state, params.organisationId, params.actorUserId, perm);

  const existing = state.bills.find(
    (b) => b.id === params.billId && b.organisationId === params.organisationId,
  );
  if (!existing) throw new DomainError('BILL_NOT_FOUND', 'Bill not found.');
  if (!canTransitionDocumentStatus(existing.status, params.toStatus)) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `Cannot transition ${existing.number} from ${existing.status} to ${params.toStatus}.`,
    );
  }

  const ts = params.timestamp ?? new Date().toISOString();
  const updated: Bill = {
    ...existing,
    status: params.toStatus,
    rejectionReason: params.toStatus === 'REJECTED' ? params.reason?.trim() || 'Returned for review' : undefined,
    submittedAt: params.toStatus === 'SUBMITTED' ? ts : existing.submittedAt,
    approvedAt: params.toStatus === 'APPROVED' ? ts : existing.approvedAt,
    approvedByUserId: params.toStatus === 'APPROVED' ? params.actorUserId : existing.approvedByUserId,
    cancelledAt: params.toStatus === 'CANCELLED' ? ts : existing.cancelledAt,
    updatedAt: ts,
  };

  let next: PlatformState = {
    ...state,
    bills: state.bills.map((b) => (b.id === updated.id ? updated : b)),
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: `BILL_${params.toStatus}`,
    entityType: 'BILL',
    entityId: updated.id,
    entityReference: updated.number,
    summary: `${updated.number} moved from ${existing.status} to ${params.toStatus}`,
    timestamp: ts,
  });

  return { state: next, bill: updated };
}

export function postBillToLedger(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    billId: string;
    idempotencyKey?: string;
    timestamp?: string;
  },
): { state: PlatformState; bill: Bill; journal: Journal; deduplicated: boolean } {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'document:post');

  const existing = state.bills.find(
    (b) => b.id === params.billId && b.organisationId === params.organisationId,
  );
  if (!existing) throw new DomainError('BILL_NOT_FOUND', 'Bill not found.');

  if (existing.journalId && (existing.status === 'POSTED' || existing.status === 'PARTIALLY_PAID' || existing.status === 'PAID')) {
    const j = state.journals.find((x) => x.id === existing.journalId);
    if (j) return { state, bill: existing, journal: j, deduplicated: true };
  }

  if (!canTransitionDocumentStatus(existing.status, 'POSTED')) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `Cannot post ${existing.number} from status ${existing.status}.`,
    );
  }

  const org = getOrgOrThrow(state, params.organisationId);
  const ts = params.timestamp ?? new Date().toISOString();

  let subtotalCents = 0;
  let taxTotalCents = 0;
  let totalCents = 0;
  const taxBuckets = new Map<string, { accountCode: string; taxCodeId: string; taxCodeLabel: string; cents: Cents }>();

  const verifiedLines: BillLine[] = existing.lines.map((line) => {
    const tc = findTaxCodeOrThrow(state.taxCodes, params.organisationId, line.taxCodeId);
    const split = computeTaxableLine({
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      taxCode: tc,
      taxBasis: existing.taxBasis,
      regime: org.taxRegime,
      asOfDate: existing.issueDate,
    });
    subtotalCents += split.netCents;
    taxTotalCents += split.taxCents;
    totalCents += split.grossCents;

    if (split.taxCents > 0) {
      const prev = taxBuckets.get(tc.id);
      taxBuckets.set(tc.id, {
        accountCode: tc.taxControlAccountCode,
        taxCodeId: tc.id,
        taxCodeLabel: tc.code,
        cents: (prev?.cents ?? 0) + split.taxCents,
      });
    }

    return {
      ...line,
      netCents: split.netCents,
      taxCents: split.taxCents,
      grossCents: split.grossCents,
    };
  });

  const entries: JournalEntryDraft[] = [];
  for (const l of verifiedLines) {
    entries.push({
      accountCode: l.accountCode,
      description: l.description,
      debitCents: l.netCents,
      creditCents: 0,
      taxCodeId: l.taxCodeId,
    });
  }
  for (const tb of taxBuckets.values()) {
    entries.push({
      accountCode: tb.accountCode,
      description: `Input tax ${tb.taxCodeLabel} (${existing.number})`,
      debitCents: tb.cents,
      creditCents: 0,
      taxCodeId: tb.taxCodeId,
      taxAmountCents: tb.cents,
    });
  }
  entries.push({
    accountCode: '2000',
    description: `${existing.number} — ${existing.supplierName}`,
    debitCents: 0,
    creditCents: totalCents,
  });

  const posted = postJournal(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    date: existing.issueDate,
    memo: `Supplier Bill ${existing.number} — ${existing.supplierName}`,
    sourceType: 'BILL',
    sourceId: existing.id,
    entries,
    idempotencyKey: params.idempotencyKey ?? `post:${existing.id}`,
    timestamp: ts,
  });

  const updatedBill: Bill = {
    ...existing,
    lines: verifiedLines,
    subtotalCents,
    taxTotalCents,
    totalCents,
    status: 'POSTED',
    journalId: posted.journal.id,
    postedAt: ts,
    approvedAt: existing.approvedAt ?? ts,
    approvedByUserId: existing.approvedByUserId ?? params.actorUserId,
    updatedAt: ts,
  };

  let next: PlatformState = {
    ...posted.state,
    bills: posted.state.bills.map((b) => (b.id === updatedBill.id ? updatedBill : b)),
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: 'BILL_POSTED',
    entityType: 'BILL',
    entityId: updatedBill.id,
    entityReference: updatedBill.number,
    summary: `Posted ${updatedBill.number} via ${posted.journal.reference}`,
    metadata: { journalRef: posted.journal.reference, totalCents },
    timestamp: ts,
  });

  return { state: next, bill: updatedBill, journal: posted.journal, deduplicated: posted.deduplicated };
}

/* -------------------------------------------------------------------------- */
/* Direct Expenses                                                            */
/* -------------------------------------------------------------------------- */

export function recordDirectExpense(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    date: IsoDate;
    payeeName: string;
    description: string;
    expenseAccountCode: string;
    paidFromAccountCode?: string;
    taxCodeId: string;
    taxBasis: TaxBasis;
    amountCents: Cents;
    idempotencyKey?: string;
    timestamp?: string;
  },
): { state: PlatformState; expense: Expense; journal: Journal; deduplicated: boolean } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'journal:post');

  if (input.idempotencyKey) {
    const existing = state.expenses.find(
      (e) => e.organisationId === input.organisationId && e.idempotencyKey === input.idempotencyKey,
    );
    if (existing && existing.journalId) {
      const j = state.journals.find((x) => x.id === existing.journalId)!;
      return { state, expense: existing, journal: j, deduplicated: true };
    }
  }

  const org = getOrgOrThrow(state, input.organisationId);
  const tc = findTaxCodeOrThrow(state.taxCodes, input.organisationId, input.taxCodeId);
  const split = computeTaxableLine({
    quantity: 1,
    unitPriceCents: input.amountCents,
    taxCode: tc,
    taxBasis: input.taxBasis,
    regime: org.taxRegime,
    asOfDate: input.date,
  });

  const paidFrom = input.paidFromAccountCode ?? '1000';
  const counters = getOrgCounters(state, input.organisationId);
  const seq = counters.expense + 1;
  const number = `EXP-${input.date.slice(0, 4)}-${String(seq).padStart(3, '0')}`;
  const expenseId = `${input.organisationId}:${number.toLowerCase()}`;
  const ts = input.timestamp ?? new Date().toISOString();

  const entries: JournalEntryDraft[] = [
    {
      accountCode: input.expenseAccountCode,
      description: input.description,
      debitCents: split.netCents,
      creditCents: 0,
      taxCodeId: tc.id,
    },
  ];
  if (split.taxCents > 0) {
    entries.push({
      accountCode: tc.taxControlAccountCode,
      description: `Input tax ${tc.code} (${number})`,
      debitCents: split.taxCents,
      creditCents: 0,
      taxCodeId: tc.id,
      taxAmountCents: split.taxCents,
    });
  }
  entries.push({
    accountCode: paidFrom,
    description: `${input.payeeName} — ${input.description}`,
    debitCents: 0,
    creditCents: split.grossCents,
  });

  const posted = postJournal(state, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    date: input.date,
    memo: `Expense ${number} — ${input.payeeName}: ${input.description}`,
    sourceType: 'EXPENSE',
    sourceId: expenseId,
    entries,
    idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:jnl` : undefined,
    timestamp: ts,
  });

  const expense: Expense = {
    id: expenseId,
    organisationId: input.organisationId,
    number,
    date: input.date,
    payeeName: input.payeeName.trim(),
    description: input.description.trim(),
    expenseAccountCode: input.expenseAccountCode,
    paidFromAccountCode: paidFrom,
    taxCodeId: tc.id,
    taxBasis: input.taxBasis,
    netCents: split.netCents,
    taxCents: split.taxCents,
    totalCents: split.grossCents,
    status: 'POSTED',
    journalId: posted.journal.id,
    idempotencyKey: input.idempotencyKey,
    createdAt: ts,
    postedAt: ts,
  };

  let next: PlatformState = {
    ...posted.state,
    expenses: [...posted.state.expenses, expense],
    countersByOrg: {
      ...posted.state.countersByOrg,
      [input.organisationId]: {
        ...getOrgCounters(posted.state, input.organisationId),
        expense: seq,
      },
    },
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'EXPENSE_POSTED',
    entityType: 'EXPENSE',
    entityId: expense.id,
    entityReference: expense.number,
    summary: `Recorded expense ${expense.number} (${expense.payeeName}) via ${posted.journal.reference}`,
    metadata: { totalCents: expense.totalCents },
    timestamp: ts,
  });

  return { state: next, expense, journal: posted.journal, deduplicated: posted.deduplicated };
}

/* Reversal wrapper with AuditLog & subledger synchronization */
export function reverseJournalWithAudit(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    journalId: string;
    date?: IsoDate;
    memo?: string;
    idempotencyKey?: string;
    timestamp?: string;
  },
): { state: PlatformState; reversal: Journal; deduplicated: boolean } {
  const original = state.journals.find(
    (j) => j.organisationId === params.organisationId && j.id === params.journalId,
  );

  // Prevent reversing an invoice/bill journal while active payments or credits are still applied
  if (original && original.status === 'POSTED') {
    if (original.sourceType === 'INVOICE') {
      const inv = state.invoices.find(
        (i) => i.organisationId === params.organisationId && i.journalId === original.id,
      );
      if (inv && (inv.amountPaidCents > 0 || inv.creditedCents > 0)) {
        throw new DomainError(
          'DOCUMENT_HAS_SETTLEMENTS',
          `Reverse payments or credit notes on ${inv.number} before reversing its posting journal.`,
        );
      }
    }
    if (original.sourceType === 'BILL') {
      const bill = state.bills.find(
        (b) => b.organisationId === params.organisationId && b.journalId === original.id,
      );
      if (bill && (bill.amountPaidCents > 0 || bill.creditedCents > 0)) {
        throw new DomainError(
          'DOCUMENT_HAS_SETTLEMENTS',
          `Reverse payments or credits on ${bill.number} before reversing its posting journal.`,
        );
      }
    }
  }

  const res = reverseJournal(state, params);
  if (res.deduplicated) return res;

  const ts = params.timestamp ?? new Date().toISOString();
  let syncedInvoices = res.state.invoices;
  let syncedBills = res.state.bills;
  let syncedExpenses = res.state.expenses;
  let syncedBankTxns = res.state.bankTransactions;

  if (original) {
    if (original.sourceType === 'INVOICE' || original.sourceType === 'CREDIT_NOTE') {
      const targetDoc = syncedInvoices.find(
        (i) => i.organisationId === params.organisationId && i.journalId === original.id,
      );
      if (targetDoc) {
        syncedInvoices = syncedInvoices.map((inv) => {
          if (inv.id === targetDoc.id) {
            return { ...inv, status: 'REVERSED' as const, updatedAt: ts };
          }
          if (
            targetDoc.kind === 'CREDIT_NOTE' &&
            targetDoc.relatedInvoiceId &&
            inv.id === targetDoc.relatedInvoiceId
          ) {
            const nextCredited = Math.max(0, inv.creditedCents - targetDoc.totalCents);
            const open = inv.totalCents - inv.amountPaidCents - nextCredited;
            const nextStatus: TransactionLifecycleStatus =
              open <= 0 ? 'PAID' : inv.amountPaidCents > 0 || nextCredited > 0 ? 'PARTIALLY_PAID' : 'POSTED';
            return {
              ...inv,
              creditedCents: nextCredited,
              status: nextStatus,
              paidAt: open <= 0 ? inv.paidAt : undefined,
              updatedAt: ts,
            };
          }
          return inv;
        });
      }
    } else if (original.sourceType === 'BILL') {
      syncedBills = syncedBills.map((b) =>
        b.organisationId === params.organisationId && b.journalId === original.id
          ? { ...b, status: 'REVERSED' as const, updatedAt: ts }
          : b,
      );
    } else if (original.sourceType === 'EXPENSE') {
      syncedExpenses = syncedExpenses.map((e) =>
        e.organisationId === params.organisationId && e.journalId === original.id
          ? { ...e, status: 'REVERSED' as const }
          : e,
      );
    } else if (original.sourceType === 'PAYMENT') {
      const payment = res.state.payments.find(
        (p) => p.organisationId === params.organisationId && p.journalId === original.id,
      );
      if (payment) {
        const invRollbacks = new Map<string, number>();
        const billRollbacks = new Map<string, number>();
        for (const alloc of payment.allocations) {
          if (alloc.targetType === 'INVOICE') {
            invRollbacks.set(alloc.targetId, (invRollbacks.get(alloc.targetId) ?? 0) + alloc.amountCents);
          } else {
            billRollbacks.set(alloc.targetId, (billRollbacks.get(alloc.targetId) ?? 0) + alloc.amountCents);
          }
        }
        syncedInvoices = syncedInvoices.map((inv) => {
          const roll = invRollbacks.get(inv.id);
          if (!roll) return inv;
          const nextPaid = Math.max(0, inv.amountPaidCents - roll);
          const open = inv.totalCents - nextPaid - inv.creditedCents;
          const nextStatus: TransactionLifecycleStatus =
            open <= 0 ? 'PAID' : nextPaid > 0 || inv.creditedCents > 0 ? 'PARTIALLY_PAID' : 'POSTED';
          return {
            ...inv,
            amountPaidCents: nextPaid,
            status: nextStatus,
            paidAt: open <= 0 ? inv.paidAt : undefined,
            updatedAt: ts,
          };
        });
        syncedBills = syncedBills.map((bill) => {
          const roll = billRollbacks.get(bill.id);
          if (!roll) return bill;
          const nextPaid = Math.max(0, bill.amountPaidCents - roll);
          const open = bill.totalCents - nextPaid - bill.creditedCents;
          const nextStatus: TransactionLifecycleStatus =
            open <= 0 ? 'PAID' : nextPaid > 0 || bill.creditedCents > 0 ? 'PARTIALLY_PAID' : 'POSTED';
          return {
            ...bill,
            amountPaidCents: nextPaid,
            status: nextStatus,
            paidAt: open <= 0 ? bill.paidAt : undefined,
            updatedAt: ts,
          };
        });
        if (payment.bankTransactionId) {
          syncedBankTxns = syncedBankTxns.map((t) =>
            t.id === payment.bankTransactionId && t.organisationId === params.organisationId
              ? {
                  ...t,
                  status: 'UNRECONCILED' as const,
                  matchedPaymentId: undefined,
                  matchedDocumentType: undefined,
                  matchedDocumentId: undefined,
                  matchedJournalId: undefined,
                  reconciledAt: undefined,
                }
              : t,
          );
        }
      }
    } else if (original.sourceType === 'BANK_EXPENSE' || original.sourceType === 'BANK_RECEIPT') {
      syncedBankTxns = syncedBankTxns.map((t) =>
        t.organisationId === params.organisationId && t.matchedJournalId === original.id
          ? {
              ...t,
              status: 'UNRECONCILED' as const,
              matchedPaymentId: undefined,
              matchedDocumentType: undefined,
              matchedDocumentId: undefined,
              matchedJournalId: undefined,
              reconciledAt: undefined,
            }
          : t,
      );
    }
  }

  let next: PlatformState = {
    ...res.state,
    invoices: syncedInvoices,
    bills: syncedBills,
    expenses: syncedExpenses,
    bankTransactions: syncedBankTxns,
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: 'JOURNAL_REVERSED',
    entityType: 'JOURNAL',
    entityId: res.reversal.id,
    entityReference: res.reversal.reference,
    summary: `Reversed ${original?.reference ?? params.journalId} via opposing journal ${res.reversal.reference}`,
    metadata: {
      originalJournalId: params.journalId,
      reversalJournalId: res.reversal.id,
    },
    timestamp: params.timestamp,
  });

  return { ...res, state: next };
}
