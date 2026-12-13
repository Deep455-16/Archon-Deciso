import { describe, it, expect } from 'vitest';
import { createTimeBoxedException, sweepExpiredExceptions } from '../src/governance/exceptions.js';
import { createHumanVerdictOverride } from '../src/governance/exceptions.js';
import type { DecisionRecord, ExceptionRecord, PrincipalRecord, SubjectVerdictOverride } from '../src/model/types.js';

function createTestDecision(): DecisionRecord {
  const now = '2026-01-15T10:00:00Z';
  return {
    id: 'DEC-001',
    adrId: '0001',
    version: 1,
    title: 'Test Decision',
    status: 'Approved',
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
    deciders: ['@maya-chen', '@liam-patel'],
    consulted: [],
    informed: [],
    approvers: ['@maya-chen', '@liam-patel'],
    supersedes: [],
    relatesTo: [],
    conflictsWith: [],
    affects: [],
    constraints: [],
    sourceUrl: '#test',
    sourceLabel: 'Test',
    complianceControls: [],
    provenance: { authoredBy: 'human', ratifiedBy: '@test' },
    review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen', '@liam-patel'], objections: [], decidedAt: now },
    isSample: true,
  };
}

const principals: PrincipalRecord[] = [
  { id: '@maya-chen', displayName: 'Maya Chen', kind: 'human', active: true },
  { id: '@alex-dev', displayName: 'Alex Rivera', kind: 'human', active: true },
  { id: '@liam-patel', displayName: 'Liam Patel', kind: 'human', active: true },
];

describe('Time-boxed exceptions', () => {
  const decision = createTestDecision();
  const subjectId = 'ISSUE:TEST-1';
  const nowIso = '2026-01-15T10:00:00Z';

  it('should create valid exception', () => {
    const exception = createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      reason: 'Temporary spike to evaluate performance',
      createdAtIso: nowIso,
      expiresAtIso: '2026-01-22T10:00:00Z', // 7 days
      principals,
      isSample: true,
    });

    expect(exception.id).toBe('EXC-0001');
    expect(exception.decisionId).toBe('DEC-001');
    expect(exception.subjectId).toBe(subjectId);
    expect(exception.status).toBe('active');
    expect(exception.reason).toBe('Temporary spike to evaluate performance');
    expect(exception.requestedBy).toBe('@alex-dev');
    expect(exception.approvedBy).toBe('@maya-chen');
    expect(exception.isSample).toBe(true);
  });

  it('should reject when requester equals approver', () => {
    expect(() => createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@maya-chen',
      approvedBy: '@maya-chen',
      reason: 'Valid reason for exception',
      createdAtIso: nowIso,
      expiresAtIso: '2026-01-22T10:00:00Z',
      principals,
    })).toThrow('Separation-of-duties violation');
  });

  it('should reject unauthorized approver', () => {
    expect(() => createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@alex-dev',
      approvedBy: '@unauthorized',
      reason: 'Valid reason for exception',
      createdAtIso: nowIso,
      expiresAtIso: '2026-01-22T10:00:00Z',
      principals,
    })).toThrow('Unauthorized approver');
  });

  it('should reject short reason', () => {
    expect(() => createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      reason: 'Short',
      createdAtIso: nowIso,
      expiresAtIso: '2026-01-22T10:00:00Z',
      principals,
    })).toThrow('minimum 8 characters');
  });

  it('should reject past expiry', () => {
    expect(() => createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      reason: 'Valid reason for exception',
      createdAtIso: nowIso,
      expiresAtIso: '2026-01-14T10:00:00Z', // Past
      principals,
    })).toThrow('future expiry timestamp');
  });

  it('should reject invalid timestamps', () => {
    expect(() => createTimeBoxedException({
      id: 'EXC-0001',
      decision,
      subjectId,
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      reason: 'Valid reason for exception',
      createdAtIso: 'invalid-date',
      expiresAtIso: '2026-01-22T10:00:00Z',
      principals,
    })).toThrow('valid future expiry timestamp');
  });
});

describe('Exception expiry sweep', () => {
  const baseTime = '2026-01-15T10:00:00Z';
  const futureTime = '2026-01-22T10:00:00Z';

  const activeException: ExceptionRecord = {
    id: 'EXC-0001',
    decisionId: 'DEC-001',
    subjectId: 'ISSUE-1',
    reason: 'Active exception',
    requestedBy: '@alex-dev',
    approvedBy: '@maya-chen',
    createdAt: baseTime,
    expiresAt: futureTime,
    status: 'active',
    isSample: true,
  };

  const expiredException: ExceptionRecord = {
    id: 'EXC-0002',
    decisionId: 'DEC-001',
    subjectId: 'ISSUE-2',
    reason: 'Expired exception',
    requestedBy: '@alex-dev',
    approvedBy: '@maya-chen',
    createdAt: baseTime,
    expiresAt: '2026-01-14T10:00:00Z', // Already expired
    status: 'active', // Still marked active
    isSample: true,
  };

  const alreadyExpiredException: ExceptionRecord = {
    id: 'EXC-0003',
    decisionId: 'DEC-001',
    subjectId: 'ISSUE-3',
    reason: 'Already expired exception',
    requestedBy: '@alex-dev',
    approvedBy: '@maya-chen',
    createdAt: baseTime,
    expiresAt: '2026-01-14T10:00:00Z',
    status: 'expired',
    expiredAt: '2026-01-14T10:00:00Z',
    isSample: true,
  };

  const revokedException: ExceptionRecord = {
    id: 'EXC-0004',
    decisionId: 'DEC-001',
    subjectId: 'ISSUE-4',
    reason: 'Revoked exception',
    requestedBy: '@alex-dev',
    approvedBy: '@maya-chen',
    createdAt: baseTime,
    expiresAt: futureTime,
    status: 'revoked',
    isSample: true,
  };

  it('should expire active exceptions past expiry', () => {
    const exceptions = [activeException, expiredException, alreadyExpiredException, revokedException];
    const result = sweepExpiredExceptions(exceptions, '2026-01-16T10:00:00Z');

    // activeException should still be active (not yet expired)
    const stillActive = result.updatedExceptions.find(e => e.id === 'EXC-0001');
    expect(stillActive?.status).toBe('active');

    // expiredException should now be expired
    const nowExpired = result.newlyExpired.find(e => e.id === 'EXC-0002');
    expect(nowExpired).toBeDefined();
    expect(nowExpired?.status).toBe('expired');
    expect(nowExpired?.expiredAt).toBe('2026-01-16T10:00:00Z');

    // alreadyExpiredException should remain expired
    const stillExpired = result.updatedExceptions.find(e => e.id === 'EXC-0003');
    expect(stillExpired?.status).toBe('expired');

    // revokedException should remain revoked
    const stillRevoked = result.updatedExceptions.find(e => e.id === 'EXC-0004');
    expect(stillRevoked?.status).toBe('revoked');

    // affected subject IDs should include newly expired
    expect(result.affectedSubjectIds).toContain('ISSUE-2');
  });

  it('should expire active exception when sweep time passes expiry', () => {
    const exceptions = [activeException];
    const result = sweepExpiredExceptions(exceptions, '2026-01-23T10:00:00Z'); // Past expiry

    const nowExpired = result.newlyExpired.find(e => e.id === 'EXC-0001');
    expect(nowExpired).toBeDefined();
    expect(nowExpired?.status).toBe('expired');
  });

  it('should not affect already expired/revoked exceptions', () => {
    const exceptions = [alreadyExpiredException, revokedException];
    const result = sweepExpiredExceptions(exceptions, '2026-01-16T10:00:00Z');

    expect(result.newlyExpired.length).toBe(0);
    expect(result.affectedSubjectIds.length).toBe(0);
    expect(result.updatedExceptions.length).toBe(2);
  });
});

describe('Human verdict overrides', () => {
  const decision = createTestDecision();
  const subjectId = 'ISSUE:TEST-1';
  const nowIso = '2026-01-15T10:00:00Z';

  it('should create approved override', () => {
    const override = createHumanVerdictOverride({
      id: 'OVR-0001',
      subjectId,
      decision,
      action: 'approved',
      actor: '@maya-chen',
      reason: 'Approved for experimental spike',
      nowIso,
      principals,
    });

    expect(override.id).toBe('OVR-0001');
    expect(override.subjectId).toBe(subjectId);
    expect(override.decisionId).toBe('DEC-001');
    expect(override.action).toBe('approved');
    expect(override.actor).toBe('@maya-chen');
    expect(override.reason).toBe('Approved for experimental spike');
    expect(override.createdAt).toBe(nowIso);
  });

  it('should create rejected override', () => {
    const override = createHumanVerdictOverride({
      id: 'OVR-0002',
      subjectId,
      decision,
      action: 'rejected',
      actor: '@maya-chen',
      reason: 'Violates core architecture',
      nowIso,
      principals,
    });

    expect(override.action).toBe('rejected');
    expect(override.reason).toBe('Violates core architecture');
  });

  it('should reject unauthorized actor', () => {
    expect(() => createHumanVerdictOverride({
      id: 'OVR-0001',
      subjectId,
      decision,
      action: 'approved',
      actor: '@unauthorized',
      reason: 'Valid reason',
      nowIso,
      principals,
    })).toThrow('Unauthorized reviewer');
  });

  it('should reject short reason', () => {
    expect(() => createHumanVerdictOverride({
      id: 'OVR-0001',
      subjectId,
      decision,
      action: 'approved',
      actor: '@maya-chen',
      reason: 'Ok',
      nowIso,
      principals,
    })).toThrow('requires a recorded justification');
  });
});