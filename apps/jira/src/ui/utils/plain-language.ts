import type { ThemeAppearance } from '@atlaskit/lozenge';
import { toSafeText } from '../theme/styles';

export type PlainVerdict =
  | 'CONFIRMED_VIOLATION'
  | 'POTENTIAL_CONFLICT'
  | 'ALIGNED'
  | 'NOT_GOVERNED';

export interface PlainVerdictPresentation {
  readonly label: string;
  readonly appearance: ThemeAppearance;
  readonly summary: string;
}

/**
 * Converts internal engine verdict codes into plain everyday English and
 * Atlassian Design System Lozenge appearances.
 */
export function presentVerdict(
  overallVerdict?: string,
  effectiveVerdict?: string,
): PlainVerdictPresentation {
  const effective = effectiveVerdict || overallVerdict || 'NOT_GOVERNED';
  if (
    overallVerdict &&
    effectiveVerdict &&
    overallVerdict !== effectiveVerdict &&
    effectiveVerdict === 'ALIGNED'
  ) {
    return {
      label: 'Covered by temporary exception',
      appearance: 'inprogress',
      summary: 'A conflicting rule applies here, but an approved temporary exception is active.',
    };
  }

  switch (effective) {
    case 'CONFIRMED_VIOLATION':
      return {
        label: 'Conflicts with decision',
        appearance: 'removed',
        summary: 'This work conflicts with one or more recorded engineering decisions.',
      };
    case 'POTENTIAL_CONFLICT':
      return {
        label: 'Needs review',
        appearance: 'moved',
        summary: 'A recorded decision on this service or a connected service may apply.',
      };
    case 'ALIGNED':
      return {
        label: 'Follows decision',
        appearance: 'success',
        summary: 'This work matches recorded architectural rules.',
      };
    case 'NOT_GOVERNED':
    default:
      return {
        label: 'No recorded decision applies',
        appearance: 'default',
        summary: 'No recorded architectural decision covers this service or topic.',
      };
  }
}

export function presentDecisionStatus(status: string): {
  readonly label: string;
  readonly appearance: ThemeAppearance;
} {
  switch (status) {
    case 'Approved':
      return { label: 'Approved', appearance: 'success' };
    case 'In Review':
    case 'Proposed':
      return { label: 'Waiting for approval', appearance: 'inprogress' };
    case 'Superseded':
      return { label: 'Superseded', appearance: 'moved' };
    case 'Reversed':
      return { label: 'Rejected', appearance: 'removed' };
    case 'Archived':
      return { label: 'Archived', appearance: 'default' };
    case 'Draft':
    default:
      return { label: status || 'Draft', appearance: 'default' };
  }
}

export function presentReversibility(value: string): string {
  if (value === 'one-way-door') return 'Hard to undo';
  if (value === 'two-way-door') return 'Easy to undo';
  return value;
}

export function presentImpactScope(blastRadius: string): string {
  switch (blastRadius) {
    case 'component':
      return 'One service';
    case 'team':
      return 'One team';
    case 'cross-team':
      return 'Across teams';
    case 'org':
      return 'Whole organisation';
    default:
      return blastRadius;
  }
}

const ABBREVIATION_BEFORE_DOT = /(?:^|[\s(])(?:vs|e\.g|i\.e|etc|mr|mrs|ms|dr|prof|sr|jr|st|no|fig|approx|v\d+)$/i;

function findSentenceEnd(text: string): number {
  const regex = /[.!?](?:\s|$)/g;
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    const idx = match.index;
    if (text[idx] === '.') {
      const before = text.slice(0, idx);
      if (ABBREVIATION_BEFORE_DOT.test(before)) {
        match = regex.exec(text);
        continue;
      }
    }
    return idx;
  }
  return -1;
}

/**
 * Strips internal jargon (Gate A, Gate B, BM25, NOT_GOVERNED, etc.) from
 * user-facing sentences while preserving raw text inside collapsed Details.
 */
export function sanitizePlainSentence(raw: unknown, fallback: string): string {
  const safe = toSafeText(raw).trim();
  if (!safe) return fallback;

  const cleaned = safe
    .replace(/\bGate A\b/gi, 'change check')
    .replace(/\bGate B(?: Pass-0)?\b/gi, 'proposal conflict check')
    .replace(/\bBM25\b/gi, 'text match')
    .replace(/\bCONFIRMED_VIOLATION\b/g, 'conflicts with decision')
    .replace(/\bPOTENTIAL_CONFLICT\b/g, 'needs review')
    .replace(/\bNOT_GOVERNED\b/g, 'no recorded decision applies')
    .replace(/\bALIGNED\b/g, 'follows decision')
    .replace(/\bblast radius\b/gi, 'impact scope')
    .replace(/\bone-way-door\b/gi, 'hard to undo')
    .replace(/\btwo-way-door\b/gi, 'easy to undo')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  const firstEnd = findSentenceEnd(cleaned);
  const sentence = firstEnd >= 0 ? cleaned.slice(0, firstEnd + 1) : `${cleaned}.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
