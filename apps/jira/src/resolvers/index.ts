import Resolver from '@forge/resolver';
import type { Request } from '@forge/resolver';
import { GovernanceEngineStore } from '@decision-intelligence/engine';
import { loadStore, saveStore, fetchIssue, getRevision } from './jira-store';

const resolver = new Resolver();

// Engine state is loaded from Forge storage on each invocation
let engineStore: GovernanceEngineStore | null = null;
let ledgerAtLoad = 0;
let revisionAtLoad = 0;

async function getEngineStore(): Promise<GovernanceEngineStore> {
  if (!engineStore) {
    engineStore = await loadStore();
    ledgerAtLoad = engineStore.listLedger().length;
    revisionAtLoad = await getRevision();
  }
  return engineStore;
}

function getActorId(req: Request<any>): string {
  // Identify actor ONLY from Forge resolver context accountId, never from form input
  const context = (req as any).context ?? {};
  return context.accountId ?? 'system:unknown';
}

// Global page resolvers
resolver.define('getDecisions', async () => {
  const store = await getEngineStore();
  const decisions = await store.getAllDecisions();
  return decisions.map(d => ({
    id: d.id,
    title: d.title,
    status: d.status,
    domain: d.domain,
    reversibility: d.reversibility,
    blastRadius: d.blastRadius,
    owner: d.owner,
    date: d.createdAt,
    summary: d.statement,
    constraints: d.constraints,
  }));
});

resolver.define('getGraph', async () => {
  const store = await getEngineStore();
  const graph = store.getGraph();
  const nodes = Array.from(graph.listNodes()).map(n => ({
    id: n.id,
    type: n.type,
    name: n.name,
    aliases: n.aliases,
    data: {
      pathPrefixes: n.pathPrefixes,
      projectKeys: n.projectKeys,
      owners: n.owners,
      securitySurface: n.securitySurface,
      production: n.production,
      regulated: n.regulated,
    },
  }));
  const edges = Array.from(graph.listEdges()).map(e => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: e.type,
    label: e.note || '',
    propagation: e.propagation,
  }));
  return { nodes, edges };
});

resolver.define('getDriftRecords', async () => {
  const store = await getEngineStore();
  const nowIso = new Date().toISOString();
  const driftRecords = await store.detectDrift(nowIso);
  return driftRecords.map(d => ({
    subjectId: d.subjectId,
    subjectTitle: d.subjectTitle,
    completedAt: d.completedAt,
    touchedTargets: d.touchedTargets,
    governingDecisionIds: d.governingDecisionIds,
    reason: d.reason,
  }));
});

resolver.define('getExceptions', async () => {
  const store = await getEngineStore();
  const exceptions = await store.getAllExceptions();
  return exceptions.map(e => ({
    id: e.id,
    decisionId: e.decisionId,
    subjectId: e.subjectId,
    reason: e.reason,
    requestedBy: e.requestedBy,
    approvedBy: e.approvedBy,
    createdAt: e.createdAt,
    expiresAt: e.expiresAt,
    status: e.status,
    expiredAt: e.expiredAt,
  }));
});

// Issue panel resolvers
resolver.define('getCurrentIssueKey', async ({ context }) => context['extension']?.issue?.key ?? null);

resolver.define<{ issueKey: string }, any>('evaluateIssueGateA', async (req: Request<{ issueKey: string }>) => {
  const store = await getEngineStore();
  const issue = await fetchIssue(req.payload.issueKey);
  const subject: any = {
    id: issue.issueKey,
    kind: 'jira_issue',
    title: issue.summary,
    description: issue.description,
    status: issue.done ? 'done' : 'open',
    labels: issue.labels,
    componentNames: issue.components,
    changedFiles: [],
    isSample: false,
    createdAt: issue.created,
  };
  const result: any = store.evaluateChangeGateA(subject, 'system:issue-panel', new Date().toISOString());
  return {
    subjectId: issue.issueKey,
    subjectType: 'issue',
    overallVerdict: result.overallVerdict,
    classifications: result.findings.map((f: any) => ({
      verdict: f.verdict,
      decisionId: f.decisionId,
      decisionTitle: store.getDecision(f.decisionId)?.title ?? '',
      constraintIds: f.matchedConstraintId ? [f.matchedConstraintId] : [],
      explanation: f.quotedEvidence || f.detectedIntent || '',
      evidence: [],
    })),
    deterministicChecks: [],
    retrievalResults: [],
  };
});

resolver.define<{ issueKey: string }, any>('getIssueContext', async (req: Request<{ issueKey: string }>) => {
  return fetchIssue(req.payload.issueKey);
});

// Exception management resolvers
resolver.define<{ decisionId: string; subjectId: string; reason: string; requestedBy: string; maxDays: number }, any>('grantException', async (req: Request<{ decisionId: string; subjectId: string; reason: string; requestedBy: string; maxDays: number }>) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  const decision: any = store.getDecision(req.payload.decisionId);
  if (!decision) throw new Error(`Decision "${req.payload.decisionId}" not found.`);
  // Register the approver (actor) as an active human principal
  store.registerHumanPrincipal(actorId);
  const exception = store.grantException({
    decisionId: req.payload.decisionId,
    subjectId: req.payload.subjectId.trim(),
    reason: req.payload.reason,
    requestedBy: req.payload.requestedBy,
    approvedBy: actorId,
    createdAtIso: new Date().toISOString(),
    expiresAtIso: new Date(Date.now() + Number(req.payload.maxDays) * 86400000).toISOString(),
  }).exception;
  return exception;
});

resolver.define<{ exceptionId: string; revocationReason: string }, any>('revokeException', async (req: Request<{ exceptionId: string; revocationReason: string }>) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  await store.revokeException(req.payload.exceptionId, req.payload.revocationReason, actorId);
  return { success: true };
});

resolver.define<{ exceptionId: string; extensionDays: number }, any>('extendException', async (req: Request<{ exceptionId: string; extensionDays: number }>) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  await store.extendException(req.payload.exceptionId, req.payload.extensionDays, actorId);
  return { success: true };
});

// What-if simulator resolver
resolver.define<{ proposal: { decisionId: string; action: 'introduce' | 'remove' | 'modify'; summary: string } }, any>('simulateWhatIf', async (req: Request<{ proposal: { decisionId: string; action: 'introduce' | 'remove' | 'modify'; summary: string } }>) => {
  const store = await getEngineStore();
  const result = await store.simulateWhatIf(req.payload.proposal);
  return result;
});

// Decision lifecycle resolvers
resolver.define<{
  id: string;
  title: string;
  summary: string;
  domain: string;
  reversibility: 'two-way-door' | 'one-way-door' | 'unknown';
  blastRadius: 'component' | 'org' | 'team' | 'cross-team';
  owner: string;
  approvers: string[];
  affects: Array<{ type: 'path' | 'entity' | 'package'; pattern: string; negate?: boolean }>;
  constraints: Array<{ id: string; type: string; target: string; rule: string; severity: string; pattern?: string }>;
}, any>('proposeDecision', async (req) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  // Transform constraints to the format expected by the engine
  const engineConstraints = req.payload.constraints.map(c => ({
    id: c.id,
    polarity: c.type === 'forbid' ? 'forbid' as const : 'require' as const,
    targetKind: c.target as 'package' | 'technology' | 'path' | 'practice',
    pattern: c.pattern || c.target,
    terms: [c.rule],
    quote: c.rule,
    recommendation: c.severity,
  }));

  // Register approvers as active human principals
  for (const approver of req.payload.approvers) {
    store.registerHumanPrincipal(approver);
  }

  const decision = await store.proposeDecision({
    id: req.payload.id,
    title: req.payload.title,
    summary: req.payload.summary,
    domain: req.payload.domain,
    reversibility: req.payload.reversibility,
    blastRadius: req.payload.blastRadius,
    owner: req.payload.owner,
    approvers: req.payload.approvers,
    affects: req.payload.affects,
    constraints: engineConstraints,
  });
  return decision;
});

resolver.define<{ decisionId: string }, any>('approveDecision', async (req: Request<{ decisionId: string }>) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  const result = await store.approveDecision(req.payload.decisionId, actorId);
  return { success: true, ratified: result.ratified };
});

resolver.define<{ decisionId: string; reason: string }, any>('objectDecision', async (req: Request<{ decisionId: string; reason: string }>) => {
  const actorId = getActorId(req);
  const store = await getEngineStore();
  await store.objectDecision(req.payload.decisionId, actorId, req.payload.reason);
  return { success: true };
});

// As-of / temporal query resolver
resolver.define<{ decisionId: string; at: string }, any>('queryAsOf', async (req: Request<{ decisionId: string; at: string }>) => {
  const store = await getEngineStore();
  const result = await store.queryAsOfResolver(req.payload.decisionId, new Date(req.payload.at));
  return result;
});

// Audit ledger resolver
resolver.define<{ decisionId?: string }, any>('getAuditLedger', async (req: Request<{ decisionId?: string }>) => {
  const store = await getEngineStore();
  const entries = await store.getAuditLedger(req.payload.decisionId);
  return entries;
});

// Drift check trigger handler
export async function decisionDriftCheckTrigger(payload: { event: string; issueKey?: string; prNumber?: number }) {
  const store = await getEngineStore();

  // Trigger drift detection for the affected subject
  const subjectId = payload.issueKey || `PR-${payload.prNumber}`;
  let driftResults: readonly any[] = [];
  if (subjectId) {
    const nowIso = new Date().toISOString();
    driftResults = await store.detectDriftForSubject(subjectId);
    if (driftResults.length > 0) {
      // Log drift detection to audit ledger
      for (const drift of driftResults) {
        if (drift.reason) { // Check if there's actually drift
          // The engine store doesn't have an auditLog method directly
          // Instead, we use the internal appendLedger via evaluateChangeGateA
          // For trigger, we just return the drift results
        }
      }
    }
  }

  return { success: true, driftResults: driftResults.length };
}

const definitions: any = resolver.getDefinitions();

export const handler = async (...args: any[]) => {
  engineStore = null;
  const response = await definitions(...args);
  const used = engineStore as GovernanceEngineStore | null;
  if (used) {
    const currentRevision = await getRevision();
    if (currentRevision === revisionAtLoad) {
      await saveStore(used);
    } else {
      throw new Error('Concurrent modification detected: state was modified by another invocation. Please retry.');
    }
  }
  return response;
};