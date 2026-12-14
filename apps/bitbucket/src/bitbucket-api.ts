import api, { route } from '@forge/api';
import {
  ARCHON_PR_REPORT_MARKER,
  parseGovernanceSnapshotBundle,
  type GovernanceSnapshotBundle,
} from '@decision-intelligence/engine';

export interface BitbucketPullRequestDetails {
  readonly id: number;
  readonly title: string;
  readonly description: string;
  readonly sourceBranch?: string | undefined;
  readonly destinationBranch?: string | undefined;
  readonly destinationCommitHash?: string | undefined;
  readonly authorDisplayName?: string | undefined;
}

interface RawPrApiResponse {
  readonly id?: number;
  readonly title?: string;
  readonly description?: string;
  readonly summary?: { readonly raw?: string };
  readonly source?: { readonly branch?: { readonly name?: string } };
  readonly destination?: {
    readonly branch?: { readonly name?: string };
    readonly commit?: { readonly hash?: string };
  };
  readonly author?: {
    readonly display_name?: string;
    readonly account_id?: string;
  };
}

interface RawCommentsPage {
  readonly values?: Array<{
    readonly id?: number;
    readonly content?: { readonly raw?: string };
  }>;
}

function cleanUuidOrSlug(raw: string): string {
  return raw.trim();
}

export class BitbucketApiError extends Error {
  public readonly httpStatus: number;
  public constructor(message: string, httpStatus: number) {
    super(message);
    this.name = 'BitbucketApiError';
    this.httpStatus = httpStatus;
  }
}

export type RepoSnapshotLookupResult =
  | { readonly status: 'found'; readonly bundle: GovernanceSnapshotBundle }
  | { readonly status: 'missing' }
  | { readonly status: 'corrupted'; readonly error: string }
  | { readonly status: 'error'; readonly error: string };

export async function fetchPullRequestDetails(
  workspaceId: string,
  repoId: string,
  pullRequestId: number,
): Promise<BitbucketPullRequestDetails> {
  const ws = cleanUuidOrSlug(workspaceId);
  const repo = cleanUuidOrSlug(repoId);
  const res = await api
    .asApp()
    .requestBitbucket(route`/2.0/repositories/${ws}/${repo}/pullrequests/${pullRequestId}`);

  if (!res.ok) {
    throw new BitbucketApiError(
      `Bitbucket PR lookup failed (${res.status}) for ${ws}/${repo}#${pullRequestId}.`,
      res.status,
    );
  }

  const data = (await res.json()) as RawPrApiResponse;
  return {
    id: data.id ?? pullRequestId,
    title: data.title ?? `PR #${pullRequestId}`,
    description: data.description ?? data.summary?.raw ?? '',
    sourceBranch: data.source?.branch?.name,
    destinationBranch: data.destination?.branch?.name,
    destinationCommitHash: data.destination?.commit?.hash,
    authorDisplayName: data.author?.display_name ?? data.author?.account_id,
  };
}

export async function fetchPullRequestDiff(
  workspaceId: string,
  repoId: string,
  pullRequestId: number,
): Promise<string> {
  const ws = cleanUuidOrSlug(workspaceId);
  const repo = cleanUuidOrSlug(repoId);
  const res = await api
    .asApp()
    .requestBitbucket(route`/2.0/repositories/${ws}/${repo}/pullrequests/${pullRequestId}/diff`);

  if (!res.ok) {
    throw new BitbucketApiError(
      `Bitbucket PR diff lookup failed (${res.status}) for ${ws}/${repo}#${pullRequestId}.`,
      res.status,
    );
  }
  return res.text();
}

export async function fetchRepoGovernanceSnapshot(
  workspaceId: string,
  repoId: string,
  commitOrBranch: string,
): Promise<RepoSnapshotLookupResult> {
  const ws = cleanUuidOrSlug(workspaceId);
  const repo = cleanUuidOrSlug(repoId);
  const ref = commitOrBranch.trim() || 'HEAD';

  try {
    const res = await api
      .asApp()
      .requestBitbucket(
        route`/2.0/repositories/${ws}/${repo}/src/${ref}/.archon-deciso/governance.json`,
      );
    if (res.status === 404) {
      return { status: 'missing' };
    }
    if (!res.ok) {
      return {
        status: 'error',
        error: `Bitbucket API returned HTTP ${res.status} reading .archon-deciso/governance.json.`,
      };
    }
    const text = await res.text();
    if (!text.trim()) {
      return {
        status: 'corrupted',
        error: '.archon-deciso/governance.json exists in repository but is empty.',
      };
    }
    try {
      return { status: 'found', bundle: parseGovernanceSnapshotBundle(text) };
    } catch (parseErr) {
      return {
        status: 'corrupted',
        error:
          parseErr instanceof Error
            ? parseErr.message
            : 'Invalid or tampered .archon-deciso/governance.json snapshot.',
      };
    }
  } catch (err) {
    return {
      status: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Network error fetching .archon-deciso/governance.json.',
    };
  }
}

export async function upsertAdvisoryPrComment(
  workspaceId: string,
  repoId: string,
  pullRequestId: number,
  markdownReport: string,
): Promise<{ readonly action: 'created' | 'updated'; readonly commentId?: number | undefined }> {
  const ws = cleanUuidOrSlug(workspaceId);
  const repo = cleanUuidOrSlug(repoId);

  const listRes = await api
    .asApp()
    .requestBitbucket(
      route`/2.0/repositories/${ws}/${repo}/pullrequests/${pullRequestId}/comments`,
    );

  let existingId: number | undefined;
  if (listRes.ok) {
    const page = (await listRes.json()) as RawCommentsPage;
    const match = (page.values ?? []).find((c) =>
      (c.content?.raw ?? '').includes(ARCHON_PR_REPORT_MARKER),
    );
    existingId = match?.id;
  }

  if (existingId !== undefined) {
    const updateRes = await api
      .asApp()
      .requestBitbucket(
        route`/2.0/repositories/${ws}/${repo}/pullrequests/${pullRequestId}/comments/${existingId}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: { raw: markdownReport } }),
        },
      );
    if (!updateRes.ok) {
      throw new Error(`Failed to update PR comment ${existingId} (${updateRes.status}).`);
    }
    return { action: 'updated', commentId: existingId };
  }

  const createRes = await api
    .asApp()
    .requestBitbucket(
      route`/2.0/repositories/${ws}/${repo}/pullrequests/${pullRequestId}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: { raw: markdownReport } }),
      },
    );
  if (!createRes.ok) {
    throw new Error(`Failed to create PR comment (${createRes.status}).`);
  }
  const created = (await createRes.json()) as { readonly id?: number };
  return { action: 'created', commentId: created.id };
}
