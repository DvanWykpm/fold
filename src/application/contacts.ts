/**
 * Master Data Services — Customers, Suppliers, TaxCodes, FinancialPeriods, Organisation Regime.
 */

import {
  type Customer,
  DomainError,
  type FinancialPeriod,
  type FinancialPeriodStatus,
  type PlatformState,
  type Supplier,
  type TaxCategory,
  type TaxCode,
  type TaxRegime,
  type TaxScope,
} from '../domain/entities.ts';
import { assertUserPermission, getOrgAccountByCode } from '../accounting/posting.ts';
import { transitionPeriodStatus } from '../accounting/periods.ts';
import { isValidIsoDate } from '../accounting/money.ts';
import { appendAuditLog } from './audit.ts';

function slugId(prefix: string, name: string, count: number): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
  return `${prefix}-${clean || 'item'}-${count}`;
}

export function getOrgCustomers(state: PlatformState, organisationId: string): Customer[] {
  return state.customers
    .filter((c) => c.organisationId === organisationId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getOrgSuppliers(state: PlatformState, organisationId: string): Supplier[] {
  return state.suppliers
    .filter((s) => s.organisationId === organisationId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function createCustomer(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    name: string;
    email?: string;
    phone?: string;
    vatNumber?: string;
    taxReferenceNumber?: string;
    billingAddress?: string;
    defaultTermsDays?: number;
    timestamp?: string;
  },
): { state: PlatformState; customer: Customer } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'contact:manage');
  const name = input.name.trim();
  if (!name) throw new DomainError('INVALID_NAME', 'Customer name is required.');

  const existingCount = state.customers.filter((c) => c.organisationId === input.organisationId).length + 1;
  const code = `CUS-${String(existingCount).padStart(3, '0')}`;
  const ts = input.timestamp ?? new Date().toISOString();

  const customer: Customer = {
    id: `${input.organisationId}:${slugId('cus', name, existingCount)}`,
    organisationId: input.organisationId,
    code,
    name,
    email: input.email?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    vatNumber: input.vatNumber?.trim() || undefined,
    taxReferenceNumber: input.taxReferenceNumber?.trim() || undefined,
    billingAddress: input.billingAddress?.trim() || undefined,
    defaultTermsDays: input.defaultTermsDays ?? 14,
    active: true,
    createdAt: ts,
  };

  let next: PlatformState = {
    ...state,
    customers: [...state.customers, customer],
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'CUSTOMER_CREATED',
    entityType: 'CUSTOMER',
    entityId: customer.id,
    entityReference: customer.code,
    summary: `Created customer ${customer.name}`,
    metadata: { vatNumber: customer.vatNumber ?? null },
    timestamp: ts,
  });

  return { state: next, customer };
}

export function createSupplier(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    name: string;
    email?: string;
    phone?: string;
    vatNumber?: string;
    taxReferenceNumber?: string;
    paymentAddress?: string;
    defaultTermsDays?: number;
    timestamp?: string;
  },
): { state: PlatformState; supplier: Supplier } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'contact:manage');
  const name = input.name.trim();
  if (!name) throw new DomainError('INVALID_NAME', 'Supplier name is required.');

  const existingCount = state.suppliers.filter((s) => s.organisationId === input.organisationId).length + 1;
  const code = `SUP-${String(existingCount).padStart(3, '0')}`;
  const ts = input.timestamp ?? new Date().toISOString();

  const supplier: Supplier = {
    id: `${input.organisationId}:${slugId('sup', name, existingCount)}`,
    organisationId: input.organisationId,
    code,
    name,
    email: input.email?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    vatNumber: input.vatNumber?.trim() || undefined,
    taxReferenceNumber: input.taxReferenceNumber?.trim() || undefined,
    paymentAddress: input.paymentAddress?.trim() || undefined,
    defaultTermsDays: input.defaultTermsDays ?? 14,
    active: true,
    createdAt: ts,
  };

  let next: PlatformState = {
    ...state,
    suppliers: [...state.suppliers, supplier],
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'SUPPLIER_CREATED',
    entityType: 'SUPPLIER',
    entityId: supplier.id,
    entityReference: supplier.code,
    summary: `Created supplier ${supplier.name}`,
    metadata: { vatNumber: supplier.vatNumber ?? null },
    timestamp: ts,
  });

  return { state: next, supplier };
}

export function createTaxCode(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    code: string;
    name: string;
    description?: string;
    ratePercent: number;
    scope: TaxScope;
    category: TaxCategory;
    taxControlAccountCode: string;
    effectiveFrom: string;
    jurisdiction?: string;
    timestamp?: string;
  },
): { state: PlatformState; taxCode: TaxCode } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'tax:manage');

  const code = input.code.trim().toUpperCase();
  if (!code) throw new DomainError('INVALID_TAX_CODE', 'Tax code is required.');
  if (
    state.taxCodes.some(
      (t) => t.organisationId === input.organisationId && t.code.toUpperCase() === code,
    )
  ) {
    throw new DomainError('DUPLICATE_TAX_CODE', `Tax code "${code}" already exists.`);
  }
  if (!Number.isFinite(input.ratePercent) || input.ratePercent < 0 || input.ratePercent > 100) {
    throw new DomainError('INVALID_RATE', 'Tax rate must be between 0% and 100%.');
  }
  if (!isValidIsoDate(input.effectiveFrom)) {
    throw new DomainError('INVALID_DATE', 'Effective from date must be YYYY-MM-DD.');
  }
  if (!getOrgAccountByCode(state, input.organisationId, input.taxControlAccountCode)) {
    throw new DomainError('INVALID_ACCOUNT', `Control account ${input.taxControlAccountCode} not found.`);
  }

  const rateBps = Math.round(input.ratePercent * 100);
  const ts = input.timestamp ?? new Date().toISOString();
  const taxCode: TaxCode = {
    id: `${input.organisationId}:tax-${code.toLowerCase()}`,
    organisationId: input.organisationId,
    code,
    name: input.name.trim() || code,
    description: input.description?.trim() || `${input.ratePercent}% ${input.category.replace(/_/g, ' ').toLowerCase()}`,
    jurisdiction: input.jurisdiction?.trim().toUpperCase() || 'ZA',
    rateBps,
    scope: input.scope,
    category: input.category,
    taxControlAccountCode: input.taxControlAccountCode,
    effectiveFrom: input.effectiveFrom,
    isDefault: false,
    active: true,
    createdAt: ts,
  };

  let next: PlatformState = {
    ...state,
    taxCodes: [...state.taxCodes, taxCode],
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'TAX_CODE_CREATED',
    entityType: 'TAX_CODE',
    entityId: taxCode.id,
    entityReference: taxCode.code,
    summary: `Added tax code ${taxCode.code} (${input.ratePercent}%)`,
    metadata: { rateBps, scope: taxCode.scope, category: taxCode.category },
    timestamp: ts,
  });

  return { state: next, taxCode };
}

export function setFinancialPeriodStatus(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    periodId: string;
    status: FinancialPeriodStatus;
    timestamp?: string;
  },
): { state: PlatformState; period: FinancialPeriod } {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'period:manage');

  const existing = state.financialPeriods.find(
    (p) => p.organisationId === input.organisationId && p.id === input.periodId,
  );
  if (!existing) {
    throw new DomainError('PERIOD_NOT_FOUND', 'Financial period not found.');
  }

  const ts = input.timestamp ?? new Date().toISOString();
  const updated = transitionPeriodStatus(existing, input.status, input.actorUserId, ts);

  let next: PlatformState = {
    ...state,
    financialPeriods: state.financialPeriods.map((p) => (p.id === updated.id ? updated : p)),
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: `PERIOD_${input.status}`,
    entityType: 'FINANCIAL_PERIOD',
    entityId: updated.id,
    entityReference: updated.name,
    summary: `Changed ${updated.name} from ${existing.status} to ${updated.status}`,
    timestamp: ts,
  });

  return { state: next, period: updated };
}

export function setOrganisationTaxRegime(
  state: PlatformState,
  input: {
    organisationId: string;
    actorUserId: string;
    taxRegime: TaxRegime;
    timestamp?: string;
  },
): PlatformState {
  assertUserPermission(state, input.organisationId, input.actorUserId, 'tax:manage');
  const org = state.organisations.find((o) => o.id === input.organisationId);
  if (!org) throw new DomainError('ORG_NOT_FOUND', 'Organisation not found.');
  if (org.taxRegime === input.taxRegime) return state;

  const ts = input.timestamp ?? new Date().toISOString();
  let next: PlatformState = {
    ...state,
    organisations: state.organisations.map((o) =>
      o.id === input.organisationId ? { ...o, taxRegime: input.taxRegime } : o,
    ),
  };

  next = appendAuditLog(next, {
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    action: 'TAX_REGIME_CHANGED',
    entityType: 'ORGANISATION',
    entityId: org.id,
    entityReference: org.name,
    summary: `Switched tax regime from ${org.taxRegime} to ${input.taxRegime}`,
    timestamp: ts,
  });

  return next;
}
