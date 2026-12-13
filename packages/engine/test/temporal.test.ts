import { describe, it, expect } from 'vitest';
import { queryDecisionsAsOf, detectDecisionDrift } from '../src/temporal/as-of.js';
import { RelationshipGraph } from '../src/graph/relationship-graph.js';
import { evaluateGateA } from '../src/classify/gate-a.js';
import type { DecisionRecord, ChangeSubject, GraphNode, GraphEdge, AuditLedgerEntry, ExceptionRecord } from '../src/model/types.js';

function createTestSetup() {
  const now = '2026-01-15T10:00:00Z';

  const decisions: DecisionRecord[] = [
    {
      id: 'DEC-001',
      adrId: '0001',
      version: 1,
      title: 'PostgreSQL is the approved database for payment services',
      status: 'Approved',
      date: '2026-01-15',
      createdAt: now,
      updatedAt: now,
      statement: 'PostgreSQL is the approved primary database.',
      rationale: 'ACID transactions required.',
      tags: ['payments', 'postgresql'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@maya-chen',
      deciders: ['@maya-chen'],
      consulted: [],
      informed: [],
      approvers: ['@maya-chen'],
      supersedes: [],
      relatesTo: ['DEC-002'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:payment-processing', negate: false },
        { type: 'package', pattern: 'pg', negate: false },
        { type: 'path', pattern: 'services/payment*/**', negate: false },
      ],
      constraints: [
        { id: 'require-pg', polarity: 'require', targetKind: 'technology', pattern: 'pg', terms: ['pg'], quote: 'Use PostgreSQL', recommendation: 'Use pg' },
      ],
      sourceUrl: '#sample/DEC-001',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen'], objections: [], decidedAt: now },
      isSample: true,
    },
    {
      id: 'DEC-002',
      adrId: '0002',
      version: 1,
      title: 'No Redis in payment services',
      status: 'Approved',
      date: '2026-02-01',
      createdAt: now,
      updatedAt: now,
      statement: 'Must not introduce Redis.',
      rationale: 'Split-brain risk.',
      tags: ['payments', 'redis'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@maya-chen',
      deciders: ['@maya-chen'],
      consulted: [],
      informed: [],
      approvers: ['@maya-chen'],
      supersedes: [],
      relatesTo: ['DEC-001'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:payment-processing', negate: false },
        { type: 'package', pattern: 'redis', negate: false },
      ],
      constraints: [
        { id: 'forbid-redis', polarity: 'forbid', targetKind: 'package', pattern: 'redis', terms: ['redis'], quote: 'No Redis', recommendation: 'Use PostgreSQL' },
      ],
      sourceUrl: '#sample/DEC-002',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: { tier: 'arb', quorum: 2, approvals: ['@maya-chen'], objections: [], decidedAt: now },
      isSample: true,
    },
    {
      id: 'DEC-003',
      adrId: '0003',
      version: 1,
      title: 'Old superseded decision',
      status: 'Superseded',
      date: '2025-12-01',
      createdAt: now,
      updatedAt: now,
      statement: 'Old decision.',
      rationale: 'Superseded.',
      tags: ['old'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@old',
      deciders: ['@old'],
      consulted: [],
      informed: [],
      approvers: ['@old'],
      supersedes: [],
      supersededBy: 'DEC-001',
      relatesTo: [],
      conflictsWith: [],
      affects: [],
      constraints: [],
      sourceUrl: '#sample/DEC-003',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human' },
      review: { tier: 'arb', quorum: 1, approvals: ['@old'], objections: [], decidedAt: '2025-12-01T00:00:00Z' },
      isSample: true,
    },
  ];

  const nodes: GraphNode[] = [
    { id: 'svc:checkout', type: 'component', name: 'checkout', aliases: [], pathPrefixes: ['services/checkout'], isSample: true },
    { id: 'svc:payment-processing', type: 'service', name: 'payment-processing', aliases: [], pathPrefixes: ['services/payment-processing'], isSample: true },
    { id: 'DEC-001', type: 'decision', name: 'DEC-001', aliases: [], isSample: true },
    { id: 'DEC-002', type: 'decision', name: 'DEC-002', aliases: [], isSample: true },
  ];

  const edges: GraphEdge[] = [
    { id: 'e1', from: 'svc:checkout', type: 'depends_on', to: 'svc:payment-processing', isSample: true },
    { id: 'e2', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-001', propagation: 'both', isSample: true },
    { id: 'e3', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-002', propagation: 'both', isSample: true },
  ];

  const graph = new RelationshipGraph(nodes, edges);

  return { decisions, graph, now };
}

describe('As-Of temporal queries', () => {
  const { decisions, graph, now } = createTestSetup();

  it('should return governing decisions as of a date', () => {
    const result = queryDecisionsAsOf({
      asOfDate: '2026-03-01',
      decisions,
      graph,
      targetNodeId: 'svc:payment-processing',
    });

    expect(result.governing.length).toBeGreaterThan(0);
    const dec001 = result.governing.find(e => e.decisionId === 'DEC-001');
    expect(dec001).toBeDefined();
    expect(dec001?.standingOnDate).toBe('governing');
  });

  it('should return superseded decisions in history as of date after supersession', () => {
    const result = queryDecisionsAsOf({
      asOfDate: '2026-03-01',
      decisions,
      graph,
      targetNodeId: 'svc:payment-processing',
    });

    const dec003 = result.history.find(e => e.decisionId === 'DEC-003');
    expect(dec003).toBeDefined();
    expect(dec003?.standingOnDate).toBe('history');
  });

  it('should return notYetRecorded for decisions before their effective date', () => {
    // DEC-001 effective date is 2026-01-15, so before that it's not yet recorded
    const result = queryDecisionsAsOf({
      asOfDate: '2026-01-10',
      decisions,
      graph,
      targetNodeId: 'svc:payment-processing',
    });

    const dec001 = result.notYetRecorded.find(e => e.decisionId === 'DEC-001');
    expect(dec001).toBeDefined();
    expect(dec001?.standingOnDate).toBe('notYetRecorded');
  });

  it('should include file path matches', () => {
    const result = queryDecisionsAsOf({
      asOfDate: '2026-03-01',
      decisions,
      graph,
      filePath: 'services/payment-processing/src/cache.ts',
    });

    expect(result.governing.length).toBeGreaterThan(0);
  });

  it('should return all decisions when no target or file path', () => {
    const result = queryDecisionsAsOf({
      asOfDate: '2026-03-01',
      decisions,
      graph,
    });

    expect(result.governing.length + result.activeProposals.length + result.history.length).toBeGreaterThan(0);
  });

  it('should include historical ledger check for subject', () => {
    const ledgerEntry: AuditLedgerEntry = {
      id: 'AUD-00001',
      seq: 1,
      timestamp: '2026-03-01T10:00:00Z',
      actor: 'system',
      action: 'gate_a.evaluated',
      subjectId: 'ISSUE-1',
      summary: 'Gate A evaluated',
      evidenceSnapshot: {},
      prevHash: '0'.repeat(64),
      hash: 'abc123',
    };

    const result = queryDecisionsAsOf({
      asOfDate: '2026-03-01',
      decisions,
      graph,
      subjectId: 'ISSUE-1',
      ledgerEntries: [ledgerEntry],
    });

    expect(result.historicalLedgerCheck).toBeDefined();
    expect(result.historicalLedgerCheck?.subjectId).toBe('ISSUE-1');
  });
});

describe('Drift detection', () => {
  const { decisions, graph, now } = createTestSetup();

  const subjectWithRedis: ChangeSubject = {
    id: 'ISSUE:PAY-101',
    kind: 'jira_issue',
    title: 'Introduce Redis caching',
    description: 'Add Redis to payment-processing.',
    status: 'done',
    projectKey: 'PAY',
    componentNames: ['payment-processing-service'],
    author: '@alex-dev',
    createdAt: '2026-12-01T10:00:00Z',
    completedAt: '2026-12-10T10:00:00Z',
    isSample: true,
  };

  const subjectWithoutGovernance: ChangeSubject = {
    id: 'ISSUE:OTHER-1',
    kind: 'jira_issue',
    title: 'Update documentation',
    description: 'Update docs.',
    status: 'done',
    projectKey: 'DOC',
    componentNames: ['docs'],
    author: '@alex-dev',
    createdAt: '2026-12-01T10:00:00Z',
    completedAt: '2026-12-10T10:00:00Z',
    isSample: true,
  };

  it('should detect drift for completed issue with no gate A check', () => {
    const drift = detectDecisionDrift({
      subjects: [subjectWithRedis],
      decisions,
      graph,
      ledgerEntries: [], // No checks recorded
      exceptions: [],
      nowIso: '2026-12-15T10:00:00Z',
    });

    expect(drift.length).toBeGreaterThan(0);
    const driftRecord = drift[0]!;
    expect(driftRecord.subjectId).toBe('ISSUE:PAY-101');
    expect(driftRecord.reason).toBe('no_recorded_check');
    expect(driftRecord.governingDecisionIds).toContain('DEC-002');
  });

  it('should not detect drift for issues not touching governed components', () => {
    const drift = detectDecisionDrift({
      subjects: [subjectWithoutGovernance],
      decisions,
      graph,
      ledgerEntries: [],
      exceptions: [],
      nowIso: '2026-12-15T10:00:00Z',
    });

    expect(drift.length).toBe(0);
  });

  it('should detect drift for expired exception unremediated', () => {
    const exception: ExceptionRecord = {
      id: 'EXC-0001',
      decisionId: 'DEC-002',
      subjectId: 'ISSUE:PAY-101',
      reason: 'Temporary spike',
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      createdAt: '2026-12-01T10:00:00Z',
      expiresAt: '2026-12-05T10:00:00Z',
      status: 'expired',
      expiredAt: '2026-12-05T10:00:00Z',
      isSample: true,
    };

    const ledgerEntry: AuditLedgerEntry = {
      id: 'AUD-00001',
      seq: 1,
      timestamp: '2026-12-01T10:00:00Z',
      actor: 'system',
      action: 'gate_a.evaluated',
      subjectId: 'ISSUE:PAY-101',
      summary: 'Gate A evaluated',
      evidenceSnapshot: { effectiveVerdict: 'ALIGNED' },
      prevHash: '0'.repeat(64),
      hash: 'abc123',
    };

    const drift = detectDecisionDrift({
      subjects: [subjectWithRedis],
      decisions,
      graph,
      ledgerEntries: [ledgerEntry],
      exceptions: [exception],
      nowIso: '2026-12-15T10:00:00Z',
    });

    expect(drift.length).toBeGreaterThan(0);
    expect(drift[0]!.reason).toBe('expired_exception_unremediated');
  });

  it('should detect drift for unresolved violation merged', () => {
    const ledgerEntry: AuditLedgerEntry = {
      id: 'AUD-00001',
      seq: 1,
      timestamp: '2026-12-01T10:00:00Z',
      actor: 'system',
      action: 'gate_a.evaluated',
      subjectId: 'ISSUE:PAY-101',
      summary: 'Gate A evaluated',
      evidenceSnapshot: { effectiveVerdict: 'CONFIRMED_VIOLATION' },
      prevHash: '0'.repeat(64),
      hash: 'abc123',
    };

    const drift = detectDecisionDrift({
      subjects: [subjectWithRedis],
      decisions,
      graph,
      ledgerEntries: [ledgerEntry],
      exceptions: [],
      nowIso: '2026-12-15T10:00:00Z',
    });

    expect(drift.length).toBeGreaterThan(0);
    expect(drift[0]!.reason).toBe('unresolved_violation_merged');
  });

  it('should not detect drift when active exception covers the subject', () => {
    const exception: ExceptionRecord = {
      id: 'EXC-0001',
      decisionId: 'DEC-002',
      subjectId: 'ISSUE:PAY-101',
      reason: 'Temporary spike',
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      createdAt: '2026-12-01T10:00:00Z',
      expiresAt: '2026-12-20T10:00:00Z', // Still active
      status: 'active',
      isSample: true,
    };

    const ledgerEntry: AuditLedgerEntry = {
      id: 'AUD-00001',
      seq: 1,
      timestamp: '2026-12-01T10:00:00Z',
      actor: 'system',
      action: 'gate_a.evaluated',
      subjectId: 'ISSUE:PAY-101',
      summary: 'Gate A evaluated',
      evidenceSnapshot: { effectiveVerdict: 'ALIGNED' },
      prevHash: '0'.repeat(64),
      hash: 'abc123',
    };

    const drift = detectDecisionDrift({
      subjects: [subjectWithRedis],
      decisions,
      graph,
      ledgerEntries: [ledgerEntry],
      exceptions: [exception],
      nowIso: '2026-12-15T10:00:00Z',
    });

    expect(drift.length).toBe(0);
  });
});