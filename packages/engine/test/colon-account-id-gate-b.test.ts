import { describe, it, expect } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';
import { fromAdrIdentity, toAdrIdentity } from '../src/adrkit/gate-b.js';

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
});
