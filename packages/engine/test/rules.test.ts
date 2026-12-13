import { describe, it, expect } from 'vitest';
import { matchPathPattern, matchPackagePattern } from '@adrkit/core';
import { evaluateAffectsScope, evaluateDecisionConstraints } from '../src/rules/evaluate-constraints.js';
import type { DecisionRecord, DecisionConstraint, ExtractedDependencyChange, ResolvedSubjectTarget, DecisionStatus } from '../src/model/types.js';

function createTestDecision(overrides: Partial<DecisionRecord> = {}): DecisionRecord {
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
    review: { tier: 'arb', quorum: 1, approvals: ['@test'], objections: [], decidedAt: now },
    isSample: true,
    ...overrides,
  };
}

describe('evaluateAffectsScope', () => {
  it('should match path glob pattern', () => {
    const decision = createTestDecision({
      affects: [{ type: 'path', pattern: 'services/payment*/**', negate: false }],
    });
    const result = evaluateAffectsScope(decision, ['services/payment-processing/src/cache.ts'], [], []);
    expect(result.inScope).toBe(true);
    expect(result.firedMatchers.length).toBe(1);
    expect(result.firedMatchers[0]!.type).toBe('path');
  });

  it('should not match negated path glob', () => {
    const decision = createTestDecision({
      affects: [{ type: 'path', pattern: 'services/payment*/**', negate: true }],
    });
    const result = evaluateAffectsScope(decision, ['services/payment-processing/src/cache.ts'], [], []);
    expect(result.inScope).toBe(false);
  });

  it('should match package pattern', () => {
    const decision = createTestDecision({
      affects: [{ type: 'package', pattern: 'redis', negate: false }],
    });
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'redis', version: '4.6.0', rawSpec: '^4.6.0', intent: 'introduce', sourceFile: 'package.json', excerpt: 'redis' },
    ];
    const result = evaluateAffectsScope(decision, [], depChanges, []);
    expect(result.inScope).toBe(true);
    expect(result.firedMatchers[0]!.type).toBe('package');
  });

  it('should match entity pattern', () => {
    const decision = createTestDecision({
      affects: [{ type: 'entity', pattern: 'svc:payment-processing', negate: false }],
    });
    const targets: ResolvedSubjectTarget[] = [
      { nodeId: 'svc:payment-processing', nodeName: 'payment-processing', nodeType: 'service', matchedVia: 'component_field', evidence: 'component' },
    ];
    const result = evaluateAffectsScope(decision, [], [], targets);
    expect(result.inScope).toBe(true);
    expect(result.firedMatchers[0]!.type).toBe('entity');
  });

  it('should exclude when any negate matcher matches', () => {
    const decision = createTestDecision({
      affects: [
        { type: 'path', pattern: 'services/**', negate: false },
        { type: 'path', pattern: 'services/payment*/**', negate: true },
      ],
    });
    const result = evaluateAffectsScope(decision, ['services/payment-processing/src/cache.ts'], [], []);
    expect(result.inScope).toBe(false);
  });
});

describe('evaluateDecisionConstraints - polarity and direction awareness', () => {
  const baseDecision = createTestDecision({
    constraints: [
      {
        id: 'forbid-redis',
        polarity: 'forbid',
        targetKind: 'package',
        pattern: 'redis',
        terms: ['redis', 'ioredis'],
        quote: 'Must not introduce Redis',
        recommendation: 'Use PostgreSQL',
      },
      {
        id: 'require-pg',
        polarity: 'require',
        targetKind: 'technology',
        pattern: 'pg',
        terms: ['postgresql', 'postgres', 'pg'],
        quote: 'Must use PostgreSQL',
        recommendation: 'Use pg pool',
      },
      {
        id: 'forbid-ttl-purge',
        polarity: 'forbid',
        targetKind: 'practice',
        pattern: 'ttl-purge',
        terms: ['ttl purge', 'hard-delete', 'truncate ledger'],
        quote: 'Must not purge transactions',
        recommendation: 'Archive instead',
      },
    ],
  });

  const textSources = ['Introduce redis caching', 'Remove redis dependency', 'Upgrade pg version'];

  it('should detect CONFIRMED_VIOLATION for forbid + introduce on direct target', () => {
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'redis', version: '4.6.0', rawSpec: '^4.6.0', intent: 'introduce', sourceFile: 'package.json', excerpt: '+ "redis": "^4.6.0"' },
    ];
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: true,
      changedFiles: [],
      depChanges,
      textSources,
    });
    const redisResult = results.find(r => r.constraint.id === 'forbid-redis');
    expect(redisResult).toBeDefined();
    expect(redisResult?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(redisResult?.confidence).toBe('deterministic');
    expect(redisResult?.detectedIntent).toBe('introduce');
    expect(redisResult?.isStructuredDiffEvidence).toBe(true);
  });

  it('should detect ALIGNED for forbid + remove on direct target', () => {
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'redis', version: '4.6.0', rawSpec: '^4.6.0', intent: 'remove', sourceFile: 'package.json', excerpt: '- "redis": "^4.6.0"' },
    ];
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: true,
      changedFiles: [],
      depChanges,
      textSources: ['Remove redis dependency'],
    });
    const redisResult = results.find(r => r.constraint.id === 'forbid-redis');
    expect(redisResult).toBeDefined();
    expect(redisResult?.verdict).toBe('ALIGNED');
    expect(redisResult?.detectedIntent).toBe('remove');
  });

  it('should detect POTENTIAL_CONFLICT for forbid + introduce on indirect target', () => {
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'redis', version: '4.6.0', rawSpec: '^4.6.0', intent: 'introduce', sourceFile: 'package.json', excerpt: '+ "redis": "^4.6.0"' },
    ];
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: false, // Indirect via graph
      changedFiles: [],
      depChanges,
      textSources,
    });
    const redisResult = results.find(r => r.constraint.id === 'forbid-redis');
    expect(redisResult).toBeDefined();
    expect(redisResult?.verdict).toBe('POTENTIAL_CONFLICT');
    expect(redisResult?.confidence).toBe('structural');
  });

  it('should detect CONFIRMED_VIOLATION for require + remove on direct target', () => {
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'pg', version: '8.13.0', rawSpec: '^8.13.0', intent: 'remove', sourceFile: 'package.json', excerpt: '- "pg": "^8.13.0"' },
    ];
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: true,
      changedFiles: [],
      depChanges,
      textSources: ['Remove pg dependency'],
    });
    const pgResult = results.find(r => r.constraint.id === 'require-pg');
    expect(pgResult).toBeDefined();
    expect(pgResult?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(pgResult?.detectedIntent).toBe('remove');
  });

  it('should detect ALIGNED for require + introduce on direct target', () => {
    const depChanges: ExtractedDependencyChange[] = [
      { name: 'pg', version: '8.13.0', rawSpec: '^8.13.0', intent: 'introduce', sourceFile: 'package.json', excerpt: '+ "pg": "^8.13.0"' },
    ];
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: true,
      changedFiles: [],
      depChanges,
      textSources: ['Add pg dependency'],
    });
    const pgResult = results.find(r => r.constraint.id === 'require-pg');
    expect(pgResult).toBeDefined();
    expect(pgResult?.verdict).toBe('ALIGNED');
    expect(pgResult?.detectedIntent).toBe('introduce');
  });

  it('should detect POTENTIAL_CONFLICT for practice constraint with text match', () => {
    const results = evaluateDecisionConstraints({
      decision: baseDecision,
      isDirectTarget: true,
      changedFiles: ['services/ledger/src/purge.ts'],
      depChanges: [],
      textSources: ['Schedule automated TTL-based truncate ledger for transactions'],
    });
    const purgeResult = results.find(r => r.constraint.id === 'forbid-ttl-purge');
    expect(purgeResult).toBeDefined();
    expect(purgeResult?.verdict).toBe('POTENTIAL_CONFLICT');
  });
});

describe('@adrkit/core matchers parity', () => {
  describe('matchPathPattern', () => {
    it('should match simple glob', () => {
      const result = matchPathPattern('services/**', ['services/payment/src/index.ts']);
      expect(result.matched).toBe(true);
    });

    it('should match nested paths', () => {
      const result = matchPathPattern('services/payment/**', ['services/payment/processing/src/cache.ts']);
      expect(result.matched).toBe(true);
    });

    it('should not match outside glob', () => {
      const result = matchPathPattern('services/payment/**', ['services/checkout/src/index.ts']);
      expect(result.matched).toBe(false);
    });

    it('should match exact file', () => {
      const result = matchPathPattern('package.json', ['package.json']);
      expect(result.matched).toBe(true);
    });
  });

  describe('matchPackagePattern', () => {
    it('should match exact package name', () => {
      const result = matchPackagePattern('redis', [{ name: 'redis', version: '4.6.0' }]);
      expect(result.matched).toBe(true);
    });

    it('should match with semver range', () => {
      const result = matchPackagePattern('redis@>=4', [{ name: 'redis', version: '4.6.0' }]);
      expect(result.matched).toBe(true);
    });

    it('should not match version outside range', () => {
      const result = matchPackagePattern('redis@>=5', [{ name: 'redis', version: '4.6.0' }]);
      expect(result.matched).toBe(false);
    });

    it('should match scoped package', () => {
      const result = matchPackagePattern('@scope/redis', [{ name: '@scope/redis', version: '1.0.0' }]);
      expect(result.matched).toBe(true);
    });
  });
});