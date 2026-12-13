import { defineTool } from '@forge/api/agentic-ui';
import type { JsonObject } from '@forge/api/agentic-ui';
import { GovernanceEngineStore } from '@decision-intelligence/engine';

let engineStore: GovernanceEngineStore | null = null;

async function getEngineStore(): Promise<GovernanceEngineStore> {
  if (!engineStore) {
    engineStore = new GovernanceEngineStore();
  }
  return engineStore;
}

function toJsonObject(obj: Record<string, unknown>): JsonObject {
  return obj as JsonObject;
}

// Search decisions using BM25 retrieval
interface SearchDecisionsInput {
  query: string;
  limit?: number;
}

export const searchDecisions = defineTool<SearchDecisionsInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ query, limit = 10 }) => {
    const store = await getEngineStore();
    const results = await store.searchDecisions(query, limit);
    return {
      text: `Found ${results.length} decisions matching "${query}"`,
      ui: {
        component: 'table',
        props: toJsonObject({
          columns: ['decisionId', 'title', 'score', 'matchedTerms', 'summary'],
          rows: results.map(r => ({
            decisionId: r.decisionId,
            title: r.title,
            score: r.score,
            matchedTerms: r.matchedTerms.join(', '),
            summary: r.summary,
          })),
        }),
      },
      completed: true,
    };
  },
});

// Get full decision details by ID
interface GetDecisionInput {
  decisionId: string;
}

export const getDecision = defineTool<GetDecisionInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ decisionId }) => {
    const store = await getEngineStore();
    const decision = store.getDecision(decisionId);
    if (!decision) {
      return { text: `Decision ${decisionId} not found`, completed: true };
    }
    return {
      text: `Decision ${decision.id}: ${decision.title}`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: decision.title,
          fields: [
            { label: 'ID', value: decision.id },
            { label: 'Status', value: decision.status },
            { label: 'Domain', value: decision.domain },
            { label: 'Reversibility', value: decision.reversibility },
            { label: 'Blast Radius', value: decision.blastRadius },
            { label: 'Owner', value: decision.owner },
            { label: 'Statement', value: decision.statement },
            { label: 'Created', value: decision.createdAt },
            { label: 'Updated', value: decision.updatedAt },
          ],
          constraints: decision.constraints.map(c => ({
            id: c.id,
            polarity: c.polarity,
            targetKind: c.targetKind,
            pattern: c.pattern,
            terms: c.terms.join(', '),
            recommendation: c.recommendation,
          })),
        }),
      },
      completed: true,
    };
  },
});

// Evaluate a change against Gate A (Change Gate)
interface EvaluateGateAInput {
  issueKey?: string;
  prNumber?: number;
}

export const evaluateGateA = defineTool<EvaluateGateAInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ issueKey, prNumber }) => {
    const store = await getEngineStore();
    const subjectId = issueKey || `PR-${prNumber}`;
    const evaluation = await store.evaluateGateAForIssue(subjectId);
    return {
      text: `Gate A evaluation for ${subjectId}: ${evaluation.overallVerdict}`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: `Gate A Evaluation: ${subjectId}`,
          fields: [
            { label: 'Overall Verdict', value: evaluation.overallVerdict },
            { label: 'Effective Verdict', value: evaluation.effectiveVerdict },
            { label: 'Confidence', value: evaluation.confidence },
          ],
          findings: evaluation.findings.map(f => ({
            decisionId: f.decisionId,
            decisionVersion: f.decisionVersion,
            verdict: f.verdict,
            confidence: f.confidence,
            detectedIntent: f.detectedIntent,
            quotedEvidence: f.quotedEvidence,
            graphPath: f.graphPath?.formatted ?? 'N/A',
            activeExceptionId: f.activeExceptionId ?? 'N/A',
          })),
        }),
      },
      completed: true,
    };
  },
});

// Check compliance of a specific subject against all decisions
interface CheckComplianceInput {
  subjectId: string;
  subjectType: 'issue' | 'pr' | 'commit';
}

export const checkCompliance = defineTool<CheckComplianceInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ subjectId, subjectType }) => {
    const store = await getEngineStore();
    const result = await store.checkCompliance(subjectId, subjectType);
    return {
      text: `Compliance check for ${subjectId}: ${result.compliant ? 'COMPLIANT' : 'NON-COMPLIANT'}`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: `Compliance Check: ${subjectId}`,
          fields: [
            { label: 'Compliant', value: result.compliant ? 'Yes' : 'No' },
            { label: 'Violations', value: result.violations.length.toString() },
            { label: 'Warnings', value: result.warnings.length.toString() },
            { label: 'Governed Decisions', value: result.governedDecisions.join(', ') },
          ],
          violations: result.violations,
          warnings: result.warnings,
        }),
      },
      completed: true,
    };
  },
});

// Simulate what-if scenario for a decision change
interface SimulateWhatIfInput {
  decisionId: string;
  action: 'introduce' | 'remove' | 'modify';
  summary: string;
}

export const simulateWhatIf = defineTool<SimulateWhatIfInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ decisionId, action, summary }) => {
    const store = await getEngineStore();
    const result = await store.simulateWhatIf({ decisionId, action, summary });
    return {
      text: `What-if simulation for ${decisionId} (${action}): ${result.flippedCount} of ${result.totalSubjectsChecked} subjects flip verdict`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: `What-If Simulation: ${decisionId} (${action})`,
          fields: [
            { label: 'Total Subjects Checked', value: result.totalSubjectsChecked.toString() },
            { label: 'Flipped Count', value: result.flippedCount.toString() },
            { label: 'Replacement Decision', value: result.replacementDecisionId ?? 'N/A' },
          ],
          flips: [...result.flips],
        }),
      },
      completed: true,
    };
  },
});

// Query decision state as of a specific timestamp
interface QueryAsOfInput {
  decisionId: string;
  at: string;
}

export const queryAsOf = defineTool<QueryAsOfInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ decisionId, at }) => {
    const store = await getEngineStore();
    const result = await store.queryAsOfResolver(decisionId, new Date(at));
    return {
      text: `As-of query for ${decisionId} at ${at}`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: `As-Of Query: ${decisionId}`,
          fields: [
            { label: 'Decision ID', value: decisionId },
            { label: 'As Of', value: at },
          ],
          state: result,
        }),
      },
      completed: true,
    };
  },
});

// Detect drift across all governed subjects
type DetectDriftInput = Record<string, never>;

export const detectDrift = defineTool<DetectDriftInput, Record<string, unknown>, Record<string, never>>({
  run: async () => {
    const store = await getEngineStore();
    const nowIso = new Date().toISOString();
    const driftRecords = await store.detectDrift(nowIso);
    const drifted = driftRecords.filter(d => d.reason && d.reason.length > 0);
    return {
      text: `Drift detection complete: ${drifted.length} of ${driftRecords.length} subjects have drift`,
      ui: {
        component: 'table',
        props: toJsonObject({
          columns: ['subjectId', 'subjectTitle', 'completedAt', 'touchedTargets', 'governingDecisionIds', 'reason'],
          rows: driftRecords.map(d => ({
            subjectId: d.subjectId,
            subjectTitle: d.subjectTitle,
            completedAt: d.completedAt,
            touchedTargets: d.touchedTargets.join(', '),
            governingDecisionIds: d.governingDecisionIds.join(', '),
            reason: d.reason || 'No drift detected',
          })),
        }),
      },
      completed: true,
    };
  },
});

// Grant a time-boxed exception
interface GrantExceptionInput {
  decisionId: string;
  subjectId: string;
  reason: string;
  requestedBy: string;
  approvedBy: string;
  maxDays?: number;
}

export const grantException = defineTool<GrantExceptionInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ decisionId, subjectId, reason, requestedBy, approvedBy, maxDays = 30 }) => {
    const store = await getEngineStore();
    store.registerHumanPrincipal(approvedBy);
    const exception = await store.grantExceptionResolver({
      decisionId,
      subjectId,
      reason,
      requestedBy,
      approvedBy,
      maxDays,
    });
    return {
      text: `Exception ${exception.id} granted for ${subjectId} on ${decisionId}, expires ${exception.expiresAt}`,
      ui: {
        component: 'detail',
        props: toJsonObject({
          title: 'Exception Granted',
          fields: [
            { label: 'Exception ID', value: exception.id },
            { label: 'Decision ID', value: exception.decisionId },
            { label: 'Subject ID', value: exception.subjectId },
            { label: 'Expires At', value: exception.expiresAt },
            { label: 'Status', value: exception.status },
            { label: 'Reason', value: exception.reason },
          ],
        }),
      },
      completed: true,
    };
  },
});

// Revoke an active exception
interface RevokeExceptionInput {
  exceptionId: string;
  actorId: string;
}

export const revokeException = defineTool<RevokeExceptionInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ exceptionId, actorId }) => {
    const store = await getEngineStore();
    await store.revokeException(exceptionId, 'Revoked via Rovo agent', actorId);
    return { text: `Exception ${exceptionId} revoked`, completed: true };
  },
});

// Extend an exception
interface ExtendExceptionInput {
  exceptionId: string;
  extensionDays: number;
  actorId: string;
}

export const extendException = defineTool<ExtendExceptionInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ exceptionId, extensionDays, actorId }) => {
    const store = await getEngineStore();
    await store.extendException(exceptionId, extensionDays, actorId);
    return { text: `Exception ${exceptionId} extended by ${extensionDays} days`, completed: true };
  },
});

// Get all active exceptions
type GetActiveExceptionsInput = Record<string, never>;

export const getActiveExceptions = defineTool<GetActiveExceptionsInput, Record<string, unknown>, Record<string, never>>({
  run: async () => {
    const store = await getEngineStore();
    const exceptions = await store.getAllExceptions();
    const active = exceptions.filter(e => e.status === 'active');
    return {
      text: `Found ${active.length} active exceptions`,
      ui: {
        component: 'table',
        props: toJsonObject({
          columns: ['id', 'decisionId', 'subjectId', 'reason', 'requestedBy', 'approvedBy', 'createdAt', 'expiresAt'],
          rows: active.map(e => ({
            id: e.id,
            decisionId: e.decisionId,
            subjectId: e.subjectId,
            reason: e.reason,
            requestedBy: e.requestedBy,
            approvedBy: e.approvedBy,
            createdAt: e.createdAt,
            expiresAt: e.expiresAt,
          })),
        }),
      },
      completed: true,
    };
  },
});

// Get audit ledger entries
interface GetAuditLedgerInput {
  decisionId?: string;
  limit?: number;
}

export const getAuditLedger = defineTool<GetAuditLedgerInput, Record<string, unknown>, Record<string, never>>({
  run: async ({ decisionId, limit = 50 }) => {
    const store = await getEngineStore();
    const entries = await store.getAuditLedger(decisionId);
    return {
      text: `Found ${entries.length} audit ledger entries${decisionId ? ` for ${decisionId}` : ''}`,
      ui: {
        component: 'table',
        props: toJsonObject({
          columns: ['id', 'decisionId', 'action', 'actor', 'timestamp', 'previousHash', 'currentHash'],
          rows: entries.slice(0, limit).map(e => ({
            id: e.id,
            decisionId: e.decisionId,
            action: e.action,
            actor: e.actor,
            timestamp: e.timestamp,
            previousHash: e.prevHash ?? '',
            currentHash: e.hash ?? '',
          })),
        }),
      },
      completed: true,
    };
  },
});

// Export all tool definitions for Rovo agent registration
export const rovoAgentTools = {
  searchDecisions,
  getDecision,
  evaluateGateA,
  checkCompliance,
  simulateWhatIf,
  queryAsOf,
  detectDrift,
  grantException,
  revokeException,
  extendException,
  getActiveExceptions,
  getAuditLedger,
};