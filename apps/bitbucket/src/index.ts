import { kvs } from '@forge/kvs';
import {
  ARCHON_PR_REPORT_MARKER,
  evaluatePullRequestChange,
  GovernanceEngineStore,
  parseGovernanceSnapshotBundle,
  type AdvisoryMergeCheckResult,
  type GovernanceSnapshotBundle,
  type PullRequestCheckResult,
} from '@decision-intelligence/engine';
import {
  BitbucketApiError,
  fetchPullRequestDetails,
  fetchPullRequestDiff,
  fetchRepoGovernanceSnapshot,
  upsertAdvisoryPrComment,
} from './bitbucket-api';

const SNAPSHOT_KVS_KEY = 'governance:snapshot';

function buildPrResultKvsKey(repoId: string, pullRequestId: number): string {
  const cleanRepo = repoId
    .replace(/[{}]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '');
  return `pr:result:${cleanRepo || 'repo'}:${pullRequestId}`;
}

async function savePrResultSafely(
  key: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    await kvs.set(key, payload);
  } catch (kvsErr) {
    console.warn(
      JSON.stringify({
        handler: 'prEventTrigger',
        stage: 'kvs.set',
        key,
        error: kvsErr instanceof Error ? kvsErr.message : 'KVS persistence failed',
      }),
    );
  }
}

export type PrAnalysisStatus = 'evaluated' | 'failed' | 'unavailable';

class PrAnalysisFailure extends Error {
  public readonly analysisStatus: 'failed' | 'unavailable';
  public constructor(analysisStatus: 'failed' | 'unavailable', message: string) {
    super(message);
    this.name = 'PrAnalysisFailure';
    this.analysisStatus = analysisStatus;
  }
}

export interface BitbucketPrTriggerEvent {
  readonly eventType?: string;
  readonly selfGenerated?: boolean;
  readonly workspace?: { readonly uuid?: string; readonly slug?: string };
  readonly repository?: { readonly uuid?: string; readonly slug?: string; readonly name?: string };
  readonly pullrequest?: {
    readonly id?: number;
    readonly title?: string;
    readonly description?: string;
    readonly source?: { readonly branch?: { readonly name?: string } };
    readonly destination?: {
      readonly branch?: { readonly name?: string };
      readonly commit?: { readonly hash?: string };
    };
  };
  readonly actor?: { readonly accountId?: string; readonly uuid?: string };
}

export interface BitbucketMergeCheckEvent {
  readonly workspace?: { readonly uuid?: string; readonly slug?: string };
  readonly repository?: { readonly uuid?: string; readonly slug?: string; readonly name?: string };
  readonly pullrequest?: { readonly id?: number };
  readonly trigger?: { readonly type?: string };
}

function hydrateStoreFromBundle(bundle: GovernanceSnapshotBundle): GovernanceEngineStore {
  return new GovernanceEngineStore({
    principals: bundle.principals,
    decisions: bundle.decisions,
    nodes: bundle.nodes,
    edges: bundle.edges,
  });
}

async function loadGovernanceStoreForRepo(
  workspaceId: string,
  repoId: string,
  destinationRef: string,
): Promise<{ readonly store: GovernanceEngineStore; readonly snapshotSource: string }> {
  // 1. Prefer version-controlled `.archon-deciso/governance.json` on the PR destination branch
  const lookup = await fetchRepoGovernanceSnapshot(workspaceId, repoId, destinationRef);
  if (lookup.status === 'found') {
    return {
      store: hydrateStoreFromBundle(lookup.bundle),
      snapshotSource: `.archon-deciso/governance.json @ ${destinationRef} (exported ${lookup.bundle.exportedAt})`,
    };
  }
  if (lookup.status === 'corrupted') {
    // Do NOT silently fall back to [SAMPLE] if the repository contains an invalid or tampered governance snapshot
    throw new PrAnalysisFailure('failed', lookup.error);
  }
  if (lookup.status === 'error') {
    throw new PrAnalysisFailure('unavailable', lookup.error);
  }

  // 2. Fall back to workspace KVS snapshot if uploaded (only when repo has no governance.json)
  const kvsRaw = await kvs.get<unknown>(SNAPSHOT_KVS_KEY);
  if (kvsRaw !== undefined && kvsRaw !== null) {
    try {
      const kvsSnapshot = parseGovernanceSnapshotBundle(kvsRaw);
      return {
        store: hydrateStoreFromBundle(kvsSnapshot),
        snapshotSource: `Bitbucket workspace KVS snapshot (exported ${kvsSnapshot.exportedAt})`,
      };
    } catch (err) {
      throw new PrAnalysisFailure(
        'failed',
        `Workspace KVS snapshot is invalid: ${err instanceof Error ? err.message : 'parse error'}`,
      );
    }
  }

  // 3. Strict real-data boundary: NEVER silently fall back to [SAMPLE] fixtures in connected workspaces
  throw new PrAnalysisFailure(
    'unavailable',
    'No .archon-deciso/governance.json snapshot exists in this repository and no workspace governance snapshot is configured in KVS. Export and commit .archon-deciso/governance.json from Archon-Deciso in Jira.',
  );
}

function classifyFailure(err: unknown): {
  readonly status: 'failed' | 'unavailable';
  readonly reason: string;
} {
  if (err instanceof PrAnalysisFailure) {
    return { status: err.analysisStatus, reason: err.message };
  }
  if (err instanceof BitbucketApiError) {
    const isAccessOrMissing = err.httpStatus === 401 || err.httpStatus === 403 || err.httpStatus === 404 || err.httpStatus >= 500;
    return {
      status: isAccessOrMissing ? 'unavailable' : 'failed',
      reason: err.message,
    };
  }
  return {
    status: 'failed',
    reason: err instanceof Error ? err.message : 'Unexpected analysis error',
  };
}

function formatAdvisoryFailureReport(
  pullRequestId: number,
  status: 'failed' | 'unavailable',
  reason: string,
): string {
  const headline =
    status === 'unavailable'
      ? 'ANALYSIS UNAVAILABLE — Advisory Only (Merge Not Blocked)'
      : 'ANALYSIS FAILED — Advisory Only (Merge Not Blocked)';
  return [
    ARCHON_PR_REPORT_MARKER,
    `### Archon-Deciso Advisory Decision Intelligence — PR #${pullRequestId}`,
    '',
    `**Status:** \`${headline}\``,
    '',
    `**Details:** ${reason}`,
    '',
    '_Advisory merge check did not block this pull request, but governance verification could not be completed. Re-push or fix `.archon-deciso/governance.json` to re-run evaluation._',
  ].join('\n');
}

async function runPullRequestEvaluation(input: {
  readonly workspaceId: string;
  readonly repoId: string;
  readonly repoSlug: string;
  readonly pullRequestId: number;
  readonly fallbackTitle?: string | undefined;
  readonly fallbackDescription?: string | undefined;
  readonly fallbackSourceBranch?: string | undefined;
  readonly fallbackDestBranch?: string | undefined;
  readonly fallbackDestCommit?: string | undefined;
  readonly actorId?: string | undefined;
  readonly recordInLedger: boolean;
}): Promise<{
  readonly result: PullRequestCheckResult;
  readonly snapshotSource: string;
}> {
  const details = await fetchPullRequestDetails(
    input.workspaceId,
    input.repoId,
    input.pullRequestId,
  );
  const diffText = await fetchPullRequestDiff(
    input.workspaceId,
    input.repoId,
    input.pullRequestId,
  );

  const destinationRef =
    details.destinationCommitHash ??
    input.fallbackDestCommit ??
    details.destinationBranch ??
    input.fallbackDestBranch ??
    'main';

  const { store, snapshotSource } = await loadGovernanceStoreForRepo(
    input.workspaceId,
    input.repoId,
    destinationRef,
  );

  return {
    result: evaluatePullRequestChange(store, {
      prId: details.id,
      title: details.title || input.fallbackTitle || `PR #${input.pullRequestId}`,
      description: details.description || input.fallbackDescription || '',
      repositorySlug: input.repoSlug,
      sourceBranch: details.sourceBranch ?? input.fallbackSourceBranch,
      destinationBranch: details.destinationBranch ?? input.fallbackDestBranch,
      author: details.authorDisplayName,
      unifiedDiff: diffText,
      actorId: input.actorId,
      snapshotSource,
      recordInLedger: input.recordInLedger,
    }),
    snapshotSource,
  };
}

/**
 * Trigger handler for `avi:bitbucket:created:pullrequest` and `avi:bitbucket:updated:pullrequest`.
 * Evaluates changed files + dependency diffs with the shared engine and posts/updates an advisory comment.
 */
export async function prEventTrigger(event: BitbucketPrTriggerEvent): Promise<{
  readonly processed: boolean;
  readonly analysisStatus: PrAnalysisStatus;
  readonly verdict?: string | undefined;
  readonly commentAction?: 'created' | 'updated' | undefined;
  readonly reason?: string | undefined;
}> {
  if (event.selfGenerated) {
    return {
      processed: false,
      analysisStatus: 'unavailable',
      reason: 'Ignored self-generated pull request event.',
    };
  }

  const workspaceId = event.workspace?.uuid ?? event.workspace?.slug ?? '';
  const repoId = event.repository?.uuid ?? event.repository?.slug ?? '';
  const repoSlug = event.repository?.slug ?? event.repository?.name ?? repoId;
  const pullRequestId = event.pullrequest?.id;

  if (!workspaceId || !repoId || typeof pullRequestId !== 'number') {
    return {
      processed: false,
      analysisStatus: 'unavailable',
      reason: 'Incomplete Bitbucket PR event payload.',
    };
  }

  try {
    const { result, snapshotSource } = await runPullRequestEvaluation({
      workspaceId,
      repoId,
      repoSlug,
      pullRequestId,
      fallbackTitle: event.pullrequest?.title,
      fallbackDescription: event.pullrequest?.description,
      fallbackSourceBranch: event.pullrequest?.source?.branch?.name,
      fallbackDestBranch: event.pullrequest?.destination?.branch?.name,
      fallbackDestCommit: event.pullrequest?.destination?.commit?.hash,
      actorId: event.actor?.accountId ?? event.actor?.uuid,
      recordInLedger: true,
    });

    await savePrResultSafely(buildPrResultKvsKey(repoId, pullRequestId), {
      analysisStatus: 'evaluated',
      prSubjectId: result.prSubjectId,
      verdict: result.evaluation.effectiveVerdict,
      rawVerdict: result.evaluation.overallVerdict,
      citedDecisionIds: result.advisoryMergeCheck.citedDecisionIds,
      evaluatedAt: result.evaluation.evaluatedAt,
      message: result.advisoryMergeCheck.message,
    });

    const commentOutcome = await upsertAdvisoryPrComment(
      workspaceId,
      repoId,
      pullRequestId,
      result.markdownReport,
    );

    console.info(
      JSON.stringify({
        handler: 'prEventTrigger',
        eventType: event.eventType ?? 'unknown',
        repoSlug,
        pullRequestId,
        analysisStatus: 'evaluated',
        verdict: result.evaluation.effectiveVerdict,
        citedDecisionIds: result.advisoryMergeCheck.citedDecisionIds,
        snapshotSource,
        commentAction: commentOutcome.action,
      }),
    );

    return {
      processed: true,
      analysisStatus: 'evaluated',
      verdict: result.evaluation.effectiveVerdict,
      commentAction: commentOutcome.action,
    };
  } catch (err) {
    const { status, reason } = classifyFailure(err);
    await savePrResultSafely(buildPrResultKvsKey(repoId, pullRequestId), {
      analysisStatus: status,
      error: reason,
      evaluatedAt: new Date().toISOString(),
    });

    let commentAction: 'created' | 'updated' | undefined;
    try {
      const outcome = await upsertAdvisoryPrComment(
        workspaceId,
        repoId,
        pullRequestId,
        formatAdvisoryFailureReport(pullRequestId, status, reason),
      );
      commentAction = outcome.action;
    } catch {
      // If commenting also fails (e.g. missing write scope), preserve failure state without throwing unhandled
    }

    console.warn(
      JSON.stringify({
        handler: 'prEventTrigger',
        eventType: event.eventType ?? 'unknown',
        repoSlug,
        pullRequestId,
        analysisStatus: status,
        commentAction,
        reason,
      }),
    );

    return {
      processed: true,
      analysisStatus: status,
      ...(commentAction ? { commentAction } : {}),
      reason,
    };
  }
}

/**
 * Custom Bitbucket merge check (`bitbucket:mergeCheck`).
 * Strictly advisory: ALWAYS returns `{ success: true, message }` so PR merges are never blocked,
 * while transparently reporting `analysisStatus` (`evaluated` | `failed` | `unavailable`) so failures are never concealed.
 */
export async function advisoryMergeCheck(
  event: BitbucketMergeCheckEvent,
): Promise<{
  readonly success: true;
  readonly analysisStatus: PrAnalysisStatus;
  readonly message: string;
}> {
  const workspaceId = event.workspace?.uuid ?? event.workspace?.slug ?? '';
  const repoId = event.repository?.uuid ?? event.repository?.slug ?? '';
  const repoSlug = event.repository?.slug ?? event.repository?.name ?? repoId;
  const pullRequestId = event.pullrequest?.id;

  if (!workspaceId || !repoId || typeof pullRequestId !== 'number') {
    return {
      success: true,
      analysisStatus: 'unavailable',
      message:
        'Advisory check (merge not blocked): ANALYSIS UNAVAILABLE — incomplete pull request context.',
    };
  }

  try {
    const { result, snapshotSource } = await runPullRequestEvaluation({
      workspaceId,
      repoId,
      repoSlug,
      pullRequestId,
      recordInLedger: false,
    });
    const mergeCheck: AdvisoryMergeCheckResult = result.advisoryMergeCheck;
    console.info(
      JSON.stringify({
        handler: 'advisoryMergeCheck',
        trigger: event.trigger?.type ?? 'unknown',
        repoSlug,
        pullRequestId,
        analysisStatus: 'evaluated',
        verdict: mergeCheck.verdict,
        citedDecisionIds: mergeCheck.citedDecisionIds,
        snapshotSource,
      }),
    );
    return {
      success: mergeCheck.success,
      analysisStatus: 'evaluated',
      message: mergeCheck.message,
    };
  } catch (err) {
    const { status, reason } = classifyFailure(err);
    const label = status === 'unavailable' ? 'ANALYSIS UNAVAILABLE' : 'ANALYSIS FAILED';
    console.warn(
      JSON.stringify({
        handler: 'advisoryMergeCheck',
        trigger: event.trigger?.type ?? 'unknown',
        repoSlug,
        pullRequestId,
        analysisStatus: status,
        reason,
      }),
    );
    return {
      success: true,
      analysisStatus: status,
      message: `Advisory check (merge not blocked): ${label} — ${reason.slice(0, 140)}`,
    };
  }
}
