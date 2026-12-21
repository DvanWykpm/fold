/**
 * Append-only Audit Log service.
 * Records actor, action, entity reference, summary, metadata, and timestamp.
 */

import type {
  AuditEntityType,
  AuditLog,
  PlatformState,
} from '../domain/entities.ts';
import { getOrgCounters } from '../accounting/posting.ts';

export interface AppendAuditInput {
  organisationId: string;
  actorUserId: string;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  entityReference?: string;
  summary: string;
  metadata?: Readonly<Record<string, string | number | boolean | null>>;
  timestamp?: string;
}

export function appendAuditLog(state: PlatformState, input: AppendAuditInput): PlatformState {
  const actor = state.users.find(
    (u) => u.id === input.actorUserId && u.organisationId === input.organisationId,
  );
  const counters = getOrgCounters(state, input.organisationId);
  const nextAudit = counters.audit + 1;
  const ts = input.timestamp ?? new Date().toISOString();

  const log: AuditLog = {
    id: `${input.organisationId}:aud-${String(nextAudit).padStart(5, '0')}`,
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    actorName: actor?.fullName ?? 'System',
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    entityReference: input.entityReference,
    summary: input.summary,
    metadata: input.metadata,
    timestamp: ts,
  };

  return {
    ...state,
    auditLogs: [...state.auditLogs, log],
    countersByOrg: {
      ...state.countersByOrg,
      [input.organisationId]: {
        ...counters,
        audit: nextAudit,
      },
    },
  };
}

export function getOrgAuditLogs(
  state: PlatformState,
  organisationId: string,
  filter?: { entityType?: AuditEntityType; entityId?: string },
): AuditLog[] {
  return state.auditLogs
    .filter((log) => log.organisationId === organisationId)
    .filter((log) => (filter?.entityType ? log.entityType === filter.entityType : true))
    .filter((log) => (filter?.entityId ? log.entityId === filter.entityId : true))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.id.localeCompare(a.id));
}
