import {
  decisionWindowFor,
  matchPathPattern,
  standingAsOf,
  type Adr,
} from '@adrkit/core';
import { projectDecisionToAdr } from '../adrkit/gate-b.js';
import { parseSubjectDiffs } from '../extract/diff.js';
import type { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  AsOfDecisionEntry,
  AsOfQueryResult,
  AuditLedgerEntry,
  ChangeSubject,
  DecisionRecord,
  DriftRecord,
  ExceptionRecord,
  GraphPath,
} from '../model/types.js';

export interface QueryAsOfInput {
  readonly asOfDate: string;
  readonly decisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly targetNodeId?: string | undefined;
  readonly filePath?: string | undefined;
  readonly subjectId?: string | undefined;
  readonly ledgerEntries?: readonly AuditLedgerEntry[] | undefined;
}

/**
 * Evaluates which decisions governed a component node or file path as-of a specific UTC calendar date
 * (`YYYY-MM-DD`), delegating half-open validity window `[opensOn, closesOn)` semantics directly to
 * `@adrkit/core` (`decisionWindowFor`, `standingAsOf`).
 */
export function queryDecisionsAsOf(input: QueryAsOfInput): AsOfQueryResult {
  const byDecisionId = new Map(input.decisions.map((d) => [d.id, d]));
  const byAdrId = new Map<string, Adr>();
  const adrIdToDecId = new Map<string, string>();

  for (const d of input.decisions) {
    adrIdToDecId.set(d.adrId, d.id);
    const projected = projectDecisionToAdr(d, byDecisionId);
    if (projected.adr) {
      byAdrId.set(d.adrId, projected.adr);
    }
  }

  // Determine candidate decisions reaching the requested node or file path
  const pathByDecision = new Map<string, GraphPath>();
  const candidateIds = new Set<string>();

  if (input.targetNodeId) {
    const gPaths = input.graph.findGoverningPaths([input.targetNodeId]);
    for (const gp of gPaths) {
      candidateIds.add(gp.decisionId);
      const existing = pathByDecision.get(gp.decisionId);
      if (!existing || gp.structuralHops < existing.structuralHops) {
        pathByDecision.set(gp.decisionId, gp);
      }
    }
    // Also walk supersession predecessors of reached decisions so superseded ancestors are placed!
    let added = true;
    while (added) {
      added = false;
      for (const dec of input.decisions) {
        if (dec.supersededBy && candidateIds.has(dec.supersededBy) && !candidateIds.has(dec.id)) {
          candidateIds.add(dec.id);
          const succPath = pathByDecision.get(dec.supersededBy);
          if (succPath) {
            pathByDecision.set(dec.id, succPath);
          }
          added = true;
        }
      }
    }
  }

  if (input.filePath) {
    for (const dec of input.decisions) {
      const pathAffected = dec.affects.some(
        (m) =>
          m.type === 'path' &&
          !m.negate &&
          matchPathPattern(m.pattern, [input.filePath as string]).matched,
      );
      if (pathAffected) {
        candidateIds.add(dec.id);
      }
    }
  }

  if (!input.targetNodeId && !input.filePath) {
    for (const dec of input.decisions) {
      candidateIds.add(dec.id);
    }
  }

  const governing: AsOfDecisionEntry[] = [];
  const activeProposals: AsOfDecisionEntry[] = [];
  const history: AsOfDecisionEntry[] = [];
  const notYetRecorded: AsOfDecisionEntry[] = [];
  const undetermined: AsOfDecisionEntry[] = [];

  for (const decId of [...candidateIds].sort()) {
    const dec = byDecisionId.get(decId);
    const adr = dec ? byAdrId.get(dec.adrId) : undefined;
    if (!dec || !adr) continue;

    const window = decisionWindowFor(adr, byAdrId);
    const standing = standingAsOf(adr.frontmatter.status, window, input.asOfDate);
    const closedByDecisionId = window.closedBy
      ? adrIdToDecId.get(window.closedBy) ?? window.closedBy
      : undefined;
    const gPath = pathByDecision.get(dec.id);

    const entry: AsOfDecisionEntry = {
      decisionId: dec.id,
      title: dec.title,
      currentStatus: dec.status,
      standingOnDate: standing,
      opensOn: window.opensOn,
      closesOn: window.closesOn,
      ...(closedByDecisionId !== undefined ? { closedByDecisionId } : {}),
      ...(gPath !== undefined ? { graphPath: gPath } : {}),
    };

    switch (standing) {
      case 'governing':
        governing.push(entry);
        break;
      case 'activeProposals':
        activeProposals.push(entry);
        break;
      case 'history':
        history.push(entry);
        break;
      case 'notYetRecorded':
        notYetRecorded.push(entry);
        break;
      case 'undetermined':
        undetermined.push(entry);
        break;
    }
  }

  const historicalLedgerCheck = input.subjectId
    ? [...(input.ledgerEntries ?? [])]
        .reverse()
        .find(
          (e) =>
            e.subjectId === input.subjectId &&
            e.action === 'gate_a.evaluated' &&
            e.timestamp.slice(0, 10) <= input.asOfDate,
        )
    : undefined;

  return {
    asOfDate: input.asOfDate,
    ...(input.targetNodeId !== undefined ? { targetNodeId: input.targetNodeId } : {}),
    ...(input.filePath !== undefined ? { filePath: input.filePath } : {}),
    governing,
    activeProposals,
    history,
    notYetRecorded,
    undetermined,
    ...(historicalLedgerCheck !== undefined ? { historicalLedgerCheck } : {}),
  };
}

/**
 * Detects decision drift: completed/merged changes (`done` or `merged`) that touched a
 * governed component/path with either no recorded Gate A check in the audit ledger, an
 * expired unremediated exception, or an unresolved violation at completion.
 */
export function detectDecisionDrift(input: {
  readonly subjects: readonly ChangeSubject[];
  readonly decisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly ledgerEntries: readonly AuditLedgerEntry[];
  readonly exceptions: readonly ExceptionRecord[];
  readonly nowIso: string;
}): readonly DriftRecord[] {
  const drift: DriftRecord[] = [];
  const activeDecisionIds = new Set(
    input.decisions.filter((d) => d.status === 'Approved').map((d) => d.id),
  );

  for (const subject of input.subjects) {
    if (subject.status !== 'done' && subject.status !== 'merged') continue;

    const diffArtifacts = parseSubjectDiffs({
      explicitChangedFiles: subject.changedFiles,
      unifiedDiff: subject.unifiedDiff,
      packageJsonDiff: subject.packageJsonDiff,
    });
    const resolvedTargets = input.graph.resolveSubjectTargets(
      subject,
      diffArtifacts.changedFiles,
      diffArtifacts.dependencyChanges,
    );
    if (resolvedTargets.length === 0) continue;

    const paths = input.graph.findGoverningPaths(resolvedTargets.map((t) => t.nodeId));
    const governingIds = [
      ...new Set(
        paths
          .map((p) => p.decisionId)
          .filter((id) => activeDecisionIds.has(id)),
      ),
    ].sort();

    if (governingIds.length === 0) continue;

    const subjectChecks = input.ledgerEntries.filter(
      (e) => e.subjectId === subject.id && e.action === 'gate_a.evaluated',
    );
    if (subjectChecks.length === 0) {
      drift.push({
        subjectId: subject.id,
        subjectTitle: subject.title,
        completedAt: subject.completedAt ?? input.nowIso,
        touchedTargets: resolvedTargets.map((t) => t.nodeName),
        governingDecisionIds: governingIds,
        reason: 'no_recorded_check',
      });
      continue;
    }

    const subjectExceptions = input.exceptions.filter((e) => e.subjectId === subject.id);
    const hasExpiredException = subjectExceptions.some(
      (e) => e.status === 'expired' || e.expiresAt <= input.nowIso,
    );
    const hasActiveException = subjectExceptions.some(
      (e) => e.status === 'active' && e.expiresAt > input.nowIso,
    );
    if (hasExpiredException && !hasActiveException) {
      drift.push({
        subjectId: subject.id,
        subjectTitle: subject.title,
        completedAt: subject.completedAt ?? input.nowIso,
        touchedTargets: resolvedTargets.map((t) => t.nodeName),
        governingDecisionIds: governingIds,
        reason: 'expired_exception_unremediated',
      });
      continue;
    }

    const latestCheck = subjectChecks[subjectChecks.length - 1];
    const effectiveVerdict = latestCheck?.evidenceSnapshot['effectiveVerdict'];
    if (effectiveVerdict === 'CONFIRMED_VIOLATION') {
      drift.push({
        subjectId: subject.id,
        subjectTitle: subject.title,
        completedAt: subject.completedAt ?? input.nowIso,
        touchedTargets: resolvedTargets.map((t) => t.nodeName),
        governingDecisionIds: governingIds,
        reason: 'unresolved_violation_merged',
      });
    }
  }

  return drift.sort((a, b) => a.subjectId.localeCompare(b.subjectId));
}
