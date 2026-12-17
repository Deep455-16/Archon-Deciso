import { describe, it, expect } from 'vitest';
import {
  canTransitionLifecycle,
  assertValidLifecycleTransition,
  deriveRequiredTierAndQuorum,
  computeSlaState,
  isAuthorizedDecisionReviewer,
  addApprovalVote,
  raiseObjection,
  resolveObjection,
  checkRatificationEligibility,
  computeDecisionFieldDiffs,
} from '../src/governance/lifecycle.js';
import type { DecisionRecord, DecisionStatus, PrincipalRecord, DecisionObjection, DecisionReviewState, SlaState } from '../src/model/types.js';

function createTestDecision(overrides: Partial<DecisionRecord> = {}): DecisionRecord {
  const now = '2026-01-15T10:00:00Z';
  return {
    id: 'DEC-001',
    adrId: '0001',
    version: 1,
    title: 'Test Decision',
    status: 'Draft',
    date: '2026-01-15',
    createdAt: now,
    updatedAt: now,
    statement: 'Test statement',
    rationale: 'Test rationale',
    tags: [],
    scope: 'domain',
    domain: 'payments',
    reversibility: 'one-way-door',
    blastRadius: 'cross-team',
    owner: '@test',
    deciders: ['@test'],
    consulted: [],
    informed: [],
    approvers: ['@test'],
    supersedes: [],
    relatesTo: [],
    conflictsWith: [],
    affects: [],
    constraints: [],
    sourceUrl: '#test',
    sourceLabel: 'Test',
    complianceControls: [],
    provenance: { authoredBy: 'human', ratifiedBy: '@test' },
    review: { tier: 'arb', quorum: 2, approvals: [], objections: [], queuedAt: now, slaDays: 5 },
    isSample: true,
    ...overrides,
  };
}

const principals: PrincipalRecord[] = [
  { id: '@maya-chen', displayName: 'Maya Chen', kind: 'human', active: true },
  { id: '@liam-patel', displayName: 'Liam Patel', kind: 'human', active: true },
  { id: '@alex-dev', displayName: 'Alex Rivera', kind: 'human', active: true },
  { id: '@priya-admin', displayName: 'Priya Nair', kind: 'human', active: true, isSiteAdmin: true },
  { id: 'team:payments', displayName: 'Payments Team', kind: 'team', active: true, members: ['@maya-chen', '@liam-patel'] },
];

describe('Lifecycle transitions', () => {
  it('should allow valid transitions', () => {
    expect(canTransitionLifecycle('Draft', 'Proposed')).toBe(true);
    expect(canTransitionLifecycle('Proposed', 'In Review')).toBe(true);
    expect(canTransitionLifecycle('In Review', 'Approved')).toBe(true);
    expect(canTransitionLifecycle('Approved', 'Superseded')).toBe(true);
    expect(canTransitionLifecycle('Approved', 'Reversed')).toBe(true);
    expect(canTransitionLifecycle('Approved', 'Archived')).toBe(true);
    expect(canTransitionLifecycle('Reversed', 'Draft')).toBe(true);
    expect(canTransitionLifecycle('Superseded', 'Archived')).toBe(true);
  });

  it('should disallow invalid transitions', () => {
    expect(canTransitionLifecycle('Approved', 'Draft')).toBe(false);
    expect(canTransitionLifecycle('Archived', 'Approved')).toBe(false);
    expect(canTransitionLifecycle('Superseded', 'Approved')).toBe(false);
    expect(canTransitionLifecycle('In Review', 'Archived')).toBe(true); // Actually allowed
  });

  it('should allow same status (no-op)', () => {
    expect(canTransitionLifecycle('Approved', 'Approved')).toBe(true);
  });

  it('should throw on invalid transition', () => {
    const decision = createTestDecision({ status: 'Approved' });
    expect(() => assertValidLifecycleTransition(decision.status, 'Draft')).toThrow();
  });
});

describe('Tier and quorum derivation', () => {
  it('should require arb tier for one-way-door', () => {
    const result = deriveRequiredTierAndQuorum({
      reversibility: 'one-way-door',
      blastRadius: 'team',
    });
    expect(result.tier).toBe('arb');
    expect(result.minQuorum).toBe(2);
    expect(result.defaultSlaDays).toBe(5);
  });

  it('should require arb tier for cross-team blast radius', () => {
    const result = deriveRequiredTierAndQuorum({
      reversibility: 'two-way-door',
      blastRadius: 'cross-team',
    });
    expect(result.tier).toBe('arb');
    expect(result.minQuorum).toBe(2);
  });

  it('should require arb tier for org blast radius', () => {
    const result = deriveRequiredTierAndQuorum({
      reversibility: 'two-way-door',
      blastRadius: 'org',
    });
    expect(result.tier).toBe('arb');
    expect(result.minQuorum).toBe(2);
  });

  it('should use async tier for team blast radius', () => {
    const result = deriveRequiredTierAndQuorum({
      reversibility: 'two-way-door',
      blastRadius: 'team',
    });
    expect(result.tier).toBe('async');
    expect(result.minQuorum).toBe(1);
    expect(result.defaultSlaDays).toBe(3);
  });

  it('should escalate tier when gateBEscalated', () => {
    const result = deriveRequiredTierAndQuorum({
      reversibility: 'two-way-door',
      blastRadius: 'team',
      gateBEscalated: true,
    });
    expect(result.tier).toBe('arb');
    expect(result.minQuorum).toBe(2);
  });
});

describe('SLA state computation', () => {
  const baseReview: DecisionReviewState = {
    tier: 'arb',
    queuedAt: '2026-01-10T00:00:00Z',
    slaDays: 5,
    quorum: 2,
    approvals: [],
    objections: [],
  };

  it('should return decided when decidedAt is set', () => {
    const review = { ...baseReview, decidedAt: '2026-01-12T00:00:00Z' };
    expect(computeSlaState(review, '2026-01-20')).toBe('decided');
  });

  it('should return not-queued when queuedAt missing', () => {
    const review = { ...baseReview, queuedAt: undefined };
    expect(computeSlaState(review, '2026-01-20')).toBe('not-queued');
  });

  it('should return not-queued when slaDays missing', () => {
    const review = { ...baseReview, slaDays: undefined };
    expect(computeSlaState(review, '2026-01-20')).toBe('not-queued');
  });

  it('should return within-sla before due date', () => {
    expect(computeSlaState(baseReview, '2026-01-13')).toBe('within-sla'); // queued 10th, 5 days = due 15th
  });

  it('should return due-today on due date', () => {
    expect(computeSlaState(baseReview, '2026-01-15')).toBe('due-today');
  });

  it('should return overdue after due date', () => {
    expect(computeSlaState(baseReview, '2026-01-16')).toBe('overdue');
  });
});

describe('Authorization checks', () => {
  it('should authorize site admin', () => {
    const decision = createTestDecision({ approvers: ['@other'] });
    expect(isAuthorizedDecisionReviewer('@priya-admin', decision, principals)).toBe(true);
  });

  it('should authorize listed approver', () => {
    const decision = createTestDecision({ approvers: ['@maya-chen'] });
    expect(isAuthorizedDecisionReviewer('@maya-chen', decision, principals)).toBe(true);
  });

  it('should authorize listed decider', () => {
    const decision = createTestDecision({ deciders: ['@liam-patel'] });
    expect(isAuthorizedDecisionReviewer('@liam-patel', decision, principals)).toBe(true);
  });

  it('should authorize team member when team is approver', () => {
    const decision = createTestDecision({ approvers: ['team:payments'] });
    expect(isAuthorizedDecisionReviewer('@maya-chen', decision, principals)).toBe(true);
  });

  it('should authorize team member when team is decider', () => {
    const decision = createTestDecision({ deciders: ['team:payments'] });
    expect(isAuthorizedDecisionReviewer('@liam-patel', decision, principals)).toBe(true);
  });

  it('should reject inactive principal', () => {
    const inactivePrincipals = [...principals, { id: '@inactive', displayName: 'Inactive', kind: 'human' as const, active: false }];
    const decision = createTestDecision({ approvers: ['@inactive'] });
    expect(isAuthorizedDecisionReviewer('@inactive', decision, inactivePrincipals)).toBe(false);
  });

  it('should reject unknown principal', () => {
    const decision = createTestDecision({ approvers: ['@unknown'] });
    expect(isAuthorizedDecisionReviewer('@unknown', decision, principals)).toBe(false);
  });

  it('should reject non-human for direct approval', () => {
    const decision = createTestDecision({ approvers: ['team:payments'] });
    expect(isAuthorizedDecisionReviewer('team:payments', decision, principals)).toBe(false);
  });
});

describe('Approval voting', () => {
  it('should add approval vote', () => {
    const decision = createTestDecision({ approvers: ['@maya-chen', '@liam-patel'], review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    const updated = addApprovalVote({ decision, actorId: '@maya-chen', principals });
    expect(updated.review.approvals).toContain('@maya-chen');
  });

  it('should not duplicate approval', () => {
    const decision = createTestDecision({ approvers: ['@maya-chen', '@liam-patel'], review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen'], objections: [] } });
    const updated = addApprovalVote({ decision, actorId: '@maya-chen', principals });
    expect(updated.review.approvals.filter(a => a === '@maya-chen').length).toBe(1);
  });

  it('should reject unauthorized voter', () => {
    const decision = createTestDecision({ approvers: ['@liam-patel'] });
    expect(() => addApprovalVote({ decision, actorId: '@alex-dev', principals })).toThrow();
  });

  it('should reject self-approval when owner', () => {
    const decision = createTestDecision({ owner: '@maya-chen', approvers: ['@maya-chen', '@liam-patel'] });
    expect(() => addApprovalVote({ decision, actorId: '@maya-chen', principals, allowSelfApproval: false })).toThrow();
  });

  it('should allow self-approval when explicitly permitted', () => {
    const decision = createTestDecision({ owner: '@maya-chen', approvers: ['@maya-chen', '@liam-patel'] });
    const updated = addApprovalVote({ decision, actorId: '@maya-chen', principals, allowSelfApproval: true });
    expect(updated.review.approvals).toContain('@maya-chen');
  });
});

describe('Objections', () => {
  it('should raise objection (approver / consulted stakeholder)', () => {
    const decision = createTestDecision({ approvers: ['@alex-dev'], review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    const updated = raiseObjection({ decision, objectionId: 'OBJ-1', actorId: '@alex-dev', summary: 'This violates policy', nowIso: '2026-01-15T10:00:00Z', principals });
    expect(updated.review.objections.length).toBe(1);
    expect(updated.review.objections[0]!.id).toBe('OBJ-1');
    expect(updated.review.objections[0]!.resolved).toBe(false);
    const consulted = createTestDecision({ approvers: [], deciders: [], consulted: ['@alex-dev'], review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    expect(raiseObjection({ decision: consulted, objectionId: 'OBJ-1', actorId: '@alex-dev', summary: 'Consulted objection', nowIso: '2026-01-15T10:00:00Z', principals }).review.objections.length).toBe(1);
  });

  it('should NOT let an unrelated site user raise an objection (cannot stall a decision)', () => {
    const decision = createTestDecision({ approvers: ['@maya-chen'], deciders: [], consulted: [], review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    expect(() => raiseObjection({ decision, objectionId: 'OBJ-1', actorId: '@alex-dev', summary: 'Drive-by objection', nowIso: '2026-01-15T10:00:00Z', principals })).toThrow(/not authorized to object/);
  });

  it('should reject short objection', () => {
    const decision = createTestDecision({ review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    expect(() => raiseObjection({ decision, objectionId: 'OBJ-1', actorId: '@alex-dev', summary: 'No', nowIso: '2026-01-15T10:00:00Z', principals })).toThrow();
  });

  it('should reject unknown principal', () => {
    const decision = createTestDecision({ review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    expect(() => raiseObjection({ decision, objectionId: 'OBJ-1', actorId: '@unknown', summary: 'Valid objection', nowIso: '2026-01-15T10:00:00Z', principals })).toThrow();
  });

  it('should resolve objection', () => {
    const decision = createTestDecision({
      approvers: ['@maya-chen', '@liam-patel'],
      review: {
        tier: 'arb',
        quorum: 2,
        approvals: [],
        objections: [{ id: 'OBJ-1', by: '@alex-dev', summary: 'Test', createdAt: '2026-01-15T10:00:00Z', resolved: false }],
      },
    });
    const updated = resolveObjection({ decision, objectionId: 'OBJ-1', actorId: '@maya-chen', resolutionNote: 'Addressed in v2', nowIso: '2026-01-16T10:00:00Z', principals });
    expect(updated.review.objections[0]!.resolved).toBe(true);
    expect(updated.review.objections[0]!.resolvedBy).toBe('@maya-chen');
    expect(updated.review.objections[0]!.resolutionNote).toBe('Addressed in v2');
  });

  it('should reject resolving non-existent objection', () => {
    const decision = createTestDecision({ review: { tier: 'arb', quorum: 2, approvals: [], objections: [] } });
    expect(() => resolveObjection({ decision, objectionId: 'OBJ-999', actorId: '@maya-chen', resolutionNote: 'Note', nowIso: '2026-01-16T10:00:00Z', principals })).toThrow();
  });

  it('should reject unauthorized resolver', () => {
    const decision = createTestDecision({
      approvers: ['@liam-patel'],
      review: {
        tier: 'arb',
        quorum: 2,
        approvals: [],
        objections: [{ id: 'OBJ-1', by: '@alex-dev', summary: 'Test', createdAt: '2026-01-15T10:00:00Z', resolved: false }],
      },
    });
    expect(() => resolveObjection({ decision, objectionId: 'OBJ-1', actorId: '@alex-dev', resolutionNote: 'Note', nowIso: '2026-01-16T10:00:00Z', principals })).toThrow();
  });
});

describe('Ratification eligibility', () => {
  it('should be eligible when all criteria met', () => {
    const decision = createTestDecision({
      status: 'In Review',
      review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen', '@liam-patel'], objections: [] },
    });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(true);
    expect(result.blockers.length).toBe(0);
  });

  it('should block when not in review status', () => {
    const decision = createTestDecision({ status: 'Draft', review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen', '@liam-patel'], objections: [] } });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(false);
    expect(result.blockers.some(b => b.includes('Proposed'))).toBe(true);
  });

  it('should block when quorum not met', () => {
    const decision = createTestDecision({ status: 'In Review', review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen'], objections: [] } });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(false);
    expect(result.blockers.some(b => b.includes('Quorum'))).toBe(true);
  });

  it('should block when unresolved objections exist', () => {
    const decision = createTestDecision({
      status: 'In Review',
      review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen', '@liam-patel'], objections: [{ id: 'OBJ-1', by: '@alex-dev', summary: 'Test', createdAt: '2026-01-15T10:00:00Z', resolved: false }] },
    });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(false);
    expect(result.blockers.some(b => b.includes('objection'))).toBe(true);
  });

  it('should allow resolved objections', () => {
    const decision = createTestDecision({
      status: 'In Review',
      review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen', '@liam-patel'], objections: [{ id: 'OBJ-1', by: '@alex-dev', summary: 'Test', createdAt: '2026-01-15T10:00:00Z', resolved: true }] },
    });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(true);
  });

  it('should block one-way-door with auto tier', () => {
    const decision = createTestDecision({ status: 'In Review', review: { tier: 'auto', quorum: 1, approvals: ['@maya-chen'], objections: [] } });
    const result = checkRatificationEligibility(decision);
    expect(result.eligible).toBe(false);
    expect(result.blockers.some(b => b.toLowerCase().includes('one-way-door'))).toBe(true);
  });
});

describe('Decision field diffs', () => {
  it('should compute diffs between versions', () => {
    const before = createTestDecision({ title: 'Old Title', status: 'Draft' });
    const after = createTestDecision({ title: 'New Title', status: 'Proposed', version: 2 });
    const diffs = computeDecisionFieldDiffs(before, after);
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.some(d => d.field === 'title' && d.before === 'Old Title' && d.after === 'New Title')).toBe(true);
    expect(diffs.some(d => d.field === 'status' && d.before === 'Draft' && d.after === 'Proposed')).toBe(true);
  });

  it('should handle first version (no before)', () => {
    const after = createTestDecision();
    const diffs = computeDecisionFieldDiffs(undefined, after);
    expect(diffs.length).toBe(1);
    expect(diffs[0]!.field).toBe('status');
    expect(diffs[0]!.before).toBeNull();
  });
});