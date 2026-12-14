import type {
  ChangeSubject,
  DecisionRecord,
  GraphEdge,
  GraphNode,
  PrincipalRecord,
} from '../model/types.js';

export interface SampleDatasetBundle {
  readonly label: 'SAMPLE';
  readonly principals: readonly PrincipalRecord[];
  readonly decisions: readonly DecisionRecord[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly demoSubjects: {
    readonly directRedisIssue: ChangeSubject;
    readonly transitiveDependentIssue: ChangeSubject;
    readonly transitiveLedgerRetentionIssue: ChangeSubject;
    readonly removeRedisAlignedIssue: ChangeSubject;
    readonly addRedisPackageDiff: ChangeSubject;
  };
  readonly contradictingDecisionProposal: DecisionRecord;
  readonly hypotheticalSupersedingDecision: DecisionRecord;
}

export function createSampleDataset(): SampleDatasetBundle {
  const principals: readonly PrincipalRecord[] = [
    {
      id: '@maya-chen',
      displayName: 'Maya Chen (SAMPLE — Principal Payments Architect)',
      kind: 'human',
      active: true,
    },
    {
      id: '@liam-patel',
      displayName: 'Liam Patel (SAMPLE — Staff Security & Ledger Lead)',
      kind: 'human',
      active: true,
    },
    {
      id: '@alex-dev',
      displayName: 'Alex Rivera (SAMPLE — Payment Service Engineer)',
      kind: 'human',
      active: true,
    },
    {
      id: '@priya-admin',
      displayName: 'Priya Nair (SAMPLE — Engineering Site Admin)',
      kind: 'human',
      active: true,
      isSiteAdmin: true,
    },
    {
      id: 'team:payments-arb',
      displayName: 'Payments Architecture Review Board (SAMPLE)',
      kind: 'team',
      active: true,
      members: ['@maya-chen', '@liam-patel'],
    },
  ];

  const decisions: readonly DecisionRecord[] = [
    {
      id: 'DEC-000',
      adrId: '0000',
      version: 2,
      title: '[SAMPLE] Early prototype payment storage on single-node MySQL',
      status: 'Superseded',
      date: '2025-06-01',
      createdAt: '2025-06-01T09:00:00Z',
      updatedAt: '2026-01-15T10:00:00Z',
      statement:
        'SAMPLE historical decision: Early payment prototype used single-node MySQL before ACID isolation and logical replication requirements were finalized.',
      rationale:
        'Superseded by DEC-001 once payment reconciliation required serializable PostgreSQL advisory locking and row-level security.',
      tags: ['sample', 'payments', 'database', 'mysql'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@maya-chen',
      deciders: ['@maya-chen'],
      consulted: ['@liam-patel'],
      informed: [],
      approvers: ['@maya-chen', '@liam-patel'],
      supersedes: [],
      supersededBy: 'DEC-001',
      relatesTo: [],
      conflictsWith: [],
      affects: [
        { type: 'path', pattern: 'services/payment-processing/**', negate: false },
        { type: 'path', pattern: 'services/ledger/**', negate: false },
      ],
      constraints: [],
      sourceUrl: '#sample/decisions/DEC-000',
      sourceLabel: 'SAMPLE Architecture Register · DEC-000',
      complianceControls: [],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: {
        tier: 'arb',
        quorum: 1,
        approvals: ['@maya-chen'],
        objections: [],
        decidedAt: '2025-06-01T09:00:00Z',
      },
      isSample: true,
    },
    {
      id: 'DEC-001',
      adrId: '0001',
      version: 1,
      title: '[SAMPLE] PostgreSQL is the approved database for payment services',
      status: 'Approved',
      date: '2026-01-15',
      createdAt: '2026-01-15T10:00:00Z',
      updatedAt: '2026-01-15T10:00:00Z',
      statement:
        'PostgreSQL is the approved primary and transactional database for all payment services; unapproved primary data stores (such as MongoDB or MySQL) must not be introduced.',
      rationale:
        'Payment settlement and double-entry ledger invariants require strict ACID transactions, serializable isolation, and unified operational backup/failover runbooks.',
      tags: ['sample', 'payments', 'database', 'postgresql'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@maya-chen',
      deciders: ['@maya-chen', '@liam-patel'],
      consulted: [],
      informed: ['@alex-dev'],
      approvers: ['@maya-chen', '@liam-patel'],
      supersedes: ['DEC-000'],
      relatesTo: ['DEC-002', 'DEC-003'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:payment-processing-service', negate: false },
        { type: 'entity', pattern: 'svc:ledger-service', negate: false },
        { type: 'path', pattern: 'services/payment-processing/**', negate: false },
        { type: 'path', pattern: 'services/ledger/**', negate: false },
        { type: 'package', pattern: 'pg', negate: false },
      ],
      constraints: [
        {
          id: 'require-postgresql',
          polarity: 'require',
          targetKind: 'technology',
          pattern: 'pg',
          terms: ['postgresql', 'postgres', 'pg'],
          quote:
            'PostgreSQL is the approved primary and transactional database for all payment services.',
          recommendation:
            'Use the managed PostgreSQL cluster via the approved `pg` pool configuration.',
        },
        {
          id: 'forbid-mongodb-payments',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'mongodb',
          terms: ['mongodb', 'mongoose'],
          quote:
            'Unapproved primary data stores (such as MongoDB or MySQL) must not be introduced.',
          recommendation:
            'Store payment documents in PostgreSQL JSONB columns within transactional boundaries.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-001',
      sourceLabel: 'SAMPLE Architecture Register · DEC-001',
      reviewBy: '2027-01-15',
      complianceControls: ['PCI-DSS-3.2'],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: {
        tier: 'arb',
        quorum: 2,
        approvals: ['@maya-chen', '@liam-patel'],
        objections: [],
        decidedAt: '2026-01-15T10:00:00Z',
      },
      isSample: true,
    },
    {
      id: 'DEC-002',
      adrId: '0002',
      version: 1,
      title: '[SAMPLE] Payment services must not introduce Redis as an external dependency',
      status: 'Approved',
      date: '2026-02-01',
      createdAt: '2026-02-01T11:00:00Z',
      updatedAt: '2026-02-01T11:00:00Z',
      statement:
        'Payment services must not introduce Redis as an external dependency for caching, locking, or idempotency state.',
      rationale:
        'External volatile cache clusters add a split-brain failure mode during payment authorization retries and expand the PCI-scoped network boundary without transactional consistency with PostgreSQL.',
      tags: ['sample', 'payments', 'redis', 'caching', 'dependencies'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@maya-chen',
      deciders: ['@maya-chen', '@liam-patel'],
      consulted: [],
      informed: ['@alex-dev'],
      approvers: ['@maya-chen', '@liam-patel'],
      supersedes: [],
      relatesTo: ['DEC-001'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:payment-processing-service', negate: false },
        { type: 'entity', pattern: 'svc:ledger-service', negate: false },
        { type: 'path', pattern: 'services/payment-processing/**', negate: false },
        { type: 'path', pattern: 'services/ledger/**', negate: false },
        { type: 'package', pattern: 'redis', negate: false },
      ],
      constraints: [
        {
          id: 'forbid-redis-dependency',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'redis',
          terms: ['redis', 'ioredis'],
          quote:
            'Payment services must not introduce Redis as an external dependency for caching, locking, or idempotency state.',
          recommendation:
            'Use PostgreSQL `UNLOGGED` / read-replica tables or bounded in-process LRU memoization for non-authoritative lookups, and PostgreSQL unique idempotency keys for payment state.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-002',
      sourceLabel: 'SAMPLE Architecture Register · DEC-002',
      reviewBy: '2027-02-01',
      complianceControls: ['PCI-DSS-3.2', 'SOC2-CC8.1'],
      provenance: { authoredBy: 'human', ratifiedBy: '@maya-chen' },
      review: {
        tier: 'arb',
        quorum: 2,
        approvals: ['@maya-chen', '@liam-patel'],
        objections: [],
        decidedAt: '2026-02-01T11:00:00Z',
      },
      isSample: true,
    },
    {
      id: 'DEC-003',
      adrId: '0003',
      version: 1,
      title: '[SAMPLE] Payment transaction records follow the approved retention policy',
      status: 'Approved',
      date: '2026-02-20',
      createdAt: '2026-02-20T14:00:00Z',
      updatedAt: '2026-02-20T14:00:00Z',
      statement:
        'Payment transaction records in ledger-service must be retained immutably for 7 years and must never be hard-deleted or truncated by automated TTL purge jobs.',
      rationale:
        'Financial auditability and statutory chargeback/tax regulations require append-only ledger retention for 7 years before encrypted cold archival.',
      tags: ['sample', 'payments', 'ledger', 'retention', 'compliance'],
      scope: 'component',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'org',
      owner: '@liam-patel',
      deciders: ['@liam-patel', '@maya-chen'],
      consulted: [],
      informed: ['@alex-dev'],
      approvers: ['@liam-patel', '@maya-chen'],
      supersedes: [],
      relatesTo: ['DEC-001'],
      conflictsWith: [],
      affects: [
        { type: 'entity', pattern: 'svc:ledger-service', negate: false },
        { type: 'path', pattern: 'services/ledger/**', negate: false },
      ],
      constraints: [
        {
          id: 'forbid-ttl-purge-transaction-records',
          polarity: 'forbid',
          targetKind: 'practice',
          pattern: 'ttl-purge',
          terms: ['ttl purge', 'hard-delete transactions', 'truncate ledger', '30-day purge'],
          quote:
            'Payment transaction records in ledger-service must be retained immutably for 7 years and must never be hard-deleted or truncated by automated TTL purge jobs.',
          recommendation:
            'Partition ledger tables by month and archive partitions older than 7 years to immutable cold storage instead of deleting rows.',
        },
      ],
      sourceUrl: '#sample/decisions/DEC-003',
      sourceLabel: 'SAMPLE Architecture Register · DEC-003',
      reviewBy: '2027-02-20',
      complianceControls: ['PCI-DSS-10.7', 'SOX-404'],
      provenance: { authoredBy: 'human', ratifiedBy: '@liam-patel' },
      review: {
        tier: 'arb',
        quorum: 2,
        approvals: ['@liam-patel', '@maya-chen'],
        objections: [],
        decidedAt: '2026-02-20T14:00:00Z',
      },
      isSample: true,
    },
  ];

  const nodes: readonly GraphNode[] = [
    {
      id: 'DEC-000',
      type: 'decision',
      name: 'DEC-000',
      aliases: ['Early MySQL prototype'],
      isSample: true,
    },
    {
      id: 'DEC-001',
      type: 'decision',
      name: 'DEC-001',
      aliases: ['PostgreSQL payment database'],
      isSample: true,
    },
    {
      id: 'DEC-002',
      type: 'decision',
      name: 'DEC-002',
      aliases: ['No Redis external dependency in payments'],
      isSample: true,
    },
    {
      id: 'DEC-003',
      type: 'decision',
      name: 'DEC-003',
      aliases: ['Payment transaction retention policy'],
      isSample: true,
    },
    {
      id: 'svc:checkout-payment-orchestrator',
      type: 'component',
      name: 'checkout-payment-orchestrator',
      aliases: [
        'checkout payment orchestrator',
        'checkout-orchestrator',
        'payment orchestrator',
        'checkout service',
      ],
      pathPrefixes: ['services/checkout-orchestrator'],
      projectKeys: ['PAY'],
      owners: ['@maya-chen'],
      production: true,
      isSample: true,
    },
    {
      id: 'svc:payment-processing-service',
      type: 'service',
      name: 'payment-processing-service',
      aliases: [
        'payment processing service',
        'payment-processor',
        'payment processor',
        'payment service',
        'payment services',
        'payments service',
        'payment architecture',
      ],
      pathPrefixes: ['services/payment-processing'],
      projectKeys: ['PAY'],
      owners: ['@maya-chen'],
      securitySurface: true,
      regulated: true,
      production: true,
      isSample: true,
    },
    {
      id: 'svc:ledger-service',
      type: 'service',
      name: 'ledger-service',
      aliases: ['ledger service', 'payment ledger'],
      pathPrefixes: ['services/ledger'],
      projectKeys: ['PAY'],
      owners: ['@liam-patel'],
      securitySurface: true,
      regulated: true,
      production: true,
      isSample: true,
    },
    {
      id: 'repo:payments-monorepo',
      type: 'repo',
      name: 'payments-monorepo',
      aliases: ['payments repo'],
      owners: ['@maya-chen', '@liam-patel'],
      production: true,
      isSample: true,
    },
    {
      id: 'pkg:pg',
      type: 'package',
      name: 'pg',
      aliases: ['postgresql', 'node-postgres'],
      isSample: true,
    },
    {
      id: 'pkg:redis',
      type: 'package',
      name: 'redis',
      aliases: ['ioredis'],
      isSample: true,
    },
  ];

  const edges: readonly GraphEdge[] = [
    // Dependent component -> payment-processing-service -> ledger-service
    {
      id: 'svc:checkout-payment-orchestrator|depends_on|svc:payment-processing-service',
      from: 'svc:checkout-payment-orchestrator',
      type: 'depends_on',
      to: 'svc:payment-processing-service',
      note: 'Checkout orchestrator invokes payment-processing-service synchronously for authorization.',
      isSample: true,
    },
    {
      id: 'svc:payment-processing-service|depends_on|svc:ledger-service',
      from: 'svc:payment-processing-service',
      type: 'depends_on',
      to: 'svc:ledger-service',
      note: 'Payment processing service records double-entry settlements in ledger-service.',
      isSample: true,
    },
    {
      id: 'svc:payment-processing-service|depends_on|pkg:pg',
      from: 'svc:payment-processing-service',
      type: 'depends_on',
      to: 'pkg:pg',
      isSample: true,
    },
    {
      id: 'svc:ledger-service|depends_on|pkg:pg',
      from: 'svc:ledger-service',
      type: 'depends_on',
      to: 'pkg:pg',
      isSample: true,
    },
    {
      id: 'repo:payments-monorepo|owns|svc:payment-processing-service',
      from: 'repo:payments-monorepo',
      type: 'owns',
      to: 'svc:payment-processing-service',
      isSample: true,
    },
    {
      id: 'repo:payments-monorepo|owns|svc:ledger-service',
      from: 'repo:payments-monorepo',
      type: 'owns',
      to: 'svc:ledger-service',
      isSample: true,
    },
    // Governance edges
    {
      id: 'svc:payment-processing-service|governed_by|DEC-001',
      from: 'svc:payment-processing-service',
      type: 'governed_by',
      to: 'DEC-001',
      propagation: 'both',
      isSample: true,
    },
    {
      id: 'svc:ledger-service|governed_by|DEC-001',
      from: 'svc:ledger-service',
      type: 'governed_by',
      to: 'DEC-001',
      propagation: 'both',
      isSample: true,
    },
    {
      id: 'svc:payment-processing-service|governed_by|DEC-002',
      from: 'svc:payment-processing-service',
      type: 'governed_by',
      to: 'DEC-002',
      propagation: 'both',
      isSample: true,
    },
    {
      id: 'svc:ledger-service|governed_by|DEC-002',
      from: 'svc:ledger-service',
      type: 'governed_by',
      to: 'DEC-002',
      propagation: 'both',
      isSample: true,
    },
    {
      id: 'svc:ledger-service|governed_by|DEC-003',
      from: 'svc:ledger-service',
      type: 'governed_by',
      to: 'DEC-003',
      propagation: 'both',
      isSample: true,
    },
  ];

  // Section 5 Demo Cases (a)-(e)
  const directRedisIssue: ChangeSubject = {
    id: 'ISSUE:PAY-101',
    kind: 'jira_issue',
    title: 'Introduce Redis caching into the payment processing service',
    description:
      '[SAMPLE] Add a Redis cluster client to payment-processing-service to cache card BIN and idempotency lookups during authorization.',
    status: 'open',
    projectKey: 'PAY',
    componentNames: ['payment-processing-service'],
    author: '@alex-dev',
    createdAt: '2026-12-11T10:00:00Z',
    isSample: true,
  };

  const transitiveDependentIssue: ChangeSubject = {
    id: 'ISSUE:PAY-102',
    kind: 'jira_issue',
    title: 'Introduce Redis response cache in checkout-payment-orchestrator',
    description:
      '[SAMPLE] Cache authorization state in Redis inside checkout-payment-orchestrator before calling downstream payment flows.',
    status: 'open',
    projectKey: 'PAY',
    componentNames: ['checkout-payment-orchestrator'],
    author: '@alex-dev',
    createdAt: '2026-12-11T10:05:00Z',
    isSample: true,
  };

  const transitiveLedgerRetentionIssue: ChangeSubject = {
    id: 'ISSUE:PAY-103',
    kind: 'jira_issue',
    title: 'Add 30-day purge job in payment-processing-service to truncate ledger entries',
    description:
      '[SAMPLE] Schedule an automated TTL purge from payment-processing-service against downstream settlement records.',
    status: 'open',
    projectKey: 'PAY',
    componentNames: ['payment-processing-service'],
    author: '@alex-dev',
    createdAt: '2026-12-11T10:10:00Z',
    isSample: true,
  };

  const removeRedisAlignedIssue: ChangeSubject = {
    id: 'ISSUE:PAY-104',
    kind: 'jira_issue',
    title: 'Remove Redis prototype client from payment-processing-service',
    description:
      '[SAMPLE] Decommission and remove the experimental Redis dependency from payment-processing-service and use PostgreSQL read-through queries.',
    status: 'open',
    projectKey: 'PAY',
    componentNames: ['payment-processing-service'],
    author: '@alex-dev',
    createdAt: '2026-12-11T10:15:00Z',
    isSample: true,
  };

  const addRedisPackageDiff: ChangeSubject = {
    id: 'DIFF:PR-201',
    kind: 'unified_diff',
    title: '[SAMPLE PR] feat(payments): wire redis cache client in payment-processing',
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
      'diff --git a/services/payment-processing/src/cache.ts b/services/payment-processing/src/cache.ts',
      '--- /dev/null',
      '+++ b/services/payment-processing/src/cache.ts',
      '@@ -0,0 +1,3 @@',
      '+// @adr DEC-001',
      '+import { createClient } from "redis";',
      '+export const redisClient = createClient();',
    ].join('\n'),
    author: '@alex-dev',
    createdAt: '2026-12-11T10:20:00Z',
    isSample: true,
  };

  // Case (e): Proposed decision contradicting DEC-002 (evaluated by Gate B Pass 0)
  const contradictingDecisionProposal: DecisionRecord = {
    id: 'DEC-004',
    adrId: '0004',
    version: 1,
    title: '[SAMPLE] Adopt Redis for low-latency payment authorization caching',
    status: 'Proposed',
    date: '2026-12-11',
    createdAt: '2026-12-11T11:00:00Z',
    updatedAt: '2026-12-11T11:00:00Z',
    statement:
      'Introduce Redis as an approved external cache dependency across payment-processing-service to accelerate BIN lookups.',
    rationale: 'Reduce p99 PostgreSQL read load during flash-sale traffic spikes.',
    tags: ['sample', 'payments', 'redis', 'caching'],
    scope: 'component',
    domain: 'payments',
    reversibility: 'one-way-door',
    blastRadius: 'cross-team',
    owner: '@alex-dev',
    deciders: ['@maya-chen'],
    consulted: ['@liam-patel'],
    informed: [],
    approvers: ['@maya-chen', '@liam-patel'],
    supersedes: [],
    relatesTo: ['DEC-002'],
    conflictsWith: [],
    affects: [
      { type: 'entity', pattern: 'svc:payment-processing-service', negate: false },
      { type: 'path', pattern: 'services/payment-processing/**', negate: false },
      { type: 'package', pattern: 'redis', negate: false },
    ],
    constraints: [
      {
        id: 'require-redis-cache-client',
        polarity: 'require',
        targetKind: 'package',
        pattern: 'redis',
        terms: ['redis'],
        quote:
          'Introduce Redis as an approved external cache dependency across payment-processing-service.',
        recommendation: 'Use the standard `redis` v4 client.',
      },
    ],
    sourceUrl: '#sample/decisions/DEC-004',
    sourceLabel: 'SAMPLE Proposal · DEC-004',
    complianceControls: ['PCI-DSS-3.2'],
    provenance: { authoredBy: 'human' },
    review: {
      tier: 'arb',
      quorum: 2,
      approvals: [],
      objections: [],
      queuedAt: '2026-12-11T11:00:00Z',
      slaDays: 5,
    },
    isSample: true,
  };

  // Hypothetical superseding decision for What-If simulation on DEC-002
  const hypotheticalSupersedingDecision: DecisionRecord = {
    ...contradictingDecisionProposal,
    id: 'DEC-005',
    adrId: '0005',
    title: '[SAMPLE] Allow isolated non-PCI Redis read-through cache for BIN metadata',
    supersedes: ['DEC-002'],
    statement:
      'Supersedes DEC-002: Payment services may introduce an isolated, non-PCI Redis cluster strictly for public card BIN metadata read-through caching.',
  };

  return {
    label: 'SAMPLE',
    principals,
    decisions,
    nodes,
    edges,
    demoSubjects: {
      directRedisIssue,
      transitiveDependentIssue,
      transitiveLedgerRetentionIssue,
      removeRedisAlignedIssue,
      addRedisPackageDiff,
    },
    contradictingDecisionProposal,
    hypotheticalSupersedingDecision,
  };
}
