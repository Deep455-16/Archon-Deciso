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

export interface RequestExceptionInput {
  readonly id: string;
  readonly decision: DecisionRecord;
  readonly subjectId: string;
  readonly requestedBy: string;
  readonly reason: string;
  readonly requestedDays: number;
  readonly createdAtIso: string;
  readonly isSample?: boolean | undefined;
}

export function createExceptionRequest(input: RequestExceptionInput): ExceptionRecord {
  const cleanRequester = input.requestedBy.trim();
  if (!cleanRequester) {
    throw new Error('Authenticated requester accountId is required to request an exception.');
  }
  const cleanSubject = input.subjectId.trim();
  if (!cleanSubject) {
    throw new Error('Subject ID (Jira issue or PR) is required.');
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 8) {
    throw new Error('Exception reason must document concrete justification (minimum 8 characters).');
  }
  if (!Number.isFinite(input.requestedDays) || input.requestedDays < 1 || input.requestedDays > 365) {
    throw new Error('Requested exception duration must be between 1 and 365 days.');
  }
  const createdMs = Date.parse(input.createdAtIso);
  if (Number.isNaN(createdMs)) {
    throw new Error(`Invalid createdAt timestamp: ${input.createdAtIso}`);
  }
  const provisionalExpiresAt = new Date(
    createdMs + Math.round(input.requestedDays) * 24 * 60 * 60 * 1000,
  ).toISOString();

  return {
    id: input.id,
    decisionId: input.decision.id,
    subjectId: cleanSubject,
    reason: cleanReason,
    requestedBy: cleanRequester,
    createdAt: input.createdAtIso,
    expiresAt: provisionalExpiresAt,
    requestedDays: Math.round(input.requestedDays),
    status: 'pending',
    ...(input.isSample !== undefined ? { isSample: input.isSample } : {}),
  };
}

export function approveExceptionRequest(input: {
  readonly exception: ExceptionRecord;
  readonly decision: DecisionRecord;
  readonly approvedBy: string;
  readonly note?: string | undefined;
  readonly approvedAtIso: string;
  readonly principals: readonly PrincipalRecord[];
}): ExceptionRecord {
  if (input.exception.status !== 'pending') {
    throw new Error(
      `Exception ${input.exception.id} cannot be approved from status "${input.exception.status}".`,
    );
  }
  if (!isAuthorizedDecisionReviewer(input.approvedBy, input.decision, input.principals)) {
    throw new Error(
      `Unauthorized approver "${input.approvedBy}": not listed as an active authorized approver for ${input.decision.id}.`,
    );
  }
  if (input.exception.requestedBy === input.approvedBy) {
    throw new Error(
      `Separation-of-duties violation: requester "${input.approvedBy}" cannot approve their own exception on ${input.decision.id}.`,
    );
  }
  const approvedMs = Date.parse(input.approvedAtIso);
  if (Number.isNaN(approvedMs)) {
    throw new Error(`Invalid approval timestamp: ${input.approvedAtIso}`);
  }
  const days = input.exception.requestedDays ?? 30;
  const expiresAt = new Date(approvedMs + days * 24 * 60 * 60 * 1000).toISOString();

  return {
    ...input.exception,
    status: 'active',
    approvedBy: input.approvedBy,
    decidedBy: input.approvedBy,
    decidedAt: input.approvedAtIso,
    ...(input.note?.trim() ? { decisionNote: input.note.trim() } : {}),
    expiresAt,
  };
}

export function rejectExceptionRequest(input: {
  readonly exception: ExceptionRecord;
  readonly decision: DecisionRecord;
  readonly rejectedBy: string;
  readonly reason: string;
  readonly rejectedAtIso: string;
  readonly principals: readonly PrincipalRecord[];
}): ExceptionRecord {
  if (input.exception.status !== 'pending') {
    throw new Error(
      `Exception ${input.exception.id} cannot be rejected from status "${input.exception.status}".`,
    );
  }
  if (!isAuthorizedDecisionReviewer(input.rejectedBy, input.decision, input.principals)) {
    throw new Error(
      `Unauthorized reviewer "${input.rejectedBy}": not listed as an active authorized approver for ${input.decision.id}.`,
    );
  }
  if (input.exception.requestedBy === input.rejectedBy) {
    throw new Error(
      `Separation-of-duties violation: requester "${input.rejectedBy}" cannot reject their own exception on ${input.decision.id}.`,
    );
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Exception rejection reason must contain at least 5 characters.');
  }

  return {
    ...input.exception,
    status: 'rejected',
    decidedBy: input.rejectedBy,
    decidedAt: input.rejectedAtIso,
    decisionNote: cleanReason,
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
