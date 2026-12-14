import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const kvsState = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
}));

const bridgeState = vi.hoisted(() => ({
  invoke: vi.fn(),
  rovoEnabled: false,
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: vi.fn(async (key: string) => {
      const val = kvsState.map.get(key);
      return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
    }),
    set: vi.fn(async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && kvsState.map.has(key)) {
        throw new Error(`KEY_EXISTS: ${key}`);
      }
      kvsState.map.set(key, JSON.parse(JSON.stringify(value)));
    }),
    delete: vi.fn(async (key: string) => {
      kvsState.map.delete(key);
    }),
  },
}));

vi.mock('@forge/bridge', () => ({
  invoke: (...args: unknown[]) => bridgeState.invoke(...args),
  view: {
    getContext: vi.fn(async () => ({ extension: { issue: { key: 'FIN-101' } } })),
    theme: { enable: vi.fn(async () => {}) },
  },
  rovo: {
    isEnabled: vi.fn(async () => bridgeState.rovoEnabled),
    open: vi.fn(async () => {}),
  },
}));

const connectedIssues: Record<string, Record<string, unknown>> = {
  'FIN-201': {
    key: 'FIN-201',
    fields: {
      summary: 'Introduce Redis cluster in billing-engine',
      description: 'Adds ioredis client into services/billing/cache.ts.',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Alice Architect' },
      labels: ['billing', 'cache'],
      components: [{ name: 'billing-engine' }],
      created: '2026-12-10T10:00:00Z',
    },
  },
  'FIN-202': {
    key: 'FIN-202',
    fields: {
      summary: 'Migrate core-ledger primary database from PostgreSQL to MongoDB',
      description: 'Replaces pg pooled client with mongoose document store in services/ledger/db.ts.',
      issuetype: { name: 'Task' },
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      assignee: { displayName: 'Alice Architect' },
      labels: ['database'],
      components: [{ name: 'core-ledger' }],
      created: '2026-12-10T11:00:00Z',
    },
  },
  'FIN-203': {
    key: 'FIN-203',
    fields: {
      summary: 'Add mobile-bff dependency calling billing-engine over unauthenticated plaintext endpoint',
      description: 'Uses unauthenticated plaintext fallback in services/mobile-bff/client.ts.',
      issuetype: { name: 'Story' },
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Alice Architect' },
      labels: ['auth', 'security'],
      components: [{ name: 'mobile-bff' }],
      created: '2026-12-10T12:00:00Z',
    },
  },
};

function makeJiraResp(status: number, body: unknown) {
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
    return makeJiraResp(200, { accountId: 'acc-alice', displayName: 'Alice Architect' });
  }
  if (path.includes('/rest/api/3/issue/')) {
    const key = path.split('/rest/api/3/issue/')[1]?.split('?')[0] ?? '';
    const issue = connectedIssues[key];
    return issue ? makeJiraResp(200, issue) : makeJiraResp(404, { errorMessages: ['Not found'] });
  }
  if (path.includes('/rest/api/3/project/search')) {
    return makeJiraResp(200, { values: [{ id: '10001', key: 'FIN', name: 'Financial Core' }] });
  }
  if (path.includes('/rest/api/3/project/FIN/components')) {
    return makeJiraResp(200, [
      { id: 'c1', name: 'billing-engine', description: 'Billing domain service' },
      { id: 'c2', name: 'core-ledger', description: 'ACID ledger' },
      { id: 'c3', name: 'mobile-bff', description: 'Customer BFF' },
    ]);
  }
  if (path.includes('/rest/api/3/search/jql')) {
    return makeJiraResp(200, { issues: Object.values(connectedIssues) });
  }
  return makeJiraResp(404, {});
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
import { ForgeProvider } from '../hooks/ForgeProvider';
import { ThemeProvider } from '../ui/theme/ThemeContext';
import { App } from '../ui/global-page/App';
import { DecisionsHistory } from '../ui/components/DecisionsHistory';

async function callConnected(
  functionKey: string,
  payload: Record<string, unknown> = {},
  accountId = 'acc-alice',
): Promise<unknown> {
  return handler(
    { call: { functionKey, payload }, context: {} },
    { principal: { accountId } },
  );
}

async function createAndApproveConnectedDecision(params: {
  title: string;
  summary: string;
  domain: string;
  blastRadius?: 'component' | 'team' | 'cross-team' | 'org';
  service: string;
  paths: string[];
  constraintId: string;
  terms: string[];
  polarity?: 'forbid' | 'require';
  targetKind?: 'package' | 'technology' | 'practice' | 'path';
}) {
  const proposed = (await callConnected(
    'proposeDecision',
    {
      title: params.title,
      summary: params.summary,
      domain: params.domain,
      reversibility: 'one-way-door',
      blastRadius: params.blastRadius ?? 'cross-team',
      approvers: ['acc-bob', 'acc-carol'],
      approverProfiles: [
        { accountId: 'acc-bob', displayName: 'Bob Reviewer' },
        { accountId: 'acc-carol', displayName: 'Carol Security' },
      ],
      affectedServices: [params.service],
      affectedPaths: params.paths,
      constraints: [
        {
          id: params.constraintId,
          polarity: params.polarity ?? 'forbid',
          targetKind: params.targetKind ?? 'technology',
          terms: params.terms,
          recommendation: `Follow ${params.title}`,
        },
      ],
      quorum: 2,
    },
    'acc-alice',
  )) as { decision: { id: string; status: string }; gateB: { escalated: boolean; routeTarget: unknown } };

  await callConnected('approveDecision', { decisionId: proposed.decision.id }, 'acc-bob');
  const ratified = (await callConnected(
    'approveDecision',
    { decisionId: proposed.decision.id },
    'acc-carol',
  )) as { ratified: boolean; decision: { id: string; status: string } };

  expect(ratified.ratified).toBe(true);
  expect(ratified.decision.status).toBe('Approved');
  return ratified.decision.id;
}

describe('Final Cross-Verification: Connected Scenarios, Decisions History & Defect Regressions', () => {
  beforeEach(() => {
    kvsState.map.clear();
    bridgeState.invoke.mockReset();
  });

  it('Section 3 (1-9) & Section 4: exercises connected scenarios on real org:* state & verifies Decisions History without samples', async () => {
    // Seed empty state check first (Section 4)
    const emptyHistory = (await callConnected('getDecisionsHistory')) as unknown[];
    expect(emptyHistory).toHaveLength(0);

    // Trigger Demo Sandbox to confirm Demo Sandbox never leaks into Connected Decisions History
    const demoOverview = (await callConnected('getDashboardOverview', { mode: 'demo' })) as {
      decisions: Array<{ id: string }>;
    };
    expect(demoOverview.decisions.length).toBeGreaterThanOrEqual(4);
    expect((await callConnected('getDecisionsHistory')) as unknown[]).toHaveLength(0);

    // Establish 4 Connected-mode enterprise architectural decisions (isSample: false)
    const decCache = await createAndApproveConnectedDecision({
      title: 'Forbid Redis and ioredis in billing-engine',
      summary: 'billing-engine must use PostgreSQL advisory leases instead of Redis.',
      domain: 'payments',
      service: 'billing-engine',
      paths: ['services/billing/**'],
      constraintId: 'C-ORG-REDIS',
      terms: ['redis', 'ioredis'],
      targetKind: 'package',
    });

    const decDb = await createAndApproveConnectedDecision({
      title: 'Forbid MongoDB in core-ledger',
      summary: 'core-ledger must never introduce MongoDB or mongoose.',
      domain: 'data',
      service: 'core-ledger',
      paths: ['services/ledger/**'],
      constraintId: 'C-ORG-MONGO',
      terms: ['mongodb', 'mongoose'],
    });

    const decAuth = await createAndApproveConnectedDecision({
      title: 'Forbid unauthenticated mTLS bypass in mobile-bff',
      summary: 'mobile-bff must require OAuth2 and mTLS tokens for billing calls.',
      domain: 'security',
      service: 'mobile-bff',
      paths: ['services/mobile-bff/**'],
      constraintId: 'C-ORG-MTLS',
      terms: ['unauthenticated', 'plaintext'],
    });

    // Build cross-team service graph edge: mobile-bff -> billing-engine -> core-ledger
    const inv = (await callConnected('createInvestigation', {
      title: 'Connected Enterprise Scenario Audit',
      focusService: 'billing-engine',
    })) as { id: string };

    // Sync connected Jira projects/components/issues
    const syncRes = (await callConnected('syncJiraWorkspaceContext', {})) as {
      synced: boolean;
      componentsSyncedCount: number;
      issuesEvaluatedCount: number;
      evaluatedIssues: Array<{ issueKey: string; effectiveVerdict: string }>;
    };
    expect(syncRes.synced).toBe(true);
    expect(syncRes.componentsSyncedCount).toBe(3);
    expect(syncRes.issuesEvaluatedCount).toBe(3);

    // Scenarios 1, 2, 4: Real Jira issues FIN-201, FIN-202, FIN-203 flagged with real connected decisions
    const evalFin201 = syncRes.evaluatedIssues.find((i) => i.issueKey === 'FIN-201');
    const evalFin202 = syncRes.evaluatedIssues.find((i) => i.issueKey === 'FIN-202');
    const evalFin203 = syncRes.evaluatedIssues.find((i) => i.issueKey === 'FIN-203');
    expect(evalFin201?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(evalFin202?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(evalFin203?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');

    // Scenario 3 & 6: Large multi-file PR diff covering API contract & ioredis dependency on billing-engine
    const largeDiffFiles = Array.from({ length: 12 }, (_, idx) => [
      `diff --git a/services/billing/api/v${idx + 1}-contract.ts b/services/billing/api/v${idx + 1}-contract.ts`,
      `--- a/services/billing/api/v${idx + 1}-contract.ts`,
      `+++ b/services/billing/api/v${idx + 1}-contract.ts`,
      '@@ -1,2 +1,3 @@',
      '+export const apiVersion = "breaking-v2";',
    ].join('\n')).concat([
      [
        'diff --git a/services/billing/package.json b/services/billing/package.json',
        '--- a/services/billing/package.json',
        '+++ b/services/billing/package.json',
        '@@ -4,3 +4,4 @@',
        '+    "ioredis": "^5.4.1"',
      ].join('\n'),
    ]).join('\n');

    const prCheck = (await callConnected('evaluatePullRequestDiff', {
      prId: 909,
      repositorySlug: 'billing-engine',
      title: 'feat(billing): breaking v2 API contract and ioredis cache',
      unifiedDiff: largeDiffFiles,
    })) as {
      advisoryMergeCheck: { success: boolean; advisoryOnly: boolean; citedDecisionIds: string[] };
      evaluation: { effectiveVerdict: string; changedFiles: string[] };
    };
    expect(prCheck.advisoryMergeCheck.success).toBe(true);
    expect(prCheck.advisoryMergeCheck.advisoryOnly).toBe(true);
    expect(prCheck.evaluation.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(prCheck.advisoryMergeCheck.citedDecisionIds).toContain(decCache);
    expect(prCheck.evaluation.changedFiles.length).toBeGreaterThanOrEqual(12);

    // Scenario 5 & 8: Infrastructure / Cross-team change proposal (What-If + Preflight)
    const infraTurn = (await callConnected('runInvestigationTurn', {
      investigationId: inv.id,
      query: 'We plan an infrastructure migration on billing-engine introducing Redis ElastiCache across teams',
      focusService: 'billing-engine',
    })) as {
      turn: {
        result: {
          abstained: boolean;
          taskCategory: string;
          matchedDecisions: Array<{ id: string }>;
          preflightEvaluation?: { effectiveVerdict: string };
          epistemicBreakdown: { persistedDecisions: Array<{ id: string; isSample: boolean }> };
        };
      };
    };
    expect(infraTurn.turn.result.abstained).toBe(false);
    expect(infraTurn.turn.result.matchedDecisions.map((d) => d.id)).toContain(decCache);
    expect(infraTurn.turn.result.preflightEvaluation?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(infraTurn.turn.result.epistemicBreakdown.persistedDecisions.every((d) => !d.isSample)).toBe(true);

    // Scenario 7: Conflicting architectural decision proposal (Gate B escalation + remains unapproved in review)
    const conflictingProposal = (await callConnected('proposeDecision', {
      title: 'Allow Redis cache inside billing-engine for session acceleration',
      summary: 'billing-engine may adopt redis as an optional read-through cache.',
      domain: 'payments',
      reversibility: 'one-way-door',
      blastRadius: 'cross-team',
      approvers: ['acc-bob', 'acc-carol'],
      approverProfiles: [{ accountId: 'acc-bob', displayName: 'Bob Reviewer' }],
      affectedServices: ['billing-engine'],
      affectedPaths: ['services/billing/**'],
      constraints: [
        {
          id: 'C-ORG-ALLOW-REDIS',
          polarity: 'require',
          targetKind: 'technology',
          terms: ['redis'],
          recommendation: 'Use Redis for billing sessions.',
        },
      ],
      quorum: 2,
    })) as { decision: { id: string; status: string }; gateB: { escalate: boolean } };
    expect(conflictingProposal.decision.status).toBe('In Review');

    // Scenario 9: Unseen engineering task & missing-evidence abstention
    const unseenMatched = (await callConnected('runInvestigationTurn', {
      investigationId: inv.id,
      query: 'Should billing-engine adopt a third-party GraphQL federation proxy?',
      focusService: 'billing-engine',
    })) as {
      turn: { result: { abstained: boolean; matchedDecisions: Array<{ id: string }> } };
    };
    expect(unseenMatched.turn.result.abstained).toBe(false);
    expect(unseenMatched.turn.result.matchedDecisions.map((d) => d.id)).toContain(decCache);

    const unrelatedInv = (await callConnected('createInvestigation', {
      title: 'Unrelated Domain Check',
    })) as { id: string };
    const unseenMissing = (await callConnected('runInvestigationTurn', {
      investigationId: unrelatedInv.id,
      query: 'What rules govern quantum-hologram telemetry shaders on Mars rovers?',
    })) as {
      turn: {
        result: {
          abstained: boolean;
          epistemicBreakdown: { missingEvidence: string[] };
        };
      };
    };
    expect(unseenMissing.turn.result.abstained).toBe(true);
    expect(unseenMissing.turn.result.epistemicBreakdown.missingEvidence.length).toBeGreaterThan(0);

    // Section 4: Decisions History returns ONLY real non-sample decisions ordered newest-first, linked to FIN-* & PR:909
    const history = (await callConnected('getDecisionsHistory')) as Array<{
      id: string;
      status: string;
      isSample?: boolean;
      linkedIssues: Array<{ issueKey: string; verdict: string }>;
      linkedPullRequests: Array<{ subjectId: string; verdict: string }>;
      auditHistory: unknown[];
    }>;
    expect(history).toHaveLength(4);
    expect(history.every((d) => d.isSample !== true)).toBe(true);
    const cacheEntry = history.find((d) => d.id === decCache);
    expect(cacheEntry?.status).toBe('Approved');
    expect(cacheEntry?.linkedIssues.some((i) => i.issueKey === 'FIN-201')).toBe(true);
    // Ad-hoc evaluatePullRequestDiff preview uses recordInLedger:false and does not fabricate persisted PR history
    expect(cacheEntry?.linkedPullRequests).toEqual([]);
    expect(cacheEntry?.auditHistory.length).toBeGreaterThan(0);
    const dbEntry = history.find((d) => d.id === decDb);
    expect(dbEntry?.linkedIssues.some((i) => i.issueKey === 'FIN-202')).toBe(true);
    const authEntry = history.find((d) => d.id === decAuth);
    expect(authEntry?.linkedIssues.some((i) => i.issueKey === 'FIN-203')).toBe(true);
  });

  it('Defects A, B, C regression: ApprovalCenter route works, collapsed sidebar shows icons, mode switch reloads Rovo', async () => {
    bridgeState.invoke.mockImplementation(async (fn: string, payload?: Record<string, unknown>) => {
      if (fn === 'getCurrentActor') {
        return { authenticated: true, accountId: 'acc-bob', displayName: 'Bob Reviewer' };
      }
      if (fn === 'getDashboardOverview') {
        if (payload?.['mode'] === 'demo') {
          return {
            decisions: [
              {
                id: 'DEC-002',
                title: '[SAMPLE] Forbid Redis',
                status: 'Approved',
                domain: 'payments',
                reversibility: 'one-way-door',
                blastRadius: 'cross-team',
                owner: '@maya-chen',
                createdAt: '2026-02-01T00:00:00Z',
                updatedAt: '2026-02-01T00:00:00Z',
                isSample: true,
              },
            ],
            graph: { nodes: [], edges: [] },
            driftRecords: [],
            exceptions: [],
            ledger: [],
            ledgerVerification: { valid: true, checkedCount: 0 },
            metrics: { domainCounts: {} },
          };
        }
        return {
          decisions: [
            {
              id: 'DEC-010',
              title: 'Real Connected Proposal',
              statement: 'Must review before activation.',
              status: 'In Review',
              domain: 'security',
              reversibility: 'one-way-door',
              blastRadius: 'team',
              owner: 'acc-alice',
              proposedBy: 'acc-alice',
              approvers: ['acc-bob'],
              review: { quorum: 1, approvals: [], objections: [] },
              createdAt: '2026-12-12T00:00:00Z',
              updatedAt: '2026-12-12T00:00:00Z',
              isSample: false,
            },
          ],
          graph: { nodes: [], edges: [] },
          driftRecords: [],
          exceptions: [],
          ledger: [],
          ledgerVerification: { valid: true, checkedCount: 0 },
          metrics: { domainCounts: { security: 1 } },
        };
      }
      if (fn === 'getDecisionsHistory') {
        return [
          {
            id: 'DEC-010',
            title: 'Real Connected Proposal',
            statement: 'Must review before activation.',
            status: 'In Review',
            domain: 'security',
            reversibility: 'one-way-door',
            blastRadius: 'team',
            owner: 'acc-alice',
            approvers: ['acc-bob'],
            affectedServices: ['auth-service'],
            affectedPaths: [],
            constraints: [],
            review: { quorum: 1, approvals: [], objections: [] },
            createdAt: '2026-12-12T00:00:00Z',
            updatedAt: '2026-12-12T00:00:00Z',
            isSample: false,
            linkedIssues: [],
            linkedPullRequests: [],
            gateASummary: { totalEvaluations: 0, violations: 0, conflicts: 0, aligned: 0, latestVerdict: null },
            gateBSummary: null,
            humanApprovalStatus: { quorum: 1, approvalsCount: 0, unresolvedObjections: 0 },
            exceptionsCount: 0,
            relatedInvestigations: [],
            relatedDecisions: { supersedes: [], relatesTo: [], conflictsWith: [] },
            auditHistory: [],
          },
        ];
      }
      if (fn === 'listInvestigations') {
        if (payload?.['mode'] === 'demo') {
          return [
            {
              id: 'INV-DEMO-1',
              title: '[SAMPLE] Demo Investigation Thread',
              createdBy: 'acc-bob',
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
              turns: [],
            },
          ];
        }
        return [
          {
            id: 'INV-ORG-1',
            title: 'Connected Security Investigation',
            createdBy: 'acc-bob',
            createdAt: '2026-12-12T00:00:00Z',
            updatedAt: '2026-12-12T00:00:00Z',
            turns: [],
          },
        ];
      }
      if (fn === 'approveDecision') {
        return { ratified: true };
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>,
    );

    // Defect A: Clicking "Open Approval Center" from LandingPage renders real Approval Center (not blank)
    await waitFor(() => {
      expect(screen.getByText(/Open Approval Center/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText(/Open Approval Center/i));
    await waitFor(() => {
      expect(screen.getByText(/Approval Center \(1 decisions/i)).toBeInTheDocument();
      expect(screen.getByText('Real Connected Proposal')).toBeInTheDocument();
    });

    // Clicking Approve invokes backend approveDecision
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(bridgeState.invoke).toHaveBeenCalledWith('approveDecision', { decisionId: 'DEC-010' });
    });

    // Defect B: Collapsing sidebar hides text labels while keeping accessible icon buttons in the nav rail
    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(collapseBtn);
    const expandBtn = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    const navRail = screen.getByRole('complementary', { name: 'Primary navigation' });
    expect(navRail.className).toContain('collapsed');
    expect(within(navRail).getByRole('button', { name: 'Rovo Intelligence' })).toBeInTheDocument();
    expect(within(navRail).getByRole('button', { name: 'Approval Center' })).toBeInTheDocument();

    // Defect C: RovoIntelligenceCenter reloads investigations when switching Connected <-> Demo Sandbox
    fireEvent.click(within(navRail).getByRole('button', { name: 'Rovo Intelligence' }));
    await waitFor(() => {
      expect(screen.getAllByText('Connected Security Investigation').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Demo Sandbox' }));
    await waitFor(() => {
      expect(screen.getAllByText('[SAMPLE] Demo Investigation Thread').length).toBeGreaterThan(0);
    });
  });

  it('Section 4 UI: DecisionsHistory component filters out sample items and searches real decisions', async () => {
    bridgeState.invoke.mockResolvedValueOnce([
      {
        id: 'DEC-999',
        title: '[SAMPLE] Should Be Filtered Out Client Side',
        statement: 'Sample',
        status: 'Approved',
        domain: 'payments',
        reversibility: 'one-way-door',
        blastRadius: 'org',
        owner: '@maya-chen',
        approvers: [],
        affectedServices: [],
        affectedPaths: [],
        constraints: [],
        review: { quorum: 1, approvals: [], objections: [] },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        isSample: true,
        linkedIssues: [],
        linkedPullRequests: [],
        gateASummary: { totalEvaluations: 0, violations: 0, conflicts: 0, aligned: 0, latestVerdict: null },
        gateBSummary: null,
        humanApprovalStatus: { quorum: 1, approvalsCount: 0, unresolvedObjections: 0 },
        exceptionsCount: 0,
        relatedInvestigations: [],
        relatedDecisions: { supersedes: [], relatesTo: [], conflictsWith: [] },
        auditHistory: [],
      },
      {
        id: 'DEC-021',
        title: 'Connected PostgreSQL Mandate',
        statement: 'All billing tables must stay on PostgreSQL.',
        rationale: 'Strict ledger transactions',
        status: 'Approved',
        domain: 'data',
        reversibility: 'one-way-door',
        blastRadius: 'cross-team',
        owner: 'acc-alice',
        approvers: ['acc-bob'],
        affectedServices: ['billing-engine'],
        affectedPaths: [],
        constraints: [],
        review: { quorum: 1, approvals: ['acc-bob'], objections: [] },
        createdAt: '2026-12-13T00:00:00Z',
        updatedAt: '2026-12-13T00:00:00Z',
        isSample: false,
        linkedIssues: [{ issueKey: 'FIN-201', title: 'Add Redis', verdict: 'CONFIRMED_VIOLATION', projectKey: 'FIN' }],
        linkedPullRequests: [],
        gateASummary: { totalEvaluations: 1, violations: 1, conflicts: 0, aligned: 0, latestVerdict: 'CONFIRMED_VIOLATION' },
        gateBSummary: null,
        humanApprovalStatus: { quorum: 1, approvalsCount: 1, unresolvedObjections: 0 },
        exceptionsCount: 0,
        relatedInvestigations: [],
        relatedDecisions: { supersedes: [], relatesTo: [], conflictsWith: [] },
        auditHistory: [],
      },
    ]);

    render(
      <ThemeProvider>
        <ForgeProvider>
          <DecisionsHistory
            onOpenDecision={vi.fn()}
            onProposeDecision={vi.fn()}
            onOpenRovo={vi.fn()}
          />
        </ForgeProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Connected PostgreSQL Mandate')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Should Be Filtered Out/i)).not.toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search decisions, Jira keys, PRs, services, rationale/i);
    fireEvent.change(searchInput, { target: { value: 'FIN-201' } });
    expect(screen.getByText('Connected PostgreSQL Mandate')).toBeInTheDocument();
  });
});
