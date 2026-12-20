import {
  evaluateGateA,
  evaluateGateB,
  hiddenDecisionIds,
  evaluatePullRequestChange,
  retrieveGraveyardNotices,
  type ChangeSubject,
  type DecisionConstraint,
  type DecisionRecord,
} from '@decision-intelligence/engine';
import { fetchIssue, readStore, readViewerStore } from '../resolvers/jira-store';
import { RESTRICTED_NOTICE } from '../resolvers/redaction';

/**
 * Who is asking? Forge passes the invoking principal in the action context. If it is missing the
 * caller is treated as unverified and sees only unrestricted decisions (fail closed).
 */
export function rovoViewerId(ctx: unknown): string | null {
  const c = ctx as { principal?: { accountId?: unknown }; accountId?: unknown } | undefined;
  const raw = c?.principal?.accountId ?? c?.accountId;
  return typeof raw === 'string' && raw.trim() && !raw.startsWith('system:') ? raw.trim() : null;
}

async function readActionStore(ctx: unknown) {
  return (await readViewerStore('connected', rovoViewerId(ctx))).store;
}


export async function askSearch(p: { query?: string }, ctx?: unknown) {
  const query = (p.query ?? '').trim();
  const store = await readActionStore(ctx);
  const [results, graveyard] = await Promise.all([
    store.searchDecisions(query, 6),
    Promise.resolve(retrieveGraveyardNotices(store.listDecisions(), query, 0.4)),
  ]);
  return {
    query,
    results,
    graveyardNotices: graveyard,
  };
}

export async function askDecision(p: { decisionId?: string }, ctx?: unknown) {
  const decisionId = (p.decisionId ?? '').trim().toUpperCase();
  const store = await readActionStore(ctx);
  const decision = store.getDecision(decisionId);
  if (!decision) {
    return { found: false, decision: 'Not found', decisionId };
  }
  return {
    found: true,
    decision,
    latestGateB: store.getLatestGateB(decision.id) ?? null,
    versionCount: store.getDecisionVersions(decision.id).length,
  };
}

export async function askTicket(p: { issueKey?: string }, ctx?: unknown) {
  const issueKey = (p.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    throw new Error('issueKey is required.');
  }

  const issue = await fetchIssue(issueKey);
  const subject: ChangeSubject = {
    id: issue.issueKey,
    kind: 'jira_issue',
    title: issue.summary,
    description: issue.description,
    status: issue.done ? 'done' : 'open',
    ...(issue.projectKey ? { projectKey: issue.projectKey } : {}),
    labels: issue.labels,
    componentNames: issue.components,
    changedFiles: [],
    isSample: false,
    createdAt: issue.created,
  };

  const viewer = rovoViewerId(ctx);
  // Read-only evaluation: actionVerb is GET in manifest.yml, so askTicket must never write to KVS.
  const store = await readStore('connected');
  const snap = store.exportSnapshot();
  const result = evaluateGateA({
    subject,
    decisions: store.listDecisions(),
    graph: store.getGraph(),
    exceptions: store.listExceptions(),
    overrides: snap.overrides,
    nowIso: new Date().toISOString(),
  });
  // Checked against EVERY decision, but shown redacted: a restricted decision the asker cannot
  // see surfaces only as a generic notice with its verdict.
  const hidden = hiddenDecisionIds(store.listDecisions(), viewer, store.listPrincipals());
  const mentionsHidden = (v: unknown) => {
    const json = JSON.stringify(v) ?? '';
    for (const id of hidden) if (json.includes(id)) return true;
    return false;
  };
  return {
    issueKey,
    source: 'live-jira' as const,
    verdict: result.effectiveVerdict,
    rawVerdict: result.overallVerdict,
    confidence: result.confidence,
    findings: result.findings.map((f) =>
      hidden.has(f.decisionId)
        ? {
            verdict: f.verdict,
            confidence: f.confidence,
            decisionId: 'RESTRICTED',
            explanation: RESTRICTED_NOTICE,
          }
        : f,
    ),
    groundedExplanation: mentionsHidden(result.groundedExplanation)
      ? RESTRICTED_NOTICE
      : result.groundedExplanation,
  };
}

export async function askWhatIf(
  p: { decisionId?: string; action?: string; summary?: string },
  ctx?: unknown,
) {
  const decisionId = (p.decisionId ?? '').trim().toUpperCase();
  const rawAction = (p.action ?? 'remove').trim().toLowerCase();
  if (rawAction !== 'remove' && rawAction !== 'modify' && rawAction !== 'introduce') {
    throw new Error('Invalid what-if action: expected "remove", "modify", or "introduce".');
  }
  const store = await readActionStore(ctx);
  return store.simulateWhatIf({
    decisionId,
    action: rawAction,
    summary: p.summary?.trim() || 'Asked in Rovo',
  });
}

export async function askImpact(p: { target?: string }, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const target = (p.target ?? '').trim();
  const graph = store.getGraph();
  const lower = target.toLowerCase();
  const matched = graph
    .listNodes()
    .filter((n) => n.type !== 'decision')
    .filter(
      (n) =>
        n.id.toLowerCase().includes(lower) ||
        n.name.toLowerCase().includes(lower) ||
        n.aliases.some((a) => a.toLowerCase().includes(lower)),
    );

  const inboundSet = new Set<string>();
  const outboundSet = new Set<string>();
  for (const root of matched) {
    const seenIn = new Set<string>([root.id]);
    let inFrontier: string[] = [root.id];
    for (let hop = 0; hop < 3 && inFrontier.length > 0; hop += 1) {
      const next: string[] = [];
      for (const cur of inFrontier) {
        for (const edge of graph.getInboundEdges(cur)) {
          if (edge.type !== 'depends_on' && edge.type !== 'deployed_with') continue;
          const src = graph.getNode(edge.from);
          if (!src || src.type === 'decision' || seenIn.has(src.id)) continue;
          seenIn.add(src.id);
          inboundSet.add(src.name);
          next.push(src.id);
        }
      }
      inFrontier = next;
    }

    const seenOut = new Set<string>([root.id]);
    let outFrontier: string[] = [root.id];
    for (let hop = 0; hop < 3 && outFrontier.length > 0; hop += 1) {
      const next: string[] = [];
      for (const cur of outFrontier) {
        for (const edge of graph.getOutboundEdges(cur)) {
          if (edge.type !== 'depends_on' && edge.type !== 'deployed_with') continue;
          const dst = graph.getNode(edge.to);
          if (!dst || dst.type === 'decision' || seenOut.has(dst.id)) continue;
          seenOut.add(dst.id);
          outboundSet.add(dst.name);
          next.push(dst.id);
        }
      }
      outFrontier = next;
    }
  }

  const paths = graph.findGoverningPaths(matched.map((n) => n.id));
  const decisionIds = [...new Set(paths.map((gp) => gp.decisionId))];
  const decisions = decisionIds
    .map((id) => store.getDecision(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d))
    .map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      domain: d.domain,
      statement: d.statement,
    }));

  return {
    target,
    matchedServices: matched.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      projectKeys: m.projectKeys ?? [],
      owners: m.owners ?? [],
    })),
    inboundDependents: [...inboundSet],
    outboundDependencies: [...outboundSet],
    governingPaths: paths.map((gp) => ({
      decisionId: gp.decisionId,
      structuralHops: gp.structuralHops,
      formatted: gp.formatted,
    })),
    decisions,
  };
}

export async function askPending(p: { domain?: string }, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const domainFilter = p.domain?.trim().toLowerCase();
  const allDecisions = store.listDecisions();
  const pendingDecisions = allDecisions
    .filter((d) => d.status === 'In Review' || d.status === 'Proposed')
    .filter((d) => !domainFilter || (d.domain ?? '').toLowerCase() === domainFilter)
    .map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      domain: d.domain,
      owner: d.owner,
      approvers: d.approvers,
      approvals: d.review.approvals,
      quorum: d.review.quorum,
    }));

  const pendingExceptions = store
    .listExceptions()
    .filter((e) => e.status === 'pending')
    .filter((e) => {
      if (!domainFilter) return true;
      const dec = store.getDecision(e.decisionId);
      return (dec?.domain ?? '').toLowerCase() === domainFilter;
    })
    .map((e) => ({
      id: e.id,
      decisionId: e.decisionId,
      subjectId: e.subjectId,
      reason: e.reason,
      requestedBy: e.requestedBy,
      expiresAt: e.expiresAt,
    }));

  return {
    domain: domainFilter ?? 'all',
    pendingDecisions,
    pendingExceptions,
  };
}

export async function askPreflight(p: {
  title?: string;
  description?: string;
  service?: string;
  changedFiles?: string;
}, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const title = (p.title ?? '').trim() || 'Proposed change preflight';
  const componentNames = (p.service ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const changedFiles = (p.changedFiles ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const preview = store.previewChangeImpact({
    title,
    description: (p.description ?? '').trim() || title,
    componentNames,
    changedFiles,
  });

  return {
    overallVerdict: preview.evaluation.overallVerdict,
    effectiveVerdict: preview.evaluation.effectiveVerdict,
    confidence: preview.evaluation.confidence,
    findings: preview.evaluation.findings,
    groundedExplanation: preview.evaluation.groundedExplanation,
    downstreamDependents: preview.downstreamDependents,
  };
}

export async function askPrDiff(p: {
  title?: string;
  repositorySlug?: string;
  unifiedDiff?: string;
}, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const result = evaluatePullRequestChange(store, {
    prId: 'ROVO-PR',
    title: (p.title ?? '').trim() || 'Rovo PR Diff Check',
    ...(p.repositorySlug?.trim() ? { repositorySlug: p.repositorySlug.trim() } : {}),
    unifiedDiff: p.unifiedDiff ?? '',
    recordInLedger: false,
    actorId: 'system:rovo',
  });

  return {
    prSubjectId: result.prSubjectId,
    overallVerdict: result.evaluation.overallVerdict,
    effectiveVerdict: result.evaluation.effectiveVerdict,
    confidence: result.evaluation.confidence,
    findings: result.evaluation.findings,
    advisoryMergeCheck: result.advisoryMergeCheck,
    markdownReport: result.markdownReport,
  };
}

export async function askEvaluateProposal(p: {
  title?: string;
  statement?: string;
  domain?: string;
  affectedServices?: string;
  forbidTerms?: string;
}, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const affectedServices = (p.affectedServices ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const forbidTerms = (p.forbidTerms ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const graph = store.getGraph();
  const affects = affectedServices.map((svc) => {
    const matched = graph
      .listNodes()
      .find(
        (n) =>
          n.id === svc ||
          n.name.toLowerCase() === svc.toLowerCase() ||
          n.aliases.some((a) => a.toLowerCase() === svc.toLowerCase()),
      );
    return {
      type: 'entity' as const,
      pattern: matched?.id ?? svc,
      negate: false,
    };
  });

  const constraints: DecisionConstraint[] =
    forbidTerms.length > 0
      ? [
          {
            id: 'rovo-candidate-forbid',
            polarity: 'forbid',
            targetKind: 'technology',
            pattern: forbidTerms[0] ?? 'candidate',
            terms: forbidTerms,
            quote: (p.statement ?? p.title ?? 'Candidate proposal').trim(),
            recommendation: 'Review conflict with active architectural decisions.',
          },
        ]
      : [];

  const title = (p.title ?? '').trim() || 'Candidate Proposal';
  const statement = (p.statement ?? '').trim() || title;

  const candidate: DecisionRecord = {
    id: 'DEC-PREVIEW',
    adrId: '9999',
    version: 1,
    title,
    status: 'Proposed',
    date: today,
    createdAt: nowIso,
    updatedAt: nowIso,
    statement,
    rationale: 'Evaluated read-only via Rovo agent Pass 0 check.',
    tags: [(p.domain ?? 'architecture').trim().toLowerCase()],
    scope: 'component',
    domain: (p.domain ?? 'architecture').trim() || 'architecture',
    reversibility: 'one-way-door',
    blastRadius: 'cross-team',
    owner: 'system:rovo-preview',
    proposedBy: 'system:rovo-preview',
    deciders: [],
    consulted: [],
    informed: [],
    approvers: [],
    supersedes: [],
    relatesTo: [],
    conflictsWith: [],
    affects,
    constraints,
    sourceUrl: '#rovo-preview',
    sourceLabel: 'Rovo Advisory Proposal Preview',
    complianceControls: [],
    provenance: { authoredBy: 'agent-drafted', agentName: 'Archon-Deciso Agent' },
    review: {
      tier: 'arb',
      quorum: 2,
      approvals: [],
      objections: [],
      queuedAt: nowIso,
      slaDays: 5,
    },
    isSample: false,
  };

  const gateB = evaluateGateB({
    proposal: candidate,
    existingDecisions: store.listDecisions(),
    graph,
    principals: store.listPrincipals(),
    evaluationDate: today,
  });

  return {
    advisoryOnly: true,
    decisionId: candidate.id,
    gateB,
  };
}

export async function askExceptions(p: { status?: string; decisionId?: string }, ctx?: unknown) {
  const store = await readActionStore(ctx);
  const statusFilter = p.status?.trim().toLowerCase();
  const decFilter = p.decisionId?.trim().toUpperCase();
  const all = store.listExceptions();
  const filtered = all
    .filter((e) => !statusFilter || e.status.toLowerCase() === statusFilter)
    .filter((e) => !decFilter || e.decisionId.toUpperCase() === decFilter);

  return {
    summary: {
      total: all.length,
      active: all.filter((e) => e.status === 'active').length,
      pending: all.filter((e) => e.status === 'pending').length,
      expired: all.filter((e) => e.status === 'expired').length,
      revoked: all.filter((e) => e.status === 'revoked').length,
      rejected: all.filter((e) => e.status === 'rejected').length,
    },
    exceptions: filtered,
  };
}
