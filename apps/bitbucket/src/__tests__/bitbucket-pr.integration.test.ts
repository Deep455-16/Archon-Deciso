import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ARCHON_PR_REPORT_MARKER,
  exportGovernanceSnapshotBundle,
  GovernanceEngineStore,
} from '@decision-intelligence/engine';

const mockKvs = vi.hoisted(() => new Map<string, unknown>());
const mockBitbucketState = vi.hoisted(() => ({
  comments: [] as Array<{ id: number; content: { raw: string } }>,
  postedCalls: 0,
  updatedCalls: 0,
  repoSnapshotJson: null as string | null,
  diffStatus: 200,
  prTitle: 'feat(payments): introduce ioredis for distributed locks',
  prDescription: 'Adds ioredis client into payment-processing-service.',
  prDiff: [
    'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
    '--- a/services/payment-processing/package.json',
    '+++ b/services/payment-processing/package.json',
    '@@ -8,5 +8,6 @@',
    '   "dependencies": {',
    '     "pg": "^8.13.0",',
    '+    "ioredis": "^5.4.1"',
    '   }',
  ].join('\n'),
}));

const FORGE_KVS_KEY_PATTERN = /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/;

function assertValidForgeKvsKey(key: string): void {
  if (!FORGE_KVS_KEY_PATTERN.test(key)) {
    throw new Error(`ForgeKvsAPIError: Field 'key' must match pattern: ${key}`);
  }
}

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      assertValidForgeKvsKey(key);
      return mockKvs.get(key);
    }),
    set: vi.fn(async (key: string, val: unknown) => {
      assertValidForgeKvsKey(key);
      mockKvs.set(key, val);
    }),
    delete: vi.fn(async (key: string) => {
      assertValidForgeKvsKey(key);
      mockKvs.delete(key);
    }),
  },
}));

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({
      requestBitbucket: vi.fn(
        async (
          urlTemplate: unknown,
          init?: { method?: string; body?: string },
        ): Promise<{
          ok: boolean;
          status: number;
          text?: () => Promise<string>;
          json?: () => Promise<unknown>;
        }> => {
          const url = String(urlTemplate ?? '');
          const method = init?.method ?? 'GET';

          if (url.includes('/src/') && url.endsWith('.archon-deciso/governance.json')) {
            if (!mockBitbucketState.repoSnapshotJson) {
              return { ok: false, status: 404, text: async () => '' };
            }
            return {
              ok: true,
              status: 200,
              text: async () => mockBitbucketState.repoSnapshotJson as string,
            };
          }

          if (url.endsWith('/diff')) {
            if (mockBitbucketState.diffStatus !== 200) {
              return {
                ok: false,
                status: mockBitbucketState.diffStatus,
                text: async () => 'Diff unavailable',
              };
            }
            return {
              ok: true,
              status: 200,
              text: async () => mockBitbucketState.prDiff,
            };
          }

          if (url.includes('/comments') && method === 'GET') {
            return {
              ok: true,
              status: 200,
              json: async () => ({ values: mockBitbucketState.comments }),
            };
          }

          if (url.includes('/comments/') && method === 'PUT') {
            mockBitbucketState.updatedCalls += 1;
            const id = Number(url.split('/comments/')[1]);
            const parsed = JSON.parse(init?.body ?? '{}') as { content?: { raw?: string } };
            const idx = mockBitbucketState.comments.findIndex((c) => c.id === id);
            if (idx >= 0) {
              mockBitbucketState.comments[idx] = {
                id,
                content: { raw: parsed.content?.raw ?? '' },
              };
            }
            return { ok: true, status: 200, json: async () => ({ id }) };
          }

          if (url.endsWith('/comments') && method === 'POST') {
            mockBitbucketState.postedCalls += 1;
            const parsed = JSON.parse(init?.body ?? '{}') as { content?: { raw?: string } };
            const id = mockBitbucketState.comments.length + 100;
            mockBitbucketState.comments.push({
              id,
              content: { raw: parsed.content?.raw ?? '' },
            });
            return { ok: true, status: 201, json: async () => ({ id }) };
          }

          if (/\/pullrequests\/\d+$/.test(url) && method === 'GET') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                id: 101,
                title: mockBitbucketState.prTitle,
                description: mockBitbucketState.prDescription,
                source: { branch: { name: 'feat/ioredis' } },
                destination: {
                  branch: { name: 'main' },
                  commit: { hash: 'abc1234' },
                },
                author: { display_name: 'Alex Dev' },
              }),
            };
          }

          return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
        },
      ),
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (i < values.length ? String(values[i]) : ''), ''),
}));

import { advisoryMergeCheck, prEventTrigger } from '../index';

describe('Bitbucket Forge App — Advisory Pull Request Checks (Phase 2)', () => {
  beforeEach(() => {
    mockKvs.clear();
    mockBitbucketState.comments = [];
    mockBitbucketState.postedCalls = 0;
    mockBitbucketState.updatedCalls = 0;
    mockBitbucketState.repoSnapshotJson = null;
    mockBitbucketState.diffStatus = 200;
    mockBitbucketState.prTitle = 'feat(payments): introduce ioredis for distributed locks';
    mockBitbucketState.prDescription = 'Adds ioredis client into payment-processing-service.';
    mockBitbucketState.prDiff = [
      'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
      '--- a/services/payment-processing/package.json',
      '+++ b/services/payment-processing/package.json',
      '@@ -8,5 +8,6 @@',
      '   "dependencies": {',
      '     "pg": "^8.13.0",',
      '+    "ioredis": "^5.4.1"',
      '   }',
    ].join('\n');
  });

  const baseEvent = {
    eventType: 'avi:bitbucket:created:pullrequest',
    selfGenerated: false,
    workspace: { uuid: '{ws-1}' },
    repository: { uuid: '{repo-1}', slug: 'payment-processing-service' },
    pullrequest: { id: 101 },
    actor: { accountId: 'acc-dev' },
  };

  it('flags PR adding ioredis to payment-processing-service via signed workspace KVS snapshot and posts non-blocking advisory comment', async () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:test-seed', '2026-12-01T00:00:00Z');
    mockKvs.set(
      'governance:snapshot',
      exportGovernanceSnapshotBundle(store, 'acc-admin', '2026-12-13T12:00:00Z'),
    );

    const res = await prEventTrigger(baseEvent);
    expect(res.processed).toBe(true);
    expect(res.verdict).toBe('CONFIRMED_VIOLATION');
    expect(res.commentAction).toBe('created');
    expect(mockBitbucketState.postedCalls).toBe(1);
    expect(mockBitbucketState.comments).toHaveLength(1);

    const body = mockBitbucketState.comments[0]!.content.raw;
    expect(body).toContain(ARCHON_PR_REPORT_MARKER);
    expect(body).toContain('Advisory Only — Merge Not Blocked');
    expect(body).toContain('DEC-002');
    expect(body).toContain('ioredis');

    // Merge check reports violation context while returning success: true so merge is NEVER blocked
    const check = await advisoryMergeCheck({
      workspace: { uuid: '{ws-1}' },
      repository: { uuid: '{repo-1}', slug: 'payment-processing-service' },
      pullrequest: { id: 101 },
      trigger: { type: 'on-code-pushed' },
    });
    expect(check.success).toBe(true);
    expect(check.message).toContain('Advisory only');
    expect(check.message).toContain('DEC-002');
  });

  it('updates existing advisory comment on PR update instead of duplicating, and ignores selfGenerated events', async () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:test-seed', '2026-12-01T00:00:00Z');
    mockKvs.set(
      'governance:snapshot',
      exportGovernanceSnapshotBundle(store, 'acc-admin', '2026-12-13T12:00:00Z'),
    );

    await prEventTrigger(baseEvent);
    const updated = await prEventTrigger({
      ...baseEvent,
      eventType: 'avi:bitbucket:updated:pullrequest',
    });
    expect(updated.processed).toBe(true);
    expect(updated.commentAction).toBe('updated');
    expect(mockBitbucketState.postedCalls).toBe(1);
    expect(mockBitbucketState.updatedCalls).toBe(1);
    expect(mockBitbucketState.comments).toHaveLength(1);

    const skipped = await prEventTrigger({ ...baseEvent, selfGenerated: true });
    expect(skipped.processed).toBe(false);
  });

  it('reads exported .archon-deciso/governance.json from repo to enforce real Jira decisions in Bitbucket', async () => {
    const jiraStore = new GovernanceEngineStore();
    jiraStore.loadSampleData('system:seed', '2026-12-01T00:00:00Z');
    const dec = await jiraStore.proposeDecision({
      title: 'Forbid bunyan logger in payment-processing-service',
      summary: 'Payment services must use pino and must not introduce bunyan.',
      domain: 'observability',
      reversibility: 'two-way-door',
      blastRadius: 'team',
      owner: 'acc-alice',
      proposedBy: 'acc-alice',
      approvers: ['acc-bob', 'acc-carol'],
      affectedServices: ['payment-processing-service'],
      affectedPaths: ['services/payment-processing/**'],
      affects: [],
      constraints: [
        {
          id: 'C-BUNYAN',
          polarity: 'forbid',
          targetKind: 'package',
          pattern: 'bunyan',
          terms: ['bunyan'],
          quote: 'Payment services must not introduce bunyan.',
          recommendation: 'Use pino JSON logger.',
        },
      ],
    });
    await jiraStore.approveDecision(dec.id, 'acc-bob');
    await jiraStore.approveDecision(dec.id, 'acc-carol');

    mockBitbucketState.repoSnapshotJson = JSON.stringify(
      exportGovernanceSnapshotBundle(jiraStore, 'acc-alice', '2026-12-13T15:00:00Z'),
    );
    mockBitbucketState.prTitle = 'feat(payments): switch logs to bunyan';
    mockBitbucketState.prDiff = [
      'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
      '--- a/services/payment-processing/package.json',
      '+++ b/services/payment-processing/package.json',
      '@@ -8,5 +8,6 @@',
      '   "dependencies": {',
      '+    "bunyan": "^1.8.15"',
      '   }',
    ].join('\n');

    const res = await prEventTrigger(baseEvent);
    expect(res.analysisStatus).toBe('evaluated');
    expect(res.verdict).toBe('CONFIRMED_VIOLATION');
    const body = mockBitbucketState.comments[0]!.content.raw;
    expect(body).toContain(dec.id);
    expect(body).toContain('bunyan');
    expect(body).toContain('.archon-deciso/governance.json');
  });

  it('surfaces ANALYSIS FAILED transparently (no silent SAMPLE fallback) when .archon-deciso/governance.json is corrupted', async () => {
    mockBitbucketState.repoSnapshotJson = JSON.stringify({
      format: 'archon-deciso.governance-snapshot.v1',
      decisions: [],
      sha256: 'tampered-digest',
    });

    const triggerRes = await prEventTrigger(baseEvent);
    expect(triggerRes.processed).toBe(true);
    expect(triggerRes.analysisStatus).toBe('failed');
    expect(triggerRes.commentAction).toBe('created');
    expect(mockBitbucketState.comments[0]!.content.raw).toContain('ANALYSIS FAILED');

    const check = await advisoryMergeCheck({
      workspace: { uuid: '{ws-1}' },
      repository: { uuid: '{repo-1}', slug: 'payment-processing-service' },
      pullrequest: { id: 101 },
      trigger: { type: 'on-code-pushed' },
    });
    expect(check.success).toBe(true);
    expect(check.analysisStatus).toBe('failed');
    expect(check.message).toContain('ANALYSIS FAILED');
  });

  it('surfaces ANALYSIS UNAVAILABLE transparently when Bitbucket diff endpoint returns HTTP 403', async () => {
    mockBitbucketState.diffStatus = 403;

    const triggerRes = await prEventTrigger(baseEvent);
    expect(triggerRes.processed).toBe(true);
    expect(triggerRes.analysisStatus).toBe('unavailable');
    expect(mockBitbucketState.comments[0]!.content.raw).toContain('ANALYSIS UNAVAILABLE');

    const check = await advisoryMergeCheck({
      workspace: { uuid: '{ws-1}' },
      repository: { uuid: '{repo-1}', slug: 'payment-processing-service' },
      pullrequest: { id: 101 },
      trigger: { type: 'on-code-pushed' },
    });
    expect(check.success).toBe(true);
    expect(check.analysisStatus).toBe('unavailable');
    expect(check.message).toContain('ANALYSIS UNAVAILABLE');
  });

  it('never falls back silently to SAMPLE decisions when neither .archon-deciso/governance.json nor KVS snapshot exists', async () => {
    const triggerRes = await prEventTrigger(baseEvent);
    expect(triggerRes.processed).toBe(true);
    expect(triggerRes.analysisStatus).toBe('unavailable');
    expect(triggerRes.verdict).toBeUndefined();
    expect(mockBitbucketState.comments[0]!.content.raw).toContain('ANALYSIS UNAVAILABLE');
    expect(mockBitbucketState.comments[0]!.content.raw).not.toContain('DEC-002');

    const check = await advisoryMergeCheck({
      workspace: { uuid: '{ws-1}' },
      repository: { uuid: '{repo-1}', slug: 'payment-processing-service' },
      pullrequest: { id: 101 },
      trigger: { type: 'on-code-pushed' },
    });
    expect(mockKvs.has('pr:result:repo-1:101')).toBe(true);
    expect(check.success).toBe(true);
    expect(check.analysisStatus).toBe('unavailable');
    expect(check.message).toContain('ANALYSIS UNAVAILABLE');
  });
});
