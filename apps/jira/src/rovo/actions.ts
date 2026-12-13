import { loadStore, saveStore, fetchIssue } from '../resolvers/jira-store';

export async function askSearch(p: any) {
  const store: any = await loadStore();
  return { results: await store.searchDecisions(p.query, 5) };
}
export async function askDecision(p: any) {
  const store = await loadStore();
  return { decision: store.getDecision(p.decisionId) ?? 'Not found' };
}
export async function askTicket(p: any) {
  const store: any = await loadStore();
  const i = await fetchIssue(p.issueKey);
  const subject = { id: i.issueKey, kind: 'jira_issue', title: i.summary, description: i.description,
    status: i.done ? 'done' : 'open', labels: i.labels, componentNames: i.components,
    changedFiles: [], isSample: false, createdAt: i.created };
  const result = store.evaluateChangeGateA(subject, 'system:rovo', new Date().toISOString());
  await saveStore(store);
  return { verdict: result.overallVerdict, findings: result.findings };
}

export async function askWhatIf(p: any) {
  const store: any = await loadStore();
  return await store.simulateWhatIf({ decisionId: p.decisionId, action: 'remove', summary: 'Asked in Rovo' });
}
