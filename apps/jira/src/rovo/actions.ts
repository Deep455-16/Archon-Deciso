import { loadStore, saveStore, fetchIssue, getRevision } from '../resolvers/jira-store';

async function withStore<T>(fn: (store: any) => Promise<T>): Promise<T> {
  const revisionAtLoad = await getRevision();
  const store = await loadStore();
  const result = await fn(store);
  const currentRevision = await getRevision();
  if (currentRevision === revisionAtLoad) {
    await saveStore(store);
  } else {
    throw new Error('Concurrent modification detected: state was modified by another invocation. Please retry.');
  }
  return result;
}

export async function askSearch(p: any) {
  return withStore(async (store) => ({ results: await store.searchDecisions(p.query, 5) }));
}
export async function askDecision(p: any) {
  return withStore(async (store) => ({ decision: store.getDecision(p.decisionId) ?? 'Not found' }));
}
export async function askTicket(p: any) {
  return withStore(async (store) => {
    const i = await fetchIssue(p.issueKey);
    const subject = { id: i.issueKey, kind: 'jira_issue', title: i.summary, description: i.description,
      status: i.done ? 'done' : 'open', labels: i.labels, componentNames: i.components,
      changedFiles: [], isSample: false, createdAt: i.created };
    const result = store.evaluateChangeGateA(subject, 'system:rovo', new Date().toISOString());
    return { verdict: result.overallVerdict, findings: result.findings };
  });
}

export async function askWhatIf(p: any) {
  return withStore(async (store) =>
    await store.simulateWhatIf({ decisionId: p.decisionId, action: 'remove', summary: 'Asked in Rovo' })
  );
}
