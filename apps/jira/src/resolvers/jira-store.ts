import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import { GovernanceEngineStore } from '@decision-intelligence/engine';

const SIZE = 60000; // stay under the per-value storage limit
const REVISION_KEY = 'state:revision';

export async function loadStore(): Promise<GovernanceEngineStore> {
  const count = (await kvs.get('state:count')) as number | undefined;
  if (!count) {
    const fresh = new GovernanceEngineStore();
    fresh.loadSampleData('system:seed', new Date().toISOString());
    await saveStore(fresh);
    return fresh;
  }
  let json = '';
  for (let i = 0; i < count; i++) json += (await kvs.get('state:' + i)) as string;
  return new GovernanceEngineStore(JSON.parse(json));
}

export async function saveStore(store: GovernanceEngineStore): Promise<void> {
  const snapshot = store.exportSnapshot();
  const json = JSON.stringify(snapshot);
  const count = Math.ceil(json.length / SIZE);

  // Use transaction for atomic write with revision check
  const txn = kvs.transact();
  txn.set('state:count', count);
  for (let i = 0; i < count; i++) {
    txn.set('state:' + i, json.slice(i * SIZE, (i + 1) * SIZE));
  }
  // Check revision hasn't changed since load
  txn.check(REVISION_KEY, { entityName: 'state', conditions: { equals: snapshot.ledger.length } });
  txn.set(REVISION_KEY, snapshot.ledger.length, { entityName: 'state' });
  await txn.execute();
}

export async function getRevision(): Promise<number> {
  return (await kvs.get(REVISION_KEY)) as number ?? 0;
}

function toText(node: any): string {
  if (!node) return '';
  if (node.text) return node.text;
  return (node.content ?? []).map(toText).join(' ');
}

export async function fetchIssue(key: string) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}?fields=summary,description,issuetype,status,assignee,labels,components,created`,
  );
  if (!res.ok) throw new Error('Jira returned ' + res.status + ' for ' + key);
  const f: any = ((await res.json()) as any).fields;
  return {
    issueKey: key,
    summary: f.summary as string,
    description: toText(f.description),
    issueType: f.issuetype?.name ?? '',
    status: f.status?.name ?? '',
    assignee: f.assignee?.displayName ?? 'Unassigned',
    labels: (f.labels ?? []) as string[],
    components: (f.components ?? []).map((c: any) => c.name as string),
    changedFiles: [] as string[],
    linkedPRs: [] as string[],
    created: f.created as string,
    done: f.status?.statusCategory?.key === 'done',
  };
}
