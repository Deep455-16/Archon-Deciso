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

import { handler, runExceptionExpirySweep } from '../resolvers/index';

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

const TITLE_FRAGMENT = 'kafkaesque';
const asText = (v: unknown) => JSON.stringify(v ?? null).toLowerCase();

describe('Per-decision visibility, enforced in the backend (real resolver + stateful KVS)', () => {
  beforeEach(() => {
    kvsState.map.clear();
    kvsState.getDelayMs = 0;
  });

  const decisionPayload = {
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

  async function createApproved(extra: Record<string, unknown> = {}): Promise<string> {
    const proposed = (await callResolver(
      'proposeDecision',
      { ...decisionPayload, ...extra },
      'acc-proposer',
    )) as { decision: { id: string } };
    const id = proposed.decision.id;
    await callResolver('approveDecision', { decisionId: id }, 'acc-reviewer-1');
    return id;
  }

  it('restricted decision: visible to the audience, owner, approver; hidden from everyone else on every read path', async () => {
    const id = await createApproved({ visibleTo: ['acc-requester'] });

    for (const who of ['acc-proposer', 'acc-reviewer-1', 'acc-requester']) {
      const list = (await callResolver('getDecisions', {}, who)) as Array<{ id: string; isRestricted: boolean }>;
      expect(list.find((d) => d.id === id)?.isRestricted, who).toBe(true);
    }

    // Outsider, and an unauthenticated caller (fail closed) see nothing, on every read resolver.
    for (const who of ['acc-stranger', undefined]) {
      const label = who ?? 'unauthenticated';
      const reads: Array<[string, Record<string, unknown>]> = [
        ['getDecisions', {}],
        ['getDashboardOverview', {}],
        ['getGraph', {}],
        ['getDriftRecords', {}],
        ['getExceptions', {}],
        ['getAuditLedger', {}],
        ['getDecisionsHistory', {}],
        ['exportGovernanceSnapshot', {}],
        ['investigateQuery', { query: 'Can we introduce a new message broker into payment-processing-service?' }],
        ['previewChangeImpact', { title: 'Introduce kafkaesque-broker', description: 'add kafkaesque-broker to payments', componentNames: ['payment-processing-service'] }],
      ];
      for (const [fn, payload] of reads) {
        const out = await callResolver(fn, payload, who);
        const text = asText(out);
        expect(text.includes(id.toLowerCase()), `${fn} leaked id to ${label}`).toBe(false);
        expect(text.includes(TITLE_FRAGMENT), `${fn} leaked title/text to ${label}`).toBe(false);
      }
      await expect(callResolver('getDecisionDetail', { decisionId: id }, who)).rejects.toThrow(/not found/i);
    }
  });

  it('change checks still ENFORCE a restricted decision but the outsider only sees a generic notice', async () => {
    const id = await createApproved({ visibleTo: ['acc-requester'] });

    const asOutsider = (await callResolver('evaluateIssueGateA', { issueKey: 'ENGS-900' }, 'acc-stranger')) as {
      effectiveVerdict: string;
      classifications: Array<{ verdict: string; decisionId: string }>;
    };
    expect(['CONFIRMED_VIOLATION', 'POTENTIAL_CONFLICT']).toContain(asOutsider.effectiveVerdict);
    expect(asOutsider.classifications.some((c) => c.decisionId === 'RESTRICTED')).toBe(true);
    const text = asText(asOutsider);
    expect(text).not.toContain(id.toLowerCase());
    expect(text).not.toContain('use aws sqs');

    // Same check by someone allowed to see it shows the real decision.
    const asAllowed = (await callResolver('evaluateIssueGateA', { issueKey: 'ENGS-900' }, 'acc-requester')) as {
      classifications: Array<{ decisionId: string }>;
    };
    expect(asAllowed.classifications.some((c) => c.decisionId === id)).toBe(true);
  });

  it('outsiders cannot act on a restricted decision (request exception / what-if) and cannot confirm it exists', async () => {
    const id = await createApproved({ visibleTo: ['acc-requester'] });
    await expect(
      callResolver('requestException', { decisionId: id, subjectId: 'ENGS-900', reason: 'please let me through', requestedDays: 3 }, 'acc-stranger'),
    ).rejects.toThrow(/not found/i);
    await expect(
      callResolver('simulateWhatIf', { proposal: { decisionId: id, action: 'remove', summary: 'drop it' } }, 'acc-stranger'),
    ).rejects.toThrow(/not found/i);
  });

  it('control: an unrestricted decision (no visibleTo) stays visible to everyone on the site', async () => {
    const id = await createApproved();
    const list = (await callResolver('getDecisions', {}, 'acc-stranger')) as Array<{ id: string; isRestricted: boolean }>;
    expect(list.find((d) => d.id === id)?.isRestricted).toBe(false);
  });

  it('a restricted decision always includes owner, proposer and approvers in its audience', async () => {
    const id = await createApproved({ visibleTo: ['acc-requester'] });
    const detail = (await callResolver('getDecisionDetail', { decisionId: id }, 'acc-reviewer-1')) as {
      decision: { visibleTo: string[] };
    };
    expect(detail.decision.visibleTo).toEqual(
      expect.arrayContaining(['acc-requester', 'acc-proposer', 'acc-reviewer-1']),
    );
  });

  it('only stakeholders can object: an unrelated site user cannot stall a decision', async () => {
    const proposed = (await callResolver('proposeDecision', decisionPayload, 'acc-proposer')) as {
      decision: { id: string };
    };
    await expect(
      callResolver('objectDecision', { decisionId: proposed.decision.id, reason: 'drive-by objection' }, 'acc-stranger'),
    ).rejects.toThrow(/not authorized to object/i);
    await expect(
      callResolver('objectDecision', { decisionId: proposed.decision.id, reason: 'genuine concern from approver' }, 'acc-reviewer-1'),
    ).resolves.toMatchObject({ success: true });
  });

  it('investigations are private to their creator (no cross-user read, run or delete)', async () => {
    const inv = (await callResolver('createInvestigation', { title: 'Mine' }, 'acc-reviewer-1')) as { id: string };
    expect(((await callResolver('listInvestigations', {}, 'acc-reviewer-1')) as unknown[]).length).toBe(1);
    expect((await callResolver('listInvestigations', {}, 'acc-stranger')) as unknown[]).toEqual([]);
    await expect(
      callResolver('runInvestigationTurn', { investigationId: inv.id, query: 'anything about payments' }, 'acc-stranger'),
    ).rejects.toThrow(/Investigation not found/);
    const del = (await callResolver('deleteInvestigation', { investigationId: inv.id }, 'acc-stranger')) as { deleted: boolean };
    expect(del.deleted).toBe(false);
    expect(((await callResolver('listInvestigations', {}, 'acc-reviewer-1')) as unknown[]).length).toBe(1);
    await expect(callResolver('listInvestigations', {}, undefined)).rejects.toThrow(/Unauthorized/);
  });

  it('scheduled expiry sweep: expires elapsed exceptions, audits it, writes nothing when nothing is due', async () => {
    const id = await createApproved();
    const req = (await callResolver(
      'requestException',
      { decisionId: id, subjectId: 'ENGS-900', reason: 'Temporary migration window', requestedDays: 2 },
      'acc-requester',
    )) as { id: string };
    await callResolver('approveException', { exceptionId: req.id }, 'acc-reviewer-1');

    const before = [...kvsState.map.keys()].filter((k) => k.startsWith('org:')).sort().join('|');
    const quiet = await runExceptionExpirySweep(new Date().toISOString());
    expect(quiet).toEqual({ success: true, expired: 0, reevaluated: 0 });
    expect([...kvsState.map.keys()].filter((k) => k.startsWith('org:')).sort().join('|')).toBe(before);

    const later = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const swept = await runExceptionExpirySweep(later);
    expect(swept.expired).toBe(1);

    const exceptions = (await callResolver('getExceptions', {}, 'acc-reviewer-1')) as Array<{ id: string; status: string }>;
    expect(exceptions.find((e) => e.id === req.id)?.status).toBe('expired');
    const ledger = (await callResolver('getAuditLedger', { decisionId: id }, 'acc-reviewer-1')) as Array<{ action: string; actor: string }>;
    expect(ledger.some((e) => e.action === 'exception.expired' && e.actor === 'system:scheduled-expiry-sweep')).toBe(true);

    expect((await runExceptionExpirySweep(later)).expired).toBe(0); // idempotent
  });
});
