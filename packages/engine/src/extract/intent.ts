import type { ChangeIntent } from '../model/types.js';

export interface TermIntentMatch {
  readonly term: string;
  readonly intent: ChangeIntent;
  readonly clauseExcerpt: string;
}

const REMOVE_PATTERNS: readonly RegExp[] = [
  /\b(?:remove|removing|removed|drop|dropping|delete|deleting|decommission|decommissioning|retire|retiring|eliminate|eliminating|uninstall|uninstalling|strip|stripping|purge|purging)\b/,
  /\b(?:migrate|migrating|move|moving|transition|transitioning|switch|switching)\s+(?:away\s+from|off(?:\s+of)?)\b/,
  /\bphase\s+out\b/,
  /\bget\s+rid\s+of\b/,
  /\b(?:without|avoid|avoiding|forbid|forbidding|ban|banning|never\s+use|do\s+not\s+use|must\s+not\s+(?:use|introduce))\b/,
];

const INTRODUCE_PATTERNS: readonly RegExp[] = [
  /\b(?:introduce|introducing|add|adding|adopt|adopting|integrate|integrating|install|installing|enable|enabling|deploy|deploying|provision|provisioning|implement|implementing|wire\s+up|spin\s+up|set\s+up)\b/,
  /\b(?:using|utilize|utilizing|leverage|leveraging)\s+(?:for|to)\b/,
  /\b(?:migrate|migrating|move|moving|switch|switching|transition|transitioning)\s+to\b/,
  /\b(?:cache|caching|store|storing|persist|persisting|queue|queueing|back|backed)\s+(?:with|in|on|via|using)\b/,
  /\bnpm\s+(?:i|install|add)\b/,
  /\b(?:pnpm|yarn|bun)\s+add\b/,
];

const MODIFY_PATTERNS: readonly RegExp[] = [
  /\b(?:upgrade|upgrading|bump|bumping|update|updating|tune|tuning|reconfigure|reconfiguring|patch|patching)\b/,
];

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitIntoClauses(text: string): readonly string[] {
  return text
    .split(/(?:[.!?\n;]+|\b(?:instead\s+of|rather\s+than|while|whereas|and\s+then)\b)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Handles directional comparative constructions inside a single clause:
 * - "replace X with Y" -> X = remove, Y = introduce
 * - "migrate/move/switch ... from X to Y" -> X = remove, Y = introduce
 */
function detectComparativePolarity(clauseLower: string, termLower: string): ChangeIntent | undefined {
  const escaped = escapeRegex(termLower);

  // "replace <...term...> with <other>" vs "replace <other> with <...term...>"
  const replaceMatch = clauseLower.match(/\breplace\s+(.+?)\s+with\s+(.+)$/);
  if (replaceMatch) {
    const oldSide = replaceMatch[1] ?? '';
    const newSide = replaceMatch[2] ?? '';
    const termRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (termRe.test(oldSide) && !termRe.test(newSide)) return 'remove';
    if (termRe.test(newSide) && !termRe.test(oldSide)) return 'introduce';
  }

  // "from <...term...> to <other>" vs "from <other> to <...term...>"
  const fromToMatch = clauseLower.match(
    /\b(?:migrate|migrating|migration|move|moving|switch|switching|transition|transitioning)\b[^,]*?\bfrom\s+(.+?)\s+to\s+(.+)$/,
  );
  if (fromToMatch) {
    const fromSide = fromToMatch[1] ?? '';
    const toSide = fromToMatch[2] ?? '';
    const termRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (termRe.test(fromSide) && !termRe.test(toSide)) return 'remove';
    if (termRe.test(toSide) && !termRe.test(fromSide)) return 'introduce';
  }

  return undefined;
}

function classifyClauseForTerm(clause: string, term: string): ChangeIntent {
  const lower = clause.toLowerCase();
  const termLower = term.toLowerCase();

  const comparative = detectComparativePolarity(lower, termLower);
  if (comparative) return comparative;

  // Check window preceding the term first (strongest grammatical govern)
  const escaped = escapeRegex(termLower);
  // Use flexible boundary matching for terms with special chars (@, /, etc.)
  const boundaryRe = new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`, 'i');
  const idxMatch = lower.match(boundaryRe);
  const termIndex = idxMatch?.index ?? 0;
  const prefix = lower.slice(Math.max(0, termIndex - 70), termIndex + termLower.length + 24);

  for (const re of REMOVE_PATTERNS) {
    if (re.test(prefix)) return 'remove';
  }
  for (const re of INTRODUCE_PATTERNS) {
    if (re.test(prefix)) return 'introduce';
  }
  for (const re of MODIFY_PATTERNS) {
    if (re.test(prefix)) return 'modify';
  }

  // Fallback to whole clause
  for (const re of REMOVE_PATTERNS) {
    if (re.test(lower)) return 'remove';
  }
  for (const re of INTRODUCE_PATTERNS) {
    if (re.test(lower)) return 'introduce';
  }
  for (const re of MODIFY_PATTERNS) {
    if (re.test(lower)) return 'modify';
  }

  return 'mention';
}

const INTENT_PRIORITY: Readonly<Record<ChangeIntent, number>> = {
  introduce: 4,
  remove: 3,
  modify: 2,
  mention: 1,
};

/**
 * Extracts deterministic direction-aware intent (`introduce` | `remove` | `modify` | `mention`)
 * for a set of canonical constraint terms across title, description, and added diff lines.
 */
export function extractTermIntent(
  textSources: readonly string[],
  terms: readonly string[],
): TermIntentMatch | undefined {
  let best: TermIntentMatch | undefined;

  for (const source of textSources) {
    if (!source) continue;
    for (const clause of splitIntoClauses(source)) {
      for (const rawTerm of terms) {
        const term = rawTerm.trim();
        if (!term) continue;
        // Use flexible boundary matching for terms with special chars (@, /, etc.)
        const escaped = escapeRegex(term);
        const boundaryRe = new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`, 'i');
        if (!boundaryRe.test(clause)) continue;

        const intent = classifyClauseForTerm(clause, term);
        if (!best || INTENT_PRIORITY[intent] > INTENT_PRIORITY[best.intent]) {
          best = {
            term,
            intent,
            clauseExcerpt: clause.length > 180 ? `${clause.slice(0, 177)}...` : clause,
          };
        }
      }
    }
  }

  return best;
}
