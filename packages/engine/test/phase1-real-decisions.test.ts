import { describe, it, expect } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';

describe('Phase 1: Real Decision Governance, Authorization, Gate A & Exceptions', () => {
  const proposer = 'acc-alice-proposer';
  const reviewer1 = 'acc-bob-reviewer';
  const reviewer2 = 'acc-carol-reviewer';
  const outsider = 'acc-dave-outsider';

  it('proposes a real decision in In Review state, blocks self-approval & outsiders, and ratifies on quorum', async () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:seed', '2026-12-01T00:00:00Z');

    const proposed = await store.proposeDecision({
      title: 'Forbid MongoDB in ledger-service',
      summary: 'Ledger service must use PostgreSQL and never introduce MongoDB.',
      rationale: 'Preserves strict ACID guarantees for financial ledger rows.',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: proposer,
      proposedBy: proposer,
      approvers: [reviewer1, reviewer2],
      affectedServices: ['ledger-service'],
      affectedPaths: ['services/ledger/**'],
      affects: [],
      constraints: [
        {
          id: 'C-MONGO',
          polarity: 'forbid',
          targetKind: 'technology',
          pattern: 'mongodb',
          terms: ['mongodb', 'mongoose'],
          quote: 'Ledger service must never introduce MongoDB.',
          recommendation: 'Use PostgreSQL via approved database module.',
        },
      ],
      quorum: 2,
    });

    expect(proposed.id).toMatch(/^DEC-\d{3}$/);
    expect(proposed.status).toBe('In Review');
    expect(proposed.proposedBy).toBe(proposer);
    expect(proposed.isSample).toBe(false);
    expect(store.getLatestGateB(proposed.id)).toBeDefined();

    // Unapproved decision must NOT trigger Gate A violation yet
    const preApprovalEval = store.evaluateChangeGateA(
      {
        id: 'ENGS-201',
        kind: 'jira_issue',
        title: 'Add mongoose & mongodb cache to ledger-service',
        description: 'Modifying services/ledger/store.ts',
        status: 'open',
        componentNames: ['ledger-service'],
        changedFiles: ['services/ledger/store.ts'],
        isSample: false,
      },
      outsider,
      '2026-12-10T10:00:00Z',
    );
    expect(
      preApprovalEval.findings.some((f) => f.decisionId === proposed.id),
    ).toBe(false);

    // Self-approval blocked (both when owner/proposer is omitted OR even if listed in approvers)
    await expect(store.approveDecision(proposed.id, proposer)).rejects.toThrow(
      /not an active authorized reviewer|self-approval/i,
    );

    const selfListed = await store.proposeDecision({
      title: 'Require TLS 1.3 everywhere',
      summary: 'All services must enforce TLS 1.3.',
      domain: 'security',
      reversibility: 'two-way-door',
      blastRadius: 'component',
      owner: proposer,
      proposedBy: proposer,
      approvers: [proposer, reviewer1, reviewer2],
      affectedServices: ['ledger-service'],
      affectedPaths: [],
      affects: [],
      constraints: [
        {
          id: 'C-TLS13',
          polarity: 'require',
          targetKind: 'practice',
          pattern: 'tls-1.3',
          terms: ['tls 1.3'],
          quote: 'Require TLS 1.3.',
          recommendation: 'Use TLS 1.3.',
        },
      ],
    });
    await expect(store.approveDecision(selfListed.id, proposer)).rejects.toThrow(/self-approval/i);

    // Outsider blocked
    await expect(store.approveDecision(proposed.id, outsider)).rejects.toThrow(
      /not an active authorized reviewer/i,
    );

    // Vote 1 of 2 -> remains In Review
    const vote1 = await store.approveDecision(proposed.id, reviewer1);
    expect(vote1.ratified).toBe(false);
    expect(vote1.decision.status).toBe('In Review');
    expect(vote1.decision.review.approvals).toEqual([reviewer1]);

    // Duplicate vote from reviewer1 is idempotent and does NOT count twice toward quorum
    const dupVote = await store.approveDecision(proposed.id, reviewer1);
    expect(dupVote.ratified).toBe(false);
    expect(dupVote.alreadyApproved).toBe(true);
    expect(dupVote.decision.review.approvals).toEqual([reviewer1]);

    // Vote 2 of 2 -> ratifies and activates decision + wires governed_by edge
    const vote2 = await store.approveDecision(proposed.id, reviewer2);
    expect(vote2.ratified).toBe(true);
    expect(vote2.decision.status).toBe('Approved');
    expect(vote2.decision.review.approvals).toEqual([reviewer1, reviewer2]);

    const edges = store.getGraph().listEdges();
    expect(
      edges.some((e) => e.from === 'svc:ledger-service' && e.to === proposed.id && e.type === 'governed_by'),
    ).toBe(true);

    // Gate A now enforces the newly approved decision directly AND transitively
    const postApprovalEval = store.evaluateChangeGateA(
      {
        id: 'ENGS-202',
        kind: 'jira_issue',
        title: 'Introduce mongodb driver for ledger reporting',
        description: 'Updates services/ledger/repository.ts',
        status: 'open',
        componentNames: ['payment-processing-service'], // depends_on ledger-service!
        changedFiles: ['services/ledger/repository.ts'],
        isSample: false,
      },
      outsider,
      '2026-12-10T11:00:00Z',
    );
    expect(postApprovalEval.overallVerdict).toBe('CONFIRMED_VIOLATION');
    const finding = postApprovalEval.findings.find((f) => f.decisionId === proposed.id);
    expect(finding).toBeDefined();
    expect(finding?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(finding?.graphPath?.formatted).toContain(proposed.id);
  });

  it('rejects self-approval when proposedBy differs from owner', async () => {
    const store = new GovernanceEngineStore();
    const owner = 'acc-owner';
    const actualProposer = 'acc-proposer';

    const proposed = await store.proposeDecision({
      title: 'Require mTLS between edge and billing',
      summary: 'All internal billing RPCs must require mutual TLS.',
      domain: 'security',
      reversibility: 'one-way-door',
      blastRadius: 'team',
      owner,
      proposedBy: actualProposer,
      approvers: [owner, actualProposer, reviewer1, reviewer2],
      affectedServices: ['billing-service'],
      affectedPaths: [],
      affects: [],
      constraints: [
        {
          id: 'C-MTLS',
          polarity: 'require',
          targetKind: 'practice',
          pattern: 'mtls',
          terms: ['mtls', 'tls'],
          quote: 'Require mutual TLS on billing-service.',
          recommendation: 'Enable mTLS sidecar.',
        },
      ],
    });

    await expect(store.approveDecision(proposed.id, owner)).rejects.toThrow(/self-approval/i);
    await expect(store.approveDecision(proposed.id, actualProposer)).rejects.toThrow(/self-approval/i);
  });

  it('enforces two-step exception workflow with authorization, no self-approval & Gate A waiver expiry', async () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:seed', '2026-12-01T00:00:00Z');

    // Create and approve a real decision owned by proposer, approved by reviewer1
    const dec = await store.proposeDecision({
      title: 'Forbid GraphQL Gateway v1',
      summary: 'Checkout service must not introduce graphql-v1.',
      domain: 'api',
      reversibility: 'two-way-door',
      blastRadius: 'component',
      owner: proposer,
      proposedBy: proposer,
      approvers: [reviewer1],
      affectedServices: ['checkout-service'],
      affectedPaths: [],
      affects: [],
      constraints: [
        {
          id: 'C-GQL',
          polarity: 'forbid',
          targetKind: 'technology',
          pattern: 'graphql-v1',
          terms: ['graphql-v1'],
          quote: 'Do not introduce graphql-v1 in checkout-service.',
          recommendation: 'Use federated v2 schema.',
        },
      ],
    });
    await store.approveDecision(dec.id, reviewer1);

    const subject = {
      id: 'ENGS-305',
      kind: 'jira_issue' as const,
      title: 'Temporarily introduce graphql-v1 endpoint in checkout-service',
      description: 'Migration shim in checkout-service',
      status: 'open' as const,
      componentNames: ['checkout-service'],
      changedFiles: [],
      isSample: false,
    };

    const violated = store.evaluateChangeGateA(subject, outsider, '2026-12-10T10:00:00Z');
    expect(violated.effectiveVerdict).toBe('CONFIRMED_VIOLATION');

    // Step 1: Outsider requests time-boxed exception -> starts pending (does NOT waive Gate A)
    const pendingEx = store.requestException({
      decisionId: dec.id,
      subjectId: 'ENGS-305',
      requestedBy: outsider,
      reason: 'Need 7 days to cut over client consumers.',
      requestedDays: 7,
      nowIso: '2026-12-10T10:05:00Z',
    });
    expect(pendingEx.status).toBe('pending');
    expect(
      store.evaluateChangeGateA(subject, outsider, '2026-12-10T10:06:00Z').effectiveVerdict,
    ).toBe('CONFIRMED_VIOLATION');

    // Step 2: Unauthorized / self-approval by requester blocked; proposer/owner blocked;
    // even a registered approver who requested the exception cannot self-approve
    expect(() =>
      store.approveException({ exceptionId: pendingEx.id, approvedBy: outsider }),
    ).toThrow(/unauthorized approver|self-approval/i);
    expect(() =>
      store.approveException({ exceptionId: pendingEx.id, approvedBy: outsider + '-2' }),
    ).toThrow(/unauthorized approver/i);
    expect(() =>
      store.approveException({ exceptionId: pendingEx.id, approvedBy: proposer }),
    ).toThrow(/self-approval|owner|proposer|unauthorized/i);

    const reviewerSelfReq = store.requestException({
      decisionId: dec.id,
      subjectId: 'ENGS-306',
      requestedBy: reviewer1,
      reason: 'Reviewer requests their own exception.',
      requestedDays: 5,
      nowIso: '2026-12-10T10:07:00Z',
    });
    expect(() =>
      store.approveException({ exceptionId: reviewerSelfReq.id, approvedBy: reviewer1 }),
    ).toThrow(/separation-of-duties|self-approval/i);

    // Step 3: Registered approver approves -> active -> waives effectiveVerdict
    const approved = store.approveException({
      exceptionId: pendingEx.id,
      approvedBy: reviewer1,
      note: 'Approved for 7d cutover window.',
      nowIso: '2026-12-10T10:10:00Z',
    });
    expect(approved.exception.status).toBe('active');
    expect(approved.exception.approvedBy).toBe(reviewer1);
    expect(approved.updatedEvaluation?.overallVerdict).toBe('CONFIRMED_VIOLATION');
    expect(approved.updatedEvaluation?.effectiveVerdict).toBe('ALIGNED');

    // Step 4: Expiry sweep restores CONFIRMED_VIOLATION after 8 days
    const sweep = store.sweepExceptions('2026-12-18T12:00:00Z');
    expect(sweep.newlyExpired.some((e) => e.id === pendingEx.id)).toBe(true);
    const expiredEval = store.evaluateChangeGateA(subject, outsider, '2026-12-18T12:01:00Z');
    expect(expiredEval.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
  });
});
