import type { ChangeSubject } from '@decision-intelligence/engine';
import { fetchIssue, mutateStore, readStore } from '../resolvers/jira-store';

export async function askSearch(p: { query: string }) {
  const store = await readStore();
  return { results: await store.searchDecisions(p.query ?? '', 5) };
}

export async function askDecision(p: { decisionId: string }) {
  const store = await readStore();
  return { decision: store.getDecision(p.decisionId) ?? 'Not found' };
}

export async function askTicket(p: { issueKey: string }) {
  const issue = await fetchIssue(p.issueKey);
  const subject: ChangeSubject = {
    id: issue.issueKey,
    kind: 'jira_issue',
    title: issue.summary,
    description: issue.description,
    status: issue.done ? 'done' : 'open',
    labels: issue.labels,
    componentNames: issue.components,
    changedFiles: [],
    isSample: false,
    createdAt: issue.created,
  };
  return mutateStore((store) => {
    const result = store.evaluateChangeGateA(subject, 'system:rovo', new Date().toISOString());
    return {
      verdict: result.effectiveVerdict,
      rawVerdict: result.overallVerdict,
      confidence: result.confidence,
      findings: result.findings,
      groundedExplanation: result.groundedExplanation,
    };
  });
}

export async function askWhatIf(p: { decisionId: string }) {
  const store = await readStore();
  return store.simulateWhatIf({
    decisionId: p.decisionId,
    action: 'remove',
    summary: 'Asked in Rovo',
  });
}

export async function askImpact(p: { target: string }) {
  const store = await readStore();
  const target = (p.target ?? '').trim();
  const graph = store.getGraph();
  const matched = graph
    .listNodes()
    .filter(
      (n) =>
        n.type !== 'decision' &&
        (n.id.toLowerCase() === target.toLowerCase() ||
          n.name.toLowerCase().includes(target.toLowerCase()) ||
          n.aliases.some((a) => a.toLowerCase().includes(target.toLowerCase()))),
    );
  const paths = graph.findGoverningPaths(matched.map((n) => n.id));
  return {
    target,
    matchedNodes: matched.map((n) => ({
      id: n.id,
      name: n.name,
      type: n.type,
      dependentCount: graph.inboundDependentCount(n.id),
    })),
    governingPaths: paths.map((gp) => ({
      decisionId: gp.decisionId,
      structuralHops: gp.structuralHops,
      path: gp.formatted,
      decisionTitle: store.getDecision(gp.decisionId)?.title ?? gp.decisionId,
    })),
  };
}

export async function askPending() {
  const store = await readStore();
  const pendingDecisions = store
    .listDecisions()
    .filter((d) => d.status === 'In Review' || d.status === 'Proposed')
    .map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      owner: d.owner,
      approvals: d.review.approvals.length,
      quorum: d.review.quorum,
      approvers: d.approvers,
    }));
  const pendingExceptions = store
    .listExceptions()
    .filter((e) => e.status === 'pending')
    .map((e) => ({
      id: e.id,
      decisionId: e.decisionId,
      subjectId: e.subjectId,
      requestedBy: e.requestedBy,
      reason: e.reason,
    }));
  return { pendingDecisions, pendingExceptions };
}
