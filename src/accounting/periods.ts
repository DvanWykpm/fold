/**
 * Financial Period validation and control service.
 * Every posted journal must resolve to an OPEN financial period within its organisation.
 */

import {
  DomainError,
  type FinancialPeriod,
  type FinancialPeriodStatus,
  type IsoDate,
} from '../domain/entities.ts';
import { isValidIsoDate } from './money.ts';

export function getOrgPeriods(
  periods: readonly FinancialPeriod[],
  organisationId: string,
): FinancialPeriod[] {
  return periods
    .filter((p) => p.organisationId === organisationId)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export function findPeriodForDate(
  periods: readonly FinancialPeriod[],
  organisationId: string,
  date: IsoDate,
): FinancialPeriod | undefined {
  return periods.find(
    (p) => p.organisationId === organisationId && date >= p.startDate && date <= p.endDate,
  );
}

export function assertOpenPeriodForPosting(
  periods: readonly FinancialPeriod[],
  organisationId: string,
  date: IsoDate,
): FinancialPeriod {
  if (!isValidIsoDate(date)) {
    throw new DomainError('INVALID_DATE', `Invalid posting date "${date}". Expected YYYY-MM-DD.`);
  }
  const period = findPeriodForDate(periods, organisationId, date);
  if (!period) {
    throw new DomainError(
      'NO_FINANCIAL_PERIOD',
      `No financial period covers posting date ${date}. Configure a period before posting.`,
    );
  }
  if (period.status !== 'OPEN') {
    throw new DomainError(
      'PERIOD_NOT_OPEN',
      `Cannot post to ${period.name} because its status is ${period.status}.`,
    );
  }
  return period;
}

export function transitionPeriodStatus(
  period: FinancialPeriod,
  nextStatus: FinancialPeriodStatus,
  actorUserId: string,
  timestamp: string,
): FinancialPeriod {
  if (period.status === 'LOCKED' && nextStatus !== 'LOCKED') {
    throw new DomainError(
      'PERIOD_LOCKED_IMMUTABLE',
      `${period.name} is permanently LOCKED and cannot be reopened.`,
    );
  }
  if (period.status === nextStatus) return period;

  return {
    ...period,
    status: nextStatus,
    closedAt: nextStatus === 'CLOSED' ? timestamp : period.closedAt,
    closedByUserId: nextStatus === 'CLOSED' ? actorUserId : period.closedByUserId,
    lockedAt: nextStatus === 'LOCKED' ? timestamp : period.lockedAt,
    lockedByUserId: nextStatus === 'LOCKED' ? actorUserId : period.lockedByUserId,
  };
}
