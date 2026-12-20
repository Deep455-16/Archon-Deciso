import Resolver, { type Request } from '@forge/resolver';
import {
  evaluatePullRequestChange,
  exportGovernanceSnapshotBundle,
  type GovernanceEngineStore,
  type ChangeSubject,
  type DecisionRecord,
  type GateAEvaluationResult,
  type PrincipalRecord,
  hiddenDecisionIds,
} from '@decision-intelligence/engine';
import {
  fetchConnectedJiraProjects,
  fetchCurrentJiraActor,
  fetchIssue,
  fetchProjectComponents,
  JiraIntegrationError,
  listInvestigations,
  mutateInvestigations,
  mutateStore,
  quoteJqlValue,
  readStore,
  readViewerStore,
  resetDemoStore,
  sanitizeUserJqlFilter,
  searchConnectedJiraIssues,
  searchJiraUsers,
  type InvestigationTurnRecord,
  type PersistedInvestigation,
  type WorkspaceDataMode,
} from './jira-store';
import { assertDecisionVisible, redactForViewer, stripHiddenDeep } from './redaction';

function resolveMode(payload: unknown): WorkspaceDataMode {
  if (
    payload &&
    typeof payload === 'object' &&
    (payload as Record<string, unknown>)['mode'] === 'demo'
  ) {
    return 'demo';
  }
  return 'connected';
}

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

/** Authenticated viewer for read scoping; null (fail closed) when the caller cannot be verified. */
function viewerOf(req: Request<unknown>): string | null {
  return extractContextAccountId(req);
}

async function readScoped(
  req: Request<unknown>,
  mode: WorkspaceDataMode,
): Promise<GovernanceEngineStore> {
  return (await readViewerStore(mode, viewerOf(req))).store;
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
    visibleTo: d.visibleTo ?? [],
    isRestricted: (d.visibleTo ?? []).length > 0,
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

// Unified Global Page Loader (strictly respects mode='connected' vs mode='demo')
resolver.define<{ mode?: WorkspaceDataMode }, unknown>('getDashboardOverview', async (req) => {
  const mode = resolveMode(req.payload);
  const { store, ledgerVerification: fullLedgerVerification } = await readViewerStore(
    mode,
    viewerOf(req),
  );
  const displayNames = principalDisplayMap(store.listPrincipals());
  const nowIso = new Date().toISOString();
  const decisions = store.listDecisions().map((d) => serializeDecisionForUi(d, displayNames));
  const graph = serializeGraphForUi(store);
  const driftRecords = store.detectDrift(nowIso);
  const exceptions = store.listExceptions();
  const ledger = store.listLedger();
  const ledgerVerification = fullLedgerVerification;

  const domainCounts: Record<string, number> = {};
  for (const d of decisions) {
    domainCounts[d.domain] = (domainCounts[d.domain] ?? 0) + 1;
  }

  return {
    mode,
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

// Decisions History — ALWAYS reads Connected Organisation records only (never sample-dataset.ts)
resolver.define('getDecisionsHistory', async (req) => {
  const store = await readScoped(req, 'connected');
  const historyViewer = viewerOf(req);
  const investigations = (await listInvestigations('connected')).filter(
    (inv) => historyViewer !== null && inv.createdBy === historyViewer,
  );
  const displayNames = principalDisplayMap(store.listPrincipals());
  const allSubjects = store.listSubjects();
  const allExceptions = store.listExceptions();
  const fullLedger = store.listLedger();

  const nonSampleDecisions = store
    .listDecisions()
    .filter((d) => !d.isSample)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return nonSampleDecisions.map((d) => {
    const serialized = serializeDecisionForUi(d, displayNames);

    const evaluatedSubjects = allSubjects
      .filter((sub) => !sub.isSample)
      .map((sub) => ({
        sub,
        evalResult: store.getLatestEvaluation(sub.id),
      }))
      .filter(({ evalResult }) =>
        evalResult?.findings.some((f) => f.decisionId === d.id),
      );

    const linkedIssues = evaluatedSubjects
      .filter(({ sub }) => sub.kind === 'jira_issue')
      .map(({ sub, evalResult }) => ({
        issueKey: sub.id,
        title: sub.title,
        verdict:
          evalResult?.findings.find((f) => f.decisionId === d.id)?.verdict ??
          evalResult?.effectiveVerdict ??
          'UNKNOWN',
        projectKey: sub.projectKey,
      }));

    const linkedPullRequests = evaluatedSubjects
      .filter(({ sub }) => sub.kind === 'unified_diff' || sub.id.startsWith('PR:'))
      .map(({ sub, evalResult }) => ({
        subjectId: sub.id,
        title: sub.title,
        verdict:
          evalResult?.findings.find((f) => f.decisionId === d.id)?.verdict ??
          evalResult?.effectiveVerdict ??
          'UNKNOWN',
      }));

    const findingsForDecision = evaluatedSubjects
      .map(({ evalResult }) => evalResult?.findings.find((f) => f.decisionId === d.id))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));

    const gateB = store.getLatestGateB(d.id);
    const decisionLedger = fullLedger.filter((entry) => entry.decisionId === d.id);
    const decisionExceptions = allExceptions.filter((ex) => ex.decisionId === d.id);
    const relatedInvestigations = investigations
      .filter((inv) =>
        inv.turns.some((t) =>
          t.result.matchedDecisions.some((m) => m.id === d.id),
        ),
      )
      .map((inv) => ({
        id: inv.id,
        title: inv.title,
        updatedAt: inv.updatedAt,
      }));

    return {
      ...serialized,
      linkedIssues,
      linkedPullRequests,
      gateASummary: {
        totalEvaluations: findingsForDecision.length,
        violations: findingsForDecision.filter((f) => f.verdict === 'CONFIRMED_VIOLATION').length,
        conflicts: findingsForDecision.filter((f) => f.verdict === 'POTENTIAL_CONFLICT').length,
        aligned: findingsForDecision.filter((f) => f.verdict === 'ALIGNED').length,
        latestVerdict: findingsForDecision[0]?.verdict ?? null,
      },
      gateBSummary: gateB
        ? {
            escalate: gateB.escalate,
            routedTo:
              'target' in gateB.routeTarget
                ? gateB.routeTarget.target
                : gateB.routeTarget.code,
            contradictedDecisionIds: gateB.contradictedDecisionIds,
            summary: gateB.summary,
          }
        : null,
      humanApprovalStatus: {
        quorum: d.review.quorum,
        approvalsCount: d.review.approvals.length,
        unresolvedObjections: d.review.objections.filter((o) => !o.resolved).length,
        approverProfiles: serialized.approverProfiles,
        approvalProfiles: serialized.review.approvalProfiles,
      },
      exceptionsCount: decisionExceptions.length,
      relatedInvestigations,
      relatedDecisions: {
        supersedes: d.supersedes,
        ...(d.supersededBy ? { supersededBy: d.supersededBy } : {}),
        relatesTo: d.relatesTo,
        conflictsWith: d.conflictsWith,
      },
      auditHistory: decisionLedger,
    };
  });
});

// Live Jira Integration Status & Workspace Sync (Connected Organisation Mode ONLY)
resolver.define('getJiraIntegrationStatus', async (req) => {
  const actorId = getOptionalActorId(req);
  const store = await readScoped(req, 'connected');
  const actorProfile =
    actorId && actorId !== 'anonymous'
      ? await fetchCurrentJiraActor(actorId)
      : { accountId: 'anonymous', displayName: 'Unauthenticated' };

  try {
    const projects = await fetchConnectedJiraProjects();
    return {
      connected: true,
      permissionsOk: true,
      accountId: actorProfile.accountId,
      displayName: actorProfile.displayName,
      projects,
      syncedGraphNodes: store.getGraph().listNodes().filter((n) => !n.isSample).length,
      syncedSubjects: store.listSubjects().filter((s) => !s.isSample).length,
      error: null,
      errorCategory: null,
    };
  } catch (err) {
    const isJiraErr = err instanceof JiraIntegrationError;
    return {
      connected: false,
      permissionsOk: isJiraErr ? err.category !== 'permission_denied' : false,
      accountId: actorProfile.accountId,
      displayName: actorProfile.displayName,
      projects: [],
      syncedGraphNodes: store.getGraph().listNodes().filter((n) => !n.isSample).length,
      syncedSubjects: store.listSubjects().filter((s) => !s.isSample).length,
      error: err instanceof Error ? err.message : 'Unable to reach Jira REST API.',
      errorCategory: isJiraErr ? err.category : 'api_error',
    };
  }
});

resolver.define<{ projectKeys?: string[]; jql?: string; maxIssues?: number }, unknown>(
  'syncJiraWorkspaceContext',
  async (req) => {
    const actorId = requireActorId(req);
    const projects = await fetchConnectedJiraProjects();
    const targetKeys = (
      req.payload?.projectKeys && req.payload.projectKeys.length > 0
        ? req.payload.projectKeys.map((k) => k.trim().toUpperCase())
        : projects.slice(0, 10).map((p) => p.key.trim().toUpperCase())
    ).filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k));

    const componentArrays = await Promise.all(
      targetKeys.map((key) => fetchProjectComponents(key).catch(() => [])),
    );
    const components = componentArrays.flat();
    const rawUserJql = req.payload?.jql?.trim() ?? '';
    const maxIssues = req.payload?.maxIssues ?? 20;

    let issues: Awaited<ReturnType<typeof searchConnectedJiraIssues>> = [];
    if (rawUserJql || targetKeys.length > 0) {
      const jql = sanitizeUserJqlFilter(rawUserJql, targetKeys);
      try {
        issues = await searchConnectedJiraIssues(jql, maxIssues);
      } catch (err) {
        if (
          !rawUserJql &&
          err instanceof JiraIntegrationError &&
          err.httpStatus === 400 &&
          targetKeys.length > 1
        ) {
          const perProjectLimit = Math.max(2, Math.ceil(maxIssues / targetKeys.length));
          const collected: Awaited<ReturnType<typeof searchConnectedJiraIssues>> = [];
          let succeededProjects = 0;
          let lastProjectError: unknown = err;
          for (const key of targetKeys) {
            try {
              const part = await searchConnectedJiraIssues(
                `project = ${quoteJqlValue(key)} ORDER BY updated DESC`,
                perProjectLimit,
              );
              collected.push(...part);
              succeededProjects += 1;
            } catch (perErr) {
              lastProjectError = perErr;
            }
          }
          if (succeededProjects === 0) {
            throw lastProjectError;
          }
          const seenKeys = new Set<string>();
          issues = collected
            .filter((item) => {
              if (seenKeys.has(item.issueKey)) return false;
              seenKeys.add(item.issueKey);
              return true;
            })
            .slice(0, maxIssues);
        } else {
          throw err;
        }
      }
    }
    const nowIso = new Date().toISOString();

    return mutateStore(
      (store) => {
        const graph = store.getGraph();
        let componentsSyncedCount = 0;
        for (const comp of components) {
          const node = store.ensureServiceNode(comp.name, comp.leadDisplayName ?? actorId);
          graph.upsertNode({
            ...node,
            projectKeys: [...new Set([...(node.projectKeys ?? []), comp.projectKey])],
            isSample: false,
          });
          componentsSyncedCount += 1;
        }

        const issueByKey = new Map(issues.map((i) => [i.issueKey, i]));
        const evaluatedIssues = issues.map((issue) => {
          for (const compName of issue.components) {
            const node = store.ensureServiceNode(compName, actorId);
            if (issue.projectKey) {
              graph.upsertNode({
                ...node,
                projectKeys: [...new Set([...(node.projectKeys ?? []), issue.projectKey])],
                isSample: false,
              });
            }
          }

          for (const link of issue.issueLinks ?? []) {
            const targetIssue = issueByKey.get(link.targetKey);
            if (!targetIssue) continue;
            for (const srcComp of issue.components) {
              for (const dstComp of targetIssue.components) {
                if (srcComp === dstComp) continue;
                const srcNode = store.ensureServiceNode(srcComp, actorId);
                const dstNode = store.ensureServiceNode(dstComp, actorId);
                graph.upsertEdge({
                  id: `edge:jira-link:${srcNode.id}->${dstNode.id}`,
                  from: srcNode.id,
                  type: 'depends_on',
                  to: dstNode.id,
                  note: `Discovered from Jira link ${issue.issueKey} (${link.linkType}) ${link.targetKey}`,
                  isSample: false,
                });
              }
            }
          }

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
          const evalRes = store.evaluateChangeGateA(subject, actorId, nowIso);
          return {
            issueKey: issue.issueKey,
            projectKey: issue.projectKey,
            summary: issue.summary,
            components: issue.components,
            status: issue.status,
            effectiveVerdict: evalRes.effectiveVerdict,
            findingsCount: evalRes.findings.length,
          };
        });

        return {
          synced: true,
          syncedAt: nowIso,
          projects,
          componentsSyncedCount,
          issuesEvaluatedCount: evaluatedIssues.length,
          evaluatedIssues,
        };
      },
      6,
      'connected',
    );
  },
);

resolver.define('resetDemoSandbox', async (req) => {
  requireActorId(req);
  await resetDemoStore();
  return { reset: true, mode: 'demo' as const };
});

// Global page individual resolvers (mode-isolated)
resolver.define<{ mode?: WorkspaceDataMode }, unknown>('getDecisions', async (req) => {
  const mode = resolveMode(req.payload);
  const store = await readScoped(req, mode);
  const displayNames = principalDisplayMap(store.listPrincipals());
  return store.listDecisions().map((d) => serializeDecisionForUi(d, displayNames));
});

resolver.define<{ decisionId: string; mode?: WorkspaceDataMode }, unknown>(
  'getDecisionDetail',
  async (req) => {
    const mode = resolveMode(req.payload);
    const store = await readScoped(req, mode);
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
  },
);

resolver.define<{ mode?: WorkspaceDataMode }, unknown>('getGraph', async (req) => {
  const store = await readScoped(req, resolveMode(req.payload));
  return serializeGraphForUi(store);
});

resolver.define<{ mode?: WorkspaceDataMode }, unknown>('getDriftRecords', async (req) => {
  const store = await readScoped(req, resolveMode(req.payload));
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

resolver.define<{ mode?: WorkspaceDataMode }, unknown>('getExceptions', async (req) => {
  const store = await readScoped(req, resolveMode(req.payload));
  return store.listExceptions();
});

// Issue panel resolvers
resolver.define('getCurrentIssueKey', async ({ context }) => {
  const ctx = context as Record<string, unknown> | undefined;
  const ext = ctx?.['extension'] as Record<string, unknown> | undefined;
  const issue = ext?.['issue'] as Record<string, unknown> | undefined;
  return typeof issue?.['key'] === 'string' ? issue['key'] : null;
});

resolver.define<{ issueKey: string; mode?: WorkspaceDataMode }, unknown>(
  'evaluateIssueGateA',
  async (req) => {
    const mode = resolveMode(req.payload);
    const viewer = viewerOf(req);
    const actorId = viewer ?? 'anonymous';
    const issue = await fetchIssue(req.payload.issueKey);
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

    return mutateStore(
      (store) => {
        const result = store.evaluateChangeGateA(subject, actorId, new Date().toISOString());
        return redactForViewer(store, serializeGateAEvaluationForUi(store, result), viewer);
      },
      6,
      mode,
    );
  },
);

resolver.define<{ issueKey: string }, unknown>('getIssueContext', async (req) => {
  return fetchIssue(req.payload.issueKey);
});

async function resolveIssueSubjectIfPresent(
  store: GovernanceEngineStore,
  rawIssueKey: string | undefined,
  mode: WorkspaceDataMode,
): Promise<ChangeSubject | undefined> {
  const key = rawIssueKey?.trim().toUpperCase();
  if (!key) return undefined;

  // Strictly inside isolated Demo Sandbox, allow explicit demo fixtures (e.g. SAMPLE PAY-101)
  if (mode === 'demo') {
    const demoSubject = store
      .listSubjects()
      .find((s) => s.isSample && (s.id === key || s.id === `ISSUE:${key}`));
    if (demoSubject) return demoSubject;
  }

  // Connected Organisation Mode NEVER falls back to sample subjects on Jira API error
  const issue = await fetchIssue(key);
  return {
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
}

// Rovo Intelligence Center & Persisted Investigations resolvers (strictly mode-isolated)
// Investigations are PRIVATE to the user who created them: their saved answers were produced
// from that user's own visibility scope, so sharing them site-wide could leak restricted decisions.
resolver.define<{ mode?: WorkspaceDataMode }, unknown>('listInvestigations', async (req) => {
  const actorId = requireActorId(req);
  const all = await listInvestigations(resolveMode(req.payload));
  return all.filter((inv) => inv.createdBy === actorId);
});

resolver.define<
  {
    title?: string;
    focusService?: string;
    issueKey?: string;
    mode?: WorkspaceDataMode;
  },
  PersistedInvestigation
>('createInvestigation', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = requireActorId(req);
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

  return mutateInvestigations(
    (items) => ({
      next: [created, ...items],
      result: created,
    }),
    6,
    mode,
  );
});

resolver.define<
  { investigationId: string; mode?: WorkspaceDataMode },
  { deleted: boolean; investigationId: string }
>('deleteInvestigation', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = requireActorId(req);
  const targetId = req.payload?.investigationId?.trim();
  if (!targetId) {
    throw new Error('investigationId is required.');
  }
  return mutateInvestigations(
    (items) => {
      // Only the creator can delete an investigation; others' items are left untouched.
      const next = items.filter((inv) => !(inv.id === targetId && inv.createdBy === actorId));
      return {
        next,
        result: {
          deleted: next.length !== items.length,
          investigationId: targetId,
        },
      };
    },
    6,
    mode,
  );
});

resolver.define<
  {
    investigationId?: string;
    query: string;
    title?: string;
    focusService?: string;
    issueKey?: string;
    priorContext?: string;
    mode?: WorkspaceDataMode;
  },
  { investigation: PersistedInvestigation; turn: InvestigationTurnRecord }
>('runInvestigationTurn', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = requireActorId(req);
  const query = req.payload?.query?.trim() ?? '';
  if (!query) {
    throw new Error('Query cannot be empty.');
  }
  const store = await readScoped(req, mode);
  const nowIso = new Date().toISOString();

  const existingList = (await listInvestigations(mode)).filter((inv) => inv.createdBy === actorId);
  const existingInv = req.payload?.investigationId
    ? existingList.find((inv) => inv.id === req.payload.investigationId)
    : undefined;
  if (req.payload?.investigationId && !existingInv) {
    throw new Error('Investigation not found.');
  }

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

  const priorTurns = existingInv?.turns.map((t) => ({
    query: t.query,
    impactedServices: t.result.impactedServices,
    citedDecisionIds: t.result.matchedDecisions.map((d) => d.id),
    intent: t.result.intent,
  }));

  const retrievedJiraIssues =
    mode === 'connected'
      ? store.listSubjects().filter((s) => !s.isSample && s.kind === 'jira_issue')
      : undefined;

  const issueSubject = await resolveIssueSubjectIfPresent(store, effectiveIssueKey, mode);
  const result = store.investigateQuery({
    query,
    actorId,
    issueSubject,
    focusService: effectiveFocusService,
    priorContext: derivedPriorContext,
    ...(retrievedJiraIssues ? { retrievedJiraIssues } : {}),
    ...(priorTurns ? { priorTurns } : {}),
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

  return mutateInvestigations(
    (items) => {
      const current = existingInv
        ? items.find((inv) => inv.id === existingInv.id && inv.createdBy === actorId)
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
    },
    6,
    mode,
  );
});

resolver.define<
  {
    query: string;
    issueKey?: string;
    focusService?: string;
    priorContext?: string;
    mode?: WorkspaceDataMode;
  },
  unknown
>('investigateQuery', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = getOptionalActorId(req);
  const store = await readScoped(req, mode);
  const issueSubject = await resolveIssueSubjectIfPresent(store, req.payload.issueKey, mode);
  const retrievedJiraIssues =
    mode === 'connected'
      ? store.listSubjects().filter((s) => !s.isSample && s.kind === 'jira_issue')
      : undefined;
  return store.investigateQuery({
    query: req.payload.query,
    actorId,
    issueSubject,
    focusService: req.payload.focusService,
    priorContext: req.payload.priorContext,
    ...(retrievedJiraIssues ? { retrievedJiraIssues } : {}),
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
    mode?: WorkspaceDataMode;
  },
  unknown
>('previewChangeImpact', async (req) => {
  const store = await readStore(resolveMode(req.payload));
  const preview = store.previewChangeImpact(req.payload, new Date().toISOString());
  return redactForViewer(
    store,
    {
      evaluation: serializeGateAEvaluationForUi(store, preview.evaluation),
      downstreamDependents: preview.downstreamDependents,
    },
    viewerOf(req),
  );
});

// Exception management resolvers (two-step secure workflow + backward-compatible grantException)
resolver.define<
  {
    decisionId: string;
    subjectId: string;
    reason: string;
    requestedDays?: number;
    maxDays?: number;
    mode?: WorkspaceDataMode;
  },
  unknown
>('requestException', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = requireActorId(req);
  const days = Number(req.payload.requestedDays ?? req.payload.maxDays ?? 14);
  return mutateStore(
    (store) => {
      assertDecisionVisible(store, req.payload.decisionId, actorId);
      return store.requestException({
        decisionId: req.payload.decisionId,
        subjectId: req.payload.subjectId,
        requestedBy: actorId, // Strictly from Forge resolver context, never from form input
        reason: req.payload.reason,
        requestedDays: days,
      });
    },
    6,
    mode,
  );
});

resolver.define<{ exceptionId: string; note?: string; mode?: WorkspaceDataMode }, unknown>(
  'approveException',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      (store) =>
        store.approveException({
          exceptionId: req.payload.exceptionId,
          approvedBy: actorId,
          note: req.payload.note,
        }),
      6,
      mode,
    );
  },
);

resolver.define<{ exceptionId: string; reason: string; mode?: WorkspaceDataMode }, unknown>(
  'rejectException',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      (store) =>
        store.rejectException({
          exceptionId: req.payload.exceptionId,
          rejectedBy: actorId,
          reason: req.payload.reason,
        }),
      6,
      mode,
    );
  },
);

resolver.define<
  {
    decisionId: string;
    subjectId: string;
    reason: string;
    requestedBy: string;
    maxDays: number;
    mode?: WorkspaceDataMode;
  },
  unknown
>('grantException', async () => {
  // Disabled on purpose: this one-step path took the requester from client input, so an
  // approver could name someone else as requester and approve their own exception
  // (defeating separation of duties). Use requestException (requester taken from the
  // Forge context) followed by approveException (a different, authorised approver).
  throw new Error(
    'grantException is disabled because the requester cannot be verified. ' +
      'Use requestException, then have a different authorised approver call approveException.',
  );
});

resolver.define<{ exceptionId: string; revocationReason?: string; mode?: WorkspaceDataMode }, unknown>(
  'revokeException',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    const reason = req.payload.revocationReason?.trim() || 'Revoked by authorized reviewer';
    return mutateStore(
      async (store) => {
        await store.revokeException(req.payload.exceptionId, reason, actorId);
        return { success: true };
      },
      6,
      mode,
    );
  },
);

resolver.define<{ exceptionId: string; extensionDays: number; mode?: WorkspaceDataMode }, unknown>(
  'extendException',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      async (store) => {
        await store.extendException(req.payload.exceptionId, req.payload.extensionDays, actorId);
        return { success: true };
      },
      6,
      mode,
    );
  },
);

// What-if simulator resolver
resolver.define<
  {
    proposal: { decisionId: string; action: 'introduce' | 'remove' | 'modify'; summary: string };
    mode?: WorkspaceDataMode;
  },
  unknown
>('simulateWhatIf', async (req) => {
  const mode = resolveMode(req.payload);
  const viewer = viewerOf(req);
  return mutateStore(
    (store) => {
      assertDecisionVisible(store, req.payload.proposal.decisionId, viewer);
      return stripHiddenDeep(
        store.simulateWhatIf(req.payload.proposal),
        hiddenDecisionIds(store.listDecisions(), viewer, store.listPrincipals()),
      );
    },
    6,
    mode,
  );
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
    /** Restrict who can see this decision (accountIds). Empty/absent = whole Jira site. */
    visibleTo?: string[];
    mode?: WorkspaceDataMode;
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

  const mode = resolveMode(req.payload);
  return mutateStore(
    async (store) => {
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
        visibleTo: req.payload.visibleTo,
      });
      const displayNames = principalDisplayMap(store.listPrincipals());
      return {
        decision: serializeDecisionForUi(decision, displayNames),
        // Gate B compares against every decision; hide anything about ones the proposer cannot see.
        gateB: stripHiddenDeep(
          store.getLatestGateB(decision.id) ?? null,
          hiddenDecisionIds(store.listDecisions(), actorId, store.listPrincipals()),
        ),
      };
    },
    6,
    mode,
  );
});

resolver.define<{ decisionId: string; mode?: WorkspaceDataMode }, unknown>(
  'approveDecision',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      async (store) => {
        const result = await store.approveDecision(req.payload.decisionId, actorId);
        const displayNames = principalDisplayMap(store.listPrincipals());
        return {
          success: true,
          ratified: result.ratified,
          alreadyApproved: result.alreadyApproved ?? false,
          decision: serializeDecisionForUi(result.decision, displayNames),
        };
      },
      6,
      mode,
    );
  },
);

resolver.define<{ decisionId: string; reason: string; mode?: WorkspaceDataMode }, unknown>(
  'rejectDecision',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      async (store) => {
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
      },
      6,
      mode,
    );
  },
);

resolver.define<{ decisionId: string; reason: string; mode?: WorkspaceDataMode }, unknown>(
  'objectDecision',
  async (req) => {
    const mode = resolveMode(req.payload);
    const actorId = requireActorId(req);
    return mutateStore(
      async (store) => {
        await store.objectDecision(req.payload.decisionId, actorId, req.payload.reason);
        return { success: true };
      },
      6,
      mode,
    );
  },
);

resolver.define<
  { decisionId: string; objectionId: string; resolutionNote: string; mode?: WorkspaceDataMode },
  unknown
>('resolveObjection', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = requireActorId(req);
  return mutateStore(
    async (store) => {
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
    },
    6,
    mode,
  );
});

// As-of / temporal query resolver
resolver.define<{ decisionId: string; at: string; mode?: WorkspaceDataMode }, unknown>(
  'queryAsOf',
  async (req) => {
    const store = await readScoped(req, resolveMode(req.payload));
    return store.queryAsOfResolver(req.payload.decisionId, new Date(req.payload.at));
  },
);

// Audit ledger resolver
resolver.define<{ decisionId?: string; mode?: WorkspaceDataMode }, unknown>(
  'getAuditLedger',
  async (req) => {
    const store = await readScoped(req, resolveMode(req.payload));
    return store.getAuditLedger(req.payload?.decisionId);
  },
);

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
    mode?: WorkspaceDataMode;
  },
  unknown
>('evaluatePullRequestDiff', async (req) => {
  const mode = resolveMode(req.payload);
  const actorId = getOptionalActorId(req);
  const store = await readStore(mode);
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
    snapshotSource: mode === 'demo' ? 'Demo Sandbox Store' : 'Connected Organisation Store',
    recordInLedger: false,
  });

  return redactForViewer(
    store,
    {
      prSubjectId: res.prSubjectId,
      advisoryMergeCheck: res.advisoryMergeCheck,
      markdownReport: res.markdownReport,
      evaluation: serializeGateAEvaluationForUi(store, res.evaluation),
    },
    viewerOf(req),
  );
});

resolver.define<{ mode?: WorkspaceDataMode }, unknown>('exportGovernanceSnapshot', async (req) => {
  const actorId = getOptionalActorId(req);
  const store = await readScoped(req, resolveMode(req.payload));
  return exportGovernanceSnapshotBundle(store, actorId);
});

/**
 * Jira issue trigger (`avi:jira:created:issue`, `avi:jira:updated:issue`).
 *
 * Current status: WIRED as a read-only diagnostic lookup over subjects already stored in KVS.
 * It intentionally performs no `asApp()` Jira REST fetch and no KVS writes so Archon-Deciso
 * preserves strict user-scoped (`asUser()`) Jira read permissions and avoids unauthenticated
 * background mutations to decision history. Live drift status is persisted when a user opens
 * the issue panel, runs Gate A, or runs Workspace Sync.
 */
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

/**
 * Scheduled exception-expiry sweep (Forge scheduledTrigger, hourly).
 * Marks elapsed time-boxed exceptions as expired, writes `exception.expired` audit entries and
 * re-evaluates the affected subjects so the violation resurfaces. Runs as `system:scheduled-expiry-sweep`.
 * It only writes when something actually expired, so quiet hours cost no storage revisions.
 * Exceptions already stop counting at check time; this makes their expiry visible and audited.
 */
export async function exceptionExpirySweep(
  _event?: unknown,
  _context?: unknown,
): Promise<{ success: boolean; expired: number; reevaluated: number }> {
  return runExceptionExpirySweep(new Date().toISOString());
}

/** Clock-injectable core of the sweep (Forge passes its own invocation context as arg 2). */
export async function runExceptionExpirySweep(
  nowIso: string,
): Promise<{ success: boolean; expired: number; reevaluated: number }> {
  const now = Date.parse(nowIso);
  const probe = await readStore('connected');
  const due = probe
    .listExceptions()
    .some((e) => e.status === 'active' && Date.parse(e.expiresAt) <= now);
  if (!due) return { success: true, expired: 0, reevaluated: 0 };
  return mutateStore(
    (store) => {
      const swept = store.sweepExceptions(nowIso);
      return {
        success: true,
        expired: swept.newlyExpired.length,
        reevaluated: swept.reevaluated.length,
      };
    },
    6,
    'connected',
  );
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
