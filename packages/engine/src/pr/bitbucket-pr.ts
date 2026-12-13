import { createHash } from 'node:crypto';
import { canonicalStringify } from '@adrkit/core';
import type {
  ChangeSubject,
  DecisionRecord,
  GateAEvaluationResult,
  GraphEdge,
  GraphNode,
  PackageJsonDiffInput,
  PrincipalRecord,
  VerdictClass,
} from '../model/types.js';
import type { GovernanceEngineStore } from '../store/memory-store.js';

export const ARCHON_PR_REPORT_MARKER = '<!-- archon-deciso-pr-report -->';
export const GOVERNANCE_SNAPSHOT_FORMAT = 'archon-deciso.governance-snapshot.v1';

export interface GovernanceSnapshotBundle {
  readonly format: typeof GOVERNANCE_SNAPSHOT_FORMAT;
  readonly exportedAt: string;
  readonly exportedBy: string;
  readonly checksumSha256: string;
  readonly decisions: readonly DecisionRecord[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly principals: readonly PrincipalRecord[];
}

export interface PullRequestCheckInput {
  readonly prId: number | string;
  readonly title: string;
  readonly description?: string | undefined;
  readonly repositorySlug?: string | undefined;
  readonly sourceBranch?: string | undefined;
  readonly destinationBranch?: string | undefined;
  readonly author?: string | undefined;
  readonly changedFiles?: readonly string[] | undefined;
  readonly unifiedDiff?: string | undefined;
  readonly packageJsonDiff?: PackageJsonDiffInput | undefined;
  readonly actorId?: string | undefined;
  readonly nowIso?: string | undefined;
  readonly snapshotSource?: string | undefined;
  readonly recordInLedger?: boolean | undefined;
}

export interface AdvisoryMergeCheckResult {
  /** Always true in advisory-only mode so Bitbucket PR merging is never blocked. */
  readonly success: true;
  readonly advisoryOnly: true;
  readonly verdict: VerdictClass;
  readonly citedDecisionIds: readonly string[];
  readonly message: string;
}

export interface PullRequestCheckResult {
  readonly prSubjectId: string;
  readonly evaluation: GateAEvaluationResult;
  readonly advisoryMergeCheck: AdvisoryMergeCheckResult;
  readonly markdownReport: string;
}

function computeBundleChecksum(payload: {
  readonly format: string;
  readonly exportedAt: string;
  readonly exportedBy: string;
  readonly decisions: readonly DecisionRecord[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly principals: readonly PrincipalRecord[];
}): string {
  return createHash('sha256').update(canonicalStringify(payload)).digest('hex');
}

/**
 * Exports active/historical decisions, typed graph topology, and registered principals
 * into a verifiable, commit-friendly `.archon-deciso/governance.json` bundle so isolated
 * Bitbucket Forge installations can evaluate PRs deterministically.
 */
export function exportGovernanceSnapshotBundle(
  store: GovernanceEngineStore,
  exportedBy = 'archon-deciso:jira',
  nowIso = new Date().toISOString(),
): GovernanceSnapshotBundle {
  const payload = {
    format: GOVERNANCE_SNAPSHOT_FORMAT,
    exportedAt: nowIso,
    exportedBy,
    decisions: store.listDecisions(),
    nodes: store.getGraph().listNodes(),
    edges: store.getGraph().listEdges(),
    principals: store.listPrincipals(),
  } as const;
  return {
    ...payload,
    checksumSha256: computeBundleChecksum(payload),
  };
}

/**
 * Parses and integrity-checks a `.archon-deciso/governance.json` bundle.
 */
export function parseGovernanceSnapshotBundle(raw: unknown): GovernanceSnapshotBundle {
  const obj = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (!obj || typeof obj !== 'object') {
    throw new Error('Invalid governance snapshot: expected a JSON object.');
  }
  const bundle = obj as Partial<GovernanceSnapshotBundle>;
  if (bundle.format !== GOVERNANCE_SNAPSHOT_FORMAT) {
    throw new Error(
      `Unsupported governance snapshot format "${String(bundle.format)}". Expected "${GOVERNANCE_SNAPSHOT_FORMAT}".`,
    );
  }
  if (
    !Array.isArray(bundle.decisions) ||
    !Array.isArray(bundle.nodes) ||
    !Array.isArray(bundle.edges) ||
    !Array.isArray(bundle.principals)
  ) {
    throw new Error('Malformed governance snapshot: missing decisions, nodes, edges, or principals.');
  }
  const expected = computeBundleChecksum({
    format: bundle.format,
    exportedAt: String(bundle.exportedAt ?? ''),
    exportedBy: String(bundle.exportedBy ?? ''),
    decisions: bundle.decisions,
    nodes: bundle.nodes,
    edges: bundle.edges,
    principals: bundle.principals,
  });
  if (bundle.checksumSha256 !== expected) {
    throw new Error(
      'Governance snapshot checksum mismatch: snapshot appears corrupted or tampered with.',
    );
  }
  return bundle as GovernanceSnapshotBundle;
}

function buildAdvisoryMergeCheck(evaluation: GateAEvaluationResult): AdvisoryMergeCheckResult {
  const verdict = evaluation.effectiveVerdict;
  const citedDecisionIds = [
    ...new Set(evaluation.findings.map((f) => f.decisionId)),
  ];
  const citedList = citedDecisionIds.join(', ');

  let message: string;
  if (verdict === 'CONFIRMED_VIOLATION') {
    message = `Advisory only (merge not blocked): ${evaluation.findings.filter((f) => f.verdict === 'CONFIRMED_VIOLATION').length} architectural violation(s) (${citedList}).`;
  } else if (verdict === 'POTENTIAL_CONFLICT') {
    message = `Advisory only (merge not blocked): potential conflict with ${citedList}. Review recommended.`;
  } else if (verdict === 'ALIGNED') {
    message = `Advisory check aligned with ${citedList || 'governing decisions'}.`;
  } else {
    message = 'Advisory check: no governing architectural decisions apply to this PR.';
  }

  return {
    success: true,
    advisoryOnly: true,
    verdict,
    citedDecisionIds,
    message: message.slice(0, 240),
  };
}

function verdictBadgeLabel(verdict: VerdictClass): string {
  switch (verdict) {
    case 'CONFIRMED_VIOLATION':
      return 'CONFIRMED VIOLATION';
    case 'POTENTIAL_CONFLICT':
      return 'POTENTIAL CONFLICT';
    case 'ALIGNED':
      return 'ALIGNED';
    case 'NOT_GOVERNED':
      return 'NOT GOVERNED';
  }
}

export function formatPullRequestMarkdownReport(input: {
  readonly prId: number | string;
  readonly title: string;
  readonly repositorySlug?: string | undefined;
  readonly sourceBranch?: string | undefined;
  readonly destinationBranch?: string | undefined;
  readonly evaluation: GateAEvaluationResult;
  readonly snapshotSource?: string | undefined;
}): string {
  const { evaluation } = input;
  const lines: string[] = [
    ARCHON_PR_REPORT_MARKER,
    `### Archon-Deciso Decision Check — ${verdictBadgeLabel(evaluation.effectiveVerdict)}`,
    '',
    `> **Advisory Only — Merge Not Blocked.** Evaluated PR \`#${input.prId}\`${
      input.repositorySlug ? ` in \`${input.repositorySlug}\`` : ''
    }${
      input.sourceBranch && input.destinationBranch
        ? ` (\`${input.sourceBranch}\` → \`${input.destinationBranch}\`)`
        : ''
    }.`,
    '',
  ];

  if (evaluation.effectiveVerdict !== evaluation.overallVerdict) {
    lines.push(
      `- **Effective Verdict:** \`${evaluation.effectiveVerdict}\` (Raw: \`${evaluation.overallVerdict}\` waived by active exception)`,
    );
  } else {
    lines.push(`- **Verdict:** \`${evaluation.overallVerdict}\` (Confidence: \`${evaluation.confidence}\`)`);
  }

  if (input.snapshotSource) {
    lines.push(`- **Governance Source:** ${input.snapshotSource}`);
  }

  if (evaluation.changedFiles.length > 0) {
    lines.push(
      `- **Changed Files (${evaluation.changedFiles.length}):** ${evaluation.changedFiles
        .slice(0, 8)
        .map((f) => `\`${f}\``)
        .join(', ')}${evaluation.changedFiles.length > 8 ? '…' : ''}`,
    );
  }

  if (evaluation.extractedDependencies.length > 0) {
    lines.push(
      `- **Dependency Diffs:** ${evaluation.extractedDependencies
        .map((d) => `\`${d.intent}\` \`${d.name}@${d.version}\` (${d.sourceFile})`)
        .join('; ')}`,
    );
  }

  lines.push('');

  if (evaluation.findings.length === 0) {
    lines.push(evaluation.groundedExplanation.summary);
  } else {
    lines.push('#### Decision Evidence');
    for (const f of evaluation.findings) {
      lines.push(
        `- **\`${f.decisionId}\` (${f.verdict})** — *${f.decisionTitle}*`,
      );
      if (f.graphPath) {
        lines.push(`  - **Graph Path:** \`${f.graphPath.formatted}\``);
      }
      lines.push(`  - **Evidence:** ${f.subjectExcerpt || f.quotedEvidence}`);
      lines.push(`  - **Rule Quote:** "${f.quotedEvidence}"`);
      if (f.recommendation) {
        lines.push(`  - **Recommendation:** ${f.recommendation}`);
      }
    }
  }

  if (evaluation.graveyardNotices.length > 0) {
    lines.push('', '#### Superseded / Rejected Decision History');
    for (const g of evaluation.graveyardNotices) {
      lines.push(`- \`${g.decisionId}\` (${g.status}): ${g.title}`);
    }
  }

  return lines.join('\n');
}

/**
 * Evaluates a Bitbucket pull request (changed files, unified diff, and package.json diffs)
 * through the deterministic Gate A engine and returns a non-blocking advisory merge check
 * plus an idempotent Markdown report for the PR conversation.
 */
export function evaluatePullRequestChange(
  store: GovernanceEngineStore,
  input: PullRequestCheckInput,
): PullRequestCheckResult {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const repoPart = input.repositorySlug?.trim() || 'repo';
  const subjectId = `PR:${repoPart}#${input.prId}`;

  const subject: ChangeSubject = {
    id: subjectId,
    kind: 'unified_diff',
    title: input.title,
    description: input.description ?? '',
    status: 'open',
    ...(input.repositorySlug?.trim() ? { componentNames: [input.repositorySlug.trim()] } : {}),
    ...(input.changedFiles ? { changedFiles: input.changedFiles } : {}),
    ...(input.unifiedDiff !== undefined ? { unifiedDiff: input.unifiedDiff } : {}),
    ...(input.packageJsonDiff !== undefined ? { packageJsonDiff: input.packageJsonDiff } : {}),
    ...(input.author ? { author: input.author } : {}),
    isSample: false,
    createdAt: nowIso,
  };

  const actorId = input.actorId?.trim() || input.author?.trim() || 'bitbucket:pr-check';
  const evaluation =
    input.recordInLedger === false
      ? store.previewChangeImpact(
          {
            title: subject.title,
            description: subject.description,
            componentNames: subject.componentNames,
            changedFiles: subject.changedFiles,
            unifiedDiff: subject.unifiedDiff,
            packageJsonDiff: subject.packageJsonDiff,
          },
          nowIso,
        ).evaluation
      : store.evaluateChangeGateA(subject, actorId, nowIso);

  const advisoryMergeCheck = buildAdvisoryMergeCheck(evaluation);
  const markdownReport = formatPullRequestMarkdownReport({
    prId: input.prId,
    title: input.title,
    repositorySlug: input.repositorySlug,
    sourceBranch: input.sourceBranch,
    destinationBranch: input.destinationBranch,
    evaluation,
    snapshotSource: input.snapshotSource,
  });

  return {
    prSubjectId: subjectId,
    evaluation,
    advisoryMergeCheck,
    markdownReport,
  };
}
