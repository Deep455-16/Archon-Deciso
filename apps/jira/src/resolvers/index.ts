import Resolver, { type Request } from '@forge/resolver';
import {
  evaluatePullRequestChange,
  exportGovernanceSnapshotBundle,
  type GovernanceEngineStore,
  type ChangeSubject,
  type DecisionRecord,
  type GateAEvaluationResult,
  type PrincipalRecord,
} from '@decision-intelligence/engine';
import {
  fetchCurrentJiraActor,
  fetchIssue,
  listInvestigations,
  mutateInvestigations,
  mutateStore,
  readStore,
  searchJiraUsers,
  type InvestigationTurnRecord,
  type PersistedInvestigation,
} from './jira-store';

const resolver = new Resolver();

function extractContextAccountId(req: Request<unknown>): string | null {
  const ctx = req.context as Record<string, unknown> | undefined;
  const raw = typeof ctx?.['accountId'] === 'string' ? ctx['accountId'].trim() : '';
  if (!raw || raw.startsWith('system:') || raw === 'anonymous') {
    return null;
  }
  return raw;
}

function requireActorId(req: Request<unknown>): string {
  const accountId = extractContextAccountId(req);
  if (!accountId) {
    throw new Error(
      'Unauthorized: authenticated Jira accountId is missing from Forge resolver context.',
    );
  }
  return accountId;
}

function getOptionalActorId(req: Request<unknown>): string {
  return extractContextAccountId(req) ?? 'anonymous';
}

function principalDisplayMap(
  principals: readonly PrincipalRecord[],
): ReadonlyMap<string, string> {
  return new Map(principals.map((p) => [p.id, p.displayName]));
}

function serializeDecisionForUi(
  d: DecisionRecord,
  displayNames: ReadonlyMap<string, string>,
) {
  const affectedServices = d.affects
    .filter((a) => a.type === 'entity' && !a.negate)
    .map((a) => a.pattern.replace(/^svc:/, ''));
  const affectedPaths = d.affects
    .filter((a) => a.type === 'path' && !a.negate)
    .map((a) => a.pattern);

  return {
    id: d.id,
    adrId: d.adrId,
    version: d.version,
    title: d.title,
    status: d.status,
    domain: d.domain ?? 'general',
    reversibility: d.reversibility,
    blastRadius: d.blastRadius,
    owner: d.owner,
    ownerDisplayName: displayNames.get(d.owner) ?? d.owner,
    proposedBy: d.proposedBy ?? d.owner,
    proposedByDisplayName: displayNames.get(d.proposedBy ?? d.owner) ?? d.proposedBy ?? d.owner,
    approvers: d.approvers,
    approverProfiles: d.approvers.map((id) => ({
      accountId: id,
      displayName: displayNames.get(id) ?? id,
    })),
    review: {
      tier: d.review.tier,
      quorum: d.review.quorum,
      approvals: d.review.approvals,
      approvalProfiles: d.review.approvals.map((id) => ({
        accountId: id,
        displayName: displayNames.get(id) ?? id,
      })),
      objections: d.review.objections,
      slaDays: d.review.slaDays,
      queuedAt: d.review.queuedAt,
      decidedAt: d.review.decidedAt,
      routedHuman: d.review.routedHuman,
    },
    affects: d.affects,
    affectedServices,
    affectedPaths,
    date: d.date,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    statement: d.statement,
    summary: d.statement,
    rationale: d.rationale,
    constraints: d.constraints,
    sourceUrl: d.sourceUrl,
    sourceLabel: d.sourceLabel,
    isSample: d.isSample,
  };
}

function serializeGraphForUi(store: GovernanceEngineStore) {
  const graph = store.getGraph();
  const nodes = Array.from(graph.listNodes()).map((n) => ({
    id: n.id,
    type: n.type,
    name: n.name,
    aliases: n.aliases,
    dependentCount: n.type === 'decision' ? 0 : graph.inboundDependentCount(n.id),
    data: {
      pathPrefixes: n.pathPrefixes ?? [],
      projectKeys: n.projectKeys ?? [],
      owners: n.owners ?? [],
      securitySurface: n.securitySurface ?? false,
      production: n.production ?? false,
      regulated: n.regulated ?? false,
    },
  }));
  const edges = Array.from(graph.listEdges()).map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: e.type,
    label: e.note || e.type,
    propagation: e.propagation,
  }));
  return { nodes, edges };
}

function serializeGateAEvaluationForUi(
  store: GovernanceEngineStore,
  result: GateAEvaluationResult,
) {
  const activeExceptions = store
    .listExceptions()
    .filter((e) => e.subjectId === result.subjectId);

  return {
    subjectId: result.subjectId,
    subjectType: result.subjectId.startsWith('DIFF:') ? ('pr' as const) : ('issue' as const),
    overallVerdict: result.overallVerdict,
    effectiveVerdict: result.effectiveVerdict,
    confidence: result.confidence,
    resolvedTargets: result.resolvedTargets,
    changedFiles: result.changedFiles,
    extractedDependencies: result.extractedDependencies,
    groundedExplanation: result.groundedExplanation,
    requiresHumanAction: result.requiresHumanAction,
    routedApprovers: result.routedApprovers,
    issueExceptions: activeExceptions,
    classifications: result.findings.map((f) => {
      const evidenceItems: Array<{ type: string; path: string; snippet: string }> = [
        {
          type: `Constraint (${f.confidence})`,
          path: f.graphPath?.formatted ?? (f.firedMatchers.map((m) => `${m.type}:${m.pattern}`).join(', ') || f.decisionId),
          snippet: f.quotedEvidence,
        },
        {
          type: `Detected Intent: ${f.detectedIntent}`,
          path: result.subjectId,
          snippet: f.subjectExcerpt,
        },
      ];
      if (f.activeExceptionId) {
        evidenceItems.push({
          type: 'Time-Boxed Exception',
          path: f.activeExceptionId,
          snippet: `Covered by active exception ${f.activeExceptionId}`,
        });
      }
      return {
        verdict: f.verdict,
        confidence: f.confidence,
        decisionId: f.decisionId,
        decisionTitle: store.getDecision(f.decisionId)?.title ?? f.decisionTitle,
        constraintIds: f.matchedConstraintId ? [f.matchedConstraintId] : [],
        graphPath: f.graphPath?.formatted,
        activeExceptionId: f.activeExceptionId,
        recommendation: f.recommendation,
        explanation: f.explanation,
        evidence: evidenceItems,
      };
    }),
    deterministicChecks: result.findings.map((f) => ({
      ruleId: `${f.decisionId}:${f.matchedConstraintId ?? 'scope'}`,
      passed: f.verdict === 'ALIGNED' || Boolean(f.activeExceptionId),
      message: f.explanation,
    })),
    retrievalResults: result.graveyardNotices.map((g) => ({
      decisionId: g.decisionId,
      score: g.score,
      matchedTerms: [g.status, g.title],
    })),
  };
}

// Identity & User Picker resolvers
resolver.define('getCurrentActor', async (req: Request<unknown>) => {
  const accountId = extractContextAccountId(req);
  if (!accountId) {
    return { authenticated: false, accountId: null, displayName: 'Unauthenticated' };
  }
  const actor = await fetchCurrentJiraActor(accountId);
  return {
    authenticated: true,
    accountId: actor.accountId,
    displayName: actor.displayName,
    avatarUrl: actor.avatarUrl,
  };
});

resolver.define<{ query: string }, unknown>('searchJiraUsers', async (req) => {
  requireActorId(req);
  const q = typeof req.payload?.query === 'string' ? req.payload.query : '';
  return searchJiraUsers(q);
});

// Unified Global Page Loader (1 read instead of 4 redundant KVS reads)
resolver.define('getDashboardOverview', async () => {
  const store = await readStore();
  const displayNames = principalDisplayMap(store.listPrincipals());
  const nowIso = new Date().toISOString();
  const decisions = store.listDecisions().map((d) => serializeDecisionForUi(d, displayNames));
  const graph = serializeGraphForUi(store);
  const driftRecords = store.detectDrift(nowIso);
  const exceptions = store.listExceptions();
  const ledger = store.listLedger();
  const ledgerVerification = store.verifyLedger();

  const domainCounts: Record<string, number> = {};
  for (const d of decisions) {
    domainCounts[d.domain] = (domainCounts[d.domain] ?? 0) + 1;
  }

  return {
    decisions,
    graph,
    driftRecords,
    exceptions,
    ledger,
    ledgerVerification,
    metrics: {
      totalDecisions: decisions.length,
      approvedDecisions: decisions.filter((d) => d.status === 'Approved').length,
      pendingDecisions: decisions.filter((d) => d.status === 'In Review' || d.status === 'Proposed').length,
      pendingExceptions: exceptions.filter((e) => e.status === 'pending').length,
      activeExceptions: exceptions.filter((e) => e.status === 'active').length,
      driftCount: driftRecords.length,
      domainCounts,
    },
  };
});

// Global page individual resolvers (kept for backward compatibility)
resolver.define('getDecisions', async () => {
  const store = await readStore();
  const displayNames = principalDisplayMap(store.listPrincipals());
  return store.listDecisions().map((d) => serializeDecisionForUi(d, displayNames));
});

resolver.define<{ decisionId: string }, unknown>('getDecisionDetail', async (req) => {
  const store = await readStore();
  const decision = store.getDecision(req.payload.decisionId);
  if (!decision) {
    throw new Error(`Decision "${req.payload.decisionId}" not found.`);
  }
  const displayNames = principalDisplayMap(store.listPrincipals());
  const serialized = serializeDecisionForUi(decision, displayNames);
  const versions = store.getDecisionVersions(decision.id);
  const gateB = store.getLatestGateB(decision.id) ?? null;
  const ledgerEntries = await store.getAuditLedger(decision.id);
  const exceptions = store.listExceptions().filter((e) => e.decisionId === decision.id);
  const graph = store.getGraph();
  const affectedServiceBlast = serialized.affectedServices.map((svc) => {
    const node = graph
      .listNodes()
      .find((n) => n.name === svc || n.id === `svc:${svc}` || n.id === svc);
    return {
      service: svc,
      dependentCount: node ? graph.inboundDependentCount(node.id) : 0,
    };
  });

  return {
    decision: serialized,
    versions,
    gateB,
    ledgerEntries,
    exceptions,
    affectedServiceBlast,
  };
});

resolver.define('getGraph', async () => {
  const store = await readStore();
  return serializeGraphForUi(store);
});

resolver.define('getDriftRecords', async () => {
  const store = await readStore();
  const nowIso = new Date().toISOString();
  return store.detectDrift(nowIso).map((d) => ({
    subjectId: d.subjectId,
    subjectTitle: d.subjectTitle,
    completedAt: d.completedAt,
    touchedTargets: d.touchedTargets,
    governingDecisionIds: d.governingDecisionIds,
    reason: d.reason,
  }));
});

resolver.define('getExceptions', async () => {
  const store = await readStore();
  return store.listExceptions();
});

// Issue panel resolvers
resolver.define('getCurrentIssueKey', async ({ context }) => {
  const ctx = context as Record<string, unknown> | undefined;
  const ext = ctx?.['extension'] as Record<string, unknown> | undefined;
  const issue = ext?.['issue'] as Record<string, unknown> | undefined;
  return typeof issue?.['key'] === 'string' ? issue['key'] : null;
});

resolver.define<{ issueKey: string }, unknown>('evaluateIssueGateA', async (req) => {
  const actorId = getOptionalActorId(req);
  const issue = await fetchIssue(req.payload.issueKey);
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
    const result = store.evaluateChangeGateA(subject, actorId, new Date().toISOString());
    return serializeGateAEvaluationForUi(store, result);
  });
});

resolver.define<{ issueKey: string }, unknown>('getIssueContext', async (req) => {
  return fetchIssue(req.payload.issueKey);
});

async function resolveIssueSubjectIfPresent(
  store: GovernanceEngineStore,
  rawIssueKey?: string,
): Promise<ChangeSubject | undefined> {
  const key = rawIssueKey?.trim().toUpperCase();
  if (!key) return undefined;
  try {
    const issue = await fetchIssue(key);
    return {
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
  } catch (err) {
    const existing =
      store.listSubjects().find((s) => s.id === key || s.id === `ISSUE:${key}`) ??
      undefined;
    if (existing) return existing;
    throw err;
  }
}

// Rovo Intelligence Center & Persisted Investigations resolvers
resolver.define('listInvestigations', async () => {
  return listInvestigations();
});

resolver.define<
  {
    title?: string;
    focusService?: string;
    issueKey?: string;
  },
  PersistedInvestigation
>('createInvestigation', async (req) => {
  const actorId = getOptionalActorId(req);
  const nowIso = new Date().toISOString();
  const focusService = req.payload?.focusService?.trim() || undefined;
  const issueKey = req.payload?.issueKey?.trim().toUpperCase() || undefined;
  const cleanTitle =
    req.payload?.title?.trim() ||
    (focusService ? `Investigation: ${focusService}` : 'New Rovo Investigation');
  const id = `INV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const created: PersistedInvestigation = {
    id,
    title: cleanTitle,
    ...(focusService ? { focusService } : {}),
    ...(issueKey ? { issueKey } : {}),
    createdBy: actorId,
    createdAt: nowIso,
    updatedAt: nowIso,
    turns: [],
  };

  return mutateInvestigations((items) => ({
    next: [created, ...items],
    result: created,
  }));
});

resolver.define<{ investigationId: string }, { deleted: boolean; investigationId: string }>(
  'deleteInvestigation',
  async (req) => {
    const targetId = req.payload?.investigationId?.trim();
    if (!targetId) {
      throw new Error('investigationId is required.');
    }
    return mutateInvestigations((items) => {
      const next = items.filter((inv) => inv.id !== targetId);
      return {
        next,
        result: {
          deleted: next.length !== items.length,
          investigationId: targetId,
        },
      };
    });
  },
);

resolver.define<
  {
    investigationId?: string;
    query: string;
    title?: string;
    focusService?: string;
    issueKey?: string;
    priorContext?: string;
  },
  { investigation: PersistedInvestigation; turn: InvestigationTurnRecord }
>('runInvestigationTurn', async (req) => {
  const actorId = getOptionalActorId(req);
  const query = req.payload?.query?.trim() ?? '';
  if (!query) {
    throw new Error('Query cannot be empty.');
  }
  const store = await readStore();
  const nowIso = new Date().toISOString();

  const existingList = await listInvestigations();
  const existingInv = req.payload?.investigationId
    ? existingList.find((inv) => inv.id === req.payload.investigationId)
    : undefined;

  const effectiveFocusService =
    req.payload?.focusService?.trim() || existingInv?.focusService || undefined;
  const effectiveIssueKey =
    req.payload?.issueKey?.trim().toUpperCase() || existingInv?.issueKey || undefined;
  const derivedPriorContext =
    req.payload?.priorContext?.trim() ||
    existingInv?.turns
      .slice(-3)
      .map((t) => `${t.query} (${t.result.impactedServices.join(', ')})`)
      .join(' ') ||
    undefined;

  const issueSubject = await resolveIssueSubjectIfPresent(store, effectiveIssueKey);
  const result = store.investigateQuery({
    query,
    actorId,
    issueSubject,
    focusService: effectiveFocusService,
    priorContext: derivedPriorContext,
    nowIso,
  });

  const turn: InvestigationTurnRecord = {
    id: `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    query,
    ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
    ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
    createdAt: nowIso,
    result,
  };

  return mutateInvestigations((items) => {
    const current = existingInv
      ? items.find((inv) => inv.id === existingInv.id)
      : undefined;
    if (current) {
      const updated: PersistedInvestigation = {
        ...current,
        ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
        ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
        title:
          current.turns.length === 0 &&
          (current.title === 'New Rovo Investigation' || current.title.startsWith('Investigation:'))
            ? query.slice(0, 80)
            : current.title,
        updatedAt: nowIso,
        turns: [...current.turns, turn],
      };
      const rest = items.filter((inv) => inv.id !== current.id);
      return {
        next: [updated, ...rest],
        result: { investigation: updated, turn },
      };
    }

    const newInv: PersistedInvestigation = {
      id: `INV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: req.payload?.title?.trim() || query.slice(0, 80),
      ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
      ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
      createdBy: actorId,
      createdAt: nowIso,
      updatedAt: nowIso,
      turns: [turn],
    };
    return {
      next: [newInv, ...items],
      result: { investigation: newInv, turn },
    };
  });
});

resolver.define<
  {
    query: string;
    issueKey?: string;
    focusService?: string;
    priorContext?: string;
  },
  unknown
>('investigateQuery', async (req) => {
  const actorId = getOptionalActorId(req);
  const store = await readStore();
  const issueSubject = await resolveIssueSubjectIfPresent(store, req.payload.issueKey);
  return store.investigateQuery({
    query: req.payload.query,
    actorId,
    issueSubject,
    focusService: req.payload.focusService,
    priorContext: req.payload.priorContext,
    nowIso: new Date().toISOString(),
  });
});

resolver.define<
  {
    title: string;
    description?: string;
    componentNames?: string[];
    changedFiles?: string[];
    unifiedDiff?: string;
  },
  unknown
>('previewChangeImpact', async (req) => {
  const store = await readStore();
  const preview = store.previewChangeImpact(req.payload, new Date().toISOString());
  return {
    evaluation: serializeGateAEvaluationForUi(store, preview.evaluation),
    downstreamDependents: preview.downstreamDependents,
  };
});

// Exception management resolvers (two-step secure workflow + backward-compatible grantException)
resolver.define<
  {
    decisionId: string;
    subjectId: string;
    reason: string;
    requestedDays?: number;
    maxDays?: number;
  },
  unknown
>('requestException', async (req) => {
  const actorId = requireActorId(req);
  const days = Number(req.payload.requestedDays ?? req.payload.maxDays ?? 14);
  return mutateStore((store) =>
    store.requestException({
      decisionId: req.payload.decisionId,
      subjectId: req.payload.subjectId,
      requestedBy: actorId, // Strictly from Forge resolver context, never from form input
      reason: req.payload.reason,
      requestedDays: days,
    }),
  );
});

resolver.define<{ exceptionId: string; note?: string }, unknown>(
  'approveException',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore((store) =>
      store.approveException({
        exceptionId: req.payload.exceptionId,
        approvedBy: actorId,
        note: req.payload.note,
      }),
    );
  },
);

resolver.define<{ exceptionId: string; reason: string }, unknown>(
  'rejectException',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore((store) =>
      store.rejectException({
        exceptionId: req.payload.exceptionId,
        rejectedBy: actorId,
        reason: req.payload.reason,
      }),
    );
  },
);

resolver.define<
  { decisionId: string; subjectId: string; reason: string; requestedBy: string; maxDays: number },
  unknown
>('grantException', async (req) => {
  const actorId = requireActorId(req);
  return mutateStore((store) => {
    const decision = store.getDecision(req.payload.decisionId);
    if (!decision) {
      throw new Error(`Decision "${req.payload.decisionId}" not found.`);
    }
    if (!store.listPrincipals().some((p) => p.id === actorId)) {
      store.registerHumanPrincipal(actorId);
    }
    const result = store.grantException({
      decisionId: req.payload.decisionId,
      subjectId: req.payload.subjectId.trim(),
      reason: req.payload.reason,
      requestedBy: req.payload.requestedBy.trim(),
      approvedBy: actorId,
      createdAtIso: new Date().toISOString(),
      expiresAtIso: new Date(
        Date.now() + Number(req.payload.maxDays) * 86_400_000,
      ).toISOString(),
    });
    return result.exception;
  });
});

resolver.define<{ exceptionId: string; revocationReason?: string }, unknown>(
  'revokeException',
  async (req) => {
    const actorId = requireActorId(req);
    const reason = req.payload.revocationReason?.trim() || 'Revoked by authorized reviewer';
    return mutateStore(async (store) => {
      await store.revokeException(req.payload.exceptionId, reason, actorId);
      return { success: true };
    });
  },
);

resolver.define<{ exceptionId: string; extensionDays: number }, unknown>(
  'extendException',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore(async (store) => {
      await store.extendException(req.payload.exceptionId, req.payload.extensionDays, actorId);
      return { success: true };
    });
  },
);

// What-if simulator resolver
resolver.define<
  { proposal: { decisionId: string; action: 'introduce' | 'remove' | 'modify'; summary: string } },
  unknown
>('simulateWhatIf', async (req) => {
  return mutateStore((store) => store.simulateWhatIf(req.payload.proposal));
});

// Decision lifecycle resolvers (strict backend authorization + no self-approval)
resolver.define<
  {
    id?: string;
    title: string;
    summary: string;
    rationale?: string;
    domain: string;
    reversibility: 'two-way-door' | 'one-way-door' | 'unknown';
    blastRadius: 'component' | 'org' | 'team' | 'cross-team';
    owner?: string;
    ownerDisplayName?: string;
    approvers: string[];
    approverProfiles?: Array<{ accountId: string; displayName?: string }>;
    affectedServices?: string[];
    affectedPaths?: string[];
    affects?: Array<{ type: 'path' | 'entity' | 'package'; pattern: string; negate?: boolean }>;
    constraints: Array<{
      id: string;
      type?: 'forbid' | 'require' | 'FORBID' | 'REQUIRE';
      polarity?: 'forbid' | 'require';
      target?: string;
      targetKind?: 'package' | 'technology' | 'path' | 'practice';
      rule?: string;
      terms?: string[];
      severity?: string;
      pattern?: string;
      quote?: string;
      recommendation?: string;
    }>;
    quorum?: number;
  },
  unknown
>('proposeDecision', async (req) => {
  const actorId = requireActorId(req);
  const actorProfile = await fetchCurrentJiraActor(actorId);
  const ownerId = req.payload.owner?.trim() || actorId;

  const engineConstraints = (req.payload.constraints ?? []).map((c, idx) => {
    const rawPol = (c.polarity ?? c.type ?? 'forbid').toString().toLowerCase();
    const polarity: 'forbid' | 'require' = rawPol === 'require' ? 'require' : 'forbid';
    const rawKind = (c.targetKind ?? c.target ?? 'technology').toString().toLowerCase();
    const targetKind: 'package' | 'technology' | 'path' | 'practice' =
      rawKind === 'package' || rawKind === 'path' || rawKind === 'practice'
        ? rawKind
        : 'technology';
    const termsList =
      c.terms && c.terms.length > 0
        ? c.terms.map((t) => t.trim()).filter(Boolean)
        : (c.rule ?? '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
    const pattern = c.pattern?.trim() || termsList[0] || '';
    return {
      id: c.id?.trim() || `CONST-${idx + 1}`,
      polarity,
      targetKind,
      pattern,
      terms: termsList,
      quote: c.quote?.trim() || req.payload.summary.trim(),
      recommendation:
        c.recommendation?.trim() ||
        c.severity?.trim() ||
        `Enforce ${polarity.toUpperCase()} on ${pattern || termsList.join(', ')}`,
    };
  });

  return mutateStore(async (store) => {
    store.registerHumanPrincipal(actorProfile.accountId, actorProfile.displayName);
    const decision = await store.proposeDecision({
      id: req.payload.id,
      title: req.payload.title,
      summary: req.payload.summary,
      rationale: req.payload.rationale,
      domain: req.payload.domain,
      reversibility: req.payload.reversibility,
      blastRadius: req.payload.blastRadius,
      owner: ownerId,
      ownerDisplayName:
        ownerId === actorId ? actorProfile.displayName : req.payload.ownerDisplayName,
      proposedBy: actorId,
      approvers: req.payload.approvers,
      approverProfiles: req.payload.approverProfiles,
      affectedServices: req.payload.affectedServices,
      affectedPaths: req.payload.affectedPaths,
      affects: req.payload.affects ?? [],
      constraints: engineConstraints,
      quorum: req.payload.quorum,
    });
    const displayNames = principalDisplayMap(store.listPrincipals());
    return {
      decision: serializeDecisionForUi(decision, displayNames),
      gateB: store.getLatestGateB(decision.id) ?? null,
    };
  });
});

resolver.define<{ decisionId: string }, unknown>('approveDecision', async (req) => {
  const actorId = requireActorId(req);
  return mutateStore(async (store) => {
    const result = await store.approveDecision(req.payload.decisionId, actorId);
    const displayNames = principalDisplayMap(store.listPrincipals());
    return {
      success: true,
      ratified: result.ratified,
      alreadyApproved: result.alreadyApproved ?? false,
      decision: serializeDecisionForUi(result.decision, displayNames),
    };
  });
});

resolver.define<{ decisionId: string; reason: string }, unknown>(
  'rejectDecision',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore(async (store) => {
      const rejected = await store.rejectDecision(
        req.payload.decisionId,
        actorId,
        req.payload.reason,
      );
      const displayNames = principalDisplayMap(store.listPrincipals());
      return {
        success: true,
        decision: serializeDecisionForUi(rejected, displayNames),
      };
    });
  },
);

resolver.define<{ decisionId: string; reason: string }, unknown>(
  'objectDecision',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore(async (store) => {
      await store.objectDecision(req.payload.decisionId, actorId, req.payload.reason);
      return { success: true };
    });
  },
);

resolver.define<{ decisionId: string; objectionId: string; resolutionNote: string }, unknown>(
  'resolveObjection',
  async (req) => {
    const actorId = requireActorId(req);
    return mutateStore(async (store) => {
      const updated = await store.resolveObjectionResolver(
        req.payload.decisionId,
        req.payload.objectionId,
        actorId,
        req.payload.resolutionNote,
      );
      const displayNames = principalDisplayMap(store.listPrincipals());
      return {
        success: true,
        decision: serializeDecisionForUi(updated, displayNames),
      };
    });
  },
);

// As-of / temporal query resolver
resolver.define<{ decisionId: string; at: string }, unknown>('queryAsOf', async (req) => {
  const store = await readStore();
  return store.queryAsOfResolver(req.payload.decisionId, new Date(req.payload.at));
});

// Audit ledger resolver
resolver.define<{ decisionId?: string }, unknown>('getAuditLedger', async (req) => {
  const store = await readStore();
  return store.getAuditLedger(req.payload?.decisionId);
});

// Phase 2: Bitbucket Pull Request Check & Portable Governance Snapshot Export
resolver.define<
  {
    prId?: number | string;
    title: string;
    description?: string;
    repositorySlug?: string;
    sourceBranch?: string;
    destinationBranch?: string;
    unifiedDiff?: string;
    changedFiles?: string[];
  },
  unknown
>('evaluatePullRequestDiff', async (req) => {
  const actorId = getOptionalActorId(req);
  const store = await readStore();
  const res = evaluatePullRequestChange(store, {
    prId: req.payload.prId ?? 'PREVIEW',
    title: req.payload.title,
    description: req.payload.description,
    repositorySlug: req.payload.repositorySlug,
    sourceBranch: req.payload.sourceBranch,
    destinationBranch: req.payload.destinationBranch,
    unifiedDiff: req.payload.unifiedDiff,
    changedFiles: req.payload.changedFiles,
    actorId,
    snapshotSource: 'Live Jira Governance Store',
    recordInLedger: false,
  });

  return {
    prSubjectId: res.prSubjectId,
    advisoryMergeCheck: res.advisoryMergeCheck,
    markdownReport: res.markdownReport,
    evaluation: serializeGateAEvaluationForUi(store, res.evaluation),
  };
});

resolver.define('exportGovernanceSnapshot', async (req) => {
  const actorId = getOptionalActorId(req);
  const store = await readStore();
  return exportGovernanceSnapshotBundle(store, actorId);
});

// Drift check trigger handler
export async function decisionDriftCheckTrigger(payload: {
  event?: string;
  issueKey?: string;
  issue?: { key?: string };
  prNumber?: number;
}) {
  const store = await readStore();
  const subjectId =
    payload.issueKey ??
    payload.issue?.key ??
    (payload.prNumber !== undefined ? `PR-${payload.prNumber}` : '');
  const driftResults = subjectId
    ? await store.detectDriftForSubject(subjectId)
    : [];
  return { success: true, driftResults: driftResults.length };
}

type ResolverDefinitionsHandler = (
  payload: unknown,
  backendRuntimePayload?: unknown,
) => Promise<unknown>;

const definitions = resolver.getDefinitions() as unknown as ResolverDefinitionsHandler;

export const handler: ResolverDefinitionsHandler = async (
  requestPayload: unknown,
  backendRuntimePayload?: unknown,
) => {
  return definitions(requestPayload, backendRuntimePayload);
};
