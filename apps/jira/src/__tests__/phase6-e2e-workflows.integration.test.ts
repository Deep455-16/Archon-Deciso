import { describe, it, expect, beforeEach, vi } from 'vitest';

const kvsState = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      const val = kvsState.map.get(key);
      return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
    }),
    set: vi.fn(
      async (
        key: string,
        value: unknown,
        options?: { keyPolicy?: string; ttl?: unknown },
      ) => {
        if (options?.keyPolicy === 'FAIL_IF_EXISTS' && kvsState.map.has(key)) {
          throw new Error(`KEY_EXISTS: ${key}`);
        }
        kvsState.map.set(key, JSON.parse(JSON.stringify(value)));
      },
    ),
    delete: vi.fn(async (key: string) => {
      kvsState.map.delete(key);
    }),
  },
}));

const jiraIssues: Record<string, Record<string, unknown>> = {
  'ENGS-901': {
    key: 'ENGS-901',
    fields: {
      summary: 'Introduce Redis session cache in payment-processing-service',
      description: 'Adds redis client into services/payment-processing/cache.ts.',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Alice Proposer' },
      labels: ['payments'],
      components: [{ name: 'payment-processing-service' }],
      created: '2026-12-12T09:00:00Z',
    },
  },
};

function makeJiraResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function mockRequestJira(routeTemplate: unknown) {
  const path = String(routeTemplate ?? '');
  if (path.includes('/rest/api/3/myself')) {
    return makeJiraResponse(200, { accountId: 'acc-alice', displayName: 'Alice Proposer' });
  }
  if (path.includes('/rest/api/3/issue/')) {
    const key = path.split('/rest/api/3/issue/')[1]?.split('?')[0] ?? '';
    const issue = jiraIssues[key];
    return issue
      ? makeJiraResponse(200, issue)
      : makeJiraResponse(404, { errorMessages: [`Not found: ${key}`] });
  }
  return makeJiraResponse(404, {});
}

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({ requestJira: vi.fn(mockRequestJira) }),
    asUser: () => ({ requestJira: vi.fn(mockRequestJira) }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
}));

import { handler } from '../resolvers/index';
import { seedSyntheticOrg } from './helpers/synthetic-org';
import {
  askDecision,
  askEvaluateProposal,
  askExceptions,
  askImpact,
  askPending,
  askPrDiff,
  askPreflight,
  askSearch,
  askTicket,
  askWhatIf,
} from '../rovo/actions';

async function callResolver(
  functionKey: string,
  payload: Record<string, unknown>,
  principalAccountId = 'acc-alice',
): Promise<unknown> {
  return handler(
    {
      call: { functionKey, payload },
      context: {},
    },
    { principal: { accountId: principalAccountId } },
  );
}

describe('Phase 6: End-to-End Workflows & 10 Rovo Action Handlers', () => {
  beforeEach(async () => {
    kvsState.map.clear();
    await seedSyntheticOrg();
  });

  it('Workflow A: creates, runs multi-turn persisted Rovo investigation with follow-up context, reloads, and deletes', async () => {
    const inv = (await callResolver('createInvestigation', {
      title: 'Payment Cache Governance Audit',
      focusService: 'payment-processing-service',
    })) as { id: string; title: string; focusService?: string; turns: unknown[] };

    expect(inv.id).toMatch(/^INV-/);
    expect(inv.focusService).toBe('payment-processing-service');
    expect(inv.turns).toHaveLength(0);

    const turn1 = (await callResolver('runInvestigationTurn', {
      investigationId: inv.id,
      query: 'What architectural decisions govern the payment service?',
    })) as {
      investigation: { id: string; turns: Array<{ id: string; result: { abstained: boolean; matchedDecisions: Array<{ id: string }> } }> };
      turn: { id: string };
    };
    expect(turn1.investigation.id).toBe(inv.id);
    expect(turn1.investigation.turns).toHaveLength(1);
    expect(turn1.investigation.turns[0]?.result.abstained).toBe(false);
    expect(
      turn1.investigation.turns[0]?.result.matchedDecisions.map((d) => d.id),
    ).toEqual(expect.arrayContaining(['DEC-001', 'DEC-002', 'DEC-003']));

    const turn2 = (await callResolver('runInvestigationTurn', {
      investigationId: inv.id,
      query: 'What happens if we introduce Redis here?',
    })) as {
      investigation: { turns: Array<{ result: { preflightEvaluation?: { effectiveVerdict: string } } }> };
    };
    expect(turn2.investigation.turns).toHaveLength(2);
    expect(turn2.investigation.turns[1]?.result.preflightEvaluation?.effectiveVerdict).toBe(
      'CONFIRMED_VIOLATION',
    );

    const listed = (await callResolver('listInvestigations', {})) as Array<{
      id: string;
      turns: unknown[];
    }>;
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(inv.id);
    expect(listed[0]?.turns).toHaveLength(2);

    const del = (await callResolver('deleteInvestigation', {
      investigationId: inv.id,
    })) as { deleted: boolean };
    expect(del.deleted).toBe(true);
    const listedAfter = (await callResolver('listInvestigations', {})) as unknown[];
    expect(listedAfter).toHaveLength(0);
  });

  it('Workflows B-E: cold-start sample subjects enable What-If simulation, real proposal governance rejects self-approval, exception enforces two-party authorization, and PR diff flags ioredis', async () => {
    // Verify cold-start bootstrapped demoSubjects exist for What-If simulation
    const sim = (await callResolver('simulateWhatIf', {
      proposal: {
        decisionId: 'DEC-002',
        action: 'remove',
        summary: 'Hypothetically archive DEC-002 to measure verdict flips',
      },
    })) as { targetDecisionId: string; flippedCount: number; totalSubjectsChecked: number };
    expect(sim.targetDecisionId).toBe('DEC-002');
    expect(sim.totalSubjectsChecked).toBeGreaterThanOrEqual(5);
    expect(sim.flippedCount).toBeGreaterThanOrEqual(1);

    // Propose decision as acc-alice, requiring acc-bob
    const proposedRes = (await callResolver(
      'proposeDecision',
      {
        title: 'Forbid Hazelcast cache in payments',
        summary: 'Payment services must not introduce hazelcast.',
        domain: 'payments',
        reversibility: 'two-way-door',
        blastRadius: 'component',
        approvers: ['acc-bob', 'acc-carol'],
        approverProfiles: [
          { accountId: 'acc-bob', displayName: 'Bob Reviewer' },
          { accountId: 'acc-carol', displayName: 'Carol Reviewer' },
        ],
        affectedServices: ['payment-processing-service'],
        affectedPaths: ['services/payment-processing/**'],
        constraints: [
          {
            id: 'C-HAZEL',
            polarity: 'forbid',
            targetKind: 'package',
            terms: ['hazelcast'],
            recommendation: 'Use PostgreSQL instead.',
          },
        ],
      },
      'acc-alice',
    )) as { decision: { id: string; status: string }; gateB: { escalatedTo: string } | null };
    expect(proposedRes.decision.id).toBe('DEC-004');
    expect(proposedRes.decision.status).toBe('In Review');
    expect(proposedRes.gateB).toBeDefined();

    // Enforce no self-approval & unauthorized blocking
    await expect(
      callResolver('approveDecision', { decisionId: proposedRes.decision.id }, 'acc-alice'),
    ).rejects.toThrow();
    await expect(
      callResolver('approveDecision', { decisionId: proposedRes.decision.id }, 'acc-outsider'),
    ).rejects.toThrow();

    // Gate B now genuinely evaluates (no schema rejection), so the derived quorum of 2 applies.
    const firstVote = (await callResolver(
      'approveDecision',
      { decisionId: proposedRes.decision.id },
      'acc-bob',
    )) as { ratified: boolean };
    expect(firstVote.ratified).toBe(false);
    const approvedRes = (await callResolver(
      'approveDecision',
      { decisionId: proposedRes.decision.id },
      'acc-carol',
    )) as { ratified: boolean; decision: { status: string } };
    expect(approvedRes.ratified).toBe(true);
    expect(approvedRes.decision.status).toBe('Approved');

    // Time-boxed exception: request as acc-alice, block self-approval & outsider, approve as registered reviewer acc-bob
    const excReq = (await callResolver(
      'requestException',
      {
        decisionId: proposedRes.decision.id,
        subjectId: 'ENGS-901',
        reason: 'Temporary migration grace period while removing Hazelcast prototype.',
        requestedDays: 7,
      },
      'acc-alice',
    )) as { id: string; status: string };
    expect(excReq.status).toBe('pending');
    await expect(
      callResolver('approveException', { exceptionId: excReq.id }, 'acc-alice'),
    ).rejects.toThrow();
    await expect(
      callResolver('approveException', { exceptionId: excReq.id }, 'acc-outsider'),
    ).rejects.toThrow();
    const excApproved = (await callResolver(
      'approveException',
      { exceptionId: excReq.id, note: 'Approved for 7-day migration.' },
      'acc-bob',
    )) as { exception: { status: string; approvedBy: string } };
    expect(excApproved.exception.status).toBe('active');
    expect(excApproved.exception.approvedBy).toBe('acc-bob');

    // Gate A on PR diff + signed snapshot export
    const prCheck = (await callResolver('evaluatePullRequestDiff', {
      prId: 77,
      repositorySlug: 'payment-processing-service',
      title: 'feat(payments): add hazelcast dependency',
      unifiedDiff: [
        'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
        '--- a/services/payment-processing/package.json',
        '+++ b/services/payment-processing/package.json',
        '@@ -1,3 +1,4 @@',
        '+    "hazelcast": "^1.0.0"',
      ].join('\n'),
    })) as {
      advisoryMergeCheck: { success: boolean; citedDecisionIds: string[] };
      evaluation: { effectiveVerdict: string };
    };
    expect(prCheck.advisoryMergeCheck.success).toBe(true);
    expect(prCheck.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(prCheck.advisoryMergeCheck.citedDecisionIds).toContain(proposedRes.decision.id);

    const exported = (await callResolver('exportGovernanceSnapshot', {})) as {
      format: string;
      checksumSha256: string;
      decisions: Array<{ id: string }>;
    };
    expect(exported.format).toBe('archon-deciso.governance-snapshot.v1');
    expect(exported.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(exported.decisions.some((d) => d.id === proposedRes.decision.id)).toBe(true);
  });

  it('Exercises all 10 Rovo action handlers directly against real persisted store state', async () => {
    const searchRes = await askSearch({ query: 'MySQL' });
    expect(searchRes.results.length + searchRes.graveyardNotices.length).toBeGreaterThan(0);

    const decRes = await askDecision({ decisionId: 'DEC-002' });
    expect(decRes.found).toBe(true);

    const ticketRes = await askTicket({ issueKey: 'ENGS-901' });
    expect(ticketRes.verdict).toBe('CONFIRMED_VIOLATION');


    const impactRes = await askImpact({ target: 'payment-processing-service' });
    expect(impactRes.inboundDependents).toContain('checkout-payment-orchestrator');
    expect(impactRes.outboundDependencies).toContain('ledger-service');
    expect(impactRes.decisions.map((d) => d.id)).toEqual(
      expect.arrayContaining(['DEC-001', 'DEC-002', 'DEC-003']),
    );

    const whatIfRes = await askWhatIf({ decisionId: 'DEC-002' });
    expect(whatIfRes).toBeDefined();

    const pendingRes = await askPending({ domain: 'payments' });
    expect(pendingRes.domain).toBe('payments');

    const preflightRes = await askPreflight({
      title: 'Introduce Redis cluster into payment-processing-service',
      service: 'payment-processing-service',
    });
    expect(preflightRes.effectiveVerdict).toBe('CONFIRMED_VIOLATION');

    const prDiffRes = await askPrDiff({
      title: 'Add ioredis to payment-processing-service',
      repositorySlug: 'payment-processing-service',
      unifiedDiff: '+ "ioredis": "^5.4.1"',
    });
    expect(prDiffRes.effectiveVerdict).toBe('CONFIRMED_VIOLATION');

    const proposalRes = await askEvaluateProposal({
      title: 'Adopt Redis cache in payment-processing-service',
      statement: 'Allow Redis cluster cache for payment lookups.',
      domain: 'payments',
      affectedServices: 'payment-processing-service',
    });
    expect(proposalRes.advisoryOnly).toBe(true);
    expect(proposalRes.gateB).toBeDefined();

    const excRes = await askExceptions({});
    expect(excRes.summary.total).toBeGreaterThanOrEqual(0);
  });
});
