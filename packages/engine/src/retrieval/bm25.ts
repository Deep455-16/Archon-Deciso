import type { DecisionRecord, DecisionStatus, GraveyardNotice } from '../model/types.js';

const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'has',
  'have',
  'in',
  'into',
  'is',
  'it',
  'its',
  'must',
  'not',
  'of',
  'on',
  'or',
  'our',
  'over',
  'should',
  'that',
  'the',
  'their',
  'this',
  'to',
  'was',
  'we',
  'were',
  'will',
  'with',
]);

const GRAVEYARD_STATUSES: ReadonlySet<DecisionStatus> = new Set([
  'Reversed',
  'Superseded',
  'Archived',
]);

export function tokenizeForRetrieval(text: string): readonly string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((tok) => tok.trim())
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

function decisionDocumentTokens(decision: DecisionRecord): readonly string[] {
  // Title and tags receive intentional lexical repetition weight (2x) in standard field-boosted BM25
  const constraintText = decision.constraints
    .map((c) => `${c.pattern} ${c.terms.join(' ')} ${c.quote}`)
    .join(' ');
  const combined = [
    decision.id,
    decision.title,
    decision.title,
    decision.tags.join(' '),
    decision.tags.join(' '),
    decision.statement,
    decision.rationale,
    constraintText,
  ].join(' ');
  return tokenizeForRetrieval(combined);
}

export interface Bm25ScoredDecision {
  readonly decision: DecisionRecord;
  readonly score: number;
  readonly matchedTokens: readonly string[];
}

export class Bm25Index {
  private readonly docs: readonly {
    readonly decision: DecisionRecord;
    readonly length: number;
    readonly tf: ReadonlyMap<string, number>;
  }[];
  private readonly df = new Map<string, number>();
  private readonly avgDocLength: number;

  public constructor(decisions: readonly DecisionRecord[]) {
    const entries: {
      readonly decision: DecisionRecord;
      readonly length: number;
      readonly tf: ReadonlyMap<string, number>;
    }[] = [];
    let totalLen = 0;

    for (const decision of decisions) {
      const tokens = decisionDocumentTokens(decision);
      totalLen += tokens.length;
      const tf = new Map<string, number>();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      for (const uniqueTok of tf.keys()) {
        this.df.set(uniqueTok, (this.df.get(uniqueTok) ?? 0) + 1);
      }
      entries.push({ decision, length: tokens.length, tf });
    }

    this.docs = entries;
    this.avgDocLength = entries.length > 0 ? totalLen / entries.length : 1;
  }

  public search(
    queryText: string,
    options: {
      readonly k1?: number;
      readonly b?: number;
      readonly minScore?: number;
      readonly limit?: number;
      readonly statusFilter?: ReadonlySet<DecisionStatus>;
    } = {},
  ): readonly Bm25ScoredDecision[] {
    const k1 = options.k1 ?? 1.2;
    const b = options.b ?? 0.75;
    const minScore = options.minScore ?? 0.01;
    const limit = options.limit ?? 10;
    const queryTokens = [...new Set(tokenizeForRetrieval(queryText))];
    if (queryTokens.length === 0 || this.docs.length === 0) {
      return [];
    }

    const nDocs = this.docs.length;
    const results: Bm25ScoredDecision[] = [];

    for (const doc of this.docs) {
      if (options.statusFilter && !options.statusFilter.has(doc.decision.status)) {
        continue;
      }

      let score = 0;
      const matched: string[] = [];

      for (const qTok of queryTokens) {
        const freq = doc.tf.get(qTok) ?? 0;
        if (freq === 0) continue;
        matched.push(qTok);
        const docFreq = this.df.get(qTok) ?? 0;
        // Standard Robertson-Sparck Jones smoothed IDF (non-negative)
        const idf = Math.log(1 + (nDocs - docFreq + 0.5) / (docFreq + 0.5));
        const norm = freq + k1 * (1 - b + b * (doc.length / Math.max(1, this.avgDocLength)));
        score += idf * ((freq * (k1 + 1)) / norm);
      }

      if (score >= minScore && matched.length > 0) {
        results.push({
          decision: doc.decision,
          score: Number(score.toFixed(4)),
          matchedTokens: matched.sort(),
        });
      }
    }

    results.sort(
      (a, b2) => b2.score - a.score || a.decision.id.localeCompare(b2.decision.id),
    );
    return results.slice(0, limit);
  }
}

export function retrieveGraveyardNotices(
  decisions: readonly DecisionRecord[],
  queryText: string,
  minScore = 1.0,
): readonly GraveyardNotice[] {
  const index = new Bm25Index(decisions);
  const hits = index.search(queryText, {
    statusFilter: GRAVEYARD_STATUSES,
    minScore,
    limit: 5,
  });

  return hits.map((hit) => {
    const status = hit.decision.status as 'Reversed' | 'Superseded' | 'Archived';
    const warning =
      status === 'Superseded' && hit.decision.supersededBy
        ? `${hit.decision.id} was superseded by ${hit.decision.supersededBy} — review the successor before relying on prior assumptions.`
        : status === 'Reversed'
          ? `${hit.decision.id} was explicitly reversed/rejected — do not re-propose without new architectural evidence.`
          : `${hit.decision.id} is archived historical precedent.`;
    return {
      decisionId: hit.decision.id,
      title: hit.decision.title,
      status,
      ...(hit.decision.supersededBy !== undefined
        ? { supersededBy: hit.decision.supersededBy }
        : {}),
      statement: hit.decision.statement,
      score: hit.score,
      warning,
    };
  });
}

export function searchDecisionsBM25(
  queryText: string,
  decisions: readonly DecisionRecord[],
  options: { limit?: number; minScore?: number } = {}
): readonly Bm25ScoredDecision[] {
  const index = new Bm25Index(decisions);
  return index.search(queryText, {
    limit: options.limit ?? 10,
    minScore: options.minScore ?? 0.01,
  });
}
