import { describe, it, expect } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';
import {
  ARCHON_PR_REPORT_MARKER,
  evaluatePullRequestChange,
  exportGovernanceSnapshotBundle,
  parseGovernanceSnapshotBundle,
} from '../src/pr/bitbucket-pr.js';

describe('Phase 2: Bitbucket PR Diff Checks & Governance Snapshot Portability', () => {
  it('flags a PR adding ioredis to payment-processing-service via DEC-002 without blocking merge', () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:seed', '2026-12-01T00:00:00Z');

    const unifiedDiff = [
      'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
      '--- a/services/payment-processing/package.json',
      '+++ b/services/payment-processing/package.json',
      '@@ -10,6 +10,7 @@',
      '   "dependencies": {',
      '     "pg": "^8.13.0",',
      '+    "ioredis": "^5.4.1"',
      '   }',
    ].join('\n');

    const result = evaluatePullRequestChange(store, {
      prId: 42,
      title: 'feat(payments): add ioredis client for session lookup',
      description: 'Switches payment-processing-service cache helper to ioredis.',
      repositorySlug: 'payment-processing-service',
      sourceBranch: 'feat/ioredis-cache',
      destinationBranch: 'main',
      author: 'dev@example.com',
      unifiedDiff,
      snapshotSource: '.archon-deciso/governance.json',
      nowIso: '2026-12-13T12:00:00Z',
    });

    expect(result.evaluation.overallVerdict).toBe('CONFIRMED_VIOLATION');
    expect(result.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');

    const dec002Finding = result.evaluation.findings.find((f) => f.decisionId === 'DEC-002');
    expect(dec002Finding).toBeDefined();
    expect(dec002Finding?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(dec002Finding?.subjectExcerpt).toContain('ioredis');

    // Merge check MUST stay advisory-only (never block merging)
    expect(result.advisoryMergeCheck.success).toBe(true);
    expect(result.advisoryMergeCheck.advisoryOnly).toBe(true);
    expect(result.advisoryMergeCheck.verdict).toBe('CONFIRMED_VIOLATION');
    expect(result.advisoryMergeCheck.citedDecisionIds).toContain('DEC-002');
    expect(result.advisoryMergeCheck.message.toLowerCase()).toContain('advisory only');
    expect(result.advisoryMergeCheck.message).toContain('DEC-002');

    // PR Markdown report contains marker, verdict, DEC-002, and evidence
    expect(result.markdownReport).toContain(ARCHON_PR_REPORT_MARKER);
    expect(result.markdownReport).toContain('Advisory Only — Merge Not Blocked');
    expect(result.markdownReport).toContain('DEC-002');
    expect(result.markdownReport).toContain('ioredis');
  });

  it('classifies removing ioredis as ALIGNED', () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:seed', '2026-12-01T00:00:00Z');

    const unifiedDiff = [
      'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
      '--- a/services/payment-processing/package.json',
      '+++ b/services/payment-processing/package.json',
      '@@ -10,7 +10,6 @@',
      '   "dependencies": {',
      '     "pg": "^8.13.0",',
      '-    "ioredis": "^5.4.1"',
      '   }',
    ].join('\n');

    const result = evaluatePullRequestChange(store, {
      prId: 43,
      title: 'chore(payments): remove ioredis dependency',
      repositorySlug: 'payment-processing-service',
      unifiedDiff,
      nowIso: '2026-12-13T12:10:00Z',
    });

    expect(result.evaluation.overallVerdict).toBe('ALIGNED');
    expect(result.advisoryMergeCheck.success).toBe(true);
    expect(result.advisoryMergeCheck.verdict).toBe('ALIGNED');
  });

  it('exports verifiable SHA-256 governance snapshot bundle and detects newly approved decisions in isolated PR evaluation', async () => {
    const jiraStore = new GovernanceEngineStore();
    jiraStore.loadSampleData('system:seed', '2026-12-01T00:00:00Z');

    const proposal = await jiraStore.proposeDecision({
      title: 'Forbid memcached in checkout-service',
      summary: 'Checkout service must not introduce memcached.',
      domain: 'platform',
      reversibility: 'two-way-door',
      blastRadius: 'team',
      owner: 'acc-alice',
      proposedBy: 'acc-alice',
      approvers: ['acc-bob'],
      affectedServices: ['checkout-service'],
      affectedPaths: ['services/checkout/**'],
      affects: [],
      constraints: [
        {
          id: 'C-MEMCACHED',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'memcached',
          terms: ['memcached'],
          quote: 'Checkout service must not introduce memcached.',
          recommendation: 'Use database-backed idempotency state.',
        },
      ],
    });
    await jiraStore.approveDecision(proposal.id, 'acc-bob');

    const bundle = exportGovernanceSnapshotBundle(jiraStore, 'acc-alice', '2026-12-13T12:20:00Z');
    const verified = parseGovernanceSnapshotBundle(JSON.stringify(bundle));

    // Hydrate an isolated Bitbucket-side GovernanceEngineStore
    const bitbucketStore = new GovernanceEngineStore({
      principals: verified.principals,
      decisions: verified.decisions,
      nodes: verified.nodes,
      edges: verified.edges,
    });

    const prCheck = evaluatePullRequestChange(bitbucketStore, {
      prId: 88,
      title: 'feat(checkout): add memcached dependency',
      repositorySlug: 'checkout-service',
      unifiedDiff: [
        'diff --git a/services/checkout/package.json b/services/checkout/package.json',
        '--- a/services/checkout/package.json',
        '+++ b/services/checkout/package.json',
        '@@ -4,3 +4,4 @@',
        '   "dependencies": {',
        '+    "memcached": "^2.2.2"',
        '   }',
      ].join('\n'),
    });

    expect(prCheck.evaluation.overallVerdict).toBe('CONFIRMED_VIOLATION');
    expect(prCheck.evaluation.findings.some((f) => f.decisionId === proposal.id)).toBe(true);
    expect(prCheck.advisoryMergeCheck.success).toBe(true);

    // Tampered snapshot rejects checksum verification
    expect(() =>
      parseGovernanceSnapshotBundle({
        ...bundle,
        exportedBy: 'tampered-actor',
      }),
    ).toThrow(/checksum mismatch/i);
  });
});
