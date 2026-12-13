import { describe, it, expect } from 'vitest';
import { Bm25Index, tokenizeForRetrieval, retrieveGraveyardNotices } from '../src/retrieval/bm25.js';
import type { DecisionRecord, DecisionStatus } from '../src/model/types.js';

function createSampleDecisions(): DecisionRecord[] {
  const now = '2026-01-15T10:00:00Z';
  return [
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
      relatesTo: [],
      conflictsWith: [],
      affects: [],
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
      affects: [],
      constraints: [
        {
          id: 'forbid-redis',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'redis',
          terms: ['redis', 'ioredis'],
          quote: 'Must not introduce Redis.',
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
      title: 'Old rejected proposal: Use MongoDB for payments',
      status: 'Reversed',
      date: '2025-12-01',
      createdAt: now,
      updatedAt: now,
      statement: 'Use MongoDB for payment storage.',
      rationale: 'Document model fits payments.',
      tags: ['payments', 'database', 'mongodb'],
      scope: 'domain',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: '@alex-dev',
      deciders: ['@maya-chen'],
      consulted: [],
      informed: [],
      approvers: ['@maya-chen'],
      supersedes: [],
      relatesTo: [],
      conflictsWith: [],
      affects: [],
      constraints: [],
      sourceUrl: '#sample/decisions/DEC-003',
      sourceLabel: 'SAMPLE',
      complianceControls: [],
      provenance: { authoredBy: 'human' },
      review: { tier: 'arb', quorum: 1, approvals: [], objections: [], decidedAt: now },
      isSample: true,
    },
  ];
}

describe('BM25 Retrieval', () => {
  const decisions = createSampleDecisions();
  const index = new Bm25Index(decisions);

  describe('tokenizeForRetrieval', () => {
    it('should tokenize and remove stop words', () => {
      const tokens = tokenizeForRetrieval('The quick brown fox jumps over the lazy dog');
      expect(tokens).toContain('quick');
      expect(tokens).toContain('brown');
      expect(tokens).toContain('fox');
      expect(tokens).toContain('jumps');
      expect(tokens).toContain('lazy');
      expect(tokens).toContain('dog');
      expect(tokens).not.toContain('the');
      expect(tokens).not.toContain('over');
    });

    it('should handle punctuation', () => {
      const tokens = tokenizeForRetrieval('PostgreSQL, Redis, and MongoDB!');
      expect(tokens).toContain('postgresql');
      expect(tokens).toContain('redis');
      expect(tokens).toContain('mongodb');
    });

    it('should filter short tokens', () => {
      const tokens = tokenizeForRetrieval('a an is it');
      expect(tokens.length).toBe(0);
    });
  });

  describe('Bm25Index.search', () => {
    it('should find decisions matching query terms', () => {
      const results = index.search('postgresql database');
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]!.decision.id).toBe('DEC-001');
    });

    it('should find decisions by tag', () => {
      const results = index.search('redis caching');
      expect(results.length).toBeGreaterThan(0);
      expect(results[0]!.decision.id).toBe('DEC-002');
    });

    it('should rank by relevance score', () => {
      const results = index.search('payment');
      // Both DEC-001 and DEC-002 have 'payment' in title/tags
      expect(results.length).toBeGreaterThanOrEqual(2);
      // Higher score first
      expect(results[0]!.score).toBeGreaterThanOrEqual(results[1]!.score);
    });

    it('should respect status filter', () => {
      const approvedOnly = new Set<DecisionStatus>(['Approved']);
      const results = index.search('database', { statusFilter: approvedOnly });
      expect(results.every(r => r.decision.status === 'Approved')).toBe(true);
      // DEC-003 is Reversed, should not appear
      expect(results.find(r => r.decision.id === 'DEC-003')).toBeUndefined();
    });

    it('should respect limit', () => {
      const results = index.search('payment', { limit: 1 });
      expect(results.length).toBeLessThanOrEqual(1);
    });

    it('should return matched tokens', () => {
      const results = index.search('postgresql');
      expect(results[0]!.matchedTokens).toContain('postgresql');
    });

    it('should return empty for no matches', () => {
      const results = index.search('nonexistentterm');
      expect(results.length).toBe(0);
    });
  });

  describe('retrieveGraveyardNotices', () => {
    it('should only return graveyard decisions', () => {
      const notices = retrieveGraveyardNotices(decisions, 'mongodb');
      expect(notices.length).toBeGreaterThan(0);
      expect(notices.every(n => ['Reversed', 'Superseded', 'Archived'].includes(n.status))).toBe(true);
    });

    it('should include warning for superseded decisions', () => {
      // Add a superseded decision
      const baseDecision = decisions[0]!;
      const supersededDecisions: DecisionRecord[] = [...decisions, {
        id: 'DEC-004',
        adrId: '0004',
        version: baseDecision.version,
        title: baseDecision.title,
        status: 'Superseded' as DecisionStatus,
        date: baseDecision.date,
        createdAt: baseDecision.createdAt,
        updatedAt: baseDecision.updatedAt,
        statement: baseDecision.statement,
        rationale: baseDecision.rationale,
        tags: baseDecision.tags,
        scope: baseDecision.scope,
        domain: baseDecision.domain,
        reversibility: baseDecision.reversibility,
        blastRadius: baseDecision.blastRadius,
        owner: baseDecision.owner,
        deciders: baseDecision.deciders,
        consulted: baseDecision.consulted,
        informed: baseDecision.informed,
        approvers: baseDecision.approvers,
        supersedes: baseDecision.supersedes,
        relatesTo: baseDecision.relatesTo,
        conflictsWith: baseDecision.conflictsWith,
        affects: baseDecision.affects,
        constraints: baseDecision.constraints,
        sourceUrl: baseDecision.sourceUrl,
        sourceLabel: baseDecision.sourceLabel,
        complianceControls: baseDecision.complianceControls,
        provenance: baseDecision.provenance,
        review: baseDecision.review,
        isSample: baseDecision.isSample,
        supersededBy: 'DEC-005',
      }];
      const notices = retrieveGraveyardNotices(supersededDecisions, 'postgresql');
      const supersededNotice = notices.find(n => n.decisionId === 'DEC-004');
      expect(supersededNotice).toBeDefined();
      if (supersededNotice) {
        expect(supersededNotice.supersededBy).toBe('DEC-005');
        expect(supersededNotice.warning).toContain('superseded');
      }
    });

    it('should include warning for reversed decisions', () => {
      const notices = retrieveGraveyardNotices(decisions, 'mongodb');
      const reversedNotice = notices.find(n => n.decisionId === 'DEC-003');
      expect(reversedNotice).toBeDefined();
      if (reversedNotice) {
        expect(reversedNotice.warning).toContain('reversed');
      }
    });

    it('should respect minScore threshold', () => {
      const notices = retrieveGraveyardNotices(decisions, 'mongodb', 100); // Very high threshold
      expect(notices.length).toBe(0);
    });
  });
});