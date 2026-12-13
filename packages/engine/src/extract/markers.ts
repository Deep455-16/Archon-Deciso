/**
 * Scans free text (PR descriptions, commit messages, Jira issues, unified diff added lines)
 * for explicit `@adr` / `@adr-id` markers such as `@adr DEC-002`, `@adr 0002`, or `@adr-id: DEC-001`.
 * Pure in-memory implementation inspired by `@adrkit/core` markers (without `node:fs`).
 */

const MARKER_RE = /@adr(?:-id)?\s*:?\s*(DEC-\d{3,}|\d{4,})\b/gi;

export function normalizeDecisionRef(rawRef: string, knownByAdrId?: ReadonlyMap<string, string>): string {
  const upper = rawRef.trim().toUpperCase();
  if (upper.startsWith('DEC-')) {
    return upper;
  }
  if (/^\d{4,}$/.test(upper)) {
    const mapped = knownByAdrId?.get(upper);
    if (mapped) return mapped;
    const numeric = Number.parseInt(upper, 10);
    return `DEC-${String(numeric).padStart(3, '0')}`;
  }
  return upper;
}

export function extractAdrMarkers(
  texts: readonly string[],
  knownByAdrId?: ReadonlyMap<string, string>,
): readonly string[] {
  const found = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(MARKER_RE)) {
      const token = match[1];
      if (token) {
        found.add(normalizeDecisionRef(token, knownByAdrId));
      }
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}
