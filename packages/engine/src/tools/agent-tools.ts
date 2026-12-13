import { decisionBucketFor, resolveAffects } from '@adrkit/core';
import { projectDecisionToAdr, toAdrStatus } from '../adrkit/gate-b.js';
import { evaluateGateA } from '../classify/gate-a.js';
import type { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  AdrScope,
  ChangeSubject,
  DecisionRecord,
  DecisionStatus,
  ExceptionRecord,
  GateAEvaluationResult,
  GraveyardNotice,
  PackageJsonDiffInput,
  SubjectVerdictOverride,
} from '../model/types.js';
import { retrieveGraveyardNotices } from '../retrieval/bm25.js';

/**
 * Pure, deterministic agent tool layer implementing:
 * 1. The four read-only tool contracts from `@adrkit/mcp` (`search_decisions`, `get_decision`,
 *    `get_decision_context`, `list_superseded`) over our KVS-backed corpus.
 * 2. Two change-governance coding-agent tools (`preflight_change`, `check_change`).
 *
 * Designed to be wired 1:1 into Forge Rovo `action` handlers and `rovo:mcp`.
 */

export interface DecisionToolSummary {
  readonly id: string;
  readonly adrId: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly adrStatus: string;
  readonly scope: AdrScope;
  readonly tags: readonly string[];
  readonly date: string;
  readonly owner: string;
  readonly blastRadius: DecisionRecord['blastRadius'];
  readonly reversibility: DecisionRecord['reversibility'];
  readonly isSample: boolean;
}

function toSummary(d: DecisionRecord): DecisionToolSummary {
  return {
    id: d.id,
    adrId: d.adrId,
    title: d.title,
    status: d.status,
    adrStatus: toAdrStatus(d.status),
    scope: d.scope,
    tags: d.tags,
    date: d.date,
    owner: d.owner,
    blastRadius: d.blastRadius,
    reversibility: d.reversibility,
    isSample: d.isSample,
  };
}

function normalizeSearchText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

export interface SearchDecisionsToolResult {
  readonly query: string;
  readonly totalMatches: number;
  readonly matches: readonly (DecisionToolSummary & {
    readonly matchedFields: readonly ('body' | 'id' | 'tag' | 'title')[];
  })[];
}

export function toolSearchDecisions(
  decisions: readonly DecisionRecord[],
  args: {
    readonly query: string;
    readonly status?: readonly DecisionStatus[] | undefined;
    readonly tags?: readonly string[] | undefined;
    readonly scope?: readonly AdrScope[] | undefined;
    readonly limit?: number | undefined;
  },
): SearchDecisionsToolResult {
  const needle = normalizeSearchText(args.query);
  const limit = Math.max(1, Math.min(args.limit ?? 20, 100));
  const matches: (DecisionToolSummary & {
    readonly matchedFields: readonly ('body' | 'id' | 'tag' | 'title')[];
  })[] = [];

  const sorted = [...decisions].sort((a, b) => a.id.localeCompare(b.id));
  for (const d of sorted) {
    if (args.status && args.status.length > 0 && !args.status.includes(d.status)) continue;
    if (args.scope && args.scope.length > 0 && !args.scope.includes(d.scope)) continue;
    if (
      args.tags &&
      args.tags.length > 0 &&
      !args.tags.every((t) => d.tags.map((x) => x.toLowerCase()).includes(t.toLowerCase()))
    ) {
      continue;
    }

    const matchedFields: ('body' | 'id' | 'tag' | 'title')[] = [];
    const bodyText = normalizeSearchText(`${d.statement} ${d.rationale}`);
    if (!needle || bodyText.includes(needle)) matchedFields.push('body');
    if (
      normalizeSearchText(d.id).includes(needle) ||
      normalizeSearchText(d.adrId).includes(needle)
    ) {
      matchedFields.push('id');
    }
    if (d.tags.some((t) => normalizeSearchText(t).includes(needle))) {
      matchedFields.push('tag');
    }
    if (normalizeSearchText(d.title).includes(needle)) {
      matchedFields.push('title');
    }

    if (matchedFields.length > 0) {
      matches.push({ ...toSummary(d), matchedFields });
    }
  }

  return {
    query: args.query,
    totalMatches: matches.length,
    matches: matches.slice(0, limit),
  };
}

export type GetDecisionToolResult =
  | {
      readonly outcome: 'found';
      readonly requestedRef: string;
      readonly decision: DecisionRecord;
    }
  | {
      readonly outcome: 'not-found';
      readonly requestedRef: string;
    };

export function toolGetDecision(
  decisions: readonly DecisionRecord[],
  args: { readonly ref: string },
): GetDecisionToolResult {
  const clean = args.ref.trim().toUpperCase();
  const found = decisions.find(
    (d) =>
      d.id.toUpperCase() === clean ||
      d.adrId === args.ref.trim() ||
      d.adrId === clean.replace(/^DEC-/, '').padStart(4, '0'),
  );
  if (!found) {
    return { outcome: 'not-found', requestedRef: args.ref };
  }
  return {
    outcome: 'found',
    requestedRef: args.ref,
    decision: found,
  };
}

export interface ContextDecisionEntry extends DecisionToolSummary {
  readonly firedMatchers: readonly { readonly type: string; readonly pattern: string }[];
  readonly graphPaths: readonly string[];
  readonly relations: {
    readonly supersedes: readonly string[];
    readonly supersededBy?: string | undefined;
    readonly relatesTo: readonly string[];
    readonly conflictsWith: readonly string[];
  };
}

export interface GetDecisionContextToolResult {
  readonly files: readonly string[];
  readonly governing: readonly ContextDecisionEntry[];
  readonly activeProposals: readonly ContextDecisionEntry[];
  readonly history: readonly ContextDecisionEntry[];
}

export function toolGetDecisionContext(
  decisions: readonly DecisionRecord[],
  graph: RelationshipGraph,
  args: { readonly files: readonly string[] },
): GetDecisionContextToolResult {
  const byId = new Map(decisions.map((d) => [d.id, d]));

  // Also resolve graph targets from file paths so transitive graph governance is surfaced!
  const syntheticSubject: ChangeSubject = {
    id: 'CONTEXT:QUERY',
    kind: 'unified_diff',
    title: '',
    description: '',
    changedFiles: args.files,
  };
  const targets = graph.resolveSubjectTargets(syntheticSubject, args.files, []);
  const graphPaths = graph.findGoverningPaths(targets.map((t) => t.nodeId));
  const pathsByDecision = new Map<string, string[]>();
  for (const gp of graphPaths) {
    const arr = pathsByDecision.get(gp.decisionId) ?? [];
    arr.push(gp.formatted);
    pathsByDecision.set(gp.decisionId, arr);
  }

  const governing: ContextDecisionEntry[] = [];
  const activeProposals: ContextDecisionEntry[] = [];
  const history: ContextDecisionEntry[] = [];

  for (const d of [...decisions].sort((a, b) => a.id.localeCompare(b.id))) {
    const projected = projectDecisionToAdr(d, byId);
    const affectsRes = projected.adr
      ? resolveAffects({ records: [projected.adr], changedFiles: args.files })
      : { matches: [], findings: [] };
    const firedMatchers = affectsRes.matches[0]?.firedMatchers ?? [];
    const gPaths = pathsByDecision.get(d.id) ?? [];

    if (firedMatchers.length === 0 && gPaths.length === 0) {
      continue;
    }

    const entry: ContextDecisionEntry = {
      ...toSummary(d),
      firedMatchers,
      graphPaths: gPaths,
      relations: {
        supersedes: d.supersedes,
        ...(d.supersededBy !== undefined ? { supersededBy: d.supersededBy } : {}),
        relatesTo: d.relatesTo,
        conflictsWith: d.conflictsWith,
      },
    };

    const bucket = decisionBucketFor(toAdrStatus(d.status));
    if (bucket === 'governing') {
      governing.push(entry);
    } else if (bucket === 'activeProposals') {
      activeProposals.push(entry);
    } else {
      history.push(entry);
    }
  }

  return {
    files: args.files,
    governing,
    activeProposals,
    history,
  };
}

export interface SupersededToolEntry extends DecisionToolSummary {
  readonly supersededBy:
    | { readonly resolved: true; readonly target: DecisionToolSummary }
    | { readonly resolved: false; readonly targetRef: string; readonly reason: 'dangling' };
}

export function toolListSuperseded(
  decisions: readonly DecisionRecord[],
): { readonly entries: readonly SupersededToolEntry[] } {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const entries: SupersededToolEntry[] = [];

  for (const d of [...decisions].sort((a, b) => a.id.localeCompare(b.id))) {
    if (d.status !== 'Superseded') continue;
    const targetRef = d.supersededBy ?? '';
    const replacement = byId.get(targetRef);
    entries.push({
      ...toSummary(d),
      supersededBy: replacement
        ? { resolved: true, target: toSummary(replacement) }
        : { resolved: false, targetRef, reason: 'dangling' },
    });
  }

  return { entries };
}

export interface PreflightBriefResult {
  readonly resolvedComponents: readonly string[];
  readonly bindingDecisions: readonly {
    readonly decisionId: string;
    readonly title: string;
    readonly graphPath?: string | undefined;
    readonly mustDo: readonly string[];
    readonly mustNotDo: readonly string[];
    readonly sourceUrl: string;
  }[];
  readonly activeExceptions: readonly ExceptionRecord[];
  readonly graveyardWarnings: readonly GraveyardNotice[];
  readonly abstained: boolean;
}

export function toolPreflightChange(input: {
  readonly plan: string;
  readonly subjectId?: string | undefined;
  readonly componentNames?: readonly string[] | undefined;
  readonly paths?: readonly string[] | undefined;
  readonly packages?: readonly string[] | undefined;
  readonly decisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly exceptions?: readonly ExceptionRecord[] | undefined;
  readonly nowIso: string;
}): PreflightBriefResult {
  const syntheticPkgAfter =
    input.packages && input.packages.length > 0
      ? JSON.stringify({
          dependencies: Object.fromEntries(input.packages.map((p) => [p, '1.0.0'])),
        })
      : undefined;

  const subject: ChangeSubject = {
    id: input.subjectId ?? 'PREFLIGHT:PLAN',
    kind: 'jira_issue',
    title: input.plan,
    description: '',
    ...(input.componentNames !== undefined ? { componentNames: input.componentNames } : {}),
    ...(input.paths !== undefined ? { changedFiles: input.paths } : {}),
    ...(syntheticPkgAfter !== undefined
      ? { packageJsonDiff: { before: '{}', after: syntheticPkgAfter } }
      : {}),
  };

  const gateA = evaluateGateA({
    subject,
    decisions: input.decisions,
    graph: input.graph,
    exceptions: input.exceptions,
    nowIso: input.nowIso,
  });

  // Collect all reachable Approved decisions on resolved targets (even before a violation is written)
  const paths = input.graph.findGoverningPaths(
    gateA.resolvedTargets.map((t) => t.nodeId),
  );
  const pathByDec = new Map<string, string>();
  for (const gp of paths) {
    if (!pathByDec.has(gp.decisionId)) {
      pathByDec.set(gp.decisionId, gp.formatted);
    }
  }
  for (const f of gateA.findings) {
    if (f.graphPath && !pathByDec.has(f.decisionId)) {
      pathByDec.set(f.decisionId, f.graphPath.formatted);
    }
  }

  const relevantIds = new Set<string>([
    ...pathByDec.keys(),
    ...gateA.findings.map((f) => f.decisionId),
  ]);

  const bindingDecisions = input.decisions
    .filter((d) => d.status === 'Approved' && relevantIds.has(d.id))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((d) => {
      const gPath = pathByDec.get(d.id);
      return {
        decisionId: d.id,
        title: d.title,
        ...(gPath !== undefined ? { graphPath: gPath } : {}),
        mustDo: d.constraints
          .filter((c) => c.polarity === 'require')
          .map((c) => `${c.quote} (${c.recommendation})`),
        mustNotDo: d.constraints
          .filter((c) => c.polarity === 'forbid')
          .map((c) => `${c.quote} (${c.recommendation})`),
        sourceUrl: d.sourceUrl,
      };
    });

  const activeExceptions = (input.exceptions ?? []).filter(
    (e) =>
      e.status === 'active' &&
      e.expiresAt > input.nowIso &&
      (input.subjectId === undefined || e.subjectId === input.subjectId),
  );

  const graveyardWarnings = retrieveGraveyardNotices(input.decisions, input.plan);

  return {
    resolvedComponents: gateA.resolvedTargets.map((t) => t.nodeName),
    bindingDecisions,
    activeExceptions,
    graveyardWarnings,
    abstained: bindingDecisions.length === 0 && graveyardWarnings.length === 0,
  };
}

export function toolCheckChange(input: {
  readonly subjectId?: string | undefined;
  readonly title: string;
  readonly description?: string | undefined;
  readonly componentNames?: readonly string[] | undefined;
  readonly changedFiles?: readonly string[] | undefined;
  readonly unifiedDiff?: string | undefined;
  readonly packageJsonDiff?: PackageJsonDiffInput | undefined;
  readonly decisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly exceptions?: readonly ExceptionRecord[] | undefined;
  readonly overrides?: readonly SubjectVerdictOverride[] | undefined;
  readonly nowIso: string;
}): GateAEvaluationResult {
  const subject: ChangeSubject = {
    id: input.subjectId ?? 'CHECK:AD-HOC',
    kind: input.unifiedDiff || input.packageJsonDiff ? 'unified_diff' : 'jira_issue',
    title: input.title,
    description: input.description ?? '',
    ...(input.componentNames !== undefined ? { componentNames: input.componentNames } : {}),
    ...(input.changedFiles !== undefined ? { changedFiles: input.changedFiles } : {}),
    ...(input.unifiedDiff !== undefined ? { unifiedDiff: input.unifiedDiff } : {}),
    ...(input.packageJsonDiff !== undefined ? { packageJsonDiff: input.packageJsonDiff } : {}),
  };

  return evaluateGateA({
    subject,
    decisions: input.decisions,
    graph: input.graph,
    exceptions: input.exceptions,
    overrides: input.overrides,
    nowIso: input.nowIso,
  });
}
