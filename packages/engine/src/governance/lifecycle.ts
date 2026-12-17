import type {
  DecisionObjection,
  DecisionRecord,
  DecisionReviewState,
  DecisionStatus,
  FieldDiff,
  PrincipalRecord,
  ReviewTier,
  SlaState,
} from '../model/types.js';

const ALLOWED_TRANSITIONS: Readonly<Record<DecisionStatus, ReadonlySet<DecisionStatus>>> = {
  Draft: new Set<DecisionStatus>(['Proposed', 'Archived']),
  Proposed: new Set<DecisionStatus>(['In Review', 'Draft', 'Reversed', 'Archived']),
  'In Review': new Set<DecisionStatus>(['Approved', 'Proposed', 'Reversed', 'Archived']),
  Approved: new Set<DecisionStatus>(['Superseded', 'Reversed', 'Archived']),
  Reversed: new Set<DecisionStatus>(['Draft', 'Archived']),
  Superseded: new Set<DecisionStatus>(['Archived']),
  Archived: new Set<DecisionStatus>([]),
};

export function canTransitionLifecycle(from: DecisionStatus, to: DecisionStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].has(to);
}

export function assertValidLifecycleTransition(
  from: DecisionStatus,
  to: DecisionStatus,
): void {
  if (!canTransitionLifecycle(from, to)) {
    throw new Error(
      `Illegal decision lifecycle transition: "${from}" -> "${to}" is disallowed server-side.`,
    );
  }
}

export function deriveRequiredTierAndQuorum(input: {
  readonly reversibility: DecisionRecord['reversibility'];
  readonly blastRadius: DecisionRecord['blastRadius'];
  readonly gateBEscalated?: boolean;
}): { readonly tier: ReviewTier; readonly minQuorum: number; readonly defaultSlaDays: number } {
  if (
    input.reversibility === 'one-way-door' ||
    input.blastRadius === 'org' ||
    input.blastRadius === 'cross-team' ||
    input.gateBEscalated === true
  ) {
    return { tier: 'arb', minQuorum: 2, defaultSlaDays: 5 };
  }
  if (input.blastRadius === 'team') {
    return { tier: 'async', minQuorum: 1, defaultSlaDays: 3 };
  }
  return { tier: 'async', minQuorum: 1, defaultSlaDays: 2 };
}

export function computeSlaState(review: DecisionReviewState, asOfDate: string): SlaState {
  if (review.decidedAt) {
    return 'decided';
  }
  if (!review.queuedAt || review.slaDays === undefined) {
    return 'not-queued';
  }
  const queuedDay = review.queuedAt.slice(0, 10);
  const queuedMs = Date.parse(`${queuedDay}T00:00:00Z`);
  if (Number.isNaN(queuedMs)) {
    return 'not-queued';
  }
  const dueMs = queuedMs + review.slaDays * 24 * 60 * 60 * 1000;
  const dueDate = new Date(dueMs).toISOString().slice(0, 10);
  if (asOfDate > dueDate) return 'overdue';
  if (asOfDate === dueDate) return 'due-today';
  return 'within-sla';
}

export function isAuthorizedDecisionReviewer(
  actorId: string,
  decision: DecisionRecord,
  principals: readonly PrincipalRecord[],
): boolean {
  const principal = principals.find((p) => p.id === actorId && p.active && p.kind === 'human');
  if (!principal) return false;
  if (principal.isSiteAdmin) return true;
  if (decision.approvers.includes(actorId) || decision.deciders.includes(actorId)) {
    return true;
  }
  // Check team membership
  const allowedTeams = principals.filter(
    (p) =>
      p.kind === 'team' &&
      p.active &&
      (decision.approvers.includes(p.id) || decision.deciders.includes(p.id)),
  );
  return allowedTeams.some((t) => (t.members ?? []).includes(actorId));
}

export function addApprovalVote(input: {
  readonly decision: DecisionRecord;
  readonly actorId: string;
  readonly principals: readonly PrincipalRecord[];
  readonly allowSelfApproval?: boolean;
}): DecisionRecord {
  if (!isAuthorizedDecisionReviewer(input.actorId, input.decision, input.principals)) {
    throw new Error(
      `Actor "${input.actorId}" is not an active authorized reviewer for ${input.decision.id}.`,
    );
  }
  if (
    !input.allowSelfApproval &&
    (input.decision.owner === input.actorId ||
      (input.decision.proposedBy !== undefined && input.decision.proposedBy === input.actorId))
  ) {
    throw new Error(
      `Self-approval prohibited: decision owner/proposer "${input.actorId}" cannot approve ${input.decision.id}.`,
    );
  }
  if (input.decision.review.approvals.includes(input.actorId)) {
    return input.decision;
  }
  return {
    ...input.decision,
    review: {
      ...input.decision.review,
      approvals: [...input.decision.review.approvals, input.actorId],
    },
  };
}

export function rejectDecisionProposal(input: {
  readonly decision: DecisionRecord;
  readonly actorId: string;
  readonly reason: string;
  readonly nowIso: string;
  readonly principals: readonly PrincipalRecord[];
}): DecisionRecord {
  assertValidLifecycleTransition(input.decision.status, 'Reversed');
  if (input.decision.status !== 'Proposed' && input.decision.status !== 'In Review') {
    throw new Error(
      `Only Proposed or In Review decisions can be rejected (current: "${input.decision.status}").`,
    );
  }
  if (!isAuthorizedDecisionReviewer(input.actorId, input.decision, input.principals)) {
    throw new Error(
      `Actor "${input.actorId}" is not an active authorized reviewer for ${input.decision.id}.`,
    );
  }
  if (
    input.decision.owner === input.actorId ||
    (input.decision.proposedBy !== undefined && input.decision.proposedBy === input.actorId)
  ) {
    throw new Error(
      `Self-review prohibited: decision owner/proposer "${input.actorId}" cannot reject their own proposal ${input.decision.id}.`,
    );
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 5) {
    throw new Error('Rejection reason must contain at least 5 characters.');
  }
  return {
    ...input.decision,
    status: 'Reversed',
    updatedAt: input.nowIso,
    review: {
      ...input.decision.review,
      decidedAt: input.nowIso,
    },
  };
}

export function raiseObjection(input: {
  readonly decision: DecisionRecord;
  readonly objectionId: string;
  readonly actorId: string;
  readonly summary: string;
  readonly nowIso: string;
  readonly principals: readonly PrincipalRecord[];
}): DecisionRecord {
  const actor = input.principals.find((p) => p.id === input.actorId && p.active);
  if (!actor) {
    throw new Error(`Unknown or inactive principal "${input.actorId}" cannot raise an objection.`);
  }
  // An unresolved objection blocks ratification, so raising one is limited to people with a stake
  // in the decision: its reviewers (approvers, deciders, their teams, site admins) and the people
  // listed as consulted. Any other site user cannot stall a decision.
  if (
    !isAuthorizedDecisionReviewer(input.actorId, input.decision, input.principals) &&
    !input.decision.consulted.includes(input.actorId)
  ) {
    throw new Error(
      `Actor "${input.actorId}" is not authorized to object to ${input.decision.id}. Only its approvers, deciders, consulted people and site admins can.`,
    );
  }
  const trimmed = input.summary.trim();
  if (trimmed.length < 5) {
    throw new Error('Objection summary must contain at least 5 characters.');
  }
  const objection: DecisionObjection = {
    id: input.objectionId,
    by: input.actorId,
    summary: trimmed,
    createdAt: input.nowIso,
    resolved: false,
  };
  return {
    ...input.decision,
    review: {
      ...input.decision.review,
      objections: [...input.decision.review.objections, objection],
    },
  };
}

export function resolveObjection(input: {
  readonly decision: DecisionRecord;
  readonly objectionId: string;
  readonly actorId: string;
  readonly resolutionNote: string;
  readonly nowIso: string;
  readonly principals: readonly PrincipalRecord[];
}): DecisionRecord {
  if (!isAuthorizedDecisionReviewer(input.actorId, input.decision, input.principals)) {
    throw new Error(
      `Actor "${input.actorId}" is not authorized to resolve objections on ${input.decision.id}.`,
    );
  }
  let found = false;
  const updatedObjections = input.decision.review.objections.map((obj) => {
    if (obj.id !== input.objectionId) return obj;
    found = true;
    return {
      ...obj,
      resolved: true,
      resolvedBy: input.actorId,
      resolvedAt: input.nowIso,
      resolutionNote: input.resolutionNote.trim(),
    };
  });
  if (!found) {
    throw new Error(`Objection "${input.objectionId}" not found on ${input.decision.id}.`);
  }
  return {
    ...input.decision,
    review: {
      ...input.decision.review,
      objections: updatedObjections,
    },
  };
}

export function checkRatificationEligibility(decision: DecisionRecord): {
  readonly eligible: boolean;
  readonly blockers: readonly string[];
} {
  const blockers: string[] = [];
  if (decision.status !== 'In Review' && decision.status !== 'Proposed') {
    blockers.push(`Decision must be in "Proposed" or "In Review" status (current: "${decision.status}").`);
  }
  if (decision.reversibility === 'one-way-door' && decision.review.tier === 'auto') {
    blockers.push('One-way-door decisions cannot use the "auto" review tier.');
  }
  const unresolved = decision.review.objections.filter((o) => !o.resolved);
  if (unresolved.length > 0) {
    blockers.push(
      `${unresolved.length} unresolved objection(s) block ratification (${unresolved.map((u) => u.by).join(', ')}).`,
    );
  }
  const distinctApprovals = new Set(decision.review.approvals).size;
  if (distinctApprovals < decision.review.quorum) {
    blockers.push(
      `Quorum not met: ${distinctApprovals} of ${decision.review.quorum} required approval(s) recorded.`,
    );
  }
  return {
    eligible: blockers.length === 0,
    blockers,
  };
}

const TRACKED_DIFF_FIELDS: readonly (keyof DecisionRecord)[] = [
  'title',
  'status',
  'date',
  'statement',
  'rationale',
  'tags',
  'scope',
  'domain',
  'reversibility',
  'blastRadius',
  'owner',
  'approvers',
  'supersedes',
  'supersededBy',
  'affects',
  'constraints',
  'reviewBy',
];

export function computeDecisionFieldDiffs(
  before: DecisionRecord | undefined,
  after: DecisionRecord,
): readonly FieldDiff[] {
  if (!before) {
    return [{ field: 'status', before: null, after: after.status }];
  }
  const diffs: FieldDiff[] = [];
  for (const key of TRACKED_DIFF_FIELDS) {
    const prevVal = before[key];
    const nextVal = after[key];
    if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
      diffs.push({
        field: key,
        before: prevVal ?? null,
        after: nextVal ?? null,
      });
    }
  }
  return diffs;
}
