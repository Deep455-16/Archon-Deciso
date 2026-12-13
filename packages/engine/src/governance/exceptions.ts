import type {
  DecisionRecord,
  ExceptionRecord,
  PrincipalRecord,
  SubjectVerdictOverride,
} from '../model/types.js';
import { isAuthorizedDecisionReviewer } from './lifecycle.js';

export interface GrantExceptionInput {
  readonly id: string;
  readonly decision: DecisionRecord;
  readonly subjectId: string;
  readonly requestedBy: string;
  readonly approvedBy: string;
  readonly reason: string;
  readonly createdAtIso: string;
  readonly expiresAtIso: string;
  readonly principals: readonly PrincipalRecord[];
  readonly isSample?: boolean | undefined;
}

export function createTimeBoxedException(input: GrantExceptionInput): ExceptionRecord {
  if (!isAuthorizedDecisionReviewer(input.approvedBy, input.decision, input.principals)) {
    throw new Error(
      `Unauthorized approver "${input.approvedBy}": not listed as an active authorized approver for ${input.decision.id}.`,
    );
  }
  if (input.requestedBy === input.approvedBy) {
    throw new Error(
      `Separation-of-duties violation: requester "${input.requestedBy}" cannot approve their own exception on ${input.decision.id}.`,
    );
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 8) {
    throw new Error('Exception reason must document concrete justification (minimum 8 characters).');
  }
  const createdMs = Date.parse(input.createdAtIso);
  const expiresMs = Date.parse(input.expiresAtIso);
  if (Number.isNaN(createdMs) || Number.isNaN(expiresMs) || expiresMs <= createdMs) {
    throw new Error(
      `Time-boxed exception must specify a valid future expiry timestamp (createdAt=${input.createdAtIso}, expiresAt=${input.expiresAtIso}).`,
    );
  }

  return {
    id: input.id,
    decisionId: input.decision.id,
    subjectId: input.subjectId,
    reason: cleanReason,
    requestedBy: input.requestedBy,
    approvedBy: input.approvedBy,
    createdAt: input.createdAtIso,
    expiresAt: input.expiresAtIso,
    status: 'active',
    ...(input.isSample !== undefined ? { isSample: input.isSample } : {}),
  };
}

export interface ExpirySweepResult {
  readonly updatedExceptions: readonly ExceptionRecord[];
  readonly newlyExpired: readonly ExceptionRecord[];
  readonly affectedSubjectIds: readonly string[];
}

/**
 * Deterministic scheduled-sweep helper: transitions any `active` exception whose
 * `expiresAt <= nowIso` into `expired`, returning the affected subjects for immediate resurfacing.
 */
export function sweepExpiredExceptions(
  exceptions: readonly ExceptionRecord[],
  nowIso: string,
): ExpirySweepResult {
  const updated: ExceptionRecord[] = [];
  const newlyExpired: ExceptionRecord[] = [];
  const subjectIds = new Set<string>();

  for (const exc of exceptions) {
    if (exc.status === 'active' && exc.expiresAt <= nowIso) {
      const expiredRecord: ExceptionRecord = {
        ...exc,
        status: 'expired',
        expiredAt: nowIso,
      };
      updated.push(expiredRecord);
      newlyExpired.push(expiredRecord);
      subjectIds.add(exc.subjectId);
    } else {
      updated.push(exc);
    }
  }

  return {
    updatedExceptions: updated,
    newlyExpired,
    affectedSubjectIds: [...subjectIds].sort(),
  };
}

export function createHumanVerdictOverride(input: {
  readonly id: string;
  readonly subjectId: string;
  readonly decision: DecisionRecord;
  readonly action: 'approved' | 'rejected';
  readonly actor: string;
  readonly reason: string;
  readonly nowIso: string;
  readonly principals: readonly PrincipalRecord[];
}): SubjectVerdictOverride {
  if (!isAuthorizedDecisionReviewer(input.actor, input.decision, input.principals)) {
    throw new Error(
      `Unauthorized reviewer "${input.actor}": cannot ${input.action} findings for ${input.decision.id}.`,
    );
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Human review decision requires a recorded justification.');
  }
  return {
    id: input.id,
    subjectId: input.subjectId,
    decisionId: input.decision.id,
    action: input.action,
    actor: input.actor,
    reason: cleanReason,
    createdAt: input.nowIso,
  };
}
