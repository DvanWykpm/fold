/**
 * Banking & Reconciliation Service.
 * Idempotent CSV import keyed by (organisationId, bankAccountId, externalId).
 */

import {
  type BankTransaction,
  type Cents,
  DomainError,
  type Journal,
  type PlatformState,
} from '../domain/entities.ts';
import { isValidIsoDate, parseZarToCents } from '../accounting/money.ts';
import { findTaxCodeOrThrow, splitTaxAmount } from '../accounting/tax.ts';
import {
  type JournalEntryDraft,
  assertUserPermission,
  getOrgAccountByCode,
  postJournal,
} from '../accounting/posting.ts';
import { appendAuditLog } from './audit.ts';
import { recordPayment } from './payments.ts';

export interface ParsedBankCsvRow {
  date: string;
  description: string;
  amountCents: Cents;
  externalId: string;
}

export interface BankImportSummary {
  state: PlatformState;
  imported: BankTransaction[];
  skippedDuplicateIds: string[];
  errors: string[];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseBankCsv(csvText: string): { rows: ParsedBankCsvRow[]; errors: string[] } {
  const rawLines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: ParsedBankCsvRow[] = [];
  const errors: string[] = [];

  if (rawLines.length === 0) {
    return { rows, errors: ['CSV input is empty.'] };
  }

  let startIndex = 0;
  let colMap = { date: 0, description: 1, amount: 2, externalId: 3 };
  const firstCols = splitCsvLine(rawLines[0]).map((c) => c.toLowerCase().replace(/\s+/g, '_'));
  const hasHeader =
    firstCols.includes('date') && (firstCols.includes('external_id') || firstCols.includes('amount'));

  if (hasHeader) {
    startIndex = 1;
    const d = firstCols.indexOf('date');
    const desc = firstCols.indexOf('description');
    const amt = firstCols.indexOf('amount');
    const ext = firstCols.indexOf('external_id');
    if (d < 0 || desc < 0 || amt < 0 || ext < 0) {
      return {
        rows: [],
        errors: ['Header must include: date, description, amount, external_id.'],
      };
    }
    colMap = { date: d, description: desc, amount: amt, externalId: ext };
  }

  for (let i = startIndex; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const cols = splitCsvLine(rawLines[i]);
    if (cols.length < 4) {
      errors.push(`Row ${lineNo}: expected 4 columns (date, description, amount, external_id).`);
      continue;
    }
    const date = cols[colMap.date];
    const description = cols[colMap.description];
    const amountRaw = cols[colMap.amount];
    const externalId = cols[colMap.externalId];

    if (!isValidIsoDate(date)) {
      errors.push(`Row ${lineNo}: invalid date "${date}". Expected YYYY-MM-DD.`);
      continue;
    }
    if (!externalId) {
      errors.push(`Row ${lineNo}: external_id is required.`);
      continue;
    }
    const amountCents = parseZarToCents(amountRaw);
    if (amountCents === null || amountCents === 0) {
      errors.push(`Row ${lineNo}: invalid non-zero amount "${amountRaw}".`);
      continue;
    }

    rows.push({
      date,
      description: description || 'Bank statement line',
      amountCents,
      externalId,
    });
  }

  return { rows, errors };
}

export function importBankCsv(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    bankAccountId?: string;
    csvText: string;
    timestamp?: string;
  },
): BankImportSummary {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'bank:import');

  const bankAccount = params.bankAccountId
    ? state.bankAccounts.find(
        (b) => b.id === params.bankAccountId && b.organisationId === params.organisationId,
      )
    : state.bankAccounts.find((b) => b.organisationId === params.organisationId && b.active);
  if (!bankAccount) {
    return {
      state,
      imported: [],
      skippedDuplicateIds: [],
      errors: ['No active bank account configured for this organisation.'],
    };
  }

  const { rows, errors } = parseBankCsv(params.csvText);
  const existingKeys = new Set(
    state.bankTransactions
      .filter((t) => t.organisationId === params.organisationId && t.bankAccountId === bankAccount.id)
      .map((t) => t.externalId.trim().toLowerCase()),
  );

  const imported: BankTransaction[] = [];
  const skippedDuplicateIds: string[] = [];
  const ts = params.timestamp ?? new Date().toISOString();

  const shortHash = (input: string): string => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < input.length; i += 1) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  };

  for (const row of rows) {
    const key = row.externalId.trim().toLowerCase();
    if (existingKeys.has(key)) {
      skippedDuplicateIds.push(row.externalId);
      continue;
    }
    existingKeys.add(key);
    const slug = key.replace(/[^a-z0-9-_]/g, '').slice(0, 32) || 'tx';
    imported.push({
      id: `${params.organisationId}:${bankAccount.id}:bnk-${slug}-${shortHash(key)}`,
      organisationId: params.organisationId,
      bankAccountId: bankAccount.id,
      externalId: row.externalId.trim(),
      date: row.date,
      description: row.description,
      amountCents: row.amountCents,
      status: 'UNRECONCILED',
      importedAt: ts,
    });
  }

  let next: PlatformState = {
    ...state,
    bankTransactions: [...state.bankTransactions, ...imported],
  };

  if (imported.length > 0 || skippedDuplicateIds.length > 0) {
    next = appendAuditLog(next, {
      organisationId: params.organisationId,
      actorUserId: params.actorUserId,
      action: 'BANK_CSV_IMPORTED',
      entityType: 'BANK_ACCOUNT',
      entityId: bankAccount.id,
      entityReference: bankAccount.code,
      summary: `Imported ${imported.length} line(s), skipped ${skippedDuplicateIds.length} duplicate(s)`,
      metadata: { imported: imported.length, skippedDuplicates: skippedDuplicateIds.length },
      timestamp: ts,
    });
  }

  return { state: next, imported, skippedDuplicateIds, errors };
}

export function matchBankTransactionToDocument(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    bankTransactionId: string;
    targetType: 'INVOICE' | 'BILL';
    targetId: string;
    timestamp?: string;
  },
): { state: PlatformState; bankTransaction: BankTransaction; journal: Journal } {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'bank:reconcile');

  const txn = state.bankTransactions.find(
    (t) => t.id === params.bankTransactionId && t.organisationId === params.organisationId,
  );
  if (!txn) throw new DomainError('BANK_TXN_NOT_FOUND', 'Bank transaction not found.');
  if (txn.status === 'RECONCILED') {
    throw new DomainError('ALREADY_RECONCILED', 'Bank transaction is already reconciled.');
  }

  const direction = params.targetType === 'INVOICE' ? 'INBOUND' : 'OUTBOUND';
  if (direction === 'INBOUND' && txn.amountCents <= 0) {
    throw new DomainError('DIRECTION_MISMATCH', 'Invoices can only match positive bank inflows.');
  }
  if (direction === 'OUTBOUND' && txn.amountCents >= 0) {
    throw new DomainError('DIRECTION_MISMATCH', 'Bills can only match negative bank outflows.');
  }

  const ts = params.timestamp ?? new Date().toISOString();
  const payRes = recordPayment(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    direction,
    date: txn.date,
    bankAccountId: txn.bankAccountId,
    bankTransactionId: txn.id,
    notes: `${txn.description} (${txn.externalId})`,
    idempotencyKey: `bank-match:${txn.id}`,
    timestamp: ts,
    allocations: [
      {
        targetType: params.targetType,
        targetId: params.targetId,
        amountCents: Math.abs(txn.amountCents),
      },
    ],
  });

  const updatedTxn: BankTransaction = {
    ...txn,
    status: 'RECONCILED',
    matchedPaymentId: payRes.payment.id,
    matchedDocumentType: params.targetType,
    matchedDocumentId: params.targetId,
    matchedJournalId: payRes.journal.id,
    reconciledAt: ts,
  };

  let next: PlatformState = {
    ...payRes.state,
    bankTransactions: payRes.state.bankTransactions.map((t) =>
      t.id === updatedTxn.id ? updatedTxn : t,
    ),
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: 'BANK_TXN_MATCHED',
    entityType: 'BANK_TRANSACTION',
    entityId: updatedTxn.id,
    entityReference: updatedTxn.externalId,
    summary: `Matched ${updatedTxn.externalId} to ${params.targetType} via ${payRes.journal.reference}`,
    timestamp: ts,
  });

  return { state: next, bankTransaction: updatedTxn, journal: payRes.journal };
}

export function reconcileBankTransactionWithJournal(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    bankTransactionId: string;
    accountCode: string;
    taxCodeId: string;
    description?: string;
    timestamp?: string;
  },
): { state: PlatformState; bankTransaction: BankTransaction; journal: Journal } {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'bank:reconcile');

  const txn = state.bankTransactions.find(
    (t) => t.id === params.bankTransactionId && t.organisationId === params.organisationId,
  );
  if (!txn) throw new DomainError('BANK_TXN_NOT_FOUND', 'Bank transaction not found.');
  if (txn.status === 'RECONCILED') {
    throw new DomainError('ALREADY_RECONCILED', 'Bank transaction is already reconciled.');
  }

  const org = state.organisations.find((o) => o.id === params.organisationId)!;
  const bankAccount = state.bankAccounts.find((b) => b.id === txn.bankAccountId)!;
  const offsetAcc = getOrgAccountByCode(state, params.organisationId, params.accountCode);
  if (!offsetAcc || offsetAcc.code === bankAccount.ledgerAccountCode) {
    throw new DomainError('INVALID_ACCOUNT', 'Select a valid offset account.');
  }

  const tc = findTaxCodeOrThrow(state.taxCodes, params.organisationId, params.taxCodeId);
  const absAmount = Math.abs(txn.amountCents);
  const split = splitTaxAmount(absAmount, tc, 'INCLUSIVE', org.taxRegime, txn.date);
  const memo = params.description?.trim() || txn.description;
  const ts = params.timestamp ?? new Date().toISOString();

  const entries: JournalEntryDraft[] = [];
  if (txn.amountCents < 0) {
    entries.push({
      accountCode: offsetAcc.code,
      description: memo,
      debitCents: split.netCents,
      creditCents: 0,
      taxCodeId: tc.id,
    });
    if (split.taxCents > 0) {
      entries.push({
        accountCode: tc.taxControlAccountCode,
        description: `Input tax ${tc.code} (${txn.externalId})`,
        debitCents: split.taxCents,
        creditCents: 0,
        taxCodeId: tc.id,
        taxAmountCents: split.taxCents,
      });
    }
    entries.push({
      accountCode: bankAccount.ledgerAccountCode,
      description: `${memo} (${txn.externalId})`,
      debitCents: 0,
      creditCents: absAmount,
    });
  } else {
    entries.push({
      accountCode: bankAccount.ledgerAccountCode,
      description: `${memo} (${txn.externalId})`,
      debitCents: absAmount,
      creditCents: 0,
    });
    entries.push({
      accountCode: offsetAcc.code,
      description: memo,
      debitCents: 0,
      creditCents: split.netCents,
      taxCodeId: tc.id,
    });
    if (split.taxCents > 0) {
      entries.push({
        accountCode: tc.taxControlAccountCode,
        description: `Output tax ${tc.code} (${txn.externalId})`,
        debitCents: 0,
        creditCents: split.taxCents,
        taxCodeId: tc.id,
        taxAmountCents: split.taxCents,
      });
    }
  }

  const posted = postJournal(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    date: txn.date,
    memo: `${memo} (${txn.externalId})`,
    sourceType: txn.amountCents < 0 ? 'BANK_EXPENSE' : 'BANK_RECEIPT',
    sourceId: txn.id,
    entries,
    idempotencyKey: `bank-jnl:${txn.id}`,
    timestamp: ts,
  });

  const updatedTxn: BankTransaction = {
    ...txn,
    status: 'RECONCILED',
    matchedJournalId: posted.journal.id,
    reconciledAt: ts,
  };

  let next: PlatformState = {
    ...posted.state,
    bankTransactions: posted.state.bankTransactions.map((t) =>
      t.id === updatedTxn.id ? updatedTxn : t,
    ),
  };

  next = appendAuditLog(next, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    action: 'BANK_TXN_RECONCILED_JOURNAL',
    entityType: 'BANK_TRANSACTION',
    entityId: updatedTxn.id,
    entityReference: updatedTxn.externalId,
    summary: `Reconciled ${updatedTxn.externalId} to ${offsetAcc.code} via ${posted.journal.reference}`,
    timestamp: ts,
  });

  return { state: next, bankTransaction: updatedTxn, journal: posted.journal };
}
