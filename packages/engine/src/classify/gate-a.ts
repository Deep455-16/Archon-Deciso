import { parseSubjectDiffs } from '../extract/diff.js';
import { extractAdrMarkers } from '../extract/markers.js';
import type { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  ChangeSubject,
  ConfidenceClass,
  DecisionFinding,
  DecisionRecord,
  ExceptionRecord,
  GateAEvaluationResult,
  GraphPath,
  GroundedExplanation,
  SubjectVerdictOverride,
  VerdictClass,
} from '../model/types.js';
import { Bm25Index, retrieveGraveyardNotices } from '../retrieval/bm25.js';
import {
  evaluateAffectsScope,
  evaluateDecisionConstraints,
} from '../rules/evaluate-constraints.js';

const VERDICT_SEVERITY: Readonly<Record<VerdictClass, number>> = {
  CONFIRMED_VIOLATION: 4,
  POTENTIAL_CONFLICT: 3,
  ALIGNED: 2,
  NOT_GOVERNED: 1,
};

const CONFIDENCE_RANK: Readonly<Record<ConfidenceClass, number>> = {
  deterministic: 3,
  structural: 2,
  retrieval: 1,
  none: 0,
};

function buildGroundedExplanation(
  subject: ChangeSubject,
  findings: readonly DecisionFinding[],
): GroundedExplanation {
  if (findings.length === 0) {
    return {
      abstained: true,
      summary: `No governing engineering decisions or constraint evidence matched "${subject.title}". Abstaining from architectural verdict or recommendation.`,
      citedDecisionIds: [],
      citedPaths: [],
    };
  }

  const citedIds = [...new Set(findings.map((f) => f.decisionId))];
  const citedPaths = [
    ...new Set(
      findings
        .map((f) => f.graphPath?.formatted)
        .filter((p): p is string => Boolean(p)),
    ),
  ];

  const lines = findings.map((f) => {
    const pathClause = f.graphPath ? ` via [${f.graphPath.formatted}]` : '';
    const excClause = f.activeExceptionId
      ? ` (covered by active time-boxed exception ${f.activeExceptionId})`
      : '';
    return `${f.decisionId} (${f.verdict}, ${f.confidence} confidence)${pathClause}${excClause}: "${f.quotedEvidence}" — Recommendation: ${f.recommendation}`;
  });

  return {
    abstained: false,
    summary: lines.join(' | '),
    citedDecisionIds: citedIds,
    citedPaths,
  };
}

const ISSUE_PATH_MENTION_RE =
  /(?:^|[\s`"'(])([a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._*-]+)+\.[a-zA-Z0-9]{1,8}|(?:services|packages|apps|src|db|infra)\/[a-zA-Z0-9._/-]+)/g;

function extractMentionedPathsFromText(texts: readonly string[]): readonly string[] {
  const paths = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const m of text.matchAll(ISSUE_PATH_MENTION_RE)) {
      const candidate = m[1]?.replace(/^\.\//, '').replace(/[.,:;!?`'")]+$/, '');
      if (candidate && candidate.includes('/') && !candidate.startsWith('http')) {
        paths.add(candidate);
      }
    }
  }
  return [...paths].sort();
}

export interface EvaluateGateAInput {
  readonly subject: ChangeSubject;
  readonly decisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly exceptions?: readonly ExceptionRecord[] | undefined;
  readonly overrides?: readonly SubjectVerdictOverride[] | undefined;
  /** ISO-8601 timestamp injected by caller (never hidden system clock for deterministic replay). */
  readonly nowIso: string;
  readonly maxGraphHops?: number | undefined;
}

/**
 * Gate A (Change Gate): deterministic graph-and-rule evaluation of a Jira issue or unified diff.
 */
export function evaluateGateA(input: EvaluateGateAInput): GateAEvaluationResult {
  const diffArtifacts = parseSubjectDiffs({
    explicitChangedFiles: input.subject.changedFiles,
    unifiedDiff: input.subject.unifiedDiff,
    packageJsonDiff: input.subject.packageJsonDiff,
  });

  const adrToDecisionId = new Map<string, string>();
  for (const d of input.decisions) {
    adrToDecisionId.set(d.adrId, d.id);
  }

  const textSources = [
    input.subject.title,
    input.subject.description,
    ...diffArtifacts.addedTextLines,
  ];
  const adrMarkers = extractAdrMarkers(textSources, adrToDecisionId);

  const textPaths =
    input.subject.kind === 'jira_issue'
      ? extractMentionedPathsFromText([input.subject.title, input.subject.description])
      : [];
  const mergedChangedFiles = [
    ...new Set([...diffArtifacts.changedFiles, ...textPaths]),
  ].sort();

  const resolvedTargets = input.graph.resolveSubjectTargets(
    input.subject,
    mergedChangedFiles,
    diffArtifacts.dependencyChanges,
  );

  const nonPackageTargetIds = resolvedTargets
    .filter((t) => t.nodeType !== 'package')
    .map((t) => t.nodeId);
  const startNodeIds =
    nonPackageTargetIds.length > 0
      ? nonPackageTargetIds
      : resolvedTargets.map((t) => t.nodeId);

  const governingPaths = input.graph.findGoverningPaths(startNodeIds, {
    maxHops: input.maxGraphHops ?? 3,
  });

  // Keep shortest path per decisionId
  const shortestPathByDecision = new Map<string, GraphPath>();
  for (const gp of governingPaths) {
    const existing = shortestPathByDecision.get(gp.decisionId);
    if (!existing || gp.structuralHops < existing.structuralHops) {
      shortestPathByDecision.set(gp.decisionId, gp);
    }
  }

  const activeDecisions = input.decisions.filter((d) => d.status === 'Approved');
  const activeExceptions = (input.exceptions ?? []).filter(
    (exc) =>
      exc.subjectId === input.subject.id &&
      exc.status === 'active' &&
      exc.expiresAt > input.nowIso,
  );
  const subjectOverrides = (input.overrides ?? []).filter(
    (ov) => ov.subjectId === input.subject.id,
  );

  const findings: DecisionFinding[] = [];
  const coveredDecisionIds = new Set<string>();

  for (const decision of activeDecisions) {
    const graphPath = shortestPathByDecision.get(decision.id);
    const nonPkgScope = evaluateAffectsScope(
      decision,
      mergedChangedFiles,
      [], // Package matcher alone without component/path scope must not trigger cross-domain false positives
      resolvedTargets,
    );
    const fullScope = evaluateAffectsScope(
      decision,
      mergedChangedFiles,
      diffArtifacts.dependencyChanges,
      resolvedTargets,
    );

    const hasComponentOrPathReach = Boolean(graphPath) || nonPkgScope.inScope;
    const hasGlobalOrUnscopedPackageReach =
      decision.scope === 'org' && fullScope.inScope;
    const hasExplicitMarker = adrMarkers.includes(decision.id);

    if (!hasComponentOrPathReach && !hasGlobalOrUnscopedPackageReach && !hasExplicitMarker) {
      continue;
    }

    const isDirectTarget =
      (graphPath !== undefined && graphPath.isDirect) ||
      nonPkgScope.firedMatchers.some((m) => m.type === 'path' || m.type === 'entity') ||
      hasGlobalOrUnscopedPackageReach;

    const constraintMatches = evaluateDecisionConstraints({
      decision,
      isDirectTarget,
      changedFiles: mergedChangedFiles,
      depChanges: diffArtifacts.dependencyChanges,
      textSources,
    });

    const activeExc = activeExceptions.find((e) => e.decisionId === decision.id);
    const latestOverride = [...subjectOverrides]
      .reverse()
      .find((o) => o.decisionId === decision.id);
    const decisionMarkers = adrMarkers.filter((m) => m === decision.id);

    if (constraintMatches.length > 0) {
      // Pick highest severity constraint match for this decision
      const sorted = [...constraintMatches].sort(
        (a, b) => VERDICT_SEVERITY[b.verdict] - VERDICT_SEVERITY[a.verdict],
      );
      const top = sorted[0];
      if (!top) continue;

      coveredDecisionIds.add(decision.id);
      const pathDesc = graphPath
        ? `Relationship path: ${graphPath.formatted}.`
        : fullScope.firedMatchers.length > 0
          ? `Matched scope: ${fullScope.firedMatchers.map((m) => `${m.type}:${m.pattern}`).join(', ')}.`
          : `Referenced via @adr marker (${decision.id}).`;

      const explanation =
        top.verdict === 'CONFIRMED_VIOLATION'
          ? `Change directly violates ${decision.id} (${decision.title}). Detected intent "${top.detectedIntent}" against constraint "${top.constraint.id}". ${pathDesc}`
          : top.verdict === 'POTENTIAL_CONFLICT'
            ? graphPath && !graphPath.isDirect
              ? `Transitive governance impact on ${decision.id} (${decision.title}) across ${graphPath.structuralHops} hop(s). ${pathDesc} Requires human architectural review.`
              : `Potential conflict with ${decision.id} (${decision.title}) (intent "${top.detectedIntent}"). ${pathDesc} Requires human review.`
            : `Change complies with ${decision.id} (${decision.title}) (detected "${top.detectedIntent}" polarity). ${pathDesc}`;

      findings.push({
        decisionId: decision.id,
        decisionVersion: decision.version,
        decisionTitle: decision.title,
        verdict: top.verdict,
        confidence: top.confidence,
        matchedConstraintId: top.constraint.id,
        detectedIntent: top.detectedIntent,
        quotedEvidence: top.constraint.quote,
        subjectExcerpt: top.subjectExcerpt,
        sourceUrl: decision.sourceUrl,
        sourceLabel: decision.sourceLabel,
        ...(graphPath !== undefined ? { graphPath } : {}),
        firedMatchers: fullScope.firedMatchers,
        adrMarkers: decisionMarkers,
        ...(activeExc !== undefined ? { activeExceptionId: activeExc.id } : {}),
        ...(latestOverride !== undefined
          ? {
              humanOverride: {
                action: latestOverride.action,
                by: latestOverride.actor,
                reason: latestOverride.reason,
                at: latestOverride.createdAt,
              },
            }
          : {}),
        explanation,
        recommendation: top.constraint.recommendation,
        routedApprovers: decision.approvers,
      });
    } else if (hasExplicitMarker) {
      coveredDecisionIds.add(decision.id);
      findings.push({
        decisionId: decision.id,
        decisionVersion: decision.version,
        decisionTitle: decision.title,
        verdict: 'ALIGNED',
        confidence: 'structural',
        detectedIntent: 'mention',
        quotedEvidence: decision.statement,
        subjectExcerpt: `Explicit @adr marker referencing ${decision.id}`,
        sourceUrl: decision.sourceUrl,
        sourceLabel: decision.sourceLabel,
        ...(graphPath !== undefined ? { graphPath } : {}),
        firedMatchers: fullScope.firedMatchers,
        adrMarkers: decisionMarkers,
        ...(activeExc !== undefined ? { activeExceptionId: activeExc.id } : {}),
        explanation: `Change explicitly cites governing decision ${decision.id} with no contradicting constraints detected.`,
        recommendation: `Proceed in accordance with ${decision.id}.`,
        routedApprovers: decision.approvers,
      });
    }
  }

  // BM25 retrieval pass for high-signal lexical matches on active decisions not already covered
  const queryText = `${input.subject.title} ${input.subject.description}`;
  const bm25 = new Bm25Index(activeDecisions);
  const retrievalHits = bm25.search(queryText, { minScore: 3.2, limit: 3 });

  for (const hit of retrievalHits) {
    if (coveredDecisionIds.has(hit.decision.id)) continue;
    const graphPath = shortestPathByDecision.get(hit.decision.id);
    // Only surface retrieval-only hits when either graph-connected or very high lexical overlap
    if (!graphPath && hit.matchedTokens.length < 3) continue;

    const activeExc = activeExceptions.find((e) => e.decisionId === hit.decision.id);
    findings.push({
      decisionId: hit.decision.id,
      decisionVersion: hit.decision.version,
      decisionTitle: hit.decision.title,
      verdict: 'POTENTIAL_CONFLICT',
      confidence: 'retrieval',
      detectedIntent: 'mention',
      quotedEvidence: hit.decision.statement,
      subjectExcerpt: `Matched terms: ${hit.matchedTokens.join(', ')} (BM25=${hit.score})`,
      sourceUrl: hit.decision.sourceUrl,
      sourceLabel: hit.decision.sourceLabel,
      ...(graphPath !== undefined ? { graphPath } : {}),
      firedMatchers: [],
      adrMarkers: [],
      ...(activeExc !== undefined ? { activeExceptionId: activeExc.id } : {}),
      explanation: `Retrieved governing decision ${hit.decision.id} by evidence relevance (${hit.matchedTokens.join(', ')}). Verify alignment manually.`,
      recommendation:
        hit.decision.constraints[0]?.recommendation ??
        `Review ${hit.decision.id} rationale and confirm compliance.`,
      routedApprovers: hit.decision.approvers,
    });
  }

  findings.sort(
    (a, b) =>
      VERDICT_SEVERITY[b.verdict] - VERDICT_SEVERITY[a.verdict] ||
      CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence] ||
      a.decisionId.localeCompare(b.decisionId),
  );

  // Compute raw overallVerdict and effectiveVerdict (accounting for active exceptions / human overrides)
  let overallVerdict: VerdictClass = 'NOT_GOVERNED';
  let effectiveVerdict: VerdictClass = 'NOT_GOVERNED';
  let topConfidence: ConfidenceClass = 'none';

  for (const f of findings) {
    if (VERDICT_SEVERITY[f.verdict] > VERDICT_SEVERITY[overallVerdict]) {
      overallVerdict = f.verdict;
    }
    if (CONFIDENCE_RANK[f.confidence] > CONFIDENCE_RANK[topConfidence]) {
      topConfidence = f.confidence;
    }

    let effectiveForFinding: VerdictClass = f.verdict;
    if (f.humanOverride?.action === 'rejected') {
      effectiveForFinding = 'CONFIRMED_VIOLATION';
    } else if (f.activeExceptionId || f.humanOverride?.action === 'approved') {
      effectiveForFinding = 'ALIGNED';
    }

    if (VERDICT_SEVERITY[effectiveForFinding] > VERDICT_SEVERITY[effectiveVerdict]) {
      effectiveVerdict = effectiveForFinding;
    }
  }

  const blockingFindings = findings.filter((f) => {
    if (f.humanOverride?.action === 'rejected') return true;
    if (f.activeExceptionId || f.humanOverride?.action === 'approved') return false;
    return f.verdict === 'CONFIRMED_VIOLATION' || f.verdict === 'POTENTIAL_CONFLICT';
  });

  const routedApprovers = [
    ...new Set(blockingFindings.flatMap((f) => f.routedApprovers)),
  ].sort();

  const graveyardNotices = retrieveGraveyardNotices(input.decisions, queryText);
  const groundedExplanation = buildGroundedExplanation(input.subject, findings);

  return {
    subjectId: input.subject.id,
    evaluatedAt: input.nowIso,
    overallVerdict,
    effectiveVerdict,
    confidence: topConfidence,
    resolvedTargets,
    changedFiles: mergedChangedFiles,
    extractedDependencies: diffArtifacts.dependencyChanges,
    adrMarkers,
    findings,
    graveyardNotices,
    groundedExplanation,
    requiresHumanAction: blockingFindings.length > 0,
    routedApprovers,
  };
}
