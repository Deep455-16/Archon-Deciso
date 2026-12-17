import { describe, it, expect } from 'vitest';
import {
  GovernanceEngineStore,
  canViewDecision,
  hiddenDecisionIds,
  isDecisionRestricted,
  scopeSnapshotForViewer,
  type DecisionRecord,
  type PrincipalRecord,
} from '../src/index.js';

const NOW = '2026-12-01T10:00:00.000Z';

const principals: PrincipalRecord[] = [
  { id: 'owner', displayName: 'Owner', kind: 'human', active: true },
  { id: 'approver', displayName: 'Approver', kind: 'human', active: true },
  { id: 'allowed', displayName: 'Allowed', kind: 'human', active: true },
  { id: 'outsider', displayName: 'Outsider', kind: 'human', active: true },
  { id: 'admin', displayName: 'Admin', kind: 'human', active: true, isSiteAdmin: true },
  { id: 'gone-admin', displayName: 'Gone', kind: 'human', active: false, isSiteAdmin: true },
  { id: 'team:sec', displayName: 'Security', kind: 'team', active: true, members: ['teammate'] },
  { id: 'teammate', displayName: 'Teammate', kind: 'human', active: true },
];

function decision(id: string, extra: Partial<DecisionRecord> = {}): DecisionRecord {
  return {
    id,
    adrId: id.replace(/\D/g, '').padStart(4, '0'),
    version: 1,
    title: `Title of ${id}`,
    status: 'Approved',
    date: '2026-12-01',
    createdAt: NOW,
    updatedAt: NOW,
    statement: `Secret statement of ${id}`,
    rationale: 'because',
    tags: [],
    scope: 'domain',
    domain: 'payments',
    reversibility: 'two-way-door',
    blastRadius: 'team',
    owner: 'owner',
    proposedBy: 'owner',
    deciders: [],
    consulted: [],
    informed: [],
    approvers: ['approver', 'team:sec'],
    supersedes: [],
    relatesTo: [],
    conflictsWith: [],
    affects: [],
    constraints: [],
    sourceUrl: '#',
    sourceLabel: 'test',
    complianceControls: [],
    provenance: { authoredBy: 'human', ratifiedBy: 'owner' },
    review: { tier: 'standard', quorum: 1, approvals: [], objections: [], queuedAt: NOW, slaDays: 5 },
    isSample: false,
    ...extra,
  } as DecisionRecord;
}

const open = decision('DEC-001');
const secret = decision('DEC-002', { visibleTo: ['allowed'] });

describe('decision visibility: rule', () => {
  it('unrestricted decisions (no visibleTo / empty list) are visible to everyone, even unauthenticated', () => {
    expect(isDecisionRestricted(open)).toBe(false);
    expect(isDecisionRestricted(decision('DEC-009', { visibleTo: [] }))).toBe(false);
    expect(canViewDecision(open, null, principals)).toBe(true);
    expect(canViewDecision(open, 'outsider', principals)).toBe(true);
  });

  it('restricted: visible to listed viewer, owner, proposer, approver, team-of-approver member and ACTIVE site admin', () => {
    for (const who of ['allowed', 'owner', 'approver', 'teammate', 'admin']) {
      expect(canViewDecision(secret, who, principals), who).toBe(true);
    }
  });

  it('restricted: hidden from outsiders, unknown users, unauthenticated callers and deactivated admins (fail closed)', () => {
    for (const who of ['outsider', 'nobody', null, 'gone-admin']) {
      expect(canViewDecision(secret, who, principals), String(who)).toBe(false);
    }
  });

  it('a non-member of an approver team does not gain access through it', () => {
    expect(canViewDecision(secret, 'outsider', principals)).toBe(false);
    expect(hiddenDecisionIds([open, secret], 'outsider', principals)).toEqual(new Set(['DEC-002']));
  });
});

describe('decision visibility: scoped snapshot leaves no trace of hidden decisions', () => {
  function build() {
    const store = new GovernanceEngineStore({ principals, decisions: [open, secret] });
    store.getGraph().upsertNode({ id: 'svc-pay', type: 'service', name: 'payments', isSample: false } as never);
    store.getGraph().upsertNode({ id: 'DEC-002', type: 'decision', name: 'DEC-002', isSample: false } as never);
    store.getGraph().upsertEdge({ id: 'e1', from: 'DEC-002', to: 'svc-pay', type: 'governed_by', propagation: 'self', isSample: false } as never);
    return store;
  }

  it('removes the decision, its graph node/edges, versions and audit entries; keeps visible data', () => {
    const store = build();
    const snap = store.exportSnapshot();
    const scoped = scopeSnapshotForViewer(
      {
        ...snap,
        versions: [{ decisionId: 'DEC-002', version: 1, recordedAt: NOW, actor: 'owner', reason: 'seed', snapshot: secret, diffs: [] }],
        ledger: [
          { id: 'L1', seq: 1, timestamp: NOW, actor: 'owner', action: 'decision.proposed', decisionId: 'DEC-002', summary: 'Secret DEC-002 proposed', evidenceSnapshot: {}, prevHash: '0', hash: 'a' },
          { id: 'L2', seq: 2, timestamp: NOW, actor: 'owner', action: 'gate_a.evaluated', subjectId: 'PAY-1', summary: 'Gate A evaluated PAY-1', evidenceSnapshot: { findings: [{ decisionId: 'DEC-002' }] }, prevHash: 'a', hash: 'b' },
          { id: 'L3', seq: 3, timestamp: NOW, actor: 'owner', action: 'decision.proposed', decisionId: 'DEC-001', summary: 'ok', evidenceSnapshot: {}, prevHash: 'b', hash: 'c' },
        ] as never,
      },
      'outsider',
    );
    const json = JSON.stringify(scoped);
    expect(json).not.toContain('DEC-002');
    expect(json).not.toContain('Secret statement of DEC-002');
    expect(scoped.decisions.map((d) => d.id)).toEqual(['DEC-001']);
    expect(scoped.nodes.map((n) => n.id)).toEqual(['svc-pay']);
    expect(scoped.edges).toHaveLength(0);
    expect(scoped.ledger.map((e) => e.id)).toEqual(['L3']);
  });

  it('drops stored Gate A evaluations, exceptions and Gate B results that cite a hidden decision', () => {
    const store = build();
    const snap = store.exportSnapshot();
    const scoped = scopeSnapshotForViewer(
      {
        ...snap,
        evaluations: { 'PAY-1': { subjectId: 'PAY-1', findings: [{ decisionId: 'DEC-002' }] } as never, 'PAY-2': { subjectId: 'PAY-2', findings: [] } as never },
        gateBEvaluations: { 'DEC-002': {} as never, 'DEC-001': {} as never },
        exceptions: [{ id: 'EXC-1', decisionId: 'DEC-002', subjectId: 'PAY-1', reason: 'x', requestedBy: 'owner', createdAt: NOW, expiresAt: NOW, status: 'active' }],
      },
      'outsider',
    );
    expect(Object.keys(scoped.evaluations)).toEqual(['PAY-2']);
    expect(Object.keys(scoped.gateBEvaluations)).toEqual(['DEC-001']);
    expect(scoped.exceptions).toHaveLength(0);
  });

  it('a scoped store cannot find, search or retrieve the hidden decision', () => {
    const store = build();
    const scoped = new GovernanceEngineStore(scopeSnapshotForViewer(store.exportSnapshot(), 'outsider'));
    expect(scoped.getDecision('DEC-002')).toBeUndefined();
    expect(scoped.listDecisions().map((d) => d.id)).toEqual(['DEC-001']);
    expect(JSON.stringify(scoped.searchDecisions('Secret statement', 10))).not.toContain('DEC-002');
  });

  it('authorised viewers get the full data back unchanged', () => {
    const store = build();
    const snap = store.exportSnapshot();
    expect(scopeSnapshotForViewer(snap, 'allowed')).toBe(snap);
    expect(scopeSnapshotForViewer(snap, 'admin')).toBe(snap);
  });

  it('unauthenticated viewer (null) sees only unrestricted decisions', () => {
    const store = build();
    expect(scopeSnapshotForViewer(store.exportSnapshot(), null).decisions.map((d) => d.id)).toEqual(['DEC-001']);
  });
});
