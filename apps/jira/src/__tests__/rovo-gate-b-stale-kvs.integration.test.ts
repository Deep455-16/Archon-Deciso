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

function makeJiraResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({
      requestJira: vi.fn(async () => makeJiraResponse(404, {})),
    }),
    asUser: () => ({
      requestJira: vi.fn(async () => makeJiraResponse(404, {})),
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
}));

import {
  GovernanceEngineStore,
  type DecisionRecord,
  type GateBEvaluationResult,
} from '@decision-intelligence/engine';
import { handler } from '../resolvers/index';
import { getRevision, saveStore } from '../resolvers/jira-store';
import { askDecision } from '../rovo/actions';

const OWNER_ID = '712020:11111111-aaaa-4bbb-8ccc-000000000001';
const REVIEWER_ID = '712020:22222222-aaaa-4bbb-8ccc-000000000002';
const OUTSIDER_ID = '712020:99999999-aaaa-4bbb-8ccc-000000000009';

async function callResolver(
  functionKey: string,
  payload: Record<string, unknown>,
  accountId: string,
): Promise<unknown> {
  return handler(
    {
      call: { functionKey, payload },
      context: { accountId },
    },
    { principal: { accountId } },
  );
}

describe('Rovo askDecision & resolvers with stale pre-303a209 Gate B cache in KVS', () => {
  beforeEach(async () => {
    kvsState.map.clear();

    const dec001: DecisionRecord = {
      id: 'DEC-001',
      adrId: '0001',
      version: 2,
      title: 'Decision-1',
      status: 'In Review',
      date: '2026-12-14',
      createdAt: '2026-12-14T09:00:00Z',
      updatedAt: '2026-12-14T10:00:00Z',
      statement: 'Payment ledger services must use PostgreSQL and never MongoDB.',
      rationale: 'Preserve ACID guarantees.',
      tags: ['payments'],
      scope: 'component',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      owner: OWNER_ID,
      proposedBy: OWNER_ID,
      deciders: [REVIEWER_ID],
      consulted: [],
      informed: [],
      approvers: [REVIEWER_ID],
      supersedes: [],
      relatesTo: [],
      conflictsWith: [],
      affects: [{ type: 'entity', pattern: 'svc:ledger-service', negate: false }],
      constraints: [
        {
          id: 'C-PG',
          polarity: 'forbid',
          targetKind: 'technology',
          pattern: 'mongodb',
          terms: ['mongodb'],
          quote: 'Never introduce MongoDB.',
          recommendation: 'Use PostgreSQL.',
        },
      ],
      sourceUrl: '#decisions/DEC-001',
      sourceLabel: 'Archon-Deciso Register · DEC-001',
      complianceControls: [],
      provenance: { authoredBy: 'human' },
      review: {
        tier: 'arb',
        quorum: 1,
        queuedAt: '2026-12-14T09:00:00Z',
        slaDays: 5,
        approvals: [],
        objections: [
          {
            id: 'OBJ-1',
            by: REVIEWER_ID,
            summary: 'Clarify failover SLA first',
            createdAt: '2026-12-14T10:00:00Z',
            resolved: false,
          },
        ],
      },
      isSample: false,
    };

    const staleGateB: GateBEvaluationResult = {
      proposalDecisionId: 'DEC-001',
      proposalAdrId: '0001',
      evaluatedDate: '2026-12-14',
      report: {
        rubricVersion: 'pass0-v1',
        proposalPath: 'kvs/decisions/0001.md',
        outcome: 'returned',
        results: [
          {
            rule: 'schema-valid',
            status: 'fail',
            severity: 'error',
            reason: 'schema-valid.contract-error',
            findings: [
              {
                reason: 'schema-valid.contract-error',
                message: 'deciders.0: Expected @handle, team:slug, or an email address',
                recordPath: 'kvs/decisions/0001.md',
              },
            ],
          },
        ],
        routing: {
          escalate: false,
          reasons: [],
          evidenceStatus: [],
          target: { kind: 'not-required', code: 'route.target.not-required' },
        },
      } as unknown as GateBEvaluationResult['report'],
      patch: {
        deterministicFindings: [
          {
            rule: 'schema-valid',
            severity: 'error',
            message: 'deciders.0: Expected @handle, team:slug, or an email address',
          },
        ],
        escalate: false,
        escalationReasons: [],
      },
      contradictedDecisionIds: [],
      escalate: false,
      escalationReasons: [],
      routeTarget: { kind: 'not-required', code: 'route.target.not-required' },
      canProceedWithoutEscalation: false,
      summary: 'Gate B Pass 0 (pass0-v1): outcome=returned · failed rules=[schema-valid (error)]',
    };

    const seededStore = new GovernanceEngineStore({
      principals: [
        { id: OWNER_ID, displayName: 'Owner', kind: 'human', active: true },
        { id: REVIEWER_ID, displayName: 'Reviewer', kind: 'human', active: true },
        { id: OUTSIDER_ID, displayName: 'Outsider', kind: 'human', active: true },
      ],
      decisions: [dec001],
      nodes: [
        {
          id: 'svc:ledger-service',
          type: 'service',
          name: 'ledger-service',
          aliases: [],
          production: true,
          isSample: false,
        },
      ],
      gateBEvaluations: { 'DEC-001': staleGateB },
      ledger: [],
    });

    await saveStore(seededStore, 'connected');
  });

  it('askDecision, getDecisionDetail, and getDecisionsHistory heal stale Gate B without mutating KVS, IDs, or OBJ-1', async () => {
    const revBefore = await getRevision('connected');

    const rovoRes = (await askDecision(
      { decisionId: 'DEC-001' },
      { principal: { accountId: OWNER_ID } },
    )) as {
      found: boolean;
      decision: DecisionRecord;
      latestGateB: GateBEvaluationResult | null;
    };

    expect(rovoRes.found).toBe(true);
    expect(rovoRes.latestGateB).not.toBeNull();
    expect(rovoRes.latestGateB!.report.outcome).toBe('ok');
    expect(
      rovoRes.latestGateB!.report.results.find((r) => r.rule === 'schema-valid')?.status,
    ).toBe('pass');
    expect(rovoRes.latestGateB!.routeTarget).toMatchObject({
      kind: 'resolved',
      human: REVIEWER_ID,
    });
    expect(rovoRes.latestGateB!.report.routing.target).toMatchObject({
      kind: 'resolved',
      human: REVIEWER_ID,
    });
    const gateBJson = JSON.stringify(rovoRes.latestGateB);
    expect(gateBJson).not.toContain('Expected @handle');
    expect(gateBJson).not.toContain('@acct-');

    // Read-only GET must not write to KVS or alter DEC-001 / OBJ-1
    expect(await getRevision('connected')).toBe(revBefore);
    expect(rovoRes.decision.owner).toBe(OWNER_ID);
    expect(rovoRes.decision.deciders).toEqual([REVIEWER_ID]);
    expect(rovoRes.decision.review.objections[0]?.id).toBe('OBJ-1');
    expect(rovoRes.decision.review.objections[0]?.resolved).toBe(false);

    // UI resolvers also return healed Gate B without stale schema error
    const detailRes = (await callResolver(
      'getDecisionDetail',
      { decisionId: 'DEC-001', mode: 'connected' },
      OWNER_ID,
    )) as { gateB: GateBEvaluationResult | null };
    expect(detailRes.gateB?.report.outcome).toBe('ok');
    expect(JSON.stringify(detailRes.gateB)).not.toContain('Expected @handle');
    expect(JSON.stringify(detailRes.gateB)).not.toContain('@acct-');

    const historyRes = (await callResolver('getDecisionsHistory', {}, OWNER_ID)) as Array<{
      id: string;
      gateBSummary: { escalate: boolean; summary: string } | null;
    }>;
    const dec001History = historyRes.find((h) => h.id === 'DEC-001');
    expect(dec001History?.gateBSummary?.summary).toContain('outcome=ok');
    expect(dec001History?.gateBSummary?.summary).not.toContain('schema-valid');
    expect(dec001History?.gateBSummary?.summary).not.toContain('@acct-');
  });

  it('enforces self-approval block, outsider block, and unresolved OBJ-1 blocking ratification even at 1/1 quorum', async () => {
    await expect(
      callResolver('approveDecision', { decisionId: 'DEC-001', mode: 'connected' }, OWNER_ID),
    ).rejects.toThrow(/self-approval|not an active authorized/i);

    await expect(
      callResolver('approveDecision', { decisionId: 'DEC-001', mode: 'connected' }, OUTSIDER_ID),
    ).rejects.toThrow(/not an active authorized reviewer/i);

    const voteRes = (await callResolver(
      'approveDecision',
      { decisionId: 'DEC-001', mode: 'connected' },
      REVIEWER_ID,
    )) as {
      ratified: boolean;
      decision: {
        status: string;
        review: { approvals: string[]; quorum: number; objections: Array<{ id: string; resolved: boolean }> };
      };
    };

    expect(voteRes.decision.review.approvals).toEqual([REVIEWER_ID]);
    expect(voteRes.decision.review.quorum).toBe(1);
    expect(voteRes.ratified).toBe(false);
    expect(voteRes.decision.status).toBe('In Review');
    expect(voteRes.decision.review.objections[0]).toMatchObject({ id: 'OBJ-1', resolved: false });
  });
});
