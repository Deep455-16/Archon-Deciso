import type {
  AuditLedgerEntry,
  DecisionRecord,
  PrincipalRecord,
} from '../model/types.js';
import type { GovernanceStateSnapshot } from '../store/memory-store.js';

/** A decision is restricted when it names an explicit audience. */
export function isDecisionRestricted(decision: DecisionRecord): boolean {
  return (decision.visibleTo ?? []).length > 0;
}

/**
 * Whether `viewerId` may see `decision`. `viewerId === null` means the caller could not be
 * authenticated, so only unrestricted decisions are visible (fail closed).
 */
export function canViewDecision(
  decision: DecisionRecord,
  viewerId: string | null,
  principals: readonly PrincipalRecord[],
): boolean {
  if (!isDecisionRestricted(decision)) return true;
  if (!viewerId) return false;
  const viewer = principals.find((p) => p.id === viewerId && p.active && p.kind === 'human');
  if (viewer?.isSiteAdmin) return true;
  if ((decision.visibleTo ?? []).includes(viewerId)) return true;
  if (decision.owner === viewerId || decision.proposedBy === viewerId) return true;
  if (decision.approvers.includes(viewerId) || decision.deciders.includes(viewerId)) return true;
  return principals.some(
    (p) =>
      p.kind === 'team' &&
      p.active &&
      (decision.approvers.includes(p.id) ||
        decision.deciders.includes(p.id) ||
        (decision.visibleTo ?? []).includes(p.id)) &&
      (p.members ?? []).includes(viewerId),
  );
}

/** IDs of restricted decisions the viewer may NOT see. */
export function hiddenDecisionIds(
  decisions: readonly DecisionRecord[],
  viewerId: string | null,
  principals: readonly PrincipalRecord[],
): ReadonlySet<string> {
  return new Set(
    decisions.filter((d) => !canViewDecision(d, viewerId, principals)).map((d) => d.id),
  );
}

function mentionsAny(value: unknown, ids: ReadonlySet<string>): boolean {
  if (ids.size === 0) return false;
  const json = JSON.stringify(value) ?? '';
  for (const id of ids) {
    if (json.includes(id)) return true;
  }
  return false;
}

/**
 * Returns a copy of the snapshot with everything that belongs to, or cites, a decision the viewer
 * cannot see removed: the decision, its versions, graph edges, exceptions, Gate B results,
 * overrides, stored Gate A evaluations and audit entries. Fails closed: anything that merely
 * mentions a hidden decision ID is dropped. The audit chain of the scoped copy is therefore a
 * filtered view and must not be used to verify the ledger; verify against the full store.
 */
export function scopeSnapshotForViewer(
  snapshot: GovernanceStateSnapshot,
  viewerId: string | null,
): GovernanceStateSnapshot {
  const hidden = hiddenDecisionIds(snapshot.decisions, viewerId, snapshot.principals);
  if (hidden.size === 0) return snapshot;
  const ledger: AuditLedgerEntry[] = snapshot.ledger.filter(
    (e) =>
      !(e.decisionId !== undefined && hidden.has(e.decisionId)) &&
      !mentionsAny(e.evidenceSnapshot, hidden) &&
      !mentionsAny(e.summary, hidden),
  );
  const evaluations = Object.fromEntries(
    Object.entries(snapshot.evaluations).filter(([, ev]) => !mentionsAny(ev, hidden)),
  );
  return {
    ...snapshot,
    decisions: snapshot.decisions.filter((d) => !hidden.has(d.id)),
    versions: snapshot.versions.filter((v) => !hidden.has(v.decisionId)),
    nodes: snapshot.nodes.filter((n) => !hidden.has(n.id)),
    edges: snapshot.edges.filter((e) => !hidden.has(e.from) && !hidden.has(e.to)),
    evaluations,
    gateBEvaluations: Object.fromEntries(
      Object.entries(snapshot.gateBEvaluations).filter(([id]) => !hidden.has(id)),
    ),
    exceptions: snapshot.exceptions.filter((x) => !hidden.has(x.decisionId)),
    overrides: snapshot.overrides.filter((o) => !mentionsAny(o, hidden)),
    ledger,
  };
}
