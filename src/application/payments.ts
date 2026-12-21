/**
 * Payment & Allocation Service.
 * Supports full, partial, and multi-document payment allocation against posted AR/AP documents.
 */

import {
  DomainError,
  type IsoDate,
  type Journal,
  type Payment,
  type PaymentAllocation,
  type PaymentDirection,
  type PaymentMethod,
  type PlatformState,
  type TransactionLifecycleStatus,
} from '../domain/entities.ts';
import { formatZar } from '../accounting/money.ts';
import {
  assertUserPermission,
  getOrgCounters,
  postJournal,
} from '../accounting/posting.ts';
import { appendAuditLog } from './audit.ts';

export interface RecordPaymentInput {
  organisationId: string;
  actorUserId: string;
  direction: PaymentDirection;
  method?: PaymentMethod;
  date: IsoDate;
  bankAccountId?: string;
  allocations: readonly {
    targetType: 'INVOICE' | 'BILL';
    targetId: string;
    amountCents: number;
  }[];
  bankTransactionId?: string;
  notes?: string;
  idempotencyKey?: string;
  timestamp?: string;
}

export function recordPayment(
  state: PlatformState,
  input: RecordPaymentInput,
): { state: PlatformState; payment: Payment; journal: Journal; deduplicated: boolean } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'payment:record');

  if (input.idempotencyKey) {
    const existing = state.payments.find(
      (p) => p.organisationId === input.organisationId && p.idempotencyKey === input.idempotencyKey,
    );
    if (existing) {
      const j = state.journals.find((x) => x.id === existing.journalId)!;
      return { state, payment: existing, journal: j, deduplicated: true };
    }
  }

  if (input.allocations.length === 0) {
    throw new DomainError('NO_ALLOCATIONS', 'At least one invoice or bill allocation is required.');
  }

  const bankAccount = input.bankAccountId
    ? state.bankAccounts.find(
        (b) => b.id === input.bankAccountId && b.organisationId === input.organisationId,
      )
    : state.bankAccounts.find((b) => b.organisationId === input.organisationId && b.active);
  if (!bankAccount) {
    throw new DomainError('BANK_ACCOUNT_NOT_FOUND', 'No active bank account configured for this organisation.');
  }

  let totalAmountCents = 0;
  let counterpartyName = '';
  const resolvedAllocations: PaymentAllocation[] = [];
  const allocatedByTarget = new Map<string, number>();

  for (const alloc of input.allocations) {
    if (!Number.isInteger(alloc.amountCents) || alloc.amountCents <= 0) {
      throw new DomainError('INVALID_PAYMENT', 'Allocation amount must be a positive integer cent value.');
    }

    const targetKey = `${alloc.targetType}:${alloc.targetId}`;
    const alreadyAllocated = allocatedByTarget.get(targetKey) ?? 0;

    if (input.direction === 'INBOUND') {
      if (alloc.targetType !== 'INVOICE') {
        throw new DomainError('DIRECTION_MISMATCH', 'Inbound payments can only allocate to customer invoices.');
      }
      const inv = state.invoices.find(
        (i) => i.id === alloc.targetId && i.organisationId === input.organisationId,
      );
      if (!inv || inv.kind !== 'INVOICE') {
        throw new DomainError('INVOICE_NOT_FOUND', `Invoice "${alloc.targetId}" not found.`);
      }
      if (inv.status !== 'POSTED' && inv.status !== 'PARTIALLY_PAID') {
        throw new DomainError('INVOICE_NOT_OPEN', `${inv.number} is ${inv.status} and cannot accept payments.`);
      }
      const outstanding = inv.totalCents - inv.amountPaidCents - inv.creditedCents - alreadyAllocated;
      if (alloc.amountCents > outstanding) {
        throw new DomainError(
          'OVERPAYMENT',
          `Payment ${formatZar(alloc.amountCents)} exceeds open balance ${formatZar(outstanding)} on ${inv.number}.`,
        );
      }
      counterpartyName = counterpartyName || inv.customerName;
      resolvedAllocations.push({
        targetType: 'INVOICE',
        targetId: inv.id,
        targetNumber: inv.number,
        amountCents: alloc.amountCents,
      });
    } else {
      if (alloc.targetType !== 'BILL') {
        throw new DomainError('DIRECTION_MISMATCH', 'Outbound payments can only allocate to supplier bills.');
      }
      const bill = state.bills.find(
        (b) => b.id === alloc.targetId && b.organisationId === input.organisationId,
      );
      if (!bill) {
        throw new DomainError('BILL_NOT_FOUND', `Bill "${alloc.targetId}" not found.`);
      }
      if (bill.status !== 'POSTED' && bill.status !== 'PARTIALLY_PAID') {
        throw new DomainError('BILL_NOT_OPEN', `${bill.number} is ${bill.status} and cannot accept payments.`);
      }
      const outstanding = bill.totalCents - bill.amountPaidCents - bill.creditedCents - alreadyAllocated;
      if (alloc.amountCents > outstanding) {
        throw new DomainError(
          'OVERPAYMENT',
          `Payment ${formatZar(alloc.amountCents)} exceeds open balance ${formatZar(outstanding)} on ${bill.number}.`,
        );
      }
      counterpartyName = counterpartyName || bill.supplierName;
      resolvedAllocations.push({
        targetType: 'BILL',
        targetId: bill.id,
        targetNumber: bill.number,
        amountCents: alloc.amountCents,
      });
    }

    allocatedByTarget.set(targetKey, alreadyAllocated + alloc.amountCents);
    totalAmountCents += alloc.amountCents;
  }

  const refList = [...new Set(resolvedAllocations.map((a) => a.targetNumber))].join(', ');
  const memo =
    input.notes?.trim() ||
    (input.direction === 'INBOUND'
      ? `Receipt for ${refList} — ${counterpartyName}`
      : `Payment for ${refList} — ${counterpartyName}`);

  const ts = input.timestamp ?? new Date().toISOString();
  const entries =
    input.direction === 'INBOUND'
      ? [
          {
            accountCode: bankAccount.ledgerAccountCode,
            description: memo,
            debitCents: totalAmountCents,
            creditCents: 0,
          },
          {
            accountCode: '1200',
            description: memo,
            debitCents: 0,
            creditCents: totalAmountCents,
          },
        ]
      : [
          {
            accountCode: '2000',
            description: memo,
            debitCents: totalAmountCents,
            creditCents: 0,
          },
          {
            accountCode: bankAccount.ledgerAccountCode,
            description: memo,
            debitCents: 0,
            creditCents: totalAmountCents,
          },
        ];

  const posted = postJournal(state, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    date: input.date,
    memo,
    sourceType: 'PAYMENT',
    entries,
    idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:jnl` : undefined,
    timestamp: ts,
  });

  const counters = getOrgCounters(posted.state, input.organisationId);
  const seq = counters.payment + 1;
  const reference = `PAY-${String(seq).padStart(4, '0')}`;
  const paymentId = `${input.organisationId}:${reference.toLowerCase()}`;

  const payment: Payment = {
    id: paymentId,
    organisationId: input.organisationId,
    reference,
    direction: input.direction,
    method: input.method ?? 'EFT',
    date: input.date,
    bankAccountId: bankAccount.id,
    counterpartyName,
    amountCents: totalAmountCents,
    allocations: resolvedAllocations,
    journalId: posted.journal.id,
    bankTransactionId: input.bankTransactionId,
    idempotencyKey: input.idempotencyKey,
    notes: input.notes?.trim() || undefined,
    createdAt: ts,
  };

  const nextInvoices = posted.state.invoices.map((inv) => {
    const added = allocatedByTarget.get(`INVOICE:${inv.id}`) ?? 0;
    if (added === 0) return inv;
    const paid = inv.amountPaidCents + added;
    const open = inv.totalCents - paid - inv.creditedCents;
    const status: TransactionLifecycleStatus = open <= 0 ? 'PAID' : 'PARTIALLY_PAID';
    return {
      ...inv,
      amountPaidCents: paid,
      status,
      paidAt: open <= 0 ? ts : inv.paidAt,
      updatedAt: ts,
    };
  });

  const nextBills = posted.state.bills.map((bill) => {
    const added = allocatedByTarget.get(`BILL:${bill.id}`) ?? 0;
    if (added === 0) return bill;
    const paid = bill.amountPaidCents + added;
    const open = bill.totalCents - paid - bill.creditedCents;
    const status: TransactionLifecycleStatus = open <= 0 ? 'PAID' : 'PARTIALLY_PAID';
    return {
      ...bill,
      amountPaidCents: paid,
      status,
      paidAt: open <= 0 ? ts : bill.paidAt,
      updatedAt: ts,
    };
  });

  let next: PlatformState = {
    ...posted.state,
    invoices: nextInvoices,
    bills: nextBills,
    payments: [...posted.state.payments, payment],
    countersByOrg: {
      ...posted.state.countersByOrg,
      [input.organisationId]: {
        ...counters,
        payment: seq,
      },
    },
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: input.direction === 'INBOUND' ? 'PAYMENT_RECEIVED' : 'PAYMENT_SENT',
    entityType: 'PAYMENT',
    entityId: payment.id,
    entityReference: payment.reference,
    summary: `${payment.reference}: ${formatZar(totalAmountCents)} allocated to ${refList}`,
    metadata: { journalRef: posted.journal.reference, amountCents: totalAmountCents },
    timestamp: ts,
  });

  return { state: next, payment, journal: posted.journal, deduplicated: false };
}
