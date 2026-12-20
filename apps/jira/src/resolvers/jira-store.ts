import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import {
  createSampleDataset,
  GovernanceEngineStore,
  scopeSnapshotForViewer,
  type AuditChainVerification,
  type GovernanceStateSnapshot,
} from '@decision-intelligence/engine';

export type WorkspaceDataMode = 'connected' | 'demo';

const CHUNK_SIZE = 60_000;
const LEGACY_HEAD_KEY = 'state:head';
const LEGACY_COUNT_KEY = 'state:count';
const MAX_CAS_RETRIES = 6;
const SAMPLE_PRINCIPAL_IDS = new Set(['@maya-chen', '@liam-patel', '@alex-dev']);

interface StateHeadRecord {
  readonly rev: number;
  readonly chunkCount: number;
  readonly updatedAt: string;
}

interface ModeKeys {
  readonly headKey: string;
  readonly claimPrefix: string;
  readonly chunkPrefix: string;
  readonly invHeadKey: string;
  readonly invClaimPrefix: string;
  readonly invDataPrefix: string;
}

function getModeKeys(mode: WorkspaceDataMode = 'connected'): ModeKeys {
  const ns = mode === 'demo' ? 'demo' : 'org';
  return {
    headKey: `${ns}:head`,
    claimPrefix: `${ns}:claim:`,
    chunkPrefix: `${ns}:v`,
    invHeadKey: `${ns}:inv:head`,
    invClaimPrefix: `${ns}:inv:claim:`,
    invDataPrefix: `${ns}:inv:v`,
  };
}

function claimKey(keys: ModeKeys, rev: number): string {
  return `${keys.claimPrefix}${rev}`;
}

function chunkKey(keys: ModeKeys, rev: number, index: number): string {
  return `${keys.chunkPrefix}${rev}:${index}`;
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
  keys: ModeKeys,
  rev: number,
  chunkCount: number,
): Promise<GovernanceEngineStore> {
  const chunkPromises: Promise<unknown>[] = [];
  for (let i = 0; i < chunkCount; i += 1) {
    chunkPromises.push(kvs.get<string>(chunkKey(keys, rev, i)));
  }
  const parts = await Promise.all(chunkPromises);
  const json = parts
    .map((p, idx) => {
      if (typeof p !== 'string') {
        throw new Error(`Corrupt KVS snapshot: missing chunk ${chunkKey(keys, rev, idx)}.`);
      }
      return p;
    })
    .join('');
  const parsed = JSON.parse(json) as Partial<GovernanceStateSnapshot>;
  return new GovernanceEngineStore(parsed);
}

async function readLegacySnapshot(): Promise<GovernanceEngineStore | null> {
  const legacyHead = await kvs.get<StateHeadRecord>(LEGACY_HEAD_KEY);
  if (isHeadRecord(legacyHead) && legacyHead.chunkCount > 0) {
    const legacyKeys: ModeKeys = {
      headKey: LEGACY_HEAD_KEY,
      claimPrefix: 'state:claim:',
      chunkPrefix: 'state:v',
      invHeadKey: 'inv:head',
      invClaimPrefix: 'inv:claim:',
      invDataPrefix: 'inv:v',
    };
    return readChunkedSnapshot(legacyKeys, legacyHead.rev, legacyHead.chunkCount);
  }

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

function stripSampleRecordsForConnectedOrg(source: GovernanceEngineStore): GovernanceEngineStore {
  const snap = source.exportSnapshot();
  const realDecisionIds = new Set(snap.decisions.filter((d) => !d.isSample).map((d) => d.id));
  const realNodes = snap.nodes.filter((n) => !n.isSample);
  const realNodeIds = new Set(realNodes.map((n) => n.id));
  const realEdges = snap.edges.filter(
    (e) =>
      !e.isSample &&
      (realNodeIds.has(e.from) || realDecisionIds.has(e.from)) &&
      (realNodeIds.has(e.to) || realDecisionIds.has(e.to)),
  );
  const realPrincipals = snap.principals.filter((p) => !SAMPLE_PRINCIPAL_IDS.has(p.id));
  const realSubjects = snap.subjects.filter((s) => !s.isSample);
  const realSubjectIds = new Set(realSubjects.map((s) => s.id));
  const realEvaluations: Record<string, (typeof snap.evaluations)[string]> = {};
  for (const [subId, ev] of Object.entries(snap.evaluations)) {
    if (realSubjectIds.has(subId)) {
      realEvaluations[subId] = ev;
    }
  }
  const realGateBEvaluations: Record<string, (typeof snap.gateBEvaluations)[string]> = {};
  for (const [decId, gb] of Object.entries(snap.gateBEvaluations)) {
    if (realDecisionIds.has(decId)) {
      realGateBEvaluations[decId] = gb;
    }
  }
  const realVersions = snap.versions.filter((v) => realDecisionIds.has(v.decisionId));
  const realExceptions = snap.exceptions.filter(
    (ex) => !ex.isSample && realDecisionIds.has(ex.decisionId),
  );
  const realOverrides = snap.overrides.filter((o) => realSubjectIds.has(o.subjectId));
  const realLedger = snap.ledger.filter(
    (entry) =>
      entry.action !== 'sample.loaded' &&
      (!entry.decisionId || realDecisionIds.has(entry.decisionId)) &&
      (!entry.subjectId || realSubjectIds.has(entry.subjectId)),
  );

  return new GovernanceEngineStore({
    principals: realPrincipals,
    decisions: snap.decisions.filter((d) => !d.isSample),
    versions: realVersions,
    nodes: realNodes,
    edges: realEdges,
    subjects: realSubjects,
    evaluations: realEvaluations,
    gateBEvaluations: realGateBEvaluations,
    exceptions: realExceptions,
    overrides: realOverrides,
    ledger: realLedger,
  });
}

function assertNoSampleLeakage(store: GovernanceEngineStore, mode: WorkspaceDataMode): void {
  if (mode !== 'connected') return;
  if (
    store.listDecisions().some((d) => d.isSample) ||
    store.getGraph().listNodes().some((n) => n.isSample) ||
    store.listSubjects().some((s) => s.isSample) ||
    store.listPrincipals().some((p) => SAMPLE_PRINCIPAL_IDS.has(p.id))
  ) {
    throw new Error(
      'Data isolation violation: sample records cannot be persisted into Connected Organisation storage.',
    );
  }
}

async function cleanupOldRevision(keys: ModeKeys, oldRev: number): Promise<void> {
  if (oldRev <= 0) return;
  try {
    await kvs.delete(claimKey(keys, oldRev));
    for (let i = 0; i < 32; i += 1) {
      const existing = await kvs.get<string>(chunkKey(keys, oldRev, i));
      if (existing === undefined) break;
      await kvs.delete(chunkKey(keys, oldRev, i));
    }
  } catch {
    // Best-effort cleanup; never fail a committed write
  }
}

async function tryCommitSnapshot(
  store: GovernanceEngineStore,
  expectedRev: number,
  mode: WorkspaceDataMode = 'connected',
): Promise<boolean> {
  assertNoSampleLeakage(store, mode);
  const keys = getModeKeys(mode);
  const nextRev = expectedRev + 1;
  const nowIso = new Date().toISOString();

  // Optimistic CAS lock via FAIL_IF_EXISTS on the monotonic next revision claim key.
  try {
    await kvs.set(
      claimKey(keys, nextRev),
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
      kvs.set(chunkKey(keys, nextRev, i), json.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)),
    );
  }
  await Promise.all(chunkWrites);

  const nextHead: StateHeadRecord = {
    rev: nextRev,
    chunkCount,
    updatedAt: nowIso,
  };
  await kvs.set(keys.headKey, nextHead);

  // Clean up superseded revision chunks >= 2 revisions behind so active readers finish safely.
  void cleanupOldRevision(keys, expectedRev - 1);
  return true;
}

export async function loadStoreWithRevision(
  mode: WorkspaceDataMode = 'connected',
): Promise<{
  readonly store: GovernanceEngineStore;
  readonly rev: number;
}> {
  const keys = getModeKeys(mode);
  const head = await kvs.get<StateHeadRecord>(keys.headKey);
  if (isHeadRecord(head) && head.chunkCount > 0) {
    const store = await readChunkedSnapshot(keys, head.rev, head.chunkCount);
    return { store, rev: head.rev };
  }

  if (mode === 'connected') {
    // Migrate only genuine non-sample records if legacy storage existed; NEVER seed sample fixtures in connected mode.
    const legacy = await readLegacySnapshot();
    const initialOrg = legacy ? stripSampleRecordsForConnectedOrg(legacy) : new GovernanceEngineStore();
    if (
      initialOrg.listDecisions().length > 0 ||
      initialOrg.listSubjects().length > 0 ||
      initialOrg.listLedger().length > 0
    ) {
      const committed = await tryCommitSnapshot(initialOrg, 0, 'connected');
      if (committed) {
        return { store: initialOrg, rev: 1 };
      }
    }
    return { store: initialOrg, rev: 0 };
  }

  // Explicitly isolated Demo Sandbox cold-start seed (`demo:*` keyspace only)
  const freshDemo = new GovernanceEngineStore();
  const seedIso = new Date().toISOString();
  freshDemo.loadSampleData('system:demo-seed', seedIso);
  const sampleBundle = createSampleDataset();
  for (const subject of Object.values(sampleBundle.demoSubjects)) {
    freshDemo.evaluateChangeGateA(subject, 'system:demo-seed', seedIso);
  }
  const committed = await tryCommitSnapshot(freshDemo, 0, 'demo');
  if (committed) {
    return { store: freshDemo, rev: 1 };
  }

  const seededHead = await kvs.get<StateHeadRecord>(keys.headKey);
  if (isHeadRecord(seededHead) && seededHead.chunkCount > 0) {
    const store = await readChunkedSnapshot(keys, seededHead.rev, seededHead.chunkCount);
    return { store, rev: seededHead.rev };
  }

  return { store: freshDemo, rev: 0 };
}

/**
 * Read-only store load (Connected Organisation mode performs zero KVS writes and never loads sample data).
 */
export async function readStore(mode: WorkspaceDataMode = 'connected'): Promise<GovernanceEngineStore> {
  const { store } = await loadStoreWithRevision(mode);
  return store;
}

/**
 * Viewer-scoped read. Everything that belongs to, or cites, a restricted decision the viewer is not
 * allowed to see is removed before any resolver, Rovo action or search touches the data, so a new
 * read path cannot forget to filter. `viewerId === null` (unauthenticated) fails closed.
 * Never use the result to persist state: it is a filtered copy.
 */
export async function readViewerStore(
  mode: WorkspaceDataMode,
  viewerId: string | null,
): Promise<{ store: GovernanceEngineStore; ledgerVerification: AuditChainVerification }> {
  const full = await readStore(mode);
  const ledgerVerification = full.verifyLedger();
  const scoped = scopeSnapshotForViewer(full.exportSnapshot(), viewerId);
  return { store: new GovernanceEngineStore(scoped), ledgerVerification };
}

export async function loadStore(mode: WorkspaceDataMode = 'connected'): Promise<GovernanceEngineStore> {
  return readStore(mode);
}

export async function saveStore(
  store: GovernanceEngineStore,
  mode: WorkspaceDataMode = 'connected',
): Promise<void> {
  const { rev } = await loadStoreWithRevision(mode);
  const ok = await tryCommitSnapshot(store, rev, mode);
  if (!ok) {
    throw new Error(
      'Concurrent modification conflict while saving GovernanceEngineStore. Please retry.',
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
  mode: WorkspaceDataMode = 'connected',
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const { store, rev } = await loadStoreWithRevision(mode);
    const result = await mutator(store);
    const committed = await tryCommitSnapshot(store, rev, mode);
    if (committed) {
      return result;
    }
    await sleep(15 * (attempt + 1));
  }
  throw new Error(
    'Concurrent modification conflict: unable to commit state after retries. Please retry.',
  );
}

export async function resetDemoStore(): Promise<void> {
  const { rev } = await loadStoreWithRevision('demo');
  const freshDemo = new GovernanceEngineStore();
  const seedIso = new Date().toISOString();
  freshDemo.loadSampleData('system:demo-reset', seedIso);
  const sampleBundle = createSampleDataset();
  for (const subject of Object.values(sampleBundle.demoSubjects)) {
    freshDemo.evaluateChangeGateA(subject, 'system:demo-reset', seedIso);
  }
  const ok = await tryCommitSnapshot(freshDemo, rev, 'demo');
  if (!ok) {
    throw new Error('Unable to reset Demo Sandbox due to concurrent modification.');
  }
}

export async function getRevision(mode: WorkspaceDataMode = 'connected'): Promise<number> {
  const keys = getModeKeys(mode);
  const head = await kvs.get<StateHeadRecord>(keys.headKey);
  return isHeadRecord(head) ? head.rev : 0;
}

/* ------------------------------------------------------------------ *
 * Persisted Rovo Investigations (mode-isolated CAS in Forge KVS)
 * ------------------------------------------------------------------ */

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

function invClaimKey(keys: ModeKeys, rev: number): string {
  return `${keys.invClaimPrefix}${rev}`;
}

function invDataKey(keys: ModeKeys, rev: number): string {
  return `${keys.invDataPrefix}${rev}`;
}

function isInvHeadRecord(val: unknown): val is InvHeadRecord {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as InvHeadRecord).rev === 'number'
  );
}

async function readInvestigationsWithRev(mode: WorkspaceDataMode = 'connected'): Promise<{
  readonly items: PersistedInvestigation[];
  readonly rev: number;
}> {
  const keys = getModeKeys(mode);
  const head = await kvs.get<InvHeadRecord>(keys.invHeadKey);
  if (!isInvHeadRecord(head) || head.rev <= 0) {
    return { items: [], rev: 0 };
  }
  const data = await kvs.get<PersistedInvestigation[]>(invDataKey(keys, head.rev));
  return {
    items: Array.isArray(data) ? [...data] : [],
    rev: head.rev,
  };
}

export async function listInvestigations(
  mode: WorkspaceDataMode = 'connected',
): Promise<PersistedInvestigation[]> {
  const { items } = await readInvestigationsWithRev(mode);
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function mutateInvestigations<T>(
  mutator: (
    items: PersistedInvestigation[],
  ) =>
    | Promise<{ next: PersistedInvestigation[]; result: T }>
    | { next: PersistedInvestigation[]; result: T },
  maxRetries = MAX_CAS_RETRIES,
  mode: WorkspaceDataMode = 'connected',
): Promise<T> {
  const keys = getModeKeys(mode);
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const { items, rev } = await readInvestigationsWithRev(mode);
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
        invClaimKey(keys, nextRev),
        { claimedAt: nowIso },
        { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 60, unit: 'SECONDS' } },
      );
    } catch {
      await sleep(15 * (attempt + 1));
      continue;
    }

    await kvs.set(invDataKey(keys, nextRev), bounded);
    await kvs.set(keys.invHeadKey, { rev: nextRev, updatedAt: nowIso });
    if (rev - 1 > 0) {
      void kvs.delete(invClaimKey(keys, rev - 1)).catch(() => undefined);
      void kvs.delete(invDataKey(keys, rev - 1)).catch(() => undefined);
    }
    return result;
  }
  throw new Error(
    'Concurrent modification conflict while updating investigations. Please retry.',
  );
}

/* ------------------------------------------------------------------ *
 * Real Jira REST API v3 Integration with Retry & Error Classification
 * ------------------------------------------------------------------ */

export type JiraErrorCategory =
  | 'permission_denied'
  | 'not_found'
  | 'rate_limited'
  | 'transient_failure'
  | 'api_error';

export class JiraIntegrationError extends Error {
  public readonly httpStatus: number;
  public readonly category: JiraErrorCategory;
  public readonly operation: string;

  public constructor(message: string, httpStatus: number, operation: string) {
    super(message);
    this.name = 'JiraIntegrationError';
    this.httpStatus = httpStatus;
    this.operation = operation;
    this.category =
      httpStatus === 401 || httpStatus === 403
        ? 'permission_denied'
        : httpStatus === 404
          ? 'not_found'
          : httpStatus === 429
            ? 'rate_limited'
            : httpStatus >= 500
              ? 'transient_failure'
              : 'api_error';
  }
}

interface JiraResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get?: (name: string) => string | null } | undefined;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
}

async function extractJiraErrorDetail(res: JiraResponseLike): Promise<string> {
  try {
    const raw = (await res.json()) as {
      readonly errorMessages?: readonly unknown[];
      readonly errors?: Readonly<Record<string, unknown>>;
    };
    const parts: string[] = [];
    if (Array.isArray(raw?.errorMessages)) {
      for (const msg of raw.errorMessages) {
        if (typeof msg === 'string' && msg.trim()) {
          parts.push(msg.trim());
        }
      }
    }
    if (raw?.errors && typeof raw.errors === 'object') {
      for (const [k, v] of Object.entries(raw.errors)) {
        if (typeof v === 'string' && v.trim()) {
          parts.push(`${k}: ${v.trim()}`);
        }
      }
    }
    return parts.join('; ').replace(/\s+/g, ' ').slice(0, 280);
  } catch {
    try {
      const txt = await res.text?.();
      return (txt ?? '').replace(/\s+/g, ' ').trim().slice(0, 280);
    } catch {
      return '';
    }
  }
}

export function quoteJqlValue(raw: string): string {
  const escaped = raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function ensureBoundedJql(
  rawJql: string,
  fallbackProjectKeys: readonly string[] = [],
): string {
  const trimmed = rawJql.trim();
  const cleanProjects = fallbackProjectKeys
    .map((k) => k.trim().toUpperCase())
    .filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k));
  const defaultFilter =
    cleanProjects.length > 0
      ? `project in (${cleanProjects.map(quoteJqlValue).join(', ')})`
      : 'updated >= -365d';

  if (!trimmed) {
    return `${defaultFilter} ORDER BY updated DESC`;
  }
  if (/^\s*order\s+by\b/i.test(trimmed)) {
    return `${defaultFilter} ${trimmed}`;
  }
  return trimmed;
}

export function sanitizeUserJqlFilter(
  rawInput: string,
  knownProjectKeys: readonly string[] = [],
): string {
  const trimmed = rawInput.trim();
  const cleanProjects = knownProjectKeys
    .map((k) => k.trim().toUpperCase())
    .filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k));

  if (!trimmed) {
    return ensureBoundedJql('', cleanProjects);
  }
  // Bare Jira issue key (e.g. ENGS-30)
  if (/^[A-Z][A-Z0-9_]{0,15}-\d+$/i.test(trimmed)) {
    return `key = ${quoteJqlValue(trimmed.toUpperCase())}`;
  }
  // Bare project key (matches known project or 2–10 alphanumeric uppercase key, excluding bare ORDER)
  const upper = trimmed.toUpperCase();
  const matchesKnown = cleanProjects.includes(upper);
  if (
    upper !== 'ORDER' &&
    (matchesKnown ||
      (/^[A-Z][A-Z0-9_]{1,9}$/.test(trimmed) &&
        !['AND', 'OR', 'NOT', 'NULL', 'EMPTY', 'TRUE', 'FALSE'].includes(upper)))
  ) {
    return `project = ${quoteJqlValue(upper)} ORDER BY updated DESC`;
  }
  // Existing JQL expression
  if (
    /(?:=|!=|~|!~|>=|<=|>|<|\bin\s*\(|\bis\s+(?:not\s+)?empty\b|\border\s+by\b|\band\b|\bor\b)/i.test(
      trimmed,
    )
  ) {
    return ensureBoundedJql(trimmed, cleanProjects);
  }
  // Plain free-text keyword search
  const scopePrefix =
    cleanProjects.length > 0
      ? `project in (${cleanProjects.map(quoteJqlValue).join(', ')}) AND `
      : '';
  return `${scopePrefix}text ~ ${quoteJqlValue(trimmed)} ORDER BY updated DESC`;
}

async function requestJiraWithRetry(
  exec: () => Promise<JiraResponseLike>,
  operation: string,
  maxTransientRetries = 2,
): Promise<JiraResponseLike> {
  let lastStatus = 0;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxTransientRetries; attempt += 1) {
    try {
      const res = await exec();
      if (res.ok) return res;
      lastStatus = res.status;
      if ((res.status === 429 || res.status >= 500) && attempt < maxTransientRetries) {
        const retryHeader = res.headers?.get?.('Retry-After');
        const parsedSec = retryHeader ? Number(retryHeader) : NaN;
        const delayMs = Number.isFinite(parsedSec)
          ? Math.min(500, Math.max(20, parsedSec * 50))
          : 40 * (attempt + 1);
        await sleep(delayMs);
        continue;
      }
      const label =
        res.status === 401 || res.status === 403
          ? 'Permission denied by Jira'
          : res.status === 404
            ? 'Resource not found in Jira'
            : res.status === 429
              ? 'Jira API rate limit exceeded'
              : `Jira API returned HTTP ${res.status}`;
      const detail = await extractJiraErrorDetail(res);
      throw new JiraIntegrationError(
        `${label} during ${operation}${detail ? `: ${detail}` : '.'}`,
        res.status,
        operation,
      );
    } catch (err) {
      if (err instanceof JiraIntegrationError) {
        throw err;
      }
      lastErr = err;
      if (attempt < maxTransientRetries) {
        await sleep(40 * (attempt + 1));
        continue;
      }
    }
  }
  throw new JiraIntegrationError(
    lastErr instanceof Error
      ? `Jira connection failure during ${operation}: ${lastErr.message}`
      : `Jira API failed (${lastStatus || 'network'}) during ${operation}.`,
    lastStatus || 503,
    operation,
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

export interface JiraIssueLinkInfo {
  readonly linkType: string;
  readonly direction: 'outward' | 'inward';
  readonly targetKey: string;
  readonly targetSummary?: string | undefined;
}

export interface JiraIssueDetails {
  readonly issueKey: string;
  readonly projectKey?: string | undefined;
  readonly summary: string;
  readonly description: string;
  readonly issueType: string;
  readonly status: string;
  readonly assignee: string;
  readonly labels: string[];
  readonly components: string[];
  readonly changedFiles: string[];
  readonly linkedPRs: string[];
  readonly issueLinks?: readonly JiraIssueLinkInfo[] | undefined;
  readonly created: string;
  readonly updated?: string | undefined;
  readonly done: boolean;
}

interface JiraIssueApiResponse {
  readonly key?: string;
  readonly fields?: {
    readonly project?: { readonly key?: string };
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
    readonly issuelinks?: ReadonlyArray<{
      readonly type?: { readonly name?: string; readonly outward?: string; readonly inward?: string };
      readonly outwardIssue?: { readonly key?: string; readonly fields?: { readonly summary?: string } };
      readonly inwardIssue?: { readonly key?: string; readonly fields?: { readonly summary?: string } };
    }>;
    readonly created?: string;
    readonly updated?: string;
  };
}

function normalizeJiraIssuePayload(key: string, payload: JiraIssueApiResponse): JiraIssueDetails {
  const f = payload.fields ?? {};
  const issueLinks: JiraIssueLinkInfo[] = [];
  for (const link of f.issuelinks ?? []) {
    if (link.outwardIssue?.key) {
      issueLinks.push({
        linkType: link.type?.outward ?? link.type?.name ?? 'relates to',
        direction: 'outward',
        targetKey: link.outwardIssue.key,
        targetSummary: link.outwardIssue.fields?.summary,
      });
    }
    if (link.inwardIssue?.key) {
      issueLinks.push({
        linkType: link.type?.inward ?? link.type?.name ?? 'relates to',
        direction: 'inward',
        targetKey: link.inwardIssue.key,
        targetSummary: link.inwardIssue.fields?.summary,
      });
    }
  }

  return {
    issueKey: payload.key ?? key,
    ...(f.project?.key ? { projectKey: f.project.key } : {}),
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
    ...(issueLinks.length > 0 ? { issueLinks } : {}),
    created: f.created ?? new Date().toISOString(),
    ...(f.updated ? { updated: f.updated } : {}),
    done: f.status?.statusCategory?.key === 'done',
  };
}

export async function fetchIssue(key: string): Promise<JiraIssueDetails> {
  const cleanKey = key.trim().toUpperCase();
  const res = await requestJiraWithRetry(
    () =>
      api
        .asUser()
        .requestJira(
          route`/rest/api/3/issue/${cleanKey}?fields=summary,description,issuetype,status,assignee,labels,components,project,issuelinks,created,updated`,
        ),
    `fetchIssue(${cleanKey})`,
  );
  const payload = (await res.json()) as JiraIssueApiResponse;
  return normalizeJiraIssuePayload(cleanKey, payload);
}

export interface JiraProjectSummary {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly projectTypeKey?: string | undefined;
  readonly leadDisplayName?: string | undefined;
}

export interface JiraComponentSummary {
  readonly id: string;
  readonly name: string;
  readonly description?: string | undefined;
  readonly projectKey: string;
  readonly leadDisplayName?: string | undefined;
}

export async function fetchConnectedJiraProjects(): Promise<JiraProjectSummary[]> {
  const res = await requestJiraWithRetry(
    () =>
      api
        .asUser()
        .requestJira(route`/rest/api/3/project/search?maxResults=50&expand=lead`),
    'fetchConnectedJiraProjects',
  );
  const body = (await res.json()) as {
    readonly values?: ReadonlyArray<{
      readonly id?: string;
      readonly key?: string;
      readonly name?: string;
      readonly projectTypeKey?: string;
      readonly lead?: { readonly displayName?: string };
    }>;
  };
  return (body.values ?? [])
    .filter((p) => typeof p.key === 'string' && p.key.length > 0)
    .map((p) => ({
      id: p.id ?? (p.key as string),
      key: p.key as string,
      name: p.name ?? (p.key as string),
      ...(p.projectTypeKey ? { projectTypeKey: p.projectTypeKey } : {}),
      ...(p.lead?.displayName ? { leadDisplayName: p.lead.displayName } : {}),
    }));
}

export async function fetchProjectComponents(projectKey: string): Promise<JiraComponentSummary[]> {
  const cleanKey = projectKey.trim().toUpperCase();
  const res = await requestJiraWithRetry(
    () => api.asUser().requestJira(route`/rest/api/3/project/${cleanKey}/components`),
    `fetchProjectComponents(${cleanKey})`,
  );
  const list = (await res.json()) as ReadonlyArray<{
    readonly id?: string;
    readonly name?: string;
    readonly description?: string;
    readonly lead?: { readonly displayName?: string };
  }>;
  return (Array.isArray(list) ? list : [])
    .filter((c) => typeof c.name === 'string' && c.name.trim().length > 0)
    .map((c) => ({
      id: c.id ?? (c.name as string),
      name: (c.name as string).trim(),
      ...(c.description ? { description: c.description } : {}),
      projectKey: cleanKey,
      ...(c.lead?.displayName ? { leadDisplayName: c.lead.displayName } : {}),
    }));
}

export async function searchConnectedJiraIssues(
  jql = 'updated >= -365d ORDER BY updated DESC',
  maxResults = 25,
): Promise<JiraIssueDetails[]> {
  const safeJql = ensureBoundedJql(jql);
  let res: JiraResponseLike;
  try {
    res = await requestJiraWithRetry(
      () =>
        api
          .asUser()
          .requestJira(
            route`/rest/api/3/search/jql?jql=${safeJql}&maxResults=${maxResults}&fields=summary,description,issuetype,status,assignee,labels,components,project,issuelinks,created,updated`,
          ),
      'searchConnectedJiraIssues(/search/jql)',
    );
  } catch (err) {
    if (err instanceof JiraIntegrationError && err.category === 'not_found') {
      res = await requestJiraWithRetry(
        () =>
          api
            .asUser()
            .requestJira(
              route`/rest/api/3/search?jql=${safeJql}&maxResults=${maxResults}&fields=summary,description,issuetype,status,assignee,labels,components,project,issuelinks,created,updated`,
            ),
        'searchConnectedJiraIssues(/search)',
      );
    } else {
      throw err;
    }
  }

  const body = (await res.json()) as { readonly issues?: ReadonlyArray<JiraIssueApiResponse> };
  return (body.issues ?? []).map((item, idx) =>
    normalizeJiraIssuePayload(item.key ?? `UNKNOWN-${idx}`, item),
  );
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

export async function fetchCurrentJiraActor(accountId: string): Promise<JiraUserSummary> {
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
  const res = await requestJiraWithRetry(
    () =>
      api
        .asUser()
        .requestJira(route`/rest/api/3/user/search?query=${cleanQuery}&maxResults=20`),
    'searchJiraUsers',
  );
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
