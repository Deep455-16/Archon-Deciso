import {
  canViewDecision,
  hiddenDecisionIds,
  type GovernanceEngineStore,
} from '@decision-intelligence/engine';

export const RESTRICTED_NOTICE =
  'A restricted decision applies to this change. Ask the decision owner or a site admin for details.';

/** Throws "not found" (not "forbidden") so a restricted decision's existence is not confirmed. */
export function assertDecisionVisible(
  store: GovernanceEngineStore,
  decisionId: string,
  viewerId: string | null,
): void {
  const d = store.getDecision(decisionId);
  if (d && !canViewDecision(d, viewerId, store.listPrincipals())) {
    throw new Error(`Decision "${decisionId}" not found.`);
  }
}

/** Removes array items and blanks strings that mention a decision the viewer cannot see. */
export function stripHiddenDeep<T>(value: T, hidden: ReadonlySet<string>): T {
  if (hidden.size === 0) return value;
  const has = (v: unknown): boolean => {
    const json = JSON.stringify(v) ?? '';
    for (const id of hidden) if (json.includes(id)) return true;
    return false;
  };
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => !has(x)).map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, x]) => [
          k,
          typeof x === 'string' && has(x) ? RESTRICTED_NOTICE : walk(x),
        ]),
      );
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * Change checks evaluate against EVERY decision (enforcement must not depend on who is asking),
 * but what the viewer is shown is redacted: a restricted decision they cannot see appears only as
 * a generic notice with its verdict, never its ID, title, text, evidence, path or approvers.
 */
export function redactForViewer<T extends Record<string, unknown>>(
  store: GovernanceEngineStore,
  out: T,
  viewerId: string | null,
): T {
  const hidden = hiddenDecisionIds(store.listDecisions(), viewerId, store.listPrincipals());
  if (hidden.size === 0) return out;
  const mentions = (v: unknown): boolean => {
    const json = JSON.stringify(v) ?? '';
    for (const id of hidden) if (json.includes(id)) return true;
    return false;
  };
  const copy: Record<string, unknown> = { ...out };
  const evaluation = (copy['evaluation'] ?? copy) as Record<string, unknown>;
  const target = copy['evaluation'] ? { ...evaluation } : copy;
  const cls = target['classifications'];
  const hadHiddenFinding =
    Array.isArray(cls) &&
    cls.some((c: Record<string, unknown>) => hidden.has(String(c['decisionId'])));
  if (Array.isArray(cls)) {
    target['classifications'] = cls.map((c: Record<string, unknown>) =>
      hidden.has(String(c['decisionId']))
        ? {
            verdict: c['verdict'],
            confidence: c['confidence'],
            decisionId: 'RESTRICTED',
            decisionTitle: 'Restricted decision',
            constraintIds: [],
            recommendation: 'Contact the decision owner before proceeding.',
            explanation: RESTRICTED_NOTICE,
            evidence: [],
          }
        : c,
    );
  }
  for (const key of ['deterministicChecks', 'retrievalResults'] as const) {
    const arr = target[key];
    if (Array.isArray(arr)) target[key] = arr.filter((x) => !mentions(x));
  }
  for (const key of ['groundedExplanation', 'markdownReport'] as const) {
    if (key in target && mentions(target[key])) target[key] = RESTRICTED_NOTICE;
  }
  if (hadHiddenFinding && Array.isArray(target['routedApprovers'])) {
    const visibleApprovers = new Set<string>();
    for (const c of cls as Array<Record<string, unknown>>) {
      const decId = String(c['decisionId']);
      if (hidden.has(decId)) continue;
      if (c['verdict'] !== 'CONFIRMED_VIOLATION' && c['verdict'] !== 'POTENTIAL_CONFLICT') continue;
      if (c['activeExceptionId']) continue;
      const d = store.getDecision(decId);
      if (d) for (const a of d.approvers) visibleApprovers.add(a);
    }
    target['routedApprovers'] = (target['routedApprovers'] as unknown[]).filter(
      (a): a is string => typeof a === 'string' && visibleApprovers.has(a),
    );
  }
  for (const key of ['routedApprovers', 'issueExceptions', 'advisoryMergeCheck'] as const) {
    if (key in target && mentions(target[key])) target[key] = Array.isArray(target[key]) ? [] : null;
  }
  if (copy['evaluation']) copy['evaluation'] = target;
  return copy as T;
}

