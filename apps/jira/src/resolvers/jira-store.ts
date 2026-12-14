import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import {
  createSampleDataset,
  GovernanceEngineStore,
  type GovernanceStateSnapshot,
} from '@decision-intelligence/engine';

const CHUNK_SIZE = 60_000;
const HEAD_KEY = 'state:head';
const LEGACY_COUNT_KEY = 'state:count';
const MAX_CAS_RETRIES = 6;

interface StateHeadRecord {
  readonly rev: number;
  readonly chunkCount: number;
  readonly updatedAt: string;
}

function claimKey(rev: number): string {
  return `state:claim:${rev}`;
}

function chunkKey(rev: number, index: number): string {
  return `state:v${rev}:${index}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHeadRecord(val: unknown): val is StateHeadRecord {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as StateHeadRecord).rev === 'number' &&
    typeof (val as StateHeadRecord).chunkCount === 'number'
  );
}

async function readChunkedSnapshot(
  rev: number,
  chunkCount: number,
): Promise<GovernanceEngineStore> {
  const chunkPromises: Promise<unknown>[] = [];
  for (let i = 0; i < chunkCount; i += 1) {
    chunkPromises.push(kvs.get<string>(chunkKey(rev, i)));
  }
  const parts = await Promise.all(chunkPromises);
  const json = parts.map((p, idx) => {
    if (typeof p !== 'string') {
      throw new Error(`Corrupt KVS snapshot: missing chunk ${chunkKey(rev, idx)}.`);
    }
    return p;
  }).join('');
  const parsed = JSON.parse(json) as Partial<GovernanceStateSnapshot>;
  return new GovernanceEngineStore(parsed);
}

async function readLegacySnapshot(): Promise<GovernanceEngineStore | null> {
  const count = await kvs.get<number>(LEGACY_COUNT_KEY);
  if (typeof count !== 'number' || count <= 0) {
    return null;
  }
  const chunkPromises: Promise<unknown>[] = [];
  for (let i = 0; i < count; i += 1) {
    chunkPromises.push(kvs.get<string>(`state:${i}`));
  }
  const parts = await Promise.all(chunkPromises);
  if (parts.some((p) => typeof p !== 'string')) {
    return null;
  }
  const json = (parts as string[]).join('');
  return new GovernanceEngineStore(JSON.parse(json) as Partial<GovernanceStateSnapshot>);
}

async function cleanupOldRevision(oldRev: number): Promise<void> {
  if (oldRev <= 0) return;
  try {
    await kvs.delete(claimKey(oldRev));
    for (let i = 0; i < 32; i += 1) {
      const existing = await kvs.get<string>(chunkKey(oldRev, i));
      if (existing === undefined) break;
      await kvs.delete(chunkKey(oldRev, i));
    }
  } catch {
    // Best-effort cleanup; never fail a committed write
  }
}

async function tryCommitSnapshot(
  store: GovernanceEngineStore,
  expectedRev: number,
): Promise<boolean> {
  const nextRev = expectedRev + 1;
  const nowIso = new Date().toISOString();

  // Optimistic CAS lock via FAIL_IF_EXISTS on the monotonic next revision claim key.
  try {
    await kvs.set(
      claimKey(nextRev),
      { claimedAt: nowIso },
      { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 60, unit: 'SECONDS' } },
    );
  } catch {
    return false;
  }

  const json = JSON.stringify(store.exportSnapshot());
  const chunkCount = Math.max(1, Math.ceil(json.length / CHUNK_SIZE));

  const chunkWrites: Promise<void>[] = [];
  for (let i = 0; i < chunkCount; i += 1) {
    chunkWrites.push(
      kvs.set(chunkKey(nextRev, i), json.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)),
    );
  }
  await Promise.all(chunkWrites);

  const nextHead: StateHeadRecord = {
    rev: nextRev,
    chunkCount,
    updatedAt: nowIso,
  };
  await kvs.set(HEAD_KEY, nextHead);

  // Clean up superseded revision chunks >= 2 revisions behind so active readers finish safely.
  void cleanupOldRevision(expectedRev - 1);
  return true;
}

export async function loadStoreWithRevision(): Promise<{
  readonly store: GovernanceEngineStore;
  readonly rev: number;
}> {
  const head = await kvs.get<StateHeadRecord>(HEAD_KEY);
  if (isHeadRecord(head) && head.chunkCount > 0) {
    const store = await readChunkedSnapshot(head.rev, head.chunkCount);
    return { store, rev: head.rev };
  }

  const legacy = await readLegacySnapshot();
  if (legacy) {
    return { store: legacy, rev: 0 };
  }

  // Initial seed on fresh installation
  const fresh = new GovernanceEngineStore();
  const seedIso = new Date().toISOString();
  fresh.loadSampleData('system:seed', seedIso);
  const sampleBundle = createSampleDataset();
  for (const subject of Object.values(sampleBundle.demoSubjects)) {
    fresh.evaluateChangeGateA(subject, 'system:seed', seedIso);
  }
  const committed = await tryCommitSnapshot(fresh, 0);
  if (committed) {
    return { store: fresh, rev: 1 };
  }

  // Another concurrent invocation won cold-start seed; load its committed head.
  const seededHead = await kvs.get<StateHeadRecord>(HEAD_KEY);
  if (isHeadRecord(seededHead) && seededHead.chunkCount > 0) {
    const store = await readChunkedSnapshot(seededHead.rev, seededHead.chunkCount);
    return { store, rev: seededHead.rev };
  }

  return { store: fresh, rev: 0 };
}

/**
 * Read-only store load (performs zero KVS writes unless cold-start seeding).
 */
export async function readStore(): Promise<GovernanceEngineStore> {
  const { store } = await loadStoreWithRevision();
  return store;
}

export async function loadStore(): Promise<GovernanceEngineStore> {
  return readStore();
}

export async function saveStore(store: GovernanceEngineStore): Promise<void> {
  const { rev } = await loadStoreWithRevision();
  const ok = await tryCommitSnapshot(store, rev);
  if (!ok) {
    throw new Error(
      'Concurrent modification detected while saving GovernanceEngineStore. Please retry.',
    );
  }
}

/**
 * Concurrency-safe read-modify-write wrapper using monotonic revision claims
 * (`keyPolicy: FAIL_IF_EXISTS`) and immutable versioned snapshot chunks.
 * Mutators must be deterministic/idempotent across retries.
 */
export async function mutateStore<T>(
  mutator: (store: GovernanceEngineStore) => Promise<T> | T,
  maxRetries = MAX_CAS_RETRIES,
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const { store, rev } = await loadStoreWithRevision();
    const result = await mutator(store);
    const committed = await tryCommitSnapshot(store, rev);
    if (committed) {
      return result;
    }
    await sleep(15 * (attempt + 1));
  }
  throw new Error(
    'Concurrent modification conflict: unable to commit state after retries. Please retry.',
  );
}

export async function getRevision(): Promise<number> {
  const head = await kvs.get<StateHeadRecord>(HEAD_KEY);
  return isHeadRecord(head) ? head.rev : 0;
}

/* ------------------------------------------------------------------ *
 * Persisted Rovo Investigations (optimistic CAS in Forge KVS)
 * ------------------------------------------------------------------ */

const INV_HEAD_KEY = 'inv:head';
const MAX_PERSISTED_INVESTIGATIONS = 30;
const MAX_TURNS_PER_INVESTIGATION = 12;

export interface InvestigationTurnRecord {
  readonly id: string;
  readonly query: string;
  readonly issueKey?: string | undefined;
  readonly focusService?: string | undefined;
  readonly createdAt: string;
  readonly result: ReturnType<GovernanceEngineStore['investigateQuery']>;
}

export interface PersistedInvestigation {
  readonly id: string;
  readonly title: string;
  readonly focusService?: string | undefined;
  readonly issueKey?: string | undefined;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly turns: readonly InvestigationTurnRecord[];
}

interface InvHeadRecord {
  readonly rev: number;
  readonly updatedAt: string;
}

function invClaimKey(rev: number): string {
  return `inv:claim:${rev}`;
}

function invDataKey(rev: number): string {
  return `inv:v${rev}`;
}

function isInvHeadRecord(val: unknown): val is InvHeadRecord {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as InvHeadRecord).rev === 'number'
  );
}

async function readInvestigationsWithRev(): Promise<{
  readonly items: PersistedInvestigation[];
  readonly rev: number;
}> {
  const head = await kvs.get<InvHeadRecord>(INV_HEAD_KEY);
  if (!isInvHeadRecord(head) || head.rev <= 0) {
    return { items: [], rev: 0 };
  }
  const data = await kvs.get<PersistedInvestigation[]>(invDataKey(head.rev));
  return {
    items: Array.isArray(data) ? [...data] : [],
    rev: head.rev,
  };
}

export async function listInvestigations(): Promise<PersistedInvestigation[]> {
  const { items } = await readInvestigationsWithRev();
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function mutateInvestigations<T>(
  mutator: (items: PersistedInvestigation[]) => Promise<{ next: PersistedInvestigation[]; result: T }> | { next: PersistedInvestigation[]; result: T },
  maxRetries = MAX_CAS_RETRIES,
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const { items, rev } = await readInvestigationsWithRev();
    const { next, result } = await mutator(items);
    const bounded = next
      .slice(0, MAX_PERSISTED_INVESTIGATIONS)
      .map((inv) => ({
        ...inv,
        turns: inv.turns.slice(-MAX_TURNS_PER_INVESTIGATION),
      }));

    const nextRev = rev + 1;
    const nowIso = new Date().toISOString();
    try {
      await kvs.set(
        invClaimKey(nextRev),
        { claimedAt: nowIso },
        { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 60, unit: 'SECONDS' } },
      );
    } catch {
      await sleep(15 * (attempt + 1));
      continue;
    }

    await kvs.set(invDataKey(nextRev), bounded);
    await kvs.set(INV_HEAD_KEY, { rev: nextRev, updatedAt: nowIso });
    if (rev - 1 > 0) {
      void kvs.delete(invClaimKey(rev - 1)).catch(() => undefined);
      void kvs.delete(invDataKey(rev - 1)).catch(() => undefined);
    }
    return result;
  }
  throw new Error(
    'Concurrent modification conflict while updating investigations. Please retry.',
  );
}

interface AdfTextNode {
  readonly text?: string;
  readonly content?: readonly AdfTextNode[];
}

function toText(node: AdfTextNode | undefined): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  return (node.content ?? []).map((child) => toText(child)).join(' ');
}

export interface JiraIssueDetails {
  readonly issueKey: string;
  readonly summary: string;
  readonly description: string;
  readonly issueType: string;
  readonly status: string;
  readonly assignee: string;
  readonly labels: string[];
  readonly components: string[];
  readonly changedFiles: string[];
  readonly linkedPRs: string[];
  readonly created: string;
  readonly done: boolean;
}

interface JiraIssueApiResponse {
  readonly fields?: {
    readonly summary?: string;
    readonly description?: AdfTextNode;
    readonly issuetype?: { readonly name?: string };
    readonly status?: {
      readonly name?: string;
      readonly statusCategory?: { readonly key?: string };
    };
    readonly assignee?: { readonly displayName?: string };
    readonly labels?: readonly string[];
    readonly components?: ReadonlyArray<{ readonly name?: string }>;
    readonly created?: string;
  };
}

export async function fetchIssue(key: string): Promise<JiraIssueDetails> {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}?fields=summary,description,issuetype,status,assignee,labels,components,created`,
  );
  if (!res.ok) {
    throw new Error(`Jira returned ${res.status} for ${key}`);
  }
  const payload = (await res.json()) as JiraIssueApiResponse;
  const f = payload.fields ?? {};
  return {
    issueKey: key,
    summary: f.summary ?? '',
    description: toText(f.description),
    issueType: f.issuetype?.name ?? '',
    status: f.status?.name ?? '',
    assignee: f.assignee?.displayName ?? 'Unassigned',
    labels: [...(f.labels ?? [])],
    components: (f.components ?? [])
      .map((c) => c.name ?? '')
      .filter((name) => name.length > 0),
    changedFiles: [],
    linkedPRs: [],
    created: f.created ?? new Date().toISOString(),
    done: f.status?.statusCategory?.key === 'done',
  };
}

export interface JiraUserSummary {
  readonly accountId: string;
  readonly displayName: string;
  readonly avatarUrl?: string | undefined;
  readonly active?: boolean | undefined;
}

interface JiraUserApiEntry {
  readonly accountId?: string;
  readonly displayName?: string;
  readonly accountType?: string;
  readonly active?: boolean;
  readonly avatarUrls?: Readonly<Record<string, string>>;
}

export async function fetchCurrentJiraActor(
  accountId: string,
): Promise<JiraUserSummary> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) {
      const data = (await res.json()) as JiraUserApiEntry;
      return {
        accountId: data.accountId ?? accountId,
        displayName: data.displayName ?? accountId,
        avatarUrl: data.avatarUrls?.['24x24'] ?? data.avatarUrls?.['48x48'],
        active: data.active ?? true,
      };
    }
  } catch {
    // Fallback to authenticated accountId when Jira REST API is unavailable in unit tests
  }
  return {
    accountId,
    displayName: accountId,
    active: true,
  };
}

export async function searchJiraUsers(query: string): Promise<JiraUserSummary[]> {
  const cleanQuery = query.trim();
  const res = await api.asUser().requestJira(
    route`/rest/api/3/user/search?query=${cleanQuery}&maxResults=20`,
  );
  if (!res.ok) {
    throw new Error(`Jira user search failed with status ${res.status}`);
  }
  const users = (await res.json()) as readonly JiraUserApiEntry[];
  return users
    .filter(
      (u) =>
        typeof u.accountId === 'string' &&
        u.accountId.trim().length > 0 &&
        (u.accountType === undefined || u.accountType === 'atlassian') &&
        u.active !== false,
    )
    .map((u) => ({
      accountId: u.accountId as string,
      displayName: u.displayName ?? (u.accountId as string),
      avatarUrl: u.avatarUrls?.['24x24'] ?? u.avatarUrls?.['48x48'],
      active: true,
    }));
}
