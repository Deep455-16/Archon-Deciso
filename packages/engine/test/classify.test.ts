import { describe, it, expect } from 'vitest';
import { evaluateGateA } from '../src/classify/gate-a.js';
import { RelationshipGraph } from '../src/graph/relationship-graph.js';
import type { ChangeSubject, DecisionRecord, GraphNode, GraphEdge, ExceptionRecord, SubjectVerdictOverride } from '../src/model/types.js';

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
      statement: 'PostgreSQL is the approved primary and transactional database for all payment services.',
      rationale: 'Payment settlement requires strict ACID transactions.',
      tags: ['payments', 'database', 'postgresql'],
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
      ],
      constraints: [
        {
          id: 'require-postgresql',
          polarity: 'require',
          targetKind: 'technology',
          pattern: 'pg',
          terms: ['postgresql', 'postgres', 'pg'],
          quote: 'PostgreSQL is the approved primary database.',
          recommendation: 'Use pg pool.',
        },
        {
          id: 'forbid-mongodb',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'mongodb',
          terms: ['mongodb', 'mongoose'],
          quote: 'Unapproved primary data stores must not be introduced.',
          recommendation: 'Use PostgreSQL JSONB.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-001',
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
      title: 'Payment services must not introduce Redis as an external dependency',
      status: 'Approved',
      date: '2026-02-01',
      createdAt: now,
      updatedAt: now,
      statement: 'Payment services must not introduce Redis as an external dependency.',
      rationale: 'External cache clusters add split-brain failure modes.',
      tags: ['payments', 'redis', 'caching'],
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
        { type: 'entity', pattern: 'svc:ledger', negate: false },
        { type: 'package', pattern: 'redis', negate: false },
      ],
      constraints: [
        {
          id: 'forbid-redis',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'redis',
          terms: ['redis', 'ioredis'],
          quote: 'Must not introduce Redis as an external dependency.',
          recommendation: 'Use PostgreSQL.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-002',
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
      title: 'Payment transaction records follow retention policy',
      status: 'Approved',
      date: '2026-02-20',
      createdAt: now,
      updatedAt: now,
      statement: 'Payment transaction records must be retained for 7 years.',
      rationale: 'Financial auditability requires append-only retention.',
      tags: ['payments', 'ledger', 'retention'],
      scope: 'component',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'org',
      owner: '@liam-patel',
      deciders: ['@liam-patel'],
      consulted: [],
      informed: [],
      approvers: ['@liam-patel'],
      supersedes: [],
      relatesTo: ['DEC-001'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:ledger', negate: false },
      ],
      constraints: [
        {
          id: 'forbid-ttl-purge',
          polarity: 'forbid',
          targetKind: 'practice',
          pattern: 'ttl-purge',
          terms: ['ttl purge', 'hard-delete', 'truncate ledger'],
          quote: 'Must never be hard-deleted or truncated by TTL purge jobs.',
          recommendation: 'Partition and archive instead.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-003',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: '@liam-patel' },
      review: { tier: 'arb', quorum: 2, approvals: ['@liam-patel'], objections: [], decidedAt: now },
      isSample: true,
    },
  ];

  const nodes: GraphNode[] = [
    { id: 'svc:checkout', type: 'component', name: 'checkout', aliases: ['checkout-api'], pathPrefixes: ['services/checkout'], isSample: true },
    { id: 'svc:payment-processing', type: 'service', name: 'payment-processing', aliases: ['payment-processor'], pathPrefixes: ['services/payment-processing'], isSample: true },
    { id: 'svc:ledger', type: 'service', name: 'ledger', aliases: ['payment-ledger'], pathPrefixes: ['services/ledger'], isSample: true },
    { id: 'DEC-001', type: 'decision', name: 'DEC-001', aliases: ['PostgreSQL decision'], isSample: true },
    { id: 'DEC-002', type: 'decision', name: 'DEC-002', aliases: ['No Redis decision'], isSample: true },
    { id: 'DEC-003', type: 'decision', name: 'DEC-003', aliases: ['Retention policy'], isSample: true },
  ];

  const edges: GraphEdge[] = [
    { id: 'e1', from: 'svc:checkout', type: 'depends_on', to: 'svc:payment-processing', isSample: true },
    { id: 'e2', from: 'svc:payment-processing', type: 'depends_on', to: 'svc:ledger', isSample: true },
    { id: 'e3', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-001', propagation: 'both', isSample: true },
    { id: 'e4', from: 'svc:ledger', type: 'governed_by', to: 'DEC-001', propagation: 'both', isSample: true },
    { id: 'e5', from: 'svc:payment-processing', type: 'governed_by', to: 'DEC-002', propagation: 'both', isSample: true },
    { id: 'e6', from: 'svc:ledger', type: 'governed_by', to: 'DEC-002', propagation: 'both', isSample: true },
    { id: 'e7', from: 'svc:ledger', type: 'governed_by', to: 'DEC-003', propagation: 'both', isSample: true },
  ];

  const graph = new RelationshipGraph(nodes, edges);

  return { decisions, graph, now };
}

describe('Gate A Classification - Three-way verdict with confidence', () => {
  const { decisions, graph, now } = createTestSetup();

  it('should classify direct Redis introduction as CONFIRMED_VIOLATION', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-101',
      kind: 'jira_issue',
      title: 'Introduce Redis caching into payment processing service',
      description: 'Add Redis cluster client to payment-processing-service to cache BIN lookups.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.overallVerdict).toBe('CONFIRMED_VIOLATION');
    expect(result.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(result.confidence).toBe('deterministic');
    expect(result.findings.length).toBeGreaterThan(0);

    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(redisFinding?.confidence).toBe('deterministic');
    expect(redisFinding?.detectedIntent).toBe('introduce');
    expect(redisFinding?.graphPath).toBeDefined();
    expect(redisFinding?.graphPath?.isDirect).toBe(true);
  });

  it('should classify transitive Redis introduction as POTENTIAL_CONFLICT', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-102',
      kind: 'jira_issue',
      title: 'Introduce Redis response cache in checkout-api',
      description: 'Cache authorization state in Redis inside checkout-api before calling payment flows.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['checkout-api'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:05:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.overallVerdict).toBe('POTENTIAL_CONFLICT');
    expect(result.effectiveVerdict).toBe('POTENTIAL_CONFLICT');
    expect(result.confidence).toBe('structural');

    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.verdict).toBe('POTENTIAL_CONFLICT');
    expect(redisFinding?.confidence).toBe('structural');
    expect(redisFinding?.graphPath).toBeDefined();
    expect(redisFinding?.graphPath?.isDirect).toBe(false);
    expect(redisFinding?.graphPath?.structuralHops).toBe(1);
    expect(redisFinding?.graphPath?.formatted).toContain('depends_on');
    expect(redisFinding?.graphPath?.formatted).toContain('governed_by DEC-002');
  });

  it('should classify Redis removal as ALIGNED', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-104',
      kind: 'jira_issue',
      title: 'Remove Redis prototype client from payment-processing-service',
      description: 'Decommission and remove the experimental Redis dependency and use PostgreSQL read-through.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:15:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.verdict).toBe('ALIGNED');
    expect(redisFinding?.detectedIntent).toBe('remove');
  });

  it('should classify TTL purge as CONFIRMED_VIOLATION', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-103',
      kind: 'jira_issue',
      title: 'Add 30-day truncate ledger job in payment-processing-service',
      description: 'Schedule automated TTL-based truncate ledger from payment-processing-service against settlement records.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:10:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    const retentionFinding = result.findings.find(f => f.decisionId === 'DEC-003');
    expect(retentionFinding).toBeDefined();
    expect(retentionFinding?.verdict).toBe('CONFIRMED_VIOLATION'); // Direct target with introduce intent from title
    expect(retentionFinding?.confidence).toBe('deterministic');
    expect(retentionFinding?.detectedIntent).toBe('introduce');
  });

  it('should handle package.json diff with Redis introduction', () => {
    const subject: ChangeSubject = {
      id: 'DIFF:PR-201',
      kind: 'unified_diff',
      title: 'feat: wire redis cache client in payment-processing',
      description: 'Adds redis@^4.7.0 to services/payment-processing/package.json.',
      status: 'open',
      projectKey: 'PAY',
      unifiedDiff: [
        'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
        '--- a/services/payment-processing/package.json',
        '+++ b/services/payment-processing/package.json',
        '@@ -6,4 +6,5 @@',
        '   "dependencies": {',
        '     "pg": "^8.13.0",',
        '+    "redis": "^4.7.0"',
        '   }',
      ].join('\n'),
      author: '@alex-dev',
      createdAt: '2026-12-11T10:20:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.overallVerdict).toBe('CONFIRMED_VIOLATION');
    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(redisFinding?.confidence).toBe('deterministic');
    expect(redisFinding?.subjectExcerpt).toContain('redis');
  });

  it('should respect active exception', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-101',
      kind: 'jira_issue',
      title: 'Introduce Redis caching into payment processing service',
      description: 'Add Redis cluster client to payment-processing-service.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const exception: ExceptionRecord = {
      id: 'EXC-0001',
      decisionId: 'DEC-002',
      subjectId: 'ISSUE:PAY-101',
      reason: 'Temporary exception for spike',
      requestedBy: '@alex-dev',
      approvedBy: '@maya-chen',
      createdAt: '2026-12-11T09:00:00Z',
      expiresAt: '2026-12-18T09:00:00Z',
      status: 'active',
      isSample: true,
    };

    const result = evaluateGateA({
      subject,
      decisions,
      graph,
      exceptions: [exception],
      nowIso: now,
    });

    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.activeExceptionId).toBe('EXC-0001');
    expect(result.effectiveVerdict).toBe('ALIGNED');
  });

  it('should respect human override (approved)', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-101',
      kind: 'jira_issue',
      title: 'Introduce Redis caching into payment processing service',
      description: 'Add Redis cluster client to payment-processing-service.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const override: SubjectVerdictOverride = {
      id: 'OVR-0001',
      subjectId: 'ISSUE:PAY-101',
      decisionId: 'DEC-002',
      action: 'approved',
      actor: '@maya-chen',
      reason: 'Approved for experimental spike',
      createdAt: '2026-12-11T09:00:00Z',
    };

    const result = evaluateGateA({
      subject,
      decisions,
      graph,
      overrides: [override],
      nowIso: now,
    });

    const redisFinding = result.findings.find(f => f.decisionId === 'DEC-002');
    expect(redisFinding).toBeDefined();
    expect(redisFinding?.humanOverride?.action).toBe('approved');
    expect(result.effectiveVerdict).toBe('ALIGNED');
  });

  it('should respect human override (rejected)', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-101',
      kind: 'jira_issue',
      title: 'Introduce Redis caching into payment processing service',
      description: 'Add Redis cluster client to payment-processing-service.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const override: SubjectVerdictOverride = {
      id: 'OVR-0001',
      subjectId: 'ISSUE:PAY-101',
      decisionId: 'DEC-002',
      action: 'rejected',
      actor: '@maya-chen',
      reason: 'Violates core payment architecture',
      createdAt: '2026-12-11T09:00:00Z',
    };

    const result = evaluateGateA({
      subject,
      decisions,
      graph,
      overrides: [override],
      nowIso: now,
    });

    expect(result.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(result.requiresHumanAction).toBe(true);
  });

  it('should extract @adr markers from text', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:WITH-MARKER',
      kind: 'jira_issue',
      title: 'Implement feature with @adr DEC-002 reference',
      description: 'This change follows @adr DEC-002 guidelines.',
      status: 'open',
      projectKey: 'PAY',
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.adrMarkers).toContain('DEC-002');
  });

  it('should retrieve graveyard notices', () => {
    // Add a reversed decision
    const reversedDecision: DecisionRecord = {
      ...decisions[0],
      id: 'DEC-999',
      adrId: '0999',
      version: 1,
      title: 'Old rejected: Use MongoDB for payments',
      status: 'Reversed',
      date: '2025-01-15',
      createdAt: now,
      updatedAt: now,
      statement: 'Use MongoDB for payment storage.',
      rationale: 'Document model fits.',
      tags: ['payments', 'mongodb'],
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
      relatesTo: [],
      conflictsWith: [],
      affects: [],
      constraints: [],
      sourceUrl: '#sample/decisions/DEC-999',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: { tier: 'arb', quorum: 1, approvals: [], objections: [] },
      isSample: true,
    };

    const subject: ChangeSubject = {
      id: 'ISSUE:MONGO',
      kind: 'jira_issue',
      title: 'Introduce MongoDB for payment storage',
      description: 'Use MongoDB as primary database.',
      status: 'open',
      projectKey: 'PAY',
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({
      subject,
      decisions: [...decisions, reversedDecision],
      graph,
      nowIso: now,
    });

    expect(result.graveyardNotices.length).toBeGreaterThan(0);
    const mongoNotice = result.graveyardNotices.find(n => n.decisionId === 'DEC-999');
    expect(mongoNotice).toBeDefined();
    expect(mongoNotice?.status).toBe('Reversed');
    expect(mongoNotice?.warning).toContain('reversed');
  });

  it('should return NOT_GOVERNED for unrelated changes', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:UNRELATED',
      kind: 'jira_issue',
      title: 'Update documentation for user profile page',
      description: 'Update the user profile documentation.',
      status: 'open',
      projectKey: 'USR',
      componentNames: ['user-profile'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    // Should have no findings for payment decisions
    const paymentFindings = result.findings.filter(f =>
      f.decisionId.startsWith('DEC-00')
    );
    expect(paymentFindings.length).toBe(0);
    expect(result.overallVerdict).toBe('NOT_GOVERNED');
  });

  it('should provide grounded explanation with citations', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:PAY-101',
      kind: 'jira_issue',
      title: 'Introduce Redis caching into payment processing service',
      description: 'Add Redis cluster client to payment-processing-service.',
      status: 'open',
      projectKey: 'PAY',
      componentNames: ['payment-processing-service'],
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.groundedExplanation.abstained).toBe(false);
    expect(result.groundedExplanation.summary).toContain('DEC-002');
    expect(result.groundedExplanation.citedDecisionIds).toContain('DEC-002');
    expect(result.groundedExplanation.citedPaths.length).toBeGreaterThan(0);
  });

  it('should abstain when no governing evidence', () => {
    const subject: ChangeSubject = {
      id: 'ISSUE:UNRELATED',
      kind: 'jira_issue',
      title: 'Update documentation',
      description: 'Update docs.',
      status: 'open',
      projectKey: 'USR',
      author: '@alex-dev',
      createdAt: '2026-12-11T10:00:00Z',
      isSample: true,
    };

    const result = evaluateGateA({ subject, decisions, graph, nowIso: now });

    expect(result.groundedExplanation.abstained).toBe(true);
    expect(result.groundedExplanation.citedDecisionIds.length).toBe(0);
  });
});