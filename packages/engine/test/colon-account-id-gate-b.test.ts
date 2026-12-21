import { describe, it, expect } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';
import { fromAdrIdentity, toAdrIdentity } from '../src/adrkit/gate-b.js';
import type { DecisionRecord, GateBEvaluationResult } from '../src/model/types.js';

// Atlassian account IDs of the form `<digits>:<uuid>` (regression: "invalid decider format").
const owner = '712020:11111111-aaaa-4bbb-8ccc-000000000001';
const rev1 = '712020:22222222-aaaa-4bbb-8ccc-000000000002';
const rev2 = '557058:33333333-aaaa-4bbb-8ccc-000000000003';
const outsider = '712020:44444444-aaaa-4bbb-8ccc-000000000004';

const base = {
  title: 'Forbid MongoDB in ledger-service',
  summary: 'Ledger must use PostgreSQL.',
  rationale: 'ACID guarantees.',
  domain: 'payments',
  reversibility: 'one-way-door' as const,
  blastRadius: 'cross-team' as const,
  owner,
  proposedBy: owner,
  affectedServices: ['ledger-service'],
  affectedPaths: ['services/ledger/**'],
  affects: [],
  constraints: [
    {
      id: 'C-MONGO',
      polarity: 'forbid' as const,
      targetKind: 'technology' as const,
      pattern: 'mongodb',
      terms: ['mongodb'],
      quote: 'Never introduce MongoDB.',
      recommendation: 'Use PostgreSQL.',
    },
  ],
};

describe('adrkit identity boundary encoding', () => {
  it('round-trips colon account IDs and preserves already-valid ids', () => {
    for (const id of [owner, rev2, '@maya-chen', 'team:payments', 'a@b.io']) {
      expect(fromAdrIdentity(toAdrIdentity(id))).toBe(id);
    }
    expect(toAdrIdentity('@maya-chen')).toBe('@maya-chen');
    expect(toAdrIdentity(owner)).toMatch(/^@acct-[A-Za-z0-9-]+$/);
  });

  it('is injective for distinct ids and leaves malformed ids invalid', () => {
    expect(toAdrIdentity('1:2')).not.toBe(toAdrIdentity('1-2'));
    expect(toAdrIdentity('has space')).toBe('has space');
    expect(toAdrIdentity('')).toBe('');
  });
});

describe('colon-containing Atlassian account IDs through the real engine path', () => {
  it('Gate B has no schema error, and approvals keep original IDs', async () => {
    const store = new GovernanceEngineStore();
    const d = await store.proposeDecision({ ...base, approvers: [rev1, rev2], quorum: 2 });
    expect(d.status).toBe('In Review');
    expect(d.review.quorum).toBeGreaterThanOrEqual(2);
    const gateB = store.getLatestGateB(d.id);
    expect(gateB).toBeDefined();
    const failed = gateB!.report.results.filter(
      (r) => r.status === 'fail' && r.findings.some((f) => /schema|decider|Expected @handle/i.test(f.message ?? '')),
    );
    expect(failed).toEqual([]);
    expect(gateB!.summary).not.toMatch(/invalid decider|Expected @handle/i);

    // unauthorized, self, eligible, duplicate, quorum
    await expect(store.approveDecision(d.id, outsider)).rejects.toThrow(/not an active authorized reviewer/i);
    await expect(store.approveDecision(d.id, owner)).rejects.toThrow(/self-approval|not an active authorized/i);
    const v1 = await store.approveDecision(d.id, rev1);
    expect(v1.ratified).toBe(false);
    const dup = await store.approveDecision(d.id, rev1);
    expect(dup.alreadyApproved).toBe(true);
    expect(dup.decision.review.approvals).toEqual([rev1]);
    const v2 = await store.approveDecision(d.id, rev2);
    expect(v2.ratified).toBe(true);
    expect(v2.decision.review.approvals).toEqual([rev1, rev2]); // original IDs preserved
  });

  it('rejects missing and malformed actor identities', async () => {
    const store = new GovernanceEngineStore();
    const d = await store.proposeDecision({ ...base, approvers: [rev1, rev2], quorum: 2 });
    await expect(store.approveDecision(d.id, '')).rejects.toThrow();
    await expect(store.approveDecision(d.id, 'not a valid id')).rejects.toThrow();
  });

  it('heals stale pre-303a209 schema-invalid Gate B cache for active proposals without mutating ledger or OBJ-1', () => {
    const dec001: DecisionRecord = {
      id: 'DEC-001',
      adrId: '0001',
      version: 2,
      title: 'Decision-1',
      status: 'In Review',
      date: '2026-12-14',
      createdAt: '2026-12-14T09:00:00Z',
      updatedAt: '2026-12-14T10:00:00Z',
      statement: 'Services must use PostgreSQL for payment ledger transactions.',
      rationale: 'ACID consistency.',
      tags: ['payments'],
      scope: 'component',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner,
      proposedBy: owner,
      deciders: [rev1],
      consulted: [],
      informed: [],
      approvers: [rev1],
      supersedes: [],
      relatesTo: [],
      conflictsWith: [],
      affects: [{ type: 'entity', pattern: 'svc:ledger-service', negate: false }],
      constraints: [
        {
          id: 'C-PG',
          polarity: 'forbid',
          targetKind: 'technology',
          pattern: 'mongodb',
          terms: ['mongodb'],
          quote: 'Never introduce MongoDB.',
          recommendation: 'Use PostgreSQL.',
        },
      ],
      sourceUrl: '#decisions/DEC-001',
      sourceLabel: 'Archon-Deciso Register · DEC-001',
      complianceControls: [],
      provenance: { authoredBy: 'human' },
      review: {
        tier: 'arb',
        quorum: 1,
        queuedAt: '2026-12-14T09:00:00Z',
        slaDays: 5,
        approvals: [],
        objections: [
          {
            id: 'OBJ-1',
            by: rev1,
            summary: 'Clarify failover SLA first',
            createdAt: '2026-12-14T10:00:00Z',
            resolved: false,
          },
        ],
      },
      isSample: false,
    };

    const staleGateB: GateBEvaluationResult = {
      proposalDecisionId: 'DEC-001',
      proposalAdrId: '0001',
      evaluatedDate: '2026-12-14',
      report: {
        rubricVersion: 'pass0-v1',
        proposalPath: 'kvs/decisions/0001.md',
        outcome: 'returned',
        results: [
          {
            rule: 'schema-valid',
            status: 'fail',
            severity: 'error',
            reason: 'schema-valid.contract-error',
            findings: [
              {
                reason: 'schema-valid.contract-error',
                message: 'deciders.0: Expected @handle, team:slug, or an email address',
                recordPath: 'kvs/decisions/0001.md',
              },
            ],
          },
        ],
        routing: {
          escalate: false,
          reasons: [],
          evidenceStatus: [],
          target: { kind: 'not-required', code: 'route.target.not-required' },
        },
      } as unknown as GateBEvaluationResult['report'],
      patch: {
        deterministicFindings: [
          {
            rule: 'schema-valid',
            severity: 'error',
            message: 'deciders.0: Expected @handle, team:slug, or an email address',
          },
        ],
        escalate: false,
        escalationReasons: [],
      },
      contradictedDecisionIds: [],
      escalate: false,
      escalationReasons: [],
      routeTarget: { kind: 'not-required', code: 'route.target.not-required' },
      canProceedWithoutEscalation: false,
      summary: 'Gate B Pass 0 (pass0-v1): outcome=returned · failed rules=[schema-valid (error)]',
    };

    const store = new GovernanceEngineStore({
      principals: [
        { id: owner, displayName: 'Owner', kind: 'human', active: true },
        { id: rev1, displayName: 'Reviewer', kind: 'human', active: true },
      ],
      decisions: [dec001],
      nodes: [
        { id: 'svc:ledger-service', type: 'service', name: 'ledger-service', aliases: [], production: true, isSample: false },
      ],
      gateBEvaluations: { 'DEC-001': staleGateB },
      ledger: [],
    });

    const gateB = store.getLatestGateB('DEC-001');
    expect(gateB).toBeDefined();
    expect(gateB!.report.outcome).toBe('ok');
    expect(gateB!.report.results.find((r) => r.rule === 'schema-valid')?.status).toBe('pass');
    expect(gateB!.routeTarget).toMatchObject({ kind: 'resolved', human: rev1 });
    expect(gateB!.report.routing.target).toMatchObject({ kind: 'resolved', human: rev1 });
    expect(JSON.stringify(gateB)).not.toContain('Expected @handle');
    expect(JSON.stringify(gateB)).not.toContain('@acct-');

    const persisted = store.getDecision('DEC-001')!;
    expect(persisted.owner).toBe(owner);
    expect(persisted.deciders).toEqual([rev1]);
    expect(persisted.review.objections[0]?.id).toBe('OBJ-1');
    expect(persisted.review.objections[0]?.resolved).toBe(false);
    expect(store.verifyLedger().valid).toBe(true);
  });

  it('heals stale schema-invalid cache on Approved decision without mutating status, and still rejects genuinely malformed deciders', () => {
    const approvedDec: DecisionRecord = {
      id: 'DEC-002',
      adrId: '0002',
      version: 3,
      title: 'Approved Decision With Stale Gate B',
      status: 'Approved',
      date: '2026-12-10',
      createdAt: '2026-12-10T09:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
      statement: 'Approved rule with colon account ID.',
      rationale: 'Preserved history.',
      tags: ['payments'],
      scope: 'component',
      domain: 'payments',
      reversibility: 'two-way-door',
      blastRadius: 'component',
      owner,
      proposedBy: owner,
      deciders: [rev1],
      consulted: [],
      informed: [],
      approvers: [rev1],
      supersedes: [],
      relatesTo: [],
      conflictsWith: [],
      affects: [{ type: 'entity', pattern: 'svc:ledger-service', negate: false }],
      constraints: [],
      sourceUrl: '#decisions/DEC-002',
      sourceLabel: 'Archon-Deciso Register · DEC-002',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: rev1 },
      review: {
        tier: 'async',
        quorum: 1,
        queuedAt: '2026-12-10T09:00:00Z',
        decidedAt: '2026-12-10T10:00:00Z',
        slaDays: 2,
        approvals: [rev1],
        objections: [],
      },
      isSample: false,
    };

    const malformedDec: DecisionRecord = {
      ...approvedDec,
      id: 'DEC-003',
      adrId: '0003',
      status: 'In Review',
      deciders: ['invalid id with spaces'],
      review: { ...approvedDec.review, approvals: [] },
    };

    const staleFailure: GateBEvaluationResult = {
      proposalDecisionId: 'DEC-002',
      proposalAdrId: '0002',
      evaluatedDate: '2026-12-10',
      report: {
        rubricVersion: 'pass0-v1',
        proposalPath: 'kvs/decisions/0002.md',
        outcome: 'returned',
        results: [
          {
            rule: 'schema-valid',
            status: 'fail',
            severity: 'error',
            reason: 'schema-valid.contract-error',
            findings: [{ reason: 'schema-valid.contract-error', message: 'deciders.0: Expected @handle, team:slug, or an email address' }],
          },
        ],
        routing: {
          escalate: false,
          reasons: [],
          evidenceStatus: [],
          target: { kind: 'not-required', code: 'route.target.not-required' },
        },
      } as unknown as GateBEvaluationResult['report'],
      patch: { deterministicFindings: [], escalate: false, escalationReasons: [] },
      contradictedDecisionIds: [],
      escalate: false,
      escalationReasons: [],
      routeTarget: { kind: 'not-required', code: 'route.target.not-required' },
      canProceedWithoutEscalation: false,
      summary: 'stale',
    };

    const store = new GovernanceEngineStore({
      principals: [
        { id: owner, displayName: 'Owner', kind: 'human', active: true },
        { id: rev1, displayName: 'Reviewer', kind: 'human', active: true },
      ],
      decisions: [approvedDec, malformedDec],
      nodes: [
        { id: 'svc:ledger-service', type: 'service', name: 'ledger-service', aliases: [], production: true, isSample: false },
      ],
      gateBEvaluations: { 'DEC-002': staleFailure },
    });

    const healedApproved = store.getLatestGateB('DEC-002');
    expect(healedApproved?.report.outcome).toBe('ok');
    expect(healedApproved?.report.results.find((r) => r.rule === 'schema-valid')?.status).toBe('pass');
    expect(store.getDecision('DEC-002')?.status).toBe('Approved');

    const badGateB = store.getLatestGateB('DEC-003');
    expect(badGateB?.report.results.find((r) => r.rule === 'schema-valid')?.status).toBe('fail');
    expect(JSON.stringify(badGateB)).toContain('Expected @handle');
  });
});
