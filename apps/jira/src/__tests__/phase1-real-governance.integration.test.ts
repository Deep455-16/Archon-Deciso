import { describe, it, expect, beforeEach, vi } from 'vitest';

// In-memory stateful mock of @forge/kvs supporting FAIL_IF_EXISTS & delete for CAS testing
const kvsState = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  getDelayMs: 0,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      if (kvsState.getDelayMs > 0) {
        await new Promise((r) => setTimeout(r, kvsState.getDelayMs));
      }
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

const jiraUsers: Record<string, { accountId: string; displayName: string; emailAddress?: string }> = {
  'acc-proposer': { accountId: 'acc-proposer', displayName: 'Alice Proposer', emailAddress: 'alice@example.com' },
  'acc-reviewer-1': { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer', emailAddress: 'bob@example.com' },
  'acc-reviewer-2': { accountId: 'acc-reviewer-2', displayName: 'Carol Security', emailAddress: 'carol@example.com' },
  'acc-stranger': { accountId: 'acc-stranger', displayName: 'Dave Outsider', emailAddress: 'dave@example.com' },
  'acc-requester': { accountId: 'acc-requester', displayName: 'Eve Engineer', emailAddress: 'eve@example.com' },
};

const jiraIssues: Record<string, Record<string, unknown>> = {
  'ENGS-900': {
    key: 'ENGS-900',
    fields: {
      summary: 'Introduce Kafkaesque-Broker into payment-processing-service',
      description: 'Add kafkaesque-broker dependency in services/payment/queue.ts',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Eve Engineer' },
      labels: ['payments', 'architecture'],
      components: [{ name: 'payment-processing-service' }],
      created: '2026-12-10T09:00:00Z',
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
    return makeJiraResponse(200, jiraUsers['acc-proposer']);
  }
  if (path.includes('/rest/api/3/user/search')) {
    return makeJiraResponse(200, Object.values(jiraUsers));
  }
  if (path.includes('/rest/api/3/issue/')) {
    const key = path.split('/rest/api/3/issue/')[1]?.split('?')[0] ?? '';
    const issue = jiraIssues[key];
    return issue
      ? makeJiraResponse(200, issue)
      : makeJiraResponse(404, { errorMessages: [`Issue ${key} not found`] });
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

interface InvokeResult {
  readonly [key: string]: unknown;
}

async function callResolver(
  functionKey: string,
  payload: Record<string, unknown>,
  principalAccountId?: string,
  forgedClientContext?: Record<string, unknown>,
): Promise<unknown> {
  return handler(
    {
      call: { functionKey, payload },
      context: forgedClientContext ?? {},
    },
    principalAccountId ? { principal: { accountId: principalAccountId } } : {},
  );
}

describe('Phase 1 Backend Governance Integration (Real @forge/resolver + Stateful KVS CAS)', () => {
  beforeEach(() => {
    kvsState.map.clear();
    kvsState.getDelayMs = 0;
  });

  const baseDecisionPayload = {
    title: 'Forbid Kafkaesque-Broker in Payment Services',
    summary: 'Payment services must use approved SQS queues and must not introduce kafkaesque-broker.',
    rationale: 'Avoids unmanaged broker operational overhead.',
    domain: 'payments',
    reversibility: 'one-way-door',
    blastRadius: 'cross-team',
    approvers: ['acc-reviewer-1', 'acc-reviewer-2'],
    approverProfiles: [
      { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
      { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
    ],
    affectedServices: ['payment-processing-service'],
    affectedPaths: ['services/payment/**'],
    constraints: [
      {
        id: 'C-KAFKAESQUE',
        type: 'FORBID',
        targetKind: 'technology',
        terms: ['kafkaesque-broker'],
        recommendation: 'Use AWS SQS with existing payment adapter.',
      },
    ],
  };

  it('Test 1 & Test 2: rejects self-approval, unauthorized approvers, and forged client context', async () => {
    // Propose decision as authenticated acc-proposer
    const proposeRes = (await callResolver(
      'proposeDecision',
      baseDecisionPayload,
      'acc-proposer',
    )) as { decision: { id: string; status: string } };
    const decisionId = proposeRes.decision.id;
    expect(proposeRes.decision.status).toBe('In Review');

    // Test 1a: Proposer blocked from approving even if client payload spoofs actorId
    await expect(
      callResolver('approveDecision', { decisionId, actorId: 'acc-reviewer-1' }, 'acc-proposer'),
    ).rejects.toThrow(/not an active authorized reviewer|self-approval/i);

    // Test 1b: Even when proposer IS explicitly in approvers list, self-approval is still strictly blocked
    const selfIncluded = (await callResolver(
      'proposeDecision',
      {
        ...baseDecisionPayload,
        approvers: ['acc-proposer', 'acc-reviewer-1', 'acc-reviewer-2'],
        approverProfiles: [
          { accountId: 'acc-proposer', displayName: 'Alice Proposer' },
          { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
          { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
        ],
      },
      'acc-proposer',
    )) as { decision: { id: string } };
    await expect(
      callResolver('approveDecision', { decisionId: selfIncluded.decision.id }, 'acc-proposer'),
    ).rejects.toThrow(/self-approval/i);

    // Test 2a: Unauthorized approver rejection
    await expect(
      callResolver('approveDecision', { decisionId }, 'acc-stranger'),
    ).rejects.toThrow(/not an active authorized reviewer/i);

    // Test 2b: Forged client context without verified Forge backendRuntimePayload.principal
    await expect(
      callResolver(
        'approveDecision',
        { decisionId },
        undefined,
        { accountId: 'acc-reviewer-1' },
      ),
    ).rejects.toThrow(/Unauthorized/i);

    // Decision must remain In Review
    const listAfterRejects = (await callResolver('getDecisions', {}, 'acc-proposer')) as Array<{
      id: string;
      status: string;
    }>;
    const saved = listAfterRejects.find((d) => d.id === decisionId);
    expect(saved?.status).toBe('In Review');
  });

  it('Test 3 & Test 4: approves via registered approver, persists across invocations, and fires Gate A on Jira ticket', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      baseDecisionPayload,
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;

    // Registered approvers satisfy quorum=2 and activate decision
    const vote1 = (await callResolver(
      'approveDecision',
      { decisionId },
      'acc-reviewer-1',
    )) as { ratified: boolean; decision: { status: string; approvers: string[] } };
    expect(vote1.ratified).toBe(false);
    expect(vote1.decision.status).toBe('In Review');

    const approved = (await callResolver(
      'approveDecision',
      { decisionId },
      'acc-reviewer-2',
    )) as { ratified: boolean; decision: { status: string; approvers: string[] } };
    expect(approved.ratified).toBe(true);
    expect(approved.decision.status).toBe('Approved');

    // Test 4: Retrieve in separate invocation -> persists approvers, lifecycle status, and ledger
    const detail = (await callResolver(
      'getDecisionDetail',
      { decisionId },
      'acc-reviewer-1',
    )) as {
      decision: { id: string; status: string; approvers: string[]; isSample: boolean };
      ledgerEntries: Array<{ action: string; actor: string }>;
    };
    expect(detail.decision.status).toBe('Approved');
    expect(detail.decision.approvers).toEqual(['acc-reviewer-1', 'acc-reviewer-2']);
    expect(detail.decision.isSample).toBe(false);
    expect(detail.ledgerEntries.some((e) => e.action === 'decision.ratified')).toBe(true);

    // Test 3: Gate A detects conflict on newly approved decision with evidence
    const gateAResult = (await callResolver(
      'evaluateIssueGateA',
      { issueKey: 'ENGS-900' },
      'acc-requester',
    )) as {
      overallVerdict: string;
      effectiveVerdict: string;
      classifications: Array<{
        decisionId: string;
        verdict: string;
        graphPath?: string;
        explanation: string;
      }>;
    };
    expect(gateAResult.overallVerdict).toBe('CONFIRMED_VIOLATION');
    const finding = gateAResult.classifications.find((c) => c.decisionId === decisionId);
    expect(finding).toBeDefined();
    expect(finding?.verdict).toBe('CONFIRMED_VIOLATION');
    expect(finding?.explanation.toLowerCase()).toContain('kafkaesque-broker');
    expect(finding?.graphPath).toContain(decisionId);
  });

  it('Test 5: enforces two-step exception authorization and ignores forged payload requestedBy', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      baseDecisionPayload,
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;
    await callResolver('approveDecision', { decisionId }, 'acc-reviewer-1');
    await callResolver('approveDecision', { decisionId }, 'acc-reviewer-2');

    // Requester tries to pass a spoofed requestedBy in payload -> backend must ignore it
    const requested = (await callResolver(
      'requestException',
      {
        decisionId,
        subjectId: 'ENGS-900',
        reason: 'Temporary migration bridge while refactoring consumer',
        requestedDays: 14,
        requestedBy: 'acc-someone-else',
      },
      'acc-requester',
    )) as { id: string; requestedBy: string; status: string };

    expect(requested.requestedBy).toBe('acc-requester');
    expect(requested.status).toBe('pending');

    // Requester (non-approver) cannot approve own exception
    await expect(
      callResolver('approveException', { exceptionId: requested.id }, 'acc-requester'),
    ).rejects.toThrow(/unauthorized approver|self-approval/i);

    // Registered approver who requested their own exception is strictly blocked by no-self-approval rule
    const selfEx = (await callResolver(
      'requestException',
      {
        decisionId,
        subjectId: 'ENGS-901',
        reason: 'Approver requests temporary waiver for own ticket.',
        requestedDays: 7,
      },
      'acc-reviewer-1',
    )) as { id: string };
    await expect(
      callResolver('approveException', { exceptionId: selfEx.id }, 'acc-reviewer-1'),
    ).rejects.toThrow(/separation-of-duties|self-approval/i);

    // Non-approver stranger cannot approve exception
    await expect(
      callResolver('approveException', { exceptionId: requested.id }, 'acc-stranger'),
    ).rejects.toThrow(/unauthorized approver|not authorized/i);

    // Decision owner cannot approve exception either (separation of duties)
    await expect(
      callResolver('approveException', { exceptionId: requested.id }, 'acc-proposer'),
    ).rejects.toThrow(/owner|proposer|not authorized|self-approval/i);

    // Authorized approver approves exception
    const approvedEx = (await callResolver(
      'approveException',
      { exceptionId: requested.id, note: 'Granted 14d waiver' },
      'acc-reviewer-1',
    )) as { exception: { status: string; approvedBy: string } };
    expect(approvedEx.exception.status).toBe('active');
    expect(approvedEx.exception.approvedBy).toBe('acc-reviewer-1');

    // Gate A on ENGS-900 now reports raw CONFIRMED_VIOLATION and effective ALIGNED
    const gateAResult = (await callResolver(
      'evaluateIssueGateA',
      { issueKey: 'ENGS-900' },
      'acc-requester',
    )) as InvokeResult;
    expect(gateAResult['overallVerdict']).toBe('CONFIRMED_VIOLATION');
    expect(gateAResult['effectiveVerdict']).toBe('ALIGNED');
  });

  it('Test 6: handles concurrent approveDecision writes safely via KVS CAS retry without losing either vote', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      {
        ...baseDecisionPayload,
        approvers: ['acc-reviewer-1', 'acc-reviewer-2'],
        approverProfiles: [
          { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
          { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
        ],
        quorum: 2,
      },
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;

    // Force overlapping read-modify-write windows
    kvsState.getDelayMs = 15;

    await Promise.all([
      callResolver('approveDecision', { decisionId }, 'acc-reviewer-1'),
      callResolver('approveDecision', { decisionId }, 'acc-reviewer-2'),
    ]);

    kvsState.getDelayMs = 0;

    const overview = (await callResolver(
      'getDashboardOverview',
      {},
      'acc-proposer',
    )) as {
      decisions: Array<{
        id: string;
        status: string;
        review: { approvals: string[] };
      }>;
      ledgerVerification: { valid: boolean; checkedCount: number };
    };

    const dec = overview.decisions.find((d) => d.id === decisionId);
    expect(dec?.status).toBe('Approved');
    expect(dec?.review.approvals.sort()).toEqual(['acc-reviewer-1', 'acc-reviewer-2']);
    expect(overview.ledgerVerification.valid).toBe(true);
  });

  it('Test 7 (Phase 2): evaluates PR diff adding ioredis to payment service via DEC-002 (advisory non-blocking) & exports governance snapshot', async () => {
    const prRes = (await callResolver(
      'evaluatePullRequestDiff',
      {
        prId: 77,
        mode: 'demo',
        repositorySlug: 'payment-processing-service',
        title: 'feat(payments): introduce ioredis cache',
        unifiedDiff: [
          'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
          '--- a/services/payment-processing/package.json',
          '+++ b/services/payment-processing/package.json',
          '@@ -8,5 +8,6 @@',
          '   "dependencies": {',
          '     "pg": "^8.13.0",',
          '+    "ioredis": "^5.4.1"',
          '   }',
        ].join('\n'),
      },
      'acc-proposer',
    )) as {
      advisoryMergeCheck: { success: boolean; verdict: string; citedDecisionIds: string[]; message: string };
      markdownReport: string;
      evaluation: {
        overallVerdict: string;
        groundedExplanation: { abstained: boolean; summary: string; citedDecisionIds: string[] };
      };
    };

    expect(prRes.advisoryMergeCheck.success).toBe(true);
    expect(prRes.advisoryMergeCheck.verdict).toBe('CONFIRMED_VIOLATION');
    expect(prRes.advisoryMergeCheck.citedDecisionIds).toContain('DEC-002');
    expect(prRes.markdownReport).toContain('Advisory Only — Merge Not Blocked');
    expect(prRes.evaluation.groundedExplanation.summary).toContain('DEC-002');

    const snapshot = (await callResolver('exportGovernanceSnapshot', { mode: 'demo' }, 'acc-proposer')) as {
      format: string;
      checksumSha256: string;
      decisions: Array<{ id: string }>;
    };
    expect(snapshot.format).toBe('archon-deciso.governance-snapshot.v1');
    expect(snapshot.checksumSha256.length).toBe(64);
    expect(snapshot.decisions.some((d) => d.id === 'DEC-002')).toBe(true);
  });
  it('Test 8: one-step grantException is disabled, so a spoofed requestedBy cannot bypass separation of duties', async () => {
    await expect(
      callResolver(
        'grantException',
        {
          decisionId: 'DEC-001',
          subjectId: 'ENGS-900',
          reason: 'Trying to approve my own exception under another name',
          requestedBy: 'acc-someone-else',
          maxDays: 7,
        },
        'acc-reviewer-1',
      ),
    ).rejects.toThrow(/grantException is disabled/);
    const stored = [...kvsState.map.keys()].filter((k) => k.startsWith('org:'));
    expect(JSON.stringify(stored.map((k) => kvsState.map.get(k)))).not.toContain('acc-someone-else');
  });
});
