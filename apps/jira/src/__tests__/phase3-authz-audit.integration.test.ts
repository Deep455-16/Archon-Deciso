import { describe, it, expect, beforeEach, vi } from 'vitest';

// In-memory stateful mock of @forge/kvs supporting FAIL_IF_EXISTS & delete for CAS testing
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

const jiraUsers: Record<string, { accountId: string; displayName: string; emailAddress?: string }> = {
  'acc-proposer': { accountId: 'acc-proposer', displayName: 'Alice Proposer', emailAddress: 'alice@example.com' },
  'acc-other-owner': { accountId: 'acc-other-owner', displayName: 'Eve Owner', emailAddress: 'eve@example.com' },
  'acc-reviewer-1': { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer', emailAddress: 'bob@example.com' },
  'acc-reviewer-2': { accountId: 'acc-reviewer-2', displayName: 'Carol Security', emailAddress: 'carol@example.com' },
  'acc-stranger': { accountId: 'acc-stranger', displayName: 'Dave Outsider', emailAddress: 'dave@example.com' },
  'acc-requester': { accountId: 'acc-requester', displayName: 'Frank Engineer', emailAddress: 'frank@example.com' },
};

const jiraIssues: Record<string, Record<string, unknown>> = {
  'ENGS-900': {
    key: 'ENGS-900',
    fields: {
      summary: 'Introduce Kafkaesque-Broker into payment-processing-service',
      description: 'Add kafkaesque-broker dependency in services/payment/queue.ts',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Frank Engineer' },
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
import { askDecision, askSearch, askTicket, askWhatIf } from '../rovo/actions';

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

const baseDecisionPayload = {
  title: 'Forbid Kafkaesque-Broker in Payment Services',
  summary: 'Payment services must use approved SQS queues and must not introduce kafkaesque-broker.',
  rationale: 'Avoids unmanaged broker operational overhead.',
  domain: 'payments',
  reversibility: 'two-way-door',
  blastRadius: 'team',
  approvers: ['acc-reviewer-1'],
  approverProfiles: [{ accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' }],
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

describe('Phase 3 Pre-Hackathon Authorization & Privilege-Escalation Audit', () => {
  beforeEach(() => {
    kvsState.map.clear();
  });

  it('rejects unauthenticated, anonymous, and system-spoofed callers across all 16 requireActorId resolvers even with forged client context', async () => {
    const protectedCalls: Array<[string, Record<string, unknown>]> = [
      ['proposeDecision', baseDecisionPayload],
      ['approveDecision', { decisionId: 'DEC-001' }],
      ['rejectDecision', { decisionId: 'DEC-001', reason: 'Not approved' }],
      ['objectDecision', { decisionId: 'DEC-001', reason: 'Blocking objection' }],
      ['resolveObjection', { decisionId: 'DEC-001', objectionId: 'OBJ-1', resolutionNote: 'Resolved' }],
      ['requestException', { decisionId: 'DEC-001', subjectId: 'ENGS-900', reason: 'Valid temporary reason', requestedDays: 5 }],
      ['approveException', { exceptionId: 'EXC-0001' }],
      ['rejectException', { exceptionId: 'EXC-0001', reason: 'Denied by policy' }],
      ['revokeException', { exceptionId: 'EXC-0001', revocationReason: 'Revoked' }],
      ['extendException', { exceptionId: 'EXC-0001', extensionDays: 5 }],
      ['listInvestigations', {}],
      ['createInvestigation', { title: 'Spoofed' }],
      ['deleteInvestigation', { investigationId: 'INV-1' }],
      ['runInvestigationTurn', { query: 'payments' }],
      ['syncJiraWorkspaceContext', {}],
      ['searchJiraUsers', { query: 'bob' }],
      ['resetDemoSandbox', {}],
    ];

    const forgedContext = { accountId: 'acc-reviewer-1' };
    for (const badPrincipal of [undefined, 'anonymous', 'system:forged']) {
      for (const [fn, payload] of protectedCalls) {
        await expect(
          callResolver(fn, payload, badPrincipal, forgedContext),
          `${fn} with principal=${String(badPrincipal)}`,
        ).rejects.toThrow(/Unauthorized/i);
      }
    }
  });

  it('blocks owner-spoofing self-approval and self-rejection escalation', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      {
        ...baseDecisionPayload,
        owner: 'acc-other-owner',
        approvers: ['acc-proposer', 'acc-reviewer-1'],
        approverProfiles: [
          { accountId: 'acc-proposer', displayName: 'Alice Proposer' },
          { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
        ],
      },
      'acc-proposer',
    )) as { decision: { id: string; proposedBy: string; owner: string } };

    expect(proposed.decision.proposedBy).toBe('acc-proposer');
    expect(proposed.decision.owner).toBe('acc-other-owner');

    await expect(
      callResolver('approveDecision', { decisionId: proposed.decision.id }, 'acc-proposer'),
    ).rejects.toThrow(/Self-approval prohibited/i);

    await expect(
      callResolver(
        'rejectDecision',
        { decisionId: proposed.decision.id, reason: 'Trying to self-reject' },
        'acc-proposer',
      ),
    ).rejects.toThrow(/Self-review prohibited/i);
  });

  it('blocks unauthorized outsiders across every decision and exception governance mutation', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      baseDecisionPayload,
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;

    // Listed reviewer raises an objection so resolveObjection has a real target
    await callResolver(
      'objectDecision',
      { decisionId, reason: 'Needs security review before ratification' },
      'acc-reviewer-1',
    );

    // Outsider blocked on decision lifecycle mutations
    await expect(
      callResolver('approveDecision', { decisionId }, 'acc-stranger'),
    ).rejects.toThrow(/not an active authorized reviewer/i);
    await expect(
      callResolver('rejectDecision', { decisionId, reason: 'Unauthorized reject attempt' }, 'acc-stranger'),
    ).rejects.toThrow(/not an active authorized reviewer/i);
    await expect(
      callResolver('objectDecision', { decisionId, reason: 'Unauthorized stall objection' }, 'acc-stranger'),
    ).rejects.toThrow(/not authorized to object/i);
    await expect(
      callResolver(
        'resolveObjection',
        { decisionId, objectionId: 'OBJ-1', resolutionNote: 'Unauthorized resolution' },
        'acc-stranger',
      ),
    ).rejects.toThrow(/not authorized to resolve objections/i);

    // Resolve objection legitimately and approve decision so exception flows run
    await callResolver(
      'resolveObjection',
      { decisionId, objectionId: 'OBJ-1', resolutionNote: 'Security sign-off granted' },
      'acc-reviewer-1',
    );
    await callResolver('approveDecision', { decisionId }, 'acc-reviewer-1');

    // Request a pending exception as requester
    const pendingExc = (await callResolver(
      'requestException',
      {
        decisionId,
        subjectId: 'ENGS-900',
        reason: 'Temporary migration bridge needed',
        requestedDays: 7,
      },
      'acc-requester',
    )) as { id: string };

    // Outsider blocked on pending exception approve/reject
    await expect(
      callResolver('approveException', { exceptionId: pendingExc.id }, 'acc-stranger'),
    ).rejects.toThrow(/Unauthorized approver/i);
    await expect(
      callResolver('rejectException', { exceptionId: pendingExc.id, reason: 'Unauthorized deny' }, 'acc-stranger'),
    ).rejects.toThrow(/Unauthorized reviewer/i);

    // Legitimately approve exception, then confirm outsider cannot revoke or extend
    await callResolver('approveException', { exceptionId: pendingExc.id }, 'acc-reviewer-1');

    await expect(
      callResolver('revokeException', { exceptionId: pendingExc.id, revocationReason: 'Nope' }, 'acc-stranger'),
    ).rejects.toThrow(/not authorized to revoke/i);
    await expect(
      callResolver('extendException', { exceptionId: pendingExc.id, extensionDays: 5 }, 'acc-stranger'),
    ).rejects.toThrow(/not authorized to extend/i);
  });

  it('prevents duplicate-vote quorum bypass, enforces rejection finality, and disables grantException', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      {
        ...baseDecisionPayload,
        reversibility: 'one-way-door',
        blastRadius: 'org',
        quorum: 2,
        approvers: ['acc-reviewer-1', 'acc-reviewer-2'],
        approverProfiles: [
          { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
          { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
        ],
      },
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;

    const firstVote = (await callResolver(
      'approveDecision',
      { decisionId },
      'acc-reviewer-1',
    )) as { ratified: boolean; decision: { status: string; review: { approvals: string[] } } };
    expect(firstVote.ratified).toBe(false);
    expect(firstVote.decision.status).toBe('In Review');
    expect(firstVote.decision.review.approvals).toEqual(['acc-reviewer-1']);

    const duplicateVote = (await callResolver(
      'approveDecision',
      { decisionId },
      'acc-reviewer-1',
    )) as { ratified: boolean; alreadyApproved: boolean; decision: { status: string; review: { approvals: string[] } } };
    expect(duplicateVote.ratified).toBe(false);
    expect(duplicateVote.alreadyApproved).toBe(true);
    expect(duplicateVote.decision.status).toBe('In Review');
    expect(duplicateVote.decision.review.approvals).toEqual(['acc-reviewer-1']);

    const rejected = (await callResolver(
      'rejectDecision',
      { decisionId, reason: 'Alternative approach chosen' },
      'acc-reviewer-2',
    )) as { decision: { status: string } };
    expect(rejected.decision.status).toBe('Reversed');

    await expect(
      callResolver('approveDecision', { decisionId }, 'acc-reviewer-2'),
    ).rejects.toThrow(/cannot be approved in status "Reversed"/i);

    await expect(
      callResolver(
        'grantException',
        {
          decisionId,
          subjectId: 'ENGS-900',
          reason: 'Bypass attempt',
          requestedBy: 'acc-requester',
          maxDays: 10,
        },
        'acc-reviewer-1',
      ),
    ).rejects.toThrow(/grantException is disabled/i);
  });

  it('fails closed on Rovo actions when caller principal is missing or spoofed as system:*', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      { ...baseDecisionPayload, visibleTo: ['acc-requester'] },
      'acc-proposer',
    )) as { decision: { id: string } };
    const decisionId = proposed.decision.id;
    await callResolver('approveDecision', { decisionId }, 'acc-reviewer-1');

    for (const ctx of [{}, { principal: { accountId: 'system:rovo' } }]) {
      const searchRes = await askSearch({ query: 'kafkaesque' }, ctx);
      expect(searchRes.results).toEqual([]);

      const detailRes = await askDecision({ decisionId }, ctx);
      expect(detailRes.found).toBe(false);

      const ticketRes = await askTicket({ issueKey: 'ENGS-900' }, ctx);
      expect(ticketRes.findings.some((f) => f.decisionId === 'RESTRICTED')).toBe(true);
      expect(JSON.stringify(ticketRes).toLowerCase()).not.toContain('kafkaesque');
      expect(JSON.stringify(ticketRes)).not.toContain(decisionId);
    }
  });

  it('[REGRESSION SEC-HIGH-01] rejects one-way-door, cross-team, and org proposals when eligible approvers cannot satisfy minimum quorum of 2', async () => {
    for (const cfg of [
      { reversibility: 'one-way-door', blastRadius: 'team' },
      { reversibility: 'two-way-door', blastRadius: 'cross-team' },
      { reversibility: 'two-way-door', blastRadius: 'org' },
    ]) {
      await expect(
        callResolver(
          'proposeDecision',
          {
            ...baseDecisionPayload,
            ...cfg,
            approvers: ['acc-reviewer-1'],
            approverProfiles: [{ accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' }],
          },
          'acc-proposer',
        ),
        `${cfg.reversibility}/${cfg.blastRadius}`,
      ).rejects.toThrow(/minimum quorum of 2/i);
    }

    // Confirm no decision was persisted in KVS when proposals were rejected
    const list = (await callResolver('getDecisions', {}, 'acc-reviewer-1')) as unknown[];
    expect(list).toEqual([]);

    // Confirm Gate B rejects cleanly with 0 partial writes when 2 eligible approvers are supplied and both must sign off
    const valid = (await callResolver(
      'proposeDecision',
      {
        ...baseDecisionPayload,
        reversibility: 'one-way-door',
        blastRadius: 'org',
        approvers: ['acc-reviewer-1', 'acc-reviewer-2'],
        approverProfiles: [
          { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
          { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
        ],
      },
      'acc-proposer',
    )) as { decision: { id: string; review: { tier: string; quorum: number } } };
    expect(valid.decision.review.tier).toBe('arb');
    expect(valid.decision.review.quorum).toBe(2);

    const vote1 = (await callResolver('approveDecision', { decisionId: valid.decision.id }, 'acc-reviewer-1')) as {
      ratified: boolean;
      decision: { status: string };
    };
    expect(vote1.ratified).toBe(false);
    expect(vote1.decision.status).toBe('In Review');

    const vote2 = (await callResolver('approveDecision', { decisionId: valid.decision.id }, 'acc-reviewer-2')) as {
      ratified: boolean;
      decision: { status: string };
    };
    expect(vote2.ratified).toBe(true);
    expect(vote2.decision.status).toBe('Approved');
  });

  it('[REGRESSION SEC-MED-02] enforces integer extensionDays bounds of 1..365 in extendException', async () => {
    const proposed = (await callResolver(
      'proposeDecision',
      baseDecisionPayload,
      'acc-proposer',
    )) as { decision: { id: string } };
    await callResolver('approveDecision', { decisionId: proposed.decision.id }, 'acc-reviewer-1');

    const exc = (await callResolver(
      'requestException',
      {
        decisionId: proposed.decision.id,
        subjectId: 'ENGS-900',
        reason: 'Short term migration window',
        requestedDays: 5,
      },
      'acc-requester',
    )) as { id: string };
    const activated = (await callResolver(
      'approveException',
      { exceptionId: exc.id },
      'acc-reviewer-1',
    )) as { exception: { expiresAt: string } };
    const baseMs = Date.parse(activated.exception.expiresAt);

    for (const badDays of [5000, 366, 0, -30, 2.5, Number.NaN]) {
      await expect(
        callResolver('extendException', { exceptionId: exc.id, extensionDays: badDays }, 'acc-reviewer-1'),
        `extensionDays=${String(badDays)}`,
      ).rejects.toThrow(/integer between 1 and 365 days/i);
    }

    await expect(
      callResolver('extendException', { exceptionId: exc.id, extensionDays: 14 }, 'acc-reviewer-1'),
    ).resolves.toMatchObject({ success: true });

    const afterExtend = (await callResolver('getExceptions', {}, 'acc-reviewer-1')) as Array<{
      id: string;
      expiresAt: string;
    }>;
    const newMs = Date.parse(afterExtend.find((e) => e.id === exc.id)?.expiresAt ?? '');
    expect(newMs - baseMs).toBe(14 * 24 * 60 * 60 * 1000);
  });

  it('[REGRESSION SEC-MED-04 + P2] enforces requireActorId on resetDemoSandbox, keeps askTicket read-only, and validates askWhatIf action', async () => {
    await expect(callResolver('resetDemoSandbox', {}, undefined)).rejects.toThrow(/Unauthorized/i);
    await expect(callResolver('resetDemoSandbox', {}, 'acc-reviewer-1')).resolves.toEqual({
      reset: true,
      mode: 'demo',
    });

    const proposed = (await callResolver(
      'proposeDecision',
      { ...baseDecisionPayload, visibleTo: ['acc-requester'] },
      'acc-proposer',
    )) as { decision: { id: string } };
    await callResolver('approveDecision', { decisionId: proposed.decision.id }, 'acc-reviewer-1');

    // askTicket (declared actionVerb: GET in manifest.yml) must perform zero KVS writes
    const revBefore = (kvsState.map.get('org:head') as { rev?: number } | undefined)?.rev ?? 0;
    const ticketRes = await askTicket({ issueKey: 'ENGS-900' }, { principal: { accountId: 'acc-stranger' } });
    const revAfter = (kvsState.map.get('org:head') as { rev?: number } | undefined)?.rev ?? 0;
    expect(revAfter).toBe(revBefore);
    expect(ticketRes.findings.some((f) => f.decisionId === 'RESTRICTED')).toBe(true);

    // evaluateIssueGateA redacts restricted decisions even when caller principal is missing (viewer=null)
    const anonGateA = (await callResolver(
      'evaluateIssueGateA',
      { issueKey: 'ENGS-900' },
      undefined,
    )) as { classifications: Array<{ decisionId: string }> };
    expect(anonGateA.classifications.some((c) => c.decisionId === 'RESTRICTED')).toBe(true);
    expect(JSON.stringify(anonGateA).toLowerCase()).not.toContain('kafkaesque');

    // askWhatIf supports optional action ('remove' | 'modify' | 'introduce') and rejects invalid values
    const modifyRes = await askWhatIf(
      { decisionId: proposed.decision.id, action: 'modify', summary: 'Allow kafkaesque-broker in staging' },
      { principal: { accountId: 'acc-reviewer-1' } },
    );
    expect(modifyRes.operation).toBe('modify');
    await expect(
      askWhatIf(
        { decisionId: proposed.decision.id, action: 'destroy', summary: 'invalid' },
        { principal: { accountId: 'acc-reviewer-1' } },
      ),
    ).rejects.toThrow(/Invalid what-if action/i);
  });
});
