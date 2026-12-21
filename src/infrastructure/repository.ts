/**
 * Persistence & Multi-Tenant Repository Layer.
 *
 * Establishes a clean adapter boundary so the current browser-local implementation
 * can be replaced by a PostgreSQL / transactional API repository without changing
 * the domain model, accounting engine, or application services.
 */

import type {
  BankAccount,
  BankTransaction,
  Bill,
  Customer,
  Expense,
  FinancialPeriod,
  Invoice,
  Journal,
  Organisation,
  Payment,
  PlatformState,
  Supplier,
  TaxCode,
  User,
} from '../domain/entities.ts';
import { createInitialPlatformState } from '../application/seed.ts';

export const PLATFORM_STORAGE_KEY = 'ledgerza_platform_state_v2';

export interface AccountingRepository {
  load(): PlatformState;
  save(state: PlatformState): void;
  reset(): PlatformState;
}

export class InMemoryRepository implements AccountingRepository {
  private current: PlatformState;

  constructor(initial?: PlatformState) {
    this.current = initial ?? createInitialPlatformState();
  }

  load(): PlatformState {
    return this.current;
  }

  save(state: PlatformState): void {
    this.current = state;
  }

  reset(): PlatformState {
    this.current = createInitialPlatformState();
    return this.current;
  }
}

function isValidPlatformState(candidate: unknown): candidate is PlatformState {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<PlatformState>;
  return (
    s.schemaVersion === 2 &&
    typeof s.activeOrganisationId === 'string' &&
    Array.isArray(s.organisations) &&
    Array.isArray(s.users) &&
    Array.isArray(s.accounts) &&
    Array.isArray(s.taxCodes) &&
    Array.isArray(s.financialPeriods) &&
    Array.isArray(s.journals) &&
    Array.isArray(s.invoices) &&
    Array.isArray(s.bills) &&
    Array.isArray(s.bankTransactions) &&
    Array.isArray(s.auditLogs)
  );
}

export class LocalStorageRepository implements AccountingRepository {
  private readonly key: string;

  constructor(key = PLATFORM_STORAGE_KEY) {
    this.key = key;
  }

  load(): PlatformState {
    try {
      const raw = window.localStorage.getItem(this.key);
      if (!raw) return createInitialPlatformState();
      const parsed: unknown = JSON.parse(raw);
      return isValidPlatformState(parsed) ? parsed : createInitialPlatformState();
    } catch {
      return createInitialPlatformState();
    }
  }

  save(state: PlatformState): void {
    try {
      window.localStorage.setItem(this.key, JSON.stringify(state));
    } catch {
      // Ignore quota / sandboxed iframe storage failures
    }
  }

  reset(): PlatformState {
    const fresh = createInitialPlatformState();
    this.save(fresh);
    return fresh;
  }
}

/**
 * Organisation-scoped read boundary.
 * Ensures UI and API serializers never mix records belonging to another organisation.
 */
export interface ScopedOrganisationSnapshot {
  organisation: Organisation;
  activeUser: User;
  users: readonly User[];
  customers: readonly Customer[];
  suppliers: readonly Supplier[];
  taxCodes: readonly TaxCode[];
  periods: readonly FinancialPeriod[];
  bankAccounts: readonly BankAccount[];
  journals: readonly Journal[];
  invoices: readonly Invoice[];
  bills: readonly Bill[];
  payments: readonly Payment[];
  expenses: readonly Expense[];
  bankTransactions: readonly BankTransaction[];
}

export function getScopedOrgSnapshot(
  state: PlatformState,
  organisationId: string,
): ScopedOrganisationSnapshot {
  const organisation =
    state.organisations.find((o) => o.id === organisationId) ?? state.organisations[0];
  const orgId = organisation.id;
  const users = state.users.filter((u) => u.organisationId === orgId);
  const activeUser =
    users.find((u) => u.id === state.activeUserId) ?? users[0];

  return {
    organisation,
    activeUser,
    users,
    customers: state.customers.filter((c) => c.organisationId === orgId),
    suppliers: state.suppliers.filter((s) => s.organisationId === orgId),
    taxCodes: state.taxCodes.filter((t) => t.organisationId === orgId),
    periods: state.financialPeriods
      .filter((p) => p.organisationId === orgId)
      .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    bankAccounts: state.bankAccounts.filter((b) => b.organisationId === orgId),
    journals: state.journals.filter((j) => j.organisationId === orgId),
    invoices: state.invoices.filter((i) => i.organisationId === orgId),
    bills: state.bills.filter((b) => b.organisationId === orgId),
    payments: state.payments.filter((p) => p.organisationId === orgId),
    expenses: state.expenses.filter((e) => e.organisationId === orgId),
    bankTransactions: state.bankTransactions.filter((t) => t.organisationId === orgId),
  };
}

export function switchActiveOrganisation(
  state: PlatformState,
  organisationId: string,
): PlatformState {
  const targetOrg = state.organisations.find((o) => o.id === organisationId);
  if (!targetOrg) return state;
  const orgUser = state.users.find((u) => u.organisationId === organisationId && u.active);
  return {
    ...state,
    activeOrganisationId: targetOrg.id,
    activeUserId: orgUser?.id ?? state.activeUserId,
  };
}
