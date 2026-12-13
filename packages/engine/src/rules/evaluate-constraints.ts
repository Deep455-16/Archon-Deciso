import { matchPackagePattern, matchPathPattern } from '@adrkit/core';
import { extractTermIntent } from '../extract/intent.js';
import type {
  ChangeIntent,
  ConfidenceClass,
  DecisionConstraint,
  DecisionRecord,
  ExtractedDependencyChange,
  ResolvedSubjectTarget,
  VerdictClass,
} from '../model/types.js';

export interface ScopeMatchSummary {
  readonly inScope: boolean;
  readonly isDirectScope: boolean;
  readonly firedMatchers: readonly { readonly type: string; readonly pattern: string }[];
}

/**
 * Evaluates a decision's `@adrkit/core`-compatible `affects` matchers against changed files,
 * changed dependencies, and resolved graph targets.
 */
export function evaluateAffectsScope(
  decision: DecisionRecord,
  changedFiles: readonly string[],
  depChanges: readonly ExtractedDependencyChange[],
  resolvedTargets: readonly ResolvedSubjectTarget[],
): ScopeMatchSummary {
  const fired: { readonly type: string; readonly pattern: string }[] = [];
  let excluded = false;

  const targetEntityKeys = new Set<string>();
  for (const t of resolvedTargets) {
    targetEntityKeys.add(t.nodeId.toLowerCase());
    targetEntityKeys.add(t.nodeName.toLowerCase());
    targetEntityKeys.add(`${t.nodeType}:${t.nodeName}`.toLowerCase());
  }

  for (const matcher of decision.affects) {
    let matched = false;
    if (matcher.type === 'path' && changedFiles.length > 0) {
      const res = matchPathPattern(matcher.pattern, changedFiles);
      matched = res.matched;
    } else if (matcher.type === 'package' && depChanges.length > 0) {
      const res = matchPackagePattern(
        matcher.pattern,
        depChanges.map((d) => ({ name: d.name, version: d.version })),
      );
      matched = res.matched;
    } else if (matcher.type === 'entity') {
      matched = targetEntityKeys.has(matcher.pattern.toLowerCase());
    }

    if (matched) {
      if (matcher.negate) {
        excluded = true;
      } else {
        fired.push({ type: matcher.type, pattern: matcher.pattern });
      }
    }
  }

  if (excluded) {
    return { inScope: false, isDirectScope: false, firedMatchers: [] };
  }

  return {
    inScope: fired.length > 0,
    isDirectScope: fired.some((f) => f.type === 'path' || f.type === 'entity' || f.type === 'package'),
    firedMatchers: fired,
  };
}

export interface EvaluatedConstraintMatch {
  readonly constraint: DecisionConstraint;
  readonly verdict: Exclude<VerdictClass, 'NOT_GOVERNED'>;
  readonly confidence: Exclude<ConfidenceClass, 'none'>;
  readonly detectedIntent: ChangeIntent;
  readonly subjectExcerpt: string;
  readonly isStructuredDiffEvidence: boolean;
}

function classifyPolarityOutcome(
  polarity: DecisionConstraint['polarity'],
  intent: ChangeIntent,
  isDirectTarget: boolean,
): {
  readonly verdict: Exclude<VerdictClass, 'NOT_GOVERNED'>;
  readonly confidence: Exclude<ConfidenceClass, 'none'>;
} {
  if (polarity === 'forbid') {
    if (intent === 'introduce') {
      return isDirectTarget
        ? { verdict: 'CONFIRMED_VIOLATION', confidence: 'deterministic' }
        : { verdict: 'POTENTIAL_CONFLICT', confidence: 'structural' };
    }
    if (intent === 'remove') {
      return {
        verdict: 'ALIGNED',
        confidence: isDirectTarget ? 'deterministic' : 'structural',
      };
    }
    // modify or ambiguous mention -> never false-positive block; route for human check
    return { verdict: 'POTENTIAL_CONFLICT', confidence: 'structural' };
  }

  // polarity === 'require'
  if (intent === 'remove') {
    return isDirectTarget
      ? { verdict: 'CONFIRMED_VIOLATION', confidence: 'deterministic' }
      : { verdict: 'POTENTIAL_CONFLICT', confidence: 'structural' };
  }
  if (intent === 'introduce' || intent === 'modify') {
    return {
      verdict: 'ALIGNED',
      confidence: isDirectTarget ? 'deterministic' : 'structural',
    };
  }
  return { verdict: 'ALIGNED', confidence: 'structural' };
}

/**
 * Evaluates all typed constraints on a decision that has been reached either via the
 * relationship graph (`isDirectGraphReach`) or via `affects` scope matchers (`isDirectAffectsScope`).
 */
export function evaluateDecisionConstraints(input: {
  readonly decision: DecisionRecord;
  readonly isDirectTarget: boolean;
  readonly changedFiles: readonly string[];
  readonly depChanges: readonly ExtractedDependencyChange[];
  readonly textSources: readonly string[];
}): readonly EvaluatedConstraintMatch[] {
  const matches: EvaluatedConstraintMatch[] = [];

  for (const constraint of input.decision.constraints) {
    // 1. Structured package manifest diff evidence (highest precedence)
    if (constraint.targetKind === 'package' || constraint.targetKind === 'technology') {
      const matchingDep = input.depChanges.find((dep) => {
        const byPattern = matchPackagePattern(constraint.pattern, [
          { name: dep.name, version: dep.version },
        ]);
        if (byPattern.matched) return true;
        return constraint.terms.some((t) => t.toLowerCase() === dep.name.toLowerCase());
      });

      if (matchingDep) {
        const outcome = classifyPolarityOutcome(
          constraint.polarity,
          matchingDep.intent,
          input.isDirectTarget,
        );
        matches.push({
          constraint,
          verdict: outcome.verdict,
          confidence: outcome.confidence,
          detectedIntent: matchingDep.intent,
          subjectExcerpt: `${matchingDep.sourceFile}: ${matchingDep.excerpt}`,
          isStructuredDiffEvidence: true,
        });
        continue;
      }
    }

    // 2. Path glob constraint on changed files
    if (constraint.targetKind === 'path' && input.changedFiles.length > 0) {
      const pathRes = matchPathPattern(constraint.pattern, input.changedFiles);
      if (pathRes.matched) {
        const matchedFile =
          input.changedFiles.find((f) => matchPathPattern(constraint.pattern, [f]).matched) ??
          input.changedFiles[0] ??
          constraint.pattern;
        const textIntent = extractTermIntent(input.textSources, constraint.terms);
        const intent: ChangeIntent = textIntent?.intent ?? 'introduce';
        const outcome = classifyPolarityOutcome(constraint.polarity, intent, input.isDirectTarget);
        matches.push({
          constraint,
          verdict: outcome.verdict,
          confidence: outcome.confidence,
          detectedIntent: intent,
          subjectExcerpt: `Changed path "${matchedFile}" matches "${constraint.pattern}"`,
          isStructuredDiffEvidence: true,
        });
        continue;
      }
    }

    // 3. Clause-level direction-aware text intent match
    const textHit = extractTermIntent(input.textSources, [
      constraint.pattern.split('@')[0] ?? constraint.pattern,
      ...constraint.terms,
    ]);
    if (textHit) {
      const outcome = classifyPolarityOutcome(
        constraint.polarity,
        textHit.intent,
        input.isDirectTarget,
      );
      matches.push({
        constraint,
        verdict: outcome.verdict,
        confidence: outcome.confidence,
        detectedIntent: textHit.intent,
        subjectExcerpt: textHit.clauseExcerpt,
        isStructuredDiffEvidence: false,
      });
    }
  }

  return matches;
}
