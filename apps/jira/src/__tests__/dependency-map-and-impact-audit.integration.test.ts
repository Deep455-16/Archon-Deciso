import { describe, it, expect, beforeEach, vi } from 'vitest';

const kvsState = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
}));

const jiraMock = vi.hoisted(() => ({
  projects: [] as Array<{ id: string; key: string; name: string }>,
  componentsByProject: new Map<string, Array<{ id: string; name: string }>>(),
  issues: [] as Array<Record<string, unknown>>,
  capturedJql: [] as string[],
  searchHandler: null as null | ((jql: string) => { status: number; body: unknown }),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      const val = kvsState.map.get(key);
      return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
    }),
    set: vi.fn(
      async (key: string, value: unknown, options?: { keyPolicy?: string; ttl?: unknown }) => {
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

const jiraUsers: Record<string, { accountId: string; displayName: string }> = {
  'acc-proposer': { accountId: 'acc-proposer', displayName: 'Alice Proposer' },
  'acc-reviewer-1': { accountId: 'acc-reviewer-1', displayName: 'Bob Reviewer' },
  'acc-reviewer-2': { accountId: 'acc-reviewer-2', displayName: 'Carol Security' },
  'acc-requester': { accountId: 'acc-requester', displayName: 'Eve Engineer' },
  'acc-stranger': { accountId: 'acc-stranger', displayName: 'Dave Outsider' },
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
  if (path.includes('/rest/api/3/project/search')) {
    return makeJiraResponse(200, { values: jiraMock.projects });
  }
  if (path.includes('/components')) {
    const key = path.split('/rest/api/3/project/')[1]?.split('/')[0] ?? '';
    return makeJiraResponse(200, jiraMock.componentsByProject.get(key) ?? []);
  }
  if (path.includes('/rest/api/3/search/jql') || path.includes('/rest/api/3/search?')) {
    const match = path.match(/[?&]jql=([^&]*)/);
    const jql = match?.[1] ? decodeURIComponent(match[1]) : '';
    jiraMock.capturedJql.push(jql);
    if (jiraMock.searchHandler) {
      const custom = jiraMock.searchHandler(jql);
      return makeJiraResponse(custom.status, custom.body);
    }
    return makeJiraResponse(200, { issues: jiraMock.issues });
  }
  if (path.includes('/rest/api/3/issue/')) {
    const key = path.split('/rest/api/3/issue/')[1]?.split('?')[0] ?? '';
    const issue = jiraMock.issues.find((i) => i['key'] === key);
    return issue
      ? makeJiraResponse(200, issue)
      : makeJiraResponse(404, { errorMessages: [`Issue ${key} not found`] });
  }
  return makeJiraResponse(404, { errorMessages: ['Not found'] });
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
import { ensureBoundedJql, quoteJqlValue, sanitizeUserJqlFilter } from '../resolvers/jira-store';
import { askImpact } from '../rovo/actions';

async function callResolver(
  functionKey: string,
  payload: Record<string, unknown>,
  principalAccountId?: string,
): Promise<unknown> {
  return handler(
    { call: { functionKey, payload }, context: {} },
    principalAccountId ? { principal: { accountId: principalAccountId } } : {},
  );
}

describe('P0.1 Jira JQL Sync Regression & Additional Phase Dependency Map / Impact Audit', () => {
  beforeEach(() => {
    kvsState.map.clear();
    jiraMock.projects = [];
    jiraMock.componentsByProject.clear();
    jiraMock.issues = [];
    jiraMock.capturedJql = [];
    jiraMock.searchHandler = null;
  });

  describe('P0.1 — Jira JQL Sync HTTP 400 Regressions', () => {
    it('quotes project keys colliding with JQL reserved words (IN, AS, OR)', async () => {
      jiraMock.projects = [
        { id: '1', key: 'IN', name: 'Infrastructure' },
        { id: '2', key: 'AS', name: 'Auth Services' },
        { id: '3', key: 'OR', name: 'Orders' },
      ];
      jiraMock.issues = [
        {
          key: 'IN-1',
          fields: {
            project: { key: 'IN' },
            summary: 'Update networking',
            description: { text: 'No forbidden tech' },
            issuetype: { name: 'Task' },
            status: { name: 'Open', statusCategory: { key: 'new' } },
            components: [{ name: 'edge-proxy' }],
            created: '2026-12-10T00:00:00Z',
          },
        },
      ];

      const res = (await callResolver('syncJiraWorkspaceContext', {}, 'acc-proposer')) as {
        synced: boolean;
        issuesEvaluatedCount: number;
      };
      expect(res.synced).toBe(true);
      expect(res.issuesEvaluatedCount).toBe(1);
      expect(jiraMock.capturedJql[0]).toBe('project in ("IN", "AS", "OR") ORDER BY updated DESC');
    });

    it('skips /search/jql cleanly when workspace has 0 accessible projects and no custom JQL', async () => {
      jiraMock.projects = [];
      const res = (await callResolver('syncJiraWorkspaceContext', {}, 'acc-proposer')) as {
        synced: boolean;
        issuesEvaluatedCount: number;
        evaluatedIssues: unknown[];
      };
      expect(res.synced).toBe(true);
      expect(res.issuesEvaluatedCount).toBe(0);
      expect(res.evaluatedIssues).toEqual([]);
      expect(jiraMock.capturedJql).toEqual([]);
    });

    it('sanitizes bare issue keys, bare project keys, unbounded ORDER BY, and free-text filters', () => {
      expect(quoteJqlValue('A"B\\C')).toBe('"A\\"B\\\\C"');
      expect(sanitizeUserJqlFilter('engs-30', ['ENGS'])).toBe('key = "ENGS-30"');
      expect(sanitizeUserJqlFilter('IN', ['IN', 'PAY'])).toBe('project = "IN" ORDER BY updated DESC');
      expect(ensureBoundedJql('ORDER BY updated DESC', ['ENGS'])).toBe(
        'project in ("ENGS") ORDER BY updated DESC',
      );
      expect(ensureBoundedJql('ORDER BY updated DESC', [])).toBe(
        'updated >= -365d ORDER BY updated DESC',
      );
      expect(sanitizeUserJqlFilter('redis cache', ['ENGS'])).toBe(
        'project in ("ENGS") AND text ~ "redis cache" ORDER BY updated DESC',
      );
    });

    it('surfaces Jira JSON errorMessages on HTTP 400 and never falls back to sample data', async () => {
      jiraMock.projects = [{ id: '1', key: 'ENGS', name: 'Engineering' }];
      jiraMock.searchHandler = () => ({
        status: 400,
        body: { errorMessages: ["The operator '=' is not supported by field 'project'."] },
      });

      await expect(
        callResolver('syncJiraWorkspaceContext', { jql: 'project ~ ENGS' }, 'acc-proposer'),
      ).rejects.toThrow(/The operator '=' is not supported by field 'project'/);
    });

    it('falls back per-project when batched project-in query returns HTTP 400 for one invalid/restricted project', async () => {
      jiraMock.projects = [
        { id: '1', key: 'ENGS', name: 'Engineering' },
        { id: '2', key: 'ARCH', name: 'Archived' },
      ];
      jiraMock.issues = [
        {
          key: 'ENGS-12',
          fields: {
            project: { key: 'ENGS' },
            summary: 'Refactor checkout flow',
            components: [{ name: 'checkout-service' }],
            status: { name: 'Open', statusCategory: { key: 'new' } },
            created: '2026-12-10T00:00:00Z',
          },
        },
      ];
      jiraMock.searchHandler = (jql) => {
        if (jql.includes('"ARCH"')) {
          return { status: 400, body: { errorMessages: ["The value 'ARCH' does not exist for the field 'project'."] } };
        }
        return { status: 200, body: { issues: jiraMock.issues } };
      };

      const res = (await callResolver('syncJiraWorkspaceContext', {}, 'acc-proposer')) as {
        synced: boolean;
        issuesEvaluatedCount: number;
      };
      expect(res.synced).toBe(true);
      expect(res.issuesEvaluatedCount).toBe(1);
    });
  });

  describe('Additional Phase — Dependency Map & Check Impact Accuracy & Security', () => {
    it('starts empty in Connected mode, builds real graph edges from ratified decisions & Jira issuelinks', async () => {
      const emptyGraph = (await callResolver('getGraph', {}, 'acc-proposer')) as {
        nodes: unknown[];
        edges: unknown[];
      };
      expect(emptyGraph.nodes).toEqual([]);
      expect(emptyGraph.edges).toEqual([]);

      // Sync Jira issues with explicit issuelinks to infer service depends_on edge
      jiraMock.projects = [{ id: '1', key: 'PAY', name: 'Payments' }];
      jiraMock.issues = [
        {
          key: 'PAY-1',
          fields: {
            project: { key: 'PAY' },
            summary: 'Checkout orchestrator invokes payment processor',
            components: [{ name: 'checkout-service' }],
            issuelinks: [
              {
                type: { name: 'Depends', outward: 'depends on' },
                outwardIssue: { key: 'PAY-2', fields: { summary: 'Payment API' } },
              },
            ],
            status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
            created: '2026-12-01T00:00:00Z',
          },
        },
        {
          key: 'PAY-2',
          fields: {
            project: { key: 'PAY' },
            summary: 'Payment processing service core',
            components: [{ name: 'payment-processing-service' }],
            status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
            created: '2026-12-01T00:00:00Z',
          },
        },
      ];
      await callResolver('syncJiraWorkspaceContext', {}, 'acc-proposer');

      // Propose & approve decision governing payment-processing-service
      const prop = (await callResolver(
        'proposeDecision',
        {
          title: 'Forbid Redis in payment-processing-service',
          summary: 'Payment processing service must not introduce redis or ioredis.',
          domain: 'payments',
          reversibility: 'two-way-door',
          blastRadius: 'team',
          approvers: ['acc-reviewer-1'],
          affectedServices: ['payment-processing-service'],
          affectedPaths: ['services/payment/**'],
          constraints: [
            {
              id: 'C-REDIS',
              type: 'FORBID',
              targetKind: 'package',
              terms: ['redis', 'ioredis'],
              recommendation: 'Use PostgreSQL advisory locks.',
            },
          ],
        },
        'acc-proposer',
      )) as { decision: { id: string } };
      await callResolver('approveDecision', { decisionId: prop.decision.id }, 'acc-reviewer-1');

      const graph = (await callResolver('getGraph', {}, 'acc-reviewer-1')) as {
        nodes: Array<{ id: string; type: string; dependentCount: number }>;
        edges: Array<{ source: string; target: string; type: string }>;
      };
      expect(graph.edges.some((e) => e.type === 'depends_on' && e.source === 'svc:checkout-service' && e.target === 'svc:payment-processing-service')).toBe(true);
      expect(graph.edges.some((e) => e.type === 'governed_by' && e.source === 'svc:payment-processing-service' && e.target === prop.decision.id)).toBe(true);
      expect(graph.nodes.find((n) => n.id === 'svc:payment-processing-service')?.dependentCount).toBe(1);

      // Direct vs transitive Check Impact distinction
      const direct = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Introduce ioredis cache into payment-processing-service',
          componentNames: ['payment-processing-service'],
          changedFiles: ['services/payment/cache.ts'],
        },
        'acc-reviewer-1',
      )) as {
        evaluation: { effectiveVerdict: string; confidence: string };
      };
      expect(direct.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
      expect(direct.evaluation.confidence).toBe('deterministic');

      const transitive = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Introduce redis caching in checkout-service',
          componentNames: ['checkout-service'],
        },
        'acc-reviewer-1',
      )) as {
        evaluation: {
          effectiveVerdict: string;
          confidence: string;
          classifications: Array<{ decisionId: string; graphPath?: string }>;
        };
      };
      expect(transitive.evaluation.effectiveVerdict).toBe('POTENTIAL_CONFLICT');
      expect(transitive.evaluation.confidence).toBe('structural');
      expect(transitive.evaluation.classifications[0]?.graphPath).toContain('checkout-service');
      expect(transitive.evaluation.classifications[0]?.graphPath).toContain('payment-processing-service');
    });

    it('handles overlapping decisions independently, respects removal polarity, and abstains (NOT_GOVERNED) on unrelated changes', async () => {
      const makeAndApprove = async (title: string, summary: string, terms: string[], id: string) => {
        const p = (await callResolver(
          'proposeDecision',
          {
            title,
            summary,
            domain: 'payments',
            reversibility: 'two-way-door',
            blastRadius: 'team',
            approvers: ['acc-reviewer-1'],
            affectedServices: ['payment-processing-service'],
            affectedPaths: ['services/payment/**'],
            constraints: [{ id, type: 'FORBID', targetKind: 'technology', terms, recommendation: 'Use PostgreSQL.' }],
          },
          'acc-proposer',
        )) as { decision: { id: string } };
        await callResolver('approveDecision', { decisionId: p.decision.id }, 'acc-reviewer-1');
        return p.decision.id;
      };

      const mongoId = await makeAndApprove(
        'Forbid MongoDB in payments',
        'Payment services must not introduce mongodb.',
        ['mongodb'],
        'C-MONGO',
      );
      const redisId = await makeAndApprove(
        'Forbid Redis in payments',
        'Payment services must not introduce redis.',
        ['redis'],
        'C-REDIS',
      );

      // Only Redis introduced -> flags only redisId (no false positive on mongoId)
      const onlyRedis = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Introduce redis caching layer',
          componentNames: ['payment-processing-service'],
          changedFiles: ['services/payment/cache.ts'],
        },
        'acc-reviewer-1',
      )) as { evaluation: { effectiveVerdict: string; classifications: Array<{ decisionId: string }> } };
      expect(onlyRedis.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
      expect(onlyRedis.evaluation.classifications.map((c) => c.decisionId)).toEqual([redisId]);

      // Removing Redis -> ALIGNED (not false positive)
      const removeRedis = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Remove redis dependency from payment-processing-service',
          componentNames: ['payment-processing-service'],
        },
        'acc-reviewer-1',
      )) as { evaluation: { effectiveVerdict: string } };
      expect(removeRedis.evaluation.effectiveVerdict).toBe('ALIGNED');

      // Both introduced -> flags both overlapping decisions
      const both = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Introduce mongodb and redis into payment-processing-service',
          componentNames: ['payment-processing-service'],
        },
        'acc-reviewer-1',
      )) as { evaluation: { classifications: Array<{ decisionId: string }> } };
      expect(both.evaluation.classifications.map((c) => c.decisionId).sort()).toEqual([mongoId, redisId].sort());

      // Unrelated service with missing dependencies -> NOT_GOVERNED + abstained (never claims ALIGNED / safe)
      const unrelated = (await callResolver(
        'previewChangeImpact',
        {
          title: 'Update marketing button spacing on footer component',
          componentNames: ['marketing-web'],
        },
        'acc-reviewer-1',
      )) as {
        evaluation: {
          effectiveVerdict: string;
          groundedExplanation: { abstained: boolean };
          classifications: unknown[];
        };
        downstreamDependents: unknown[];
      };
      expect(unrelated.evaluation.effectiveVerdict).toBe('NOT_GOVERNED');
      expect(unrelated.evaluation.groundedExplanation.abstained).toBe(true);
      expect(unrelated.evaluation.classifications).toEqual([]);
      expect(unrelated.downstreamDependents).toEqual([]);
    });

    it('excludes restricted decisions from Dependency Map & askImpact, redacts Check Impact, and isolates Demo Sandbox', async () => {
      const prop = (await callResolver(
        'proposeDecision',
        {
          title: 'Forbid SecretBroker in ledger-service',
          summary: 'Ledger service must not introduce secretbroker.',
          domain: 'payments',
          reversibility: 'two-way-door',
          blastRadius: 'team',
          approvers: ['acc-reviewer-1'],
          visibleTo: ['acc-requester'],
          affectedServices: ['ledger-service'],
          affectedPaths: ['services/ledger/**'],
          constraints: [
            { id: 'C-SB', type: 'FORBID', targetKind: 'technology', terms: ['secretbroker'], recommendation: 'Use internal queue.' },
          ],
        },
        'acc-proposer',
      )) as { decision: { id: string } };
      const id = prop.decision.id;
      await callResolver('approveDecision', { decisionId: id }, 'acc-reviewer-1');

      // Unauthorized user & unauthenticated caller see zero restricted decision nodes/edges in Graph & askImpact
      for (const viewer of ['acc-stranger', undefined]) {
        const graph = (await callResolver('getGraph', {}, viewer)) as { nodes: unknown[]; edges: unknown[] };
        expect(JSON.stringify(graph).toLowerCase()).not.toContain('secretbroker');
        expect(JSON.stringify(graph)).not.toContain(id);

        const impact = await askImpact(
          { target: 'ledger-service' },
          viewer ? { principal: { accountId: viewer } } : {},
        );
        expect(JSON.stringify(impact).toLowerCase()).not.toContain('secretbroker');
        expect(JSON.stringify(impact)).not.toContain(id);

        const preview = (await callResolver(
          'previewChangeImpact',
          { title: 'Introduce secretbroker into ledger-service', componentNames: ['ledger-service'] },
          viewer,
        )) as {
          evaluation: {
            effectiveVerdict: string;
            classifications: Array<{ decisionId: string }>;
            routedApprovers: unknown[];
          };
        };
        expect(preview.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
        expect(preview.evaluation.classifications[0]?.decisionId).toBe('RESTRICTED');
        expect(preview.evaluation.routedApprovers).toEqual([]);
        expect(JSON.stringify(preview).toLowerCase()).not.toContain('secretbroker');
      }

      // Demo Sandbox data never leaks into Connected graph or Check Impact
      const demoGraph = (await callResolver('getGraph', { mode: 'demo' }, 'acc-stranger')) as {
        nodes: Array<{ id: string }>;
      };
      expect(demoGraph.nodes.some((n) => n.id === 'DEC-002')).toBe(true);

      const orgGraph = (await callResolver('getGraph', { mode: 'connected' }, 'acc-stranger')) as {
        nodes: Array<{ id: string }>;
      };
      expect(orgGraph.nodes.some((n) => n.id === 'DEC-002')).toBe(false);
    });
  });
});
