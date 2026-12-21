/**
 * Authoritative Double-Entry Journal Posting Engine.
 *
 * Guarantees enforced on every posting:
 * 1. Organisation isolation — accounts and periods must belong to the target organisation.
 * 2. Double-entry balance — sum(debitCents) === sum(creditCents) and > 0.
 * 3. Non-negative integer cents — no floats, no negative lines, no dual debit+credit lines.
 * 4. Open FinancialPeriod validation.
 * 5. Idempotency protection — duplicate `idempotencyKey` returns the existing journal without double posting.
 * 6. Optimistic concurrency control — optional `expectedLedgerVersion` rejects stale concurrent writes.
 * 7. Immutability — posted Journal & JournalEntry rows are never edited; corrections append opposing reversals.
 */

import {
  type Account,
  type Cents,
  DomainError,
  type IsoDate,
  type Journal,
  type JournalEntry,
  type JournalSourceType,
  type PlatformState,
  ROLE_PERMISSIONS,
  type Permission,
} from '../domain/entities.ts';
import { formatZar, isValidIsoDate } from './money.ts';
import { assertOpenPeriodForPosting } from './periods.ts';

export interface JournalEntryDraft {
  accountCode: string;
  description: string;
  debitCents: Cents;
  creditCents: Cents;
  taxCodeId?: string;
  taxAmountCents?: Cents;
}

export interface JournalValidationResult {
  valid: boolean;
  totalDebitCents: Cents;
  totalCreditCents: Cents;
  differenceCents: Cents;
  errors: string[];
}

export interface PostJournalCommand {
  organisationId: string;
  actorUserId: string;
  date: IsoDate;
  memo: string;
  sourceType: JournalSourceType;
  sourceId?: string;
  entries: readonly JournalEntryDraft[];
  idempotencyKey?: string;
  expectedLedgerVersion?: number;
  reference?: string;
  timestamp?: string;
}

export interface PostJournalResult {
  state: PlatformState;
  journal: Journal;
  deduplicated: boolean;
}

export function assertUserPermission(
  state: PlatformState,
  organisationId: string,
  userId: string,
  permission: Permission,
): void {
  const user = state.users.find((u) => u.id === userId && u.organisationId === organisationId && u.active);
  if (!user) {
    throw new DomainError(
      'UNAUTHORIZED',
      `User "${userId}" does not belong to organisation "${organisationId}".`,
    );
  }
  const perms = ROLE_PERMISSIONS[user.role];
  if (!perms.includes(permission)) {
    throw new DomainError(
      'FORBIDDEN',
      `Role ${user.role} does not have permission "${permission}".`,
    );
  }
}

export function getOrgAccounts(state: PlatformState, organisationId: string): Account[] {
  return state.accounts
    .filter((a) => a.organisationId === organisationId)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function getOrgAccountByCode(
  state: PlatformState,
  organisationId: string,
  accountCode: string,
): Account | undefined {
  return state.accounts.find((a) => a.organisationId === organisationId && a.code === accountCode);
}

export function sumEntries(entries: readonly Pick<JournalEntryDraft, 'debitCents' | 'creditCents'>[]): {
  totalDebitCents: Cents;
  totalCreditCents: Cents;
} {
  let totalDebitCents = 0;
  let totalCreditCents = 0;
  for (const e of entries) {
    totalDebitCents += e.debitCents;
    totalCreditCents += e.creditCents;
  }
  return { totalDebitCents, totalCreditCents };
}

export function validateJournalDraft(
  state: PlatformState,
  organisationId: string,
  date: IsoDate,
  entries: readonly JournalEntryDraft[],
): JournalValidationResult {
  const errors: string[] = [];

  if (!isValidIsoDate(date)) {
    errors.push(`Invalid journal date "${date}". Expected YYYY-MM-DD.`);
  } else {
    try {
      assertOpenPeriodForPosting(state.financialPeriods, organisationId, date);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Invalid financial period.');
    }
  }

  if (entries.length < 2) {
    errors.push('A double-entry journal requires at least two lines.');
  }

  let totalDebitCents = 0;
  let totalCreditCents = 0;

  entries.forEach((entry, idx) => {
    const label = `Line ${idx + 1}`;
    const account = getOrgAccountByCode(state, organisationId, entry.accountCode);
    if (!account) {
      errors.push(`${label}: unknown account code "${entry.accountCode}" for this organisation.`);
    } else if (!account.active) {
      errors.push(`${label}: account "${entry.accountCode}" is inactive.`);
    }

    if (!Number.isInteger(entry.debitCents) || !Number.isInteger(entry.creditCents)) {
      errors.push(`${label}: debit and credit amounts must be integer cents.`);
      return;
    }
    if (entry.debitCents < 0 || entry.creditCents < 0) {
      errors.push(`${label}: amounts cannot be negative.`);
    }
    if (entry.debitCents > 0 && entry.creditCents > 0) {
      errors.push(`${label}: a single line cannot have both a debit and a credit.`);
    }
    if (entry.debitCents === 0 && entry.creditCents === 0) {
      errors.push(`${label}: line amount must be greater than zero.`);
    }

    totalDebitCents += entry.debitCents;
    totalCreditCents += entry.creditCents;
  });

  const differenceCents = totalDebitCents - totalCreditCents;
  if (totalDebitCents !== totalCreditCents) {
    errors.push(
      `Journal out of balance: debits ${formatZar(totalDebitCents)} !== credits ${formatZar(totalCreditCents)} (difference ${formatZar(differenceCents)}).`,
    );
  }
  if (totalDebitCents === 0) {
    errors.push('Journal total must be greater than R 0.00.');
  }

  return {
    valid: errors.length === 0,
    totalDebitCents,
    totalCreditCents,
    differenceCents,
    errors,
  };
}

function makeJournalRef(counter: number): string {
  return `JNL-${String(counter).padStart(4, '0')}`;
}

export function getOrgCounters(state: PlatformState, organisationId: string) {
  return (
    state.countersByOrg[organisationId] ?? {
      journal: 0,
      invoice: 0,
      creditNote: 0,
      bill: 0,
      expense: 0,
      payment: 0,
      audit: 0,
    }
  );
}

/**
 * Posts an immutable balanced double-entry journal to the general ledger.
 * Note: Does NOT emit AuditLog directly — the calling application service or
 * `postJournalWithAudit` handles audit logging so the core engine stays minimal.
 */
export function postJournal(state: PlatformState, cmd: PostJournalCommand): PostJournalResult {
  const org = state.organisations.find((o) => o.id === cmd.organisationId);
  if (!org) {
    throw new DomainError('ORG_NOT_FOUND', `Organisation "${cmd.organisationId}" not found.`);
  }

  // Idempotency check FIRST so retries of an already-posted command return safely without double posting.
  if (cmd.idempotencyKey) {
    const existing = state.journals.find(
      (j) => j.organisationId === cmd.organisationId && j.idempotencyKey === cmd.idempotencyKey,
    );
    if (existing) {
      return { state, journal: existing, deduplicated: true };
    }
  }

  // Optimistic concurrency guard for concurrent postings against the same org ledger.
  if (cmd.expectedLedgerVersion !== undefined && cmd.expectedLedgerVersion !== org.ledgerVersion) {
    throw new DomainError(
      'CONCURRENCY_CONFLICT',
      `Ledger version conflict: expected ${cmd.expectedLedgerVersion}, found ${org.ledgerVersion}. Reload and retry.`,
    );
  }

  assertUserPermission(state, cmd.organisationId, cmd.actorUserId, 'journal:post');

  const period = assertOpenPeriodForPosting(state.financialPeriods, cmd.organisationId, cmd.date);
  const validation = validateJournalDraft(state, cmd.organisationId, cmd.date, cmd.entries);
  if (!validation.valid) {
    throw new DomainError('JOURNAL_INVALID', validation.errors[0]);
  }

  const counters = getOrgCounters(state, cmd.organisationId);
  const nextCounter = counters.journal + 1;
  const reference = cmd.reference ?? makeJournalRef(nextCounter);
  const id = `${cmd.organisationId}:${reference.toLowerCase()}`;
  const ts = cmd.timestamp ?? new Date().toISOString();

  const entries: JournalEntry[] = cmd.entries.map((draft, idx) => {
    const account = getOrgAccountByCode(state, cmd.organisationId, draft.accountCode)!;
    return {
      id: `${id}:e${idx + 1}`,
      organisationId: cmd.organisationId,
      journalId: id,
      accountId: account.id,
      accountCode: account.code,
      description: draft.description.trim(),
      debitCents: draft.debitCents,
      creditCents: draft.creditCents,
      taxCodeId: draft.taxCodeId,
      taxAmountCents: draft.taxAmountCents,
      createdAt: ts,
    };
  });

  const journal: Journal = {
    id,
    organisationId: cmd.organisationId,
    reference,
    date: cmd.date,
    periodId: period.id,
    memo: cmd.memo.trim(),
    sourceType: cmd.sourceType,
    sourceId: cmd.sourceId,
    status: 'POSTED',
    idempotencyKey: cmd.idempotencyKey,
    entries,
    totalDebitCents: validation.totalDebitCents,
    totalCreditCents: validation.totalCreditCents,
    postedByUserId: cmd.actorUserId,
    createdAt: ts,
    postedAt: ts,
  };

  const nextState: PlatformState = {
    ...state,
    organisations: state.organisations.map((o) =>
      o.id === cmd.organisationId ? { ...o, ledgerVersion: o.ledgerVersion + 1 } : o,
    ),
    journals: [...state.journals, journal],
    countersByOrg: {
      ...state.countersByOrg,
      [cmd.organisationId]: {
        ...counters,
        journal: nextCounter,
      },
    },
  };

  return { state: nextState, journal, deduplicated: false };
}

/**
 * Reverses a posted journal by appending a new opposing POSTED journal (swapping debits and credits).
 * Original journal entries remain immutable in ledger history; only the reversal audit pointer is set.
 */
export function reverseJournal(
  state: PlatformState,
  params: {
    organisationId: string;
    actorUserId: string;
    journalId: string;
    date?: IsoDate;
    memo?: string;
    idempotencyKey?: string;
    expectedLedgerVersion?: number;
    timestamp?: string;
  },
): { state: PlatformState; reversal: Journal; deduplicated: boolean } {
  assertUserPermission(state, params.organisationId, params.actorUserId, 'journal:reverse');

  const original = state.journals.find(
    (j) => j.organisationId === params.organisationId && j.id === params.journalId,
  );
  if (!original) {
    throw new DomainError('JOURNAL_NOT_FOUND', `Journal "${params.journalId}" not found.`);
  }
  if (original.status === 'DRAFT') {
    throw new DomainError('CANNOT_REVERSE_DRAFT', 'Draft journals cannot be reversed.');
  }
  if (original.reversedByJournalId || original.status === 'REVERSED') {
    if (params.idempotencyKey) {
      const existingRev = state.journals.find(
        (j) => j.organisationId === params.organisationId && j.id === original.reversedByJournalId,
      );
      if (existingRev && existingRev.idempotencyKey === params.idempotencyKey) {
        return { state, reversal: existingRev, deduplicated: true };
      }
    }
    throw new DomainError('ALREADY_REVERSED', `${original.reference} has already been reversed.`);
  }

  const reversalDate = params.date ?? original.date;
  const memo = params.memo?.trim() || `Reversal of ${original.reference}: ${original.memo}`;
  const opposingEntries: JournalEntryDraft[] = original.entries.map((entry) => ({
    accountCode: entry.accountCode,
    description: `Reversal: ${entry.description}`,
    debitCents: entry.creditCents,
    creditCents: entry.debitCents,
    taxCodeId: entry.taxCodeId,
    taxAmountCents: entry.taxAmountCents ? -entry.taxAmountCents : undefined,
  }));

  const posted = postJournal(state, {
    organisationId: params.organisationId,
    actorUserId: params.actorUserId,
    date: reversalDate,
    memo,
    sourceType: 'REVERSAL',
    sourceId: original.id,
    entries: opposingEntries,
    idempotencyKey: params.idempotencyKey,
    expectedLedgerVersion: params.expectedLedgerVersion,
    timestamp: params.timestamp,
  });

  if (posted.deduplicated) {
    return { state: posted.state, reversal: posted.journal, deduplicated: true };
  }

  const reversal: Journal = {
    ...posted.journal,
    reversesJournalId: original.id,
  };

  const updatedJournals = posted.state.journals.map((j) => {
    if (j.id === original.id) {
      return {
        ...j,
        status: 'REVERSED' as const,
        reversedByJournalId: reversal.id,
      };
    }
    if (j.id === reversal.id) {
      return reversal;
    }
    return j;
  });

  return {
    state: {
      ...posted.state,
      journals: updatedJournals,
    },
    reversal,
    deduplicated: false,
  };
}
