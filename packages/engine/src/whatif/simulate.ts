import { evaluateGateA } from '../classify/gate-a.js';
import { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  ChangeSubject,
  DecisionRecord,
  ExceptionRecord,
  SubjectVerdictOverride,
  WhatIfSimulationResult,
  WhatIfSubjectFlip,
} from '../model/types.js';

export interface SimulateWhatIfInput {
  readonly targetDecisionId: string;
  readonly operation: 'supersede' | 'modify' | 'archive';
  /** Required for `supersede` and `modify`: the hypothetical replacement or updated decision. */
  readonly hypotheticalDecision?: DecisionRecord | undefined;
  readonly currentDecisions: readonly DecisionRecord[];
  readonly currentGraph: RelationshipGraph;
  readonly openSubjects: readonly ChangeSubject[];
  readonly exceptions?: readonly ExceptionRecord[] | undefined;
  readonly overrides?: readonly SubjectVerdictOverride[] | undefined;
  readonly nowIso: string;
}

/**
 * What-If Blast-Radius Simulator:
 * Re-evaluates all open/in-progress Jira issues and unified diffs against a hypothetical
 * decision state (superseding, modifying, or archiving `targetDecisionId`) without mutating
 * any stored data, returning every subject whose verdict flips.
 */
export function simulateWhatIf(input: SimulateWhatIfInput): WhatIfSimulationResult {
  const target = input.currentDecisions.find((d) => d.id === input.targetDecisionId);
  if (!target) {
    throw new Error(`Target decision "${input.targetDecisionId}" not found for what-if simulation.`);
  }

  // Construct hypothetical decisions list and cloned graph
  const hypoDecisions: DecisionRecord[] = [];
  const hypoGraph = new RelationshipGraph(
    input.currentGraph.listNodes(),
    input.currentGraph.listEdges(),
  );

  if (input.operation === 'archive') {
    for (const d of input.currentDecisions) {
      hypoDecisions.push(d.id === target.id ? { ...d, status: 'Archived' } : d);
    }
  } else if (input.operation === 'modify') {
    if (!input.hypotheticalDecision) {
      throw new Error('hypotheticalDecision is required for operation="modify".');
    }
    const modified: DecisionRecord = {
      ...input.hypotheticalDecision,
      id: target.id,
      status: 'Approved',
    };
    for (const d of input.currentDecisions) {
      hypoDecisions.push(d.id === target.id ? modified : d);
    }
  } else {
    // operation === 'supersede'
    if (!input.hypotheticalDecision) {
      throw new Error('hypotheticalDecision is required for operation="supersede".');
    }
    const replacement: DecisionRecord = {
      ...input.hypotheticalDecision,
      status: 'Approved',
      supersedes: [...new Set([...input.hypotheticalDecision.supersedes, target.id])],
    };
    for (const d of input.currentDecisions) {
      if (d.id === target.id) {
        hypoDecisions.push({
          ...d,
          status: 'Superseded',
          supersededBy: replacement.id,
        });
      } else if (d.id !== replacement.id) {
        hypoDecisions.push(d);
      }
    }
    hypoDecisions.push(replacement);

    // Mirror governed_by edges from old target decision onto the replacement decision in hypoGraph
    hypoGraph.upsertNode({
      id: replacement.id,
      type: 'decision',
      name: replacement.id,
      aliases: [replacement.title],
    });
    for (const edge of input.currentGraph.listEdges()) {
      if (edge.type === 'governed_by' && edge.to === target.id) {
        hypoGraph.upsertEdge({
          id: `${edge.from}|governed_by|${replacement.id}`,
          from: edge.from,
          type: 'governed_by',
          to: replacement.id,
          ...(edge.propagation !== undefined ? { propagation: edge.propagation } : {}),
        });
      }
    }
  }

  const candidateSubjects = input.openSubjects.filter(
    (s) => s.status !== 'done' && s.status !== 'merged' && s.status !== 'closed',
  );

  const flips: WhatIfSubjectFlip[] = [];
  const unchanged: WhatIfSubjectFlip[] = [];

  for (const subject of candidateSubjects) {
    const beforeRes = evaluateGateA({
      subject,
      decisions: input.currentDecisions,
      graph: input.currentGraph,
      exceptions: input.exceptions,
      overrides: input.overrides,
      nowIso: input.nowIso,
    });

    const afterRes = evaluateGateA({
      subject,
      decisions: hypoDecisions,
      graph: hypoGraph,
      exceptions: input.exceptions,
      overrides: input.overrides,
      nowIso: input.nowIso,
    });

    const changed = beforeRes.effectiveVerdict !== afterRes.effectiveVerdict;
    const affectedPaths = [
      ...new Set(
        [...beforeRes.findings, ...afterRes.findings]
          .map((f) => f.graphPath?.formatted)
          .filter((p): p is string => Boolean(p)),
      ),
    ];

    const item: WhatIfSubjectFlip = {
      subjectId: subject.id,
      subjectTitle: subject.title,
      subjectKind: subject.kind,
      beforeVerdict: beforeRes.effectiveVerdict,
      afterVerdict: afterRes.effectiveVerdict,
      changed,
      affectedPaths,
    };

    if (changed) {
      flips.push(item);
    } else {
      unchanged.push(item);
    }
  }

  return {
    targetDecisionId: target.id,
    operation: input.operation,
    ...(input.hypotheticalDecision !== undefined
      ? { replacementDecisionId: input.hypotheticalDecision.id }
      : {}),
    totalSubjectsChecked: candidateSubjects.length,
    flippedCount: flips.length,
    flips,
    unchangedSubjects: unchanged,
  };
}
