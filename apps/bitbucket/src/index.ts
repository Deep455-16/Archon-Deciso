import { kvs } from '@forge/kvs';
import {
  evaluatePullRequestChange,
  GovernanceEngineStore,
  parseGovernanceSnapshotBundle,
  type AdvisoryMergeCheckResult,
  type GovernanceSnapshotBundle,
  type PullRequestCheckResult,
} from '@decision-intelligence/engine';
import {
  fetchPullRequestDetails,
  fetchPullRequestDiff,
  fetchRepoGovernanceSnapshot,
  upsertAdvisoryPrComment,
} from './bitbucket-api';

const SNAPSHOT_KVS_KEY = 'governance:snapshot';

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
  const repoSnapshot = await fetchRepoGovernanceSnapshot(workspaceId, repoId, destinationRef);
  if (repoSnapshot) {
    return {
      store: hydrateStoreFromBundle(repoSnapshot),
      snapshotSource: `.archon-deciso/governance.json @ ${destinationRef} (exported ${repoSnapshot.exportedAt})`,
    };
  }

  // 2. Fall back to workspace KVS snapshot if uploaded
  try {
    const kvsRaw = await kvs.get<unknown>(SNAPSHOT_KVS_KEY);
    if (kvsRaw) {
      const kvsSnapshot = parseGovernanceSnapshotBundle(kvsRaw);
      return {
        store: hydrateStoreFromBundle(kvsSnapshot),
        snapshotSource: `Bitbucket workspace KVS snapshot (exported ${kvsSnapshot.exportedAt})`,
      };
    }
  } catch {
    // Ignore malformed KVS snapshot and fall back cleanly
  }

  // 3. Zero-config [SAMPLE] baseline so evaluation works cleanly out-of-the-box
  const sampleStore = new GovernanceEngineStore();
  sampleStore.loadSampleData('system:bitbucket-bootstrap', new Date().toISOString());
  return {
    store: sampleStore,
    snapshotSource: '[SAMPLE] Archon-Deciso baseline decisions (no .archon-deciso/governance.json found in repo)',
  };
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
}): Promise<PullRequestCheckResult> {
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

  return evaluatePullRequestChange(store, {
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
  });
}

/**
 * Trigger handler for `avi:bitbucket:created:pullrequest` and `avi:bitbucket:updated:pullrequest`.
 * Evaluates changed files + dependency diffs with the shared engine and posts/updates an advisory comment.
 */
export async function prEventTrigger(event: BitbucketPrTriggerEvent): Promise<{
  readonly processed: boolean;
  readonly verdict?: string | undefined;
  readonly commentAction?: 'created' | 'updated' | undefined;
  readonly reason?: string | undefined;
}> {
  if (event.selfGenerated) {
    return { processed: false, reason: 'Ignored self-generated pull request event.' };
  }

  const workspaceId = event.workspace?.uuid ?? event.workspace?.slug ?? '';
  const repoId = event.repository?.uuid ?? event.repository?.slug ?? '';
  const repoSlug = event.repository?.slug ?? event.repository?.name ?? repoId;
  const pullRequestId = event.pullrequest?.id;

  if (!workspaceId || !repoId || typeof pullRequestId !== 'number') {
    return { processed: false, reason: 'Incomplete Bitbucket PR event payload.' };
  }

  const result = await runPullRequestEvaluation({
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

  await kvs.set(`pr:result:${repoId}:${pullRequestId}`, {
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

  return {
    processed: true,
    verdict: result.evaluation.effectiveVerdict,
    commentAction: commentOutcome.action,
  };
}

/**
 * Custom Bitbucket merge check (`bitbucket:mergeCheck`).
 * Strictly advisory: ALWAYS returns `{ success: true, message }` so PR merges are never blocked,
 * while surfacing decision IDs and architectural findings on the PR check widget.
 */
export async function advisoryMergeCheck(
  event: BitbucketMergeCheckEvent,
): Promise<{ readonly success: true; readonly message: string }> {
  const workspaceId = event.workspace?.uuid ?? event.workspace?.slug ?? '';
  const repoId = event.repository?.uuid ?? event.repository?.slug ?? '';
  const repoSlug = event.repository?.slug ?? event.repository?.name ?? repoId;
  const pullRequestId = event.pullrequest?.id;

  if (!workspaceId || !repoId || typeof pullRequestId !== 'number') {
    return {
      success: true,
      message: 'Archon-Deciso advisory check skipped: incomplete pull request context.',
    };
  }

  try {
    const result = await runPullRequestEvaluation({
      workspaceId,
      repoId,
      repoSlug,
      pullRequestId,
      recordInLedger: false,
    });
    const mergeCheck: AdvisoryMergeCheckResult = result.advisoryMergeCheck;
    return {
      success: mergeCheck.success,
      message: mergeCheck.message,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected evaluation error';
    return {
      success: true,
      message: `Advisory check degraded gracefully (merge not blocked): ${msg.slice(0, 140)}`,
    };
  }
}
