import { evaluateGateB, lintDecisionCorpus, type CorpusLintIssue } from '../adrkit/gate-b.js';
import {
  createAuditEntry,
  verifyAuditLedgerChain,
  type AuditChainVerification,
} from '../audit/ledger.js';
import { evaluateGateA } from '../classify/gate-a.js';
import {
  approveExceptionRequest,
  createExceptionRequest,
  createHumanVerdictOverride,
  createTimeBoxedException,
  rejectExceptionRequest,
  sweepExpiredExceptions,
} from '../governance/exceptions.js';
import {
  addApprovalVote,
  assertValidLifecycleTransition,
  checkRatificationEligibility,
  computeDecisionFieldDiffs,
  deriveRequiredTierAndQuorum,
  isAuthorizedDecisionReviewer,
  raiseObjection,
  rejectDecisionProposal,
  resolveObjection,
} from '../governance/lifecycle.js';
import { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  AsOfQueryResult,
  AuditLedgerEntry,
  ChangeSubject,
  DecisionRecord,
  DecisionStatus,
  DecisionVersionSnapshot,
  DriftRecord,
  ExceptionRecord,
  GateAEvaluationResult,
  GateBEvaluationResult,
  GraphEdge,
  GraphNode,
  GraphPath,
  PrincipalRecord,
  SubjectVerdictOverride,
  WhatIfSimulationResult,
} from '../model/types.js';
import { searchDecisionsBM25 } from '../retrieval/bm25.js';
import { createSampleDataset, type SampleDatasetBundle } from '../sample/sample-dataset.js';
import { detectDecisionDrift, queryDecisionsAsOf } from '../temporal/as-of.js';
import { simulateWhatIf } from '../whatif/simulate.js';

export interface GovernanceStateSnapshot {
  readonly principals: readonly PrincipalRecord[];
  readonly decisions: readonly DecisionRecord[];
  readonly versions: readonly DecisionVersionSnapshot[];
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly subjects: readonly ChangeSubject[];
  readonly evaluations: Readonly<Record<string, GateAEvaluationResult>>;
  readonly gateBEvaluations: Readonly<Record<string, GateBEvaluationResult>>;
  readonly exceptions: readonly ExceptionRecord[];
  readonly overrides: readonly SubjectVerdictOverride[];
  readonly ledger: readonly AuditLedgerEntry[];
}

/**
 * Pure, deterministic, in-process governance store orchestrating Gate A, Gate B,
 * server-enforced decision lifecycle, quorum/objections, atomic supersession,
 * time-boxed exceptions with clock-injected expiry, what-if simulation, as-of audit,
 * drift detection, and the SHA-256 hash-chained audit ledger.
 *
 * Designed so Forge resolvers/triggers/actions can hydrate from KVS entities, run
 * pure operations, and persist updated entities + new ledger entries atomically.
 */
export class GovernanceEngineStore {
  private readonly principals = new Map<string, PrincipalRecord>();
  private readonly decisions = new Map<string, DecisionRecord>();
  private readonly versions: DecisionVersionSnapshot[] = [];
  private readonly graph = new RelationshipGraph();
  private readonly subjects = new Map<string, ChangeSubject>();
  private readonly evaluations = new Map<string, GateAEvaluationResult>();
  private readonly gateBEvaluations = new Map<string, GateBEvaluationResult>();
  private exceptions: ExceptionRecord[] = [];
  private readonly overrides: SubjectVerdictOverride[] = [];
  private readonly ledger: AuditLedgerEntry[] = [];
  private nextExceptionSeq = 1;
  private nextOverrideSeq = 1;

  public constructor(initial?: Partial<GovernanceStateSnapshot>) {
    if (!initial) return;
    for (const p of initial.principals ?? []) this.principals.set(p.id, p);
    for (const d of initial.decisions ?? []) this.decisions.set(d.id, d);
    for (const v of initial.versions ?? []) this.versions.push(v);
    for (const n of initial.nodes ?? []) this.graph.upsertNode(n);
    for (const e of initial.edges ?? []) this.graph.upsertEdge(e);
    for (const s of initial.subjects ?? []) this.subjects.set(s.id, s);
    for (const [k, v] of Object.entries(initial.evaluations ?? {})) {
      this.evaluations.set(k, v);
    }
    for (const [k, v] of Object.entries(initial.gateBEvaluations ?? {})) {
      this.gateBEvaluations.set(k, v);
    }
    if (initial.exceptions) {
      this.exceptions = [...initial.exceptions];
      this.nextExceptionSeq = initial.exceptions.length + 1;
    }
    if (initial.overrides) {
      this.overrides.push(...initial.overrides);
      this.nextOverrideSeq = initial.overrides.length + 1;
    }
    if (initial.ledger) {
      this.ledger.push(...initial.ledger);
    }
  }

  public getGraph(): RelationshipGraph {
    return this.graph;
  }

  public listPrincipals(): readonly PrincipalRecord[] {
    return [...this.principals.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  public registerHumanPrincipal(id: string, displayName = id): PrincipalRecord {
    const cleanId = id.trim();
    if (!cleanId) throw new Error('A Jira accountId is required to register a human principal.');
    const existing = this.principals.get(cleanId);
    if (existing?.kind === 'team') {
      throw new Error(`Principal "${cleanId}" is already registered as a team.`);
    }
    const cleanDisplay = displayName.trim();
    const resolvedDisplay =
      cleanDisplay && cleanDisplay !== cleanId
        ? cleanDisplay
        : existing?.displayName ?? cleanId;
    const principal: PrincipalRecord = {
      ...existing,
      id: cleanId,
      displayName: resolvedDisplay,
      kind: 'human',
      active: true,
    };
    this.principals.set(cleanId, principal);
    return principal;
  }

  public nextDecisionId(): string {
    let maxNum = 0;
    for (const d of this.decisions.values()) {
      const m = d.id.match(/^DEC-(\d+)$/i);
      if (m?.[1]) {
        const n = Number.parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return `DEC-${String(maxNum + 1).padStart(3, '0')}`;
  }

  public ensureServiceNode(rawService: string, ownerId?: string): GraphNode {
    const clean = rawService.trim();
    if (!clean) throw new Error('Service name cannot be empty.');
    const lower = clean.toLowerCase();

    const byId = this.graph.getNode(clean);
    if (byId) return byId;

    for (const node of this.graph.listNodes()) {
      if (node.type === 'decision') continue;
      if (
        node.id.toLowerCase() === lower ||
        node.name.toLowerCase() === lower ||
        node.aliases.some((a) => a.toLowerCase() === lower)
      ) {
        return node;
      }
    }

    const slug = lower
      .replace(/^svc:/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    const displayName = clean.replace(/^svc:/i, '');
    const newNode: GraphNode = {
      id: `svc:${slug || 'service'}`,
      type: 'service',
      name: displayName,
      aliases: [...new Set([displayName, displayName.replace(/[-_]+/g, ' ')])],
      ...(ownerId ? { owners: [ownerId] } : {}),
      production: true,
      isSample: false,
    };
    this.graph.upsertNode(newNode);
    return newNode;
  }

  public listDecisions(): readonly DecisionRecord[] {
    return [...this.decisions.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  public getDecision(id: string): DecisionRecord | undefined {
    return this.decisions.get(id);
  }

  public getDecisionVersions(decisionId: string): readonly DecisionVersionSnapshot[] {
    return this.versions.filter((v) => v.decisionId === decisionId);
  }

  public listSubjects(): readonly ChangeSubject[] {
    return [...this.subjects.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  public getLatestEvaluation(subjectId: string): GateAEvaluationResult | undefined {
    return this.evaluations.get(subjectId);
  }

  public getLatestGateB(decisionId: string): GateBEvaluationResult | undefined {
    const cached = this.gateBEvaluations.get(decisionId);
    const decision = this.decisions.get(decisionId);
    if (!decision) {
      return cached;
    }
    const isProposalStatus =
      decision.status === 'Draft' ||
      decision.status === 'Proposed' ||
      decision.status === 'In Review';
    const hasCachedSchemaFailure =
      cached?.report?.results?.some((r) => r.rule === 'schema-valid' && r.status === 'fail') ===
      true;

    if (!isProposalStatus && !hasCachedSchemaFailure) {
      return cached;
    }

    const candidate: DecisionRecord = isProposalStatus
      ? decision
      : { ...decision, status: 'In Review' };
    const fresh = evaluateGateB({
      proposal: candidate,
      existingDecisions: this.listDecisions(),
      graph: this.graph,
      principals: this.listPrincipals(),
      evaluationDate: cached?.evaluatedDate ?? decision.updatedAt.slice(0, 10),
    });
    this.gateBEvaluations.set(decisionId, fresh);
    return fresh;
  }

  public listExceptions(): readonly ExceptionRecord[] {
    return [...this.exceptions];
  }

  public listLedger(): readonly AuditLedgerEntry[] {
    return [...this.ledger];
  }

  public verifyLedger(): AuditChainVerification {
    return verifyAuditLedgerChain(this.ledger);
  }

  public exportSnapshot(): GovernanceStateSnapshot {
    return {
      principals: this.listPrincipals(),
      decisions: this.listDecisions(),
      versions: [...this.versions],
      nodes: this.graph.listNodes(),
      edges: this.graph.listEdges(),
      subjects: this.listSubjects(),
      evaluations: Object.fromEntries(this.evaluations.entries()),
      gateBEvaluations: Object.fromEntries(this.gateBEvaluations.entries()),
      exceptions: [...this.exceptions],
      overrides: [...this.overrides],
      ledger: [...this.ledger],
    };
  }

  private appendLedger(input: {
    readonly timestamp: string;
    readonly actor: string;
    readonly action: AuditLedgerEntry['action'];
    readonly subjectId?: string | undefined;
    readonly decisionId?: string | undefined;
    readonly summary: string;
    readonly evidenceSnapshot: Readonly<Record<string, unknown>>;
  }): AuditLedgerEntry {
    const entry = createAuditEntry(this.ledger, input);
    this.ledger.push(entry);
    return entry;
  }

  /**
   * One-click SAMPLE dataset loader (every entity marked `isSample: true` and `SAMPLE`).
   */
  public loadSampleData(actorId: string, nowIso: string): SampleDatasetBundle {
    const sample = createSampleDataset();
    for (const p of sample.principals) this.principals.set(p.id, p);
    for (const n of sample.nodes) this.graph.upsertNode(n);
    for (const e of sample.edges) this.graph.upsertEdge(e);
    for (const d of sample.decisions) {
      this.decisions.set(d.id, d);
      this.versions.push({
        decisionId: d.id,
        version: d.version,
        recordedAt: d.updatedAt,
        actor: d.owner,
        reason: 'SAMPLE baseline seed',
        snapshot: d,
        diffs: computeDecisionFieldDiffs(undefined, d),
      });
    }

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'sample.loaded',
      summary: `Loaded SAMPLE dataset (${sample.decisions.length} decisions, ${sample.nodes.length} graph nodes, ${sample.edges.length} graph edges).`,
      evidenceSnapshot: {
        label: 'SAMPLE',
        decisionIds: sample.decisions.map((d) => d.id),
        nodeCount: sample.nodes.length,
        edgeCount: sample.edges.length,
      },
    });

    return sample;
  }

  /**
   * Evaluates a Jira issue or unified diff through Gate A, persists the subject & check,
   * and records an immutable audit ledger entry with the full evidence snapshot.
   */
  public evaluateChangeGateA(
    subject: ChangeSubject,
    actorId: string,
    nowIso: string,
  ): GateAEvaluationResult {
    this.subjects.set(subject.id, subject);
    const result = evaluateGateA({
      subject,
      decisions: this.listDecisions(),
      graph: this.graph,
      exceptions: this.exceptions,
      overrides: this.overrides,
      nowIso,
    });
    this.evaluations.set(subject.id, result);

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'gate_a.evaluated',
      subjectId: subject.id,
      summary: `Gate A evaluated ${subject.id} ("${subject.title}") -> overall=${result.overallVerdict}, effective=${result.effectiveVerdict} (${result.confidence}).`,
      evidenceSnapshot: {
        overallVerdict: result.overallVerdict,
        effectiveVerdict: result.effectiveVerdict,
        confidence: result.confidence,
        resolvedTargets: result.resolvedTargets,
        findings: result.findings.map((f) => ({
          decisionId: f.decisionId,
          decisionVersion: f.decisionVersion,
          verdict: f.verdict,
          confidence: f.confidence,
          detectedIntent: f.detectedIntent,
          quotedEvidence: f.quotedEvidence,
          graphPath: f.graphPath?.formatted ?? null,
          activeExceptionId: f.activeExceptionId ?? null,
        })),
      },
    });

    return result;
  }

  /**
   * Submits or updates a Draft/Proposed decision and runs Gate B (`@adrkit/evaluator` Pass 0)
   * on an in-memory snapshot bundle built from current store state. Routes escalations to the
   * resolved human target and NEVER auto-approves.
   */
  public submitDecisionProposalGateB(
    proposal: DecisionRecord,
    actorId: string,
    nowIso: string,
  ): { readonly decision: DecisionRecord; readonly gateB: GateBEvaluationResult } {
    if (
      proposal.status !== 'Draft' &&
      proposal.status !== 'Proposed' &&
      proposal.status !== 'In Review'
    ) {
      throw new Error(
        `Gate B requires a Draft, Proposed, or In Review candidate (received "${proposal.status}").`,
      );
    }

    const evaluationDate = nowIso.slice(0, 10);
    const gateB = evaluateGateB({
      proposal,
      existingDecisions: this.listDecisions(),
      graph: this.graph,
      principals: this.listPrincipals(),
      evaluationDate,
    });

    const derived = deriveRequiredTierAndQuorum({
      reversibility: proposal.reversibility,
      blastRadius: proposal.blastRadius,
      gateBEscalated: gateB.escalate,
    });

    const routedHuman =
      gateB.routeTarget.kind === 'resolved' ? gateB.routeTarget.human : undefined;
    const routedVia =
      gateB.routeTarget.kind === 'resolved' ? gateB.routeTarget.via : undefined;

    const existing = this.decisions.get(proposal.id);
    const nextVersion = existing ? existing.version + 1 : 1;
    const nextStatus: DecisionStatus =
      proposal.status === 'Draft' ? 'Draft' : 'In Review';

    const storedDecision: DecisionRecord = {
      ...proposal,
      version: nextVersion,
      status: nextStatus,
      updatedAt: nowIso,
      review: {
        ...proposal.review,
        tier: derived.tier,
        quorum: Math.max(proposal.review.quorum, derived.minQuorum),
        queuedAt: proposal.review.queuedAt ?? nowIso,
        slaDays: proposal.review.slaDays ?? derived.defaultSlaDays,
        ...(routedHuman !== undefined ? { routedHuman } : {}),
        ...(routedVia !== undefined ? { routedVia } : {}),
      },
    };

    this.decisions.set(storedDecision.id, storedDecision);
    this.graph.upsertNode({
      id: storedDecision.id,
      type: 'decision',
      name: storedDecision.id,
      aliases: [storedDecision.title],
      isSample: storedDecision.isSample,
    });
    this.versions.push({
      decisionId: storedDecision.id,
      version: storedDecision.version,
      recordedAt: nowIso,
      actor: actorId,
      reason: existing ? 'Updated proposal evaluated via Gate B' : 'Initial proposal submitted to Gate B',
      snapshot: storedDecision,
      diffs: computeDecisionFieldDiffs(existing, storedDecision),
    });
    this.gateBEvaluations.set(storedDecision.id, gateB);

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: existing ? 'decision.updated' : 'decision.created',
      decisionId: storedDecision.id,
      summary: `${existing ? 'Updated' : 'Created'} decision proposal ${storedDecision.id} (v${storedDecision.version}, status="${storedDecision.status}").`,
      evidenceSnapshot: {
        version: storedDecision.version,
        status: storedDecision.status,
        tier: storedDecision.review.tier,
        quorum: storedDecision.review.quorum,
      },
    });

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'gate_b.evaluated',
      decisionId: storedDecision.id,
      summary: gateB.summary,
      evidenceSnapshot: {
        rubricVersion: gateB.report.rubricVersion,
        outcome: gateB.report.outcome,
        escalate: gateB.escalate,
        escalationReasons: gateB.escalationReasons,
        routeTarget: gateB.routeTarget,
        contradictedDecisionIds: gateB.contradictedDecisionIds,
      },
    });

    return { decision: storedDecision, gateB };
  }

  public voteApproveProposal(
    decisionId: string,
    actorId: string,
    nowIso: string,
  ): DecisionRecord {
    const current = this.decisions.get(decisionId);
    if (!current) throw new Error(`Decision "${decisionId}" not found.`);
    const updated = addApprovalVote({
      decision: current,
      actorId,
      principals: this.listPrincipals(),
    });
    const versioned: DecisionRecord = {
      ...updated,
      version: current.version + 1,
      updatedAt: nowIso,
    };
    this.decisions.set(decisionId, versioned);
    this.versions.push({
      decisionId,
      version: versioned.version,
      recordedAt: nowIso,
      actor: actorId,
      reason: `Approval vote recorded by ${actorId}`,
      snapshot: versioned,
      diffs: computeDecisionFieldDiffs(current, versioned),
    });
    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'decision.approved_vote',
      decisionId,
      summary: `${actorId} recorded approval on ${decisionId} (${versioned.review.approvals.length}/${versioned.review.quorum}).`,
      evidenceSnapshot: {
        approvals: versioned.review.approvals,
        quorum: versioned.review.quorum,
      },
    });
    return versioned;
  }

  public raiseProposalObjection(input: {
    readonly decisionId: string;
    readonly actorId: string;
    readonly summary: string;
    readonly nowIso: string;
  }): DecisionRecord {
    const current = this.decisions.get(input.decisionId);
    if (!current) throw new Error(`Decision "${input.decisionId}" not found.`);
    const objectionId = `OBJ-${current.review.objections.length + 1}`;
    const updated = raiseObjection({
      decision: current,
      objectionId,
      actorId: input.actorId,
      summary: input.summary,
      nowIso: input.nowIso,
      principals: this.listPrincipals(),
    });
    const versioned: DecisionRecord = {
      ...updated,
      version: current.version + 1,
      updatedAt: input.nowIso,
    };
    this.decisions.set(input.decisionId, versioned);
    this.appendLedger({
      timestamp: input.nowIso,
      actor: input.actorId,
      action: 'decision.objection_raised',
      decisionId: input.decisionId,
      summary: `Objection ${objectionId} raised on ${input.decisionId} by ${input.actorId}: "${input.summary}".`,
      evidenceSnapshot: { objectionId, summary: input.summary },
    });
    return versioned;
  }

  public resolveProposalObjection(input: {
    readonly decisionId: string;
    readonly objectionId: string;
    readonly actorId: string;
    readonly resolutionNote: string;
    readonly nowIso: string;
  }): DecisionRecord {
    const current = this.decisions.get(input.decisionId);
    if (!current) throw new Error(`Decision "${input.decisionId}" not found.`);
    const updated = resolveObjection({
      decision: current,
      objectionId: input.objectionId,
      actorId: input.actorId,
      resolutionNote: input.resolutionNote,
      nowIso: input.nowIso,
      principals: this.listPrincipals(),
    });
    const versioned: DecisionRecord = {
      ...updated,
      version: current.version + 1,
      updatedAt: input.nowIso,
    };
    this.decisions.set(input.decisionId, versioned);
    this.appendLedger({
      timestamp: input.nowIso,
      actor: input.actorId,
      action: 'decision.objection_resolved',
      decisionId: input.decisionId,
      summary: `Objection ${input.objectionId} resolved on ${input.decisionId} by ${input.actorId}.`,
      evidenceSnapshot: {
        objectionId: input.objectionId,
        resolutionNote: input.resolutionNote,
      },
    });
    return versioned;
  }

  public ratifyProposal(
    decisionId: string,
    ratifierId: string,
    nowIso: string,
  ): DecisionRecord {
    const current = this.decisions.get(decisionId);
    if (!current) throw new Error(`Decision "${decisionId}" not found.`);
    if (!isAuthorizedDecisionReviewer(ratifierId, current, this.listPrincipals())) {
      throw new Error(`Principal "${ratifierId}" is not authorized to ratify ${decisionId}.`);
    }
    assertValidLifecycleTransition(current.status, 'Approved');
    const eligibility = checkRatificationEligibility(current);
    if (!eligibility.eligible) {
      throw new Error(
        `Cannot ratify ${decisionId}: ${eligibility.blockers.join(' ')}`,
      );
    }

    const ratified: DecisionRecord = {
      ...current,
      status: 'Approved',
      version: current.version + 1,
      date: nowIso.slice(0, 10),
      updatedAt: nowIso,
      provenance: {
        ...current.provenance,
        ratifiedBy: ratifierId,
      },
      review: {
        ...current.review,
        decidedAt: nowIso,
      },
    };
    this.decisions.set(decisionId, ratified);
    this.versions.push({
      decisionId,
      version: ratified.version,
      recordedAt: nowIso,
      actor: ratifierId,
      reason: `Ratified by ${ratifierId}`,
      snapshot: ratified,
      diffs: computeDecisionFieldDiffs(current, ratified),
    });

    // Attach governed_by edges for entity matchers declared on the ratified decision
    for (const aff of ratified.affects) {
      if (aff.type === 'entity' && !aff.negate) {
        const targetNode = this.ensureServiceNode(aff.pattern, ratified.owner);
        this.graph.upsertEdge({
          id: `${targetNode.id}|governed_by|${ratified.id}`,
          from: targetNode.id,
          type: 'governed_by',
          to: ratified.id,
          propagation: 'both',
          isSample: ratified.isSample,
        });
      }
    }

    this.appendLedger({
      timestamp: nowIso,
      actor: ratifierId,
      action: 'decision.ratified',
      decisionId,
      summary: `Decision ${decisionId} ratified to Approved (v${ratified.version}) by ${ratifierId}.`,
      evidenceSnapshot: {
        version: ratified.version,
        approvals: ratified.review.approvals,
        quorum: ratified.review.quorum,
      },
    });

    return ratified;
  }

  /**
   * Server-enforced atomic supersession: ratifies `newDecisionId` AND transitions
   * `oldDecisionId` to `Superseded` (`supersededBy: newDecisionId`) in one operation.
   */
  public supersedeDecisionAtomic(input: {
    readonly oldDecisionId: string;
    readonly newDecisionId: string;
    readonly ratifierId: string;
    readonly reason: string;
    readonly nowIso: string;
  }): { readonly superseded: DecisionRecord; readonly successor: DecisionRecord } {
    const oldDec = this.decisions.get(input.oldDecisionId);
    const newDec = this.decisions.get(input.newDecisionId);
    if (!oldDec) throw new Error(`Old decision "${input.oldDecisionId}" not found.`);
    if (!newDec) throw new Error(`Replacement decision "${input.newDecisionId}" not found.`);

    assertValidLifecycleTransition(oldDec.status, 'Superseded');
    assertValidLifecycleTransition(newDec.status, 'Approved');

    const eligibility = checkRatificationEligibility(newDec);
    if (!eligibility.eligible) {
      throw new Error(
        `Cannot ratify replacement ${newDec.id} for atomic supersede: ${eligibility.blockers.join(' ')}`,
      );
    }
    if (!isAuthorizedDecisionReviewer(input.ratifierId, oldDec, this.listPrincipals())) {
      throw new Error(
        `Principal "${input.ratifierId}" is not authorized to supersede ${oldDec.id}.`,
      );
    }

    const effectiveDate = input.nowIso.slice(0, 10);
    const successor: DecisionRecord = {
      ...newDec,
      status: 'Approved',
      version: newDec.version + 1,
      date: effectiveDate,
      updatedAt: input.nowIso,
      supersedes: [...new Set([...newDec.supersedes, oldDec.id])],
      provenance: { ...newDec.provenance, ratifiedBy: input.ratifierId },
      review: { ...newDec.review, decidedAt: input.nowIso },
    };

    const superseded: DecisionRecord = {
      ...oldDec,
      status: 'Superseded',
      version: oldDec.version + 1,
      updatedAt: input.nowIso,
      supersededBy: successor.id,
    };

    this.decisions.set(successor.id, successor);
    this.decisions.set(superseded.id, superseded);

    this.versions.push({
      decisionId: successor.id,
      version: successor.version,
      recordedAt: input.nowIso,
      actor: input.ratifierId,
      reason: `Ratified as successor to ${superseded.id}: ${input.reason}`,
      snapshot: successor,
      diffs: computeDecisionFieldDiffs(newDec, successor),
    });
    this.versions.push({
      decisionId: superseded.id,
      version: superseded.version,
      recordedAt: input.nowIso,
      actor: input.ratifierId,
      reason: `Superseded by ${successor.id}: ${input.reason}`,
      snapshot: superseded,
      diffs: computeDecisionFieldDiffs(oldDec, superseded),
    });

    // Propagate governed_by edges onto successor so existing services stay governed
    for (const edge of this.graph.listEdges()) {
      if (edge.type === 'governed_by' && edge.to === superseded.id) {
        this.graph.upsertEdge({
          id: `${edge.from}|governed_by|${successor.id}`,
          from: edge.from,
          type: 'governed_by',
          to: successor.id,
          ...(edge.propagation !== undefined ? { propagation: edge.propagation } : {}),
          isSample: successor.isSample,
        });
      }
    }

    this.appendLedger({
      timestamp: input.nowIso,
      actor: input.ratifierId,
      action: 'decision.superseded',
      decisionId: superseded.id,
      summary: `Atomically superseded ${superseded.id} with ${successor.id}: ${input.reason}.`,
      evidenceSnapshot: {
        oldDecisionId: superseded.id,
        newDecisionId: successor.id,
        reason: input.reason,
        effectiveDate,
      },
    });

    return { superseded, successor };
  }

  /**
   * Authorized human approve or reject on a Gate A change finding.
   */
  public recordHumanChangeAction(input: {
    readonly subjectId: string;
    readonly decisionId: string;
    readonly action: 'approved' | 'rejected';
    readonly actorId: string;
    readonly reason: string;
    readonly nowIso: string;
  }): { readonly override: SubjectVerdictOverride; readonly updatedEvaluation: GateAEvaluationResult } {
    const decision = this.decisions.get(input.decisionId);
    if (!decision) throw new Error(`Decision "${input.decisionId}" not found.`);
    const subject = this.subjects.get(input.subjectId);
    if (!subject) throw new Error(`Subject "${input.subjectId}" not found.`);

    const overrideId = `OVR-${String(this.nextOverrideSeq).padStart(4, '0')}`;
    this.nextOverrideSeq += 1;

    const override = createHumanVerdictOverride({
      id: overrideId,
      subjectId: input.subjectId,
      decision,
      action: input.action,
      actor: input.actorId,
      reason: input.reason,
      nowIso: input.nowIso,
      principals: this.listPrincipals(),
    });
    this.overrides.push(override);

    this.appendLedger({
      timestamp: input.nowIso,
      actor: input.actorId,
      action:
        input.action === 'approved' ? 'gate_a.human_approved' : 'gate_a.human_rejected',
      subjectId: input.subjectId,
      decisionId: input.decisionId,
      summary: `Authorized human ${input.actorId} ${input.action} ${input.subjectId} under ${input.decisionId}: "${input.reason}".`,
      evidenceSnapshot: {
        overrideId,
        action: input.action,
        reason: input.reason,
      },
    });

    const updatedEvaluation = this.evaluateChangeGateA(subject, input.actorId, input.nowIso);
    return { override, updatedEvaluation };
  }

  /**
   * Grants a time-boxed exception by an authorized human approver (enforcing requester != approver),
   * records it in the audit ledger, and re-evaluates the subject so `effectiveVerdict` reflects it.
   */
  public grantException(input: {
    readonly subjectId: string;
    readonly decisionId: string;
    readonly requestedBy: string;
    readonly approvedBy: string;
    readonly reason: string;
    readonly createdAtIso: string;
    readonly expiresAtIso: string;
  }): { readonly exception: ExceptionRecord; readonly updatedEvaluation: GateAEvaluationResult } {
    const decision = this.decisions.get(input.decisionId);
    if (!decision) throw new Error(`Decision "${input.decisionId}" not found.`);
    const subject = this.subjects.get(input.subjectId);
    if (!subject) throw new Error(`Subject "${input.subjectId}" not found.`);

    const excId = `EXC-${String(this.nextExceptionSeq).padStart(4, '0')}`;
    this.nextExceptionSeq += 1;

    const exception = createTimeBoxedException({
      id: excId,
      decision,
      subjectId: input.subjectId,
      requestedBy: input.requestedBy,
      approvedBy: input.approvedBy,
      reason: input.reason,
      createdAtIso: input.createdAtIso,
      expiresAtIso: input.expiresAtIso,
      principals: this.listPrincipals(),
      isSample: subject.isSample,
    });
    this.exceptions.push(exception);

    this.appendLedger({
      timestamp: input.createdAtIso,
      actor: input.approvedBy,
      action: 'exception.granted',
      subjectId: input.subjectId,
      decisionId: input.decisionId,
      summary: `Granted time-boxed exception ${excId} on ${input.subjectId} for ${input.decisionId} until ${input.expiresAtIso} (requested by ${input.requestedBy}, approved by ${input.approvedBy}).`,
      evidenceSnapshot: {
        exceptionId: excId,
        requestedBy: input.requestedBy,
        approvedBy: input.approvedBy,
        expiresAt: input.expiresAtIso,
        reason: input.reason,
      },
    });

    const updatedEvaluation = this.evaluateChangeGateA(
      subject,
      input.approvedBy,
      input.createdAtIso,
    );
    return { exception, updatedEvaluation };
  }

  /**
   * Runs scheduled exception-expiry sweep at `nowIso`: expires elapsed exceptions,
   * appends audit entries, and re-evaluates affected open subjects so violations resurface.
   */
  public sweepExceptions(
    nowIso: string,
    actorId = 'system:scheduled-expiry-sweep',
  ): {
    readonly newlyExpired: readonly ExceptionRecord[];
    readonly reevaluated: readonly GateAEvaluationResult[];
  } {
    const swept = sweepExpiredExceptions(this.exceptions, nowIso);
    this.exceptions = [...swept.updatedExceptions];

    for (const exp of swept.newlyExpired) {
      this.appendLedger({
        timestamp: nowIso,
        actor: actorId,
        action: 'exception.expired',
        subjectId: exp.subjectId,
        decisionId: exp.decisionId,
        summary: `Time-boxed exception ${exp.id} on ${exp.subjectId} (${exp.decisionId}) expired at ${exp.expiresAt}; resurfacing governance check.`,
        evidenceSnapshot: {
          exceptionId: exp.id,
          expiredAt: nowIso,
          originalExpiresAt: exp.expiresAt,
        },
      });
    }

    const reevaluated: GateAEvaluationResult[] = [];
    for (const subId of swept.affectedSubjectIds) {
      const subject = this.subjects.get(subId);
      if (subject) {
        reevaluated.push(this.evaluateChangeGateA(subject, actorId, nowIso));
      }
    }

    return {
      newlyExpired: swept.newlyExpired,
      reevaluated,
    };
  }

  public runWhatIfSimulation(input: {
    readonly targetDecisionId: string;
    readonly operation: 'supersede' | 'modify' | 'archive';
    readonly hypotheticalDecision?: DecisionRecord | undefined;
    readonly actorId: string;
    readonly nowIso: string;
  }): WhatIfSimulationResult {
    const result = simulateWhatIf({
      targetDecisionId: input.targetDecisionId,
      operation: input.operation,
      hypotheticalDecision: input.hypotheticalDecision,
      currentDecisions: this.listDecisions(),
      currentGraph: this.graph,
      openSubjects: this.listSubjects(),
      exceptions: this.exceptions,
      overrides: this.overrides,
      nowIso: input.nowIso,
    });

    this.appendLedger({
      timestamp: input.nowIso,
      actor: input.actorId,
      action: 'what_if.simulated',
      decisionId: input.targetDecisionId,
      summary: `What-if simulation (${input.operation} ${input.targetDecisionId}): ${result.flippedCount} of ${result.totalSubjectsChecked} open subject(s) flip verdict.`,
      evidenceSnapshot: {
        operation: input.operation,
        replacementDecisionId: result.replacementDecisionId ?? null,
        totalSubjectsChecked: result.totalSubjectsChecked,
        flippedCount: result.flippedCount,
        flips: result.flips,
      },
    });

    return result;
  }

  public queryAsOf(input: {
    readonly asOfDate: string;
    readonly targetNodeId?: string | undefined;
    readonly filePath?: string | undefined;
    readonly subjectId?: string | undefined;
  }): AsOfQueryResult {
    return queryDecisionsAsOf({
      asOfDate: input.asOfDate,
      decisions: this.listDecisions(),
      graph: this.graph,
      targetNodeId: input.targetNodeId,
      filePath: input.filePath,
      subjectId: input.subjectId,
      ledgerEntries: this.ledger,
    });
  }

  public detectDrift(nowIso: string): readonly DriftRecord[] {
    return detectDecisionDrift({
      subjects: this.listSubjects(),
      decisions: this.listDecisions(),
      graph: this.graph,
      ledgerEntries: this.ledger,
      exceptions: this.exceptions,
      nowIso,
    });
  }

  public lintCorpus(): readonly CorpusLintIssue[] {
    return lintDecisionCorpus(this.listDecisions());
  }

  /**
   * Get all decisions (alias for listDecisions for resolver compatibility)
   */
  public getAllDecisions(): readonly DecisionRecord[] {
    return this.listDecisions();
  }

  /**
   * Get all exceptions (alias for listExceptions for resolver compatibility)
   */
  public getAllExceptions(): readonly ExceptionRecord[] {
    return this.listExceptions();
  }

  /**
   * Evaluate Gate A for a specific issue/PR subject
   */
  public async evaluateGateAForIssue(issueKey: string): Promise<GateAEvaluationResult> {
    const nowIso = new Date().toISOString();
    const actorId = 'system:gate-a-evaluation';

    // Find or create subject
    let subject = this.subjects.get(issueKey);
    if (!subject) {
      // Create a basic subject from the issue key
      subject = {
        id: issueKey,
        kind: issueKey.startsWith('PR-') ? 'unified_diff' : 'jira_issue',
        title: issueKey,
        description: '',
        status: 'open',
        changedFiles: [],
        isSample: false,
        createdAt: nowIso,
      };
    }

    return this.evaluateChangeGateA(subject, actorId, nowIso);
  }

  /**
   * Get issue context for the issue panel
   */
  public async getIssueContext(issueKey: string): Promise<{
    issueKey: string;
    summary: string;
    description: string;
    issueType: string;
    status: string;
    assignee: string;
    labels: string[];
    components: string[];
    changedFiles: string[];
    linkedPRs: string[];
  }> {
    const subject = this.subjects.get(issueKey);
    if (subject) {
      return {
        issueKey: subject.id,
        summary: subject.title,
        description: subject.description,
        issueType: subject.kind === 'unified_diff' ? 'Pull Request' : 'Task',
        status: subject.status ?? 'open',
        assignee: 'unknown',
        labels: [...(subject.labels ?? [])],
        components: [...(subject.componentNames ?? [])],
        changedFiles: [...(subject.changedFiles ?? [])],
        linkedPRs: [],
      };
    }

    // Return mock data for demo
    return {
      issueKey,
      summary: 'Sample issue for demo',
      description: 'This is a sample issue context',
      issueType: 'Task',
      status: 'open',
      assignee: 'demo-user',
      labels: ['backend', 'payments'],
      components: ['payment-service'],
      changedFiles: ['src/payment/processor.ts', 'src/payment/gateway.ts'],
      linkedPRs: ['PR-201'],
    };
  }

  /**
   * Check compliance of a subject against all decisions
   */
  public async checkCompliance(subjectId: string, subjectType: 'issue' | 'pr' | 'commit'): Promise<{
    compliant: boolean;
    violations: Array<{ decisionId: string; constraintId: string; severity: string; explanation: string }>;
    warnings: Array<{ decisionId: string; message: string }>;
    governedDecisions: string[];
  }> {
    const nowIso = new Date().toISOString();
    let subject = this.subjects.get(subjectId);
    if (!subject) {
      const kind = subjectType === 'pr' ? 'unified_diff' : 'jira_issue';
      subject = {
        id: subjectId,
        kind,
        title: subjectId,
        description: '',
        status: 'open',
        changedFiles: [],
        isSample: false,
        createdAt: nowIso,
      };
    }

    const evaluation = this.evaluateChangeGateA(subject, 'system:compliance-check', nowIso);

    const violations = evaluation.findings
      .filter(f => f.verdict === 'CONFIRMED_VIOLATION')
      .map(f => ({
        decisionId: f.decisionId,
        constraintId: f.matchedConstraintId ?? 'unknown',
        severity: f.verdict,
        explanation: f.quotedEvidence || f.detectedIntent || 'Constraint violated',
      }));

    const warnings = evaluation.findings
      .filter(f => f.verdict === 'POTENTIAL_CONFLICT')
      .map(f => ({
        decisionId: f.decisionId,
        message: f.quotedEvidence || f.detectedIntent || 'Potential conflict detected',
      }));

    return {
      compliant: violations.length === 0,
      violations,
      warnings,
      governedDecisions: [...new Set(evaluation.findings.map(f => f.decisionId))],
    };
  }

  /**
   * Search decisions using BM25 retrieval
   */
  public async searchDecisions(query: string, limit: number): Promise<Array<{
    decisionId: string;
    title: string;
    score: number;
    matchedTerms: string[];
    summary: string;
  }>> {
    const { searchDecisionsBM25 } = await import('../retrieval/bm25.js');
    const decisions = this.listDecisions();
    const results = searchDecisionsBM25(query, decisions, { limit });
    return results.map(r => ({
      decisionId: r.decision.id,
      title: r.decision.title,
      score: r.score,
      matchedTerms: [...r.matchedTokens],
      summary: r.decision.statement,
    }));
  }

  /**
   * Simulate what-if scenario (non-mutating evaluation on current open subjects + custom summary)
   */
  public async simulateWhatIf(proposal: {
    decisionId: string;
    action: 'introduce' | 'remove' | 'modify';
    summary: string;
  }): Promise<WhatIfSimulationResult> {
    const nowIso = new Date().toISOString();
    const actorId = 'system:what-if-simulation';
    const existing = this.decisions.get(proposal.decisionId);
    if (!existing) {
      throw new Error(`Target decision "${proposal.decisionId}" not found for what-if simulation.`);
    }

    let operation: 'supersede' | 'modify' | 'archive' = 'modify';
    let hypotheticalDecision: DecisionRecord | undefined;

    if (proposal.action === 'remove') {
      operation = 'archive';
    } else if (proposal.action === 'modify') {
      operation = 'modify';
      hypotheticalDecision = {
        ...existing,
        statement: proposal.summary.trim() || existing.statement,
        constraints: existing.constraints.map((c) => ({
          ...c,
          polarity:
            proposal.summary.toLowerCase().includes('allow') ||
            proposal.summary.toLowerCase().includes('relax')
              ? ('require' as const)
              : c.polarity,
        })),
      };
    } else {
      operation = 'supersede';
      hypotheticalDecision = {
        ...existing,
        id: this.nextDecisionId(),
        statement: proposal.summary.trim() || existing.statement,
        supersedes: [existing.id],
      };
    }

    const result = this.runWhatIfSimulation({
      targetDecisionId: proposal.decisionId,
      operation,
      hypotheticalDecision,
      actorId,
      nowIso,
    });

    return result;
  }

  /**
   * Pure preview of Gate A impact for a hypothetical engineering change or ticket
   * without persisting a subject or mutating the audit ledger.
   */
  public previewChangeImpact(
    subjectInput: {
      readonly title: string;
      readonly description?: string | undefined;
      readonly componentNames?: readonly string[] | undefined;
      readonly changedFiles?: readonly string[] | undefined;
      readonly unifiedDiff?: string | undefined;
      readonly packageJsonDiff?: ChangeSubject['packageJsonDiff'];
    },
    nowIso = new Date().toISOString(),
  ): {
    readonly evaluation: GateAEvaluationResult;
    readonly downstreamDependents: readonly {
      readonly serviceId: string;
      readonly serviceName: string;
      readonly dependentCount: number;
    }[];
  } {
    const syntheticSubject: ChangeSubject = {
      id: 'PREVIEW:HYPOTHETICAL',
      kind:
        subjectInput.unifiedDiff || subjectInput.packageJsonDiff
          ? 'unified_diff'
          : 'jira_issue',
      title: subjectInput.title,
      description: subjectInput.description ?? '',
      status: 'open',
      ...(subjectInput.componentNames !== undefined
        ? { componentNames: subjectInput.componentNames }
        : {}),
      ...(subjectInput.changedFiles !== undefined
        ? { changedFiles: subjectInput.changedFiles }
        : {}),
      ...(subjectInput.unifiedDiff !== undefined
        ? { unifiedDiff: subjectInput.unifiedDiff }
        : {}),
      ...(subjectInput.packageJsonDiff !== undefined
        ? { packageJsonDiff: subjectInput.packageJsonDiff }
        : {}),
      isSample: false,
    };

    const evaluation = evaluateGateA({
      subject: syntheticSubject,
      decisions: this.listDecisions(),
      graph: this.graph,
      exceptions: this.exceptions,
      overrides: this.overrides,
      nowIso,
    });

    const downstreamDependents = evaluation.resolvedTargets
      .filter((t) => t.nodeType !== 'package')
      .map((t) => ({
        serviceId: t.nodeId,
        serviceName: t.nodeName,
        dependentCount: this.graph.inboundDependentCount(t.nodeId),
      }));

    return { evaluation, downstreamDependents };
  }

  /**
   * Deterministic Rovo Intelligence Center investigation over real stored decisions,
   * relationship graph, Gate A impact analysis, pending approvals, and what-if simulation.
   */
  public investigateQuery(input: {
    readonly query: string;
    readonly actorId: string;
    readonly issueSubject?: ChangeSubject | undefined;
    readonly focusService?: string | undefined;
    readonly priorContext?: string | undefined;
    readonly retrievedJiraIssues?: readonly ChangeSubject[] | undefined;
    readonly priorTurns?:
      | readonly {
          readonly query: string;
          readonly impactedServices?: readonly string[] | undefined;
          readonly citedDecisionIds?: readonly string[] | undefined;
          readonly intent?: string | undefined;
        }[]
      | undefined;
    readonly nowIso?: string | undefined;
  }): {
    readonly query: string;
    readonly intent:
      | 'pending_approvals'
      | 'what_if'
      | 'ticket_analysis'
      | 'change_impact'
      | 'service_governance'
      | 'decision_lookup';
    readonly taskCategory:
      | 'service-replacement'
      | 'database-migration'
      | 'authentication-redesign'
      | 'api-contract-change'
      | 'dependency-removal'
      | 'infrastructure-migration'
      | 'cross-team-change'
      | 'general';
    readonly abstained: boolean;
    readonly headline: string;
    readonly answerBlocks: readonly {
      readonly heading: string;
      readonly detail: string;
      readonly decisionIds: readonly string[];
      readonly verdict?: string | undefined;
    }[];
    readonly matchedDecisions: readonly {
      readonly id: string;
      readonly title: string;
      readonly status: DecisionStatus;
      readonly domain?: string | undefined;
      readonly score: number;
      readonly statement: string;
    }[];
    readonly graphPaths: readonly GraphPath[];
    readonly impactedServices: readonly string[];
    readonly inboundDependents: readonly string[];
    readonly outboundDependencies: readonly string[];
    readonly preflightEvaluation?: GateAEvaluationResult | undefined;
    readonly whatIfSimulation?: WhatIfSimulationResult | undefined;
    readonly pendingApprovals: {
      readonly decisions: readonly {
        readonly id: string;
        readonly title: string;
        readonly status: DecisionStatus;
        readonly approvals: number;
        readonly quorum: number;
        readonly userCanApprove: boolean;
      }[];
      readonly exceptions: readonly {
        readonly id: string;
        readonly decisionId: string;
        readonly subjectId: string;
        readonly reason: string;
        readonly status: ExceptionRecord['status'];
        readonly userCanApprove: boolean;
      }[];
    };
    readonly epistemicBreakdown: {
      readonly verifiedFacts: readonly string[];
      readonly persistedDecisions: readonly {
        readonly id: string;
        readonly title: string;
        readonly status: DecisionStatus;
        readonly isSample: boolean;
      }[];
      readonly deterministicEvaluation?:
        | {
            readonly overallVerdict: string;
            readonly effectiveVerdict: string;
            readonly confidence: string;
            readonly findingsCount: number;
          }
        | undefined;
      readonly hypotheticalOutcome?: string | undefined;
      readonly approvalRequirements: readonly {
        readonly decisionId: string;
        readonly tier: string;
        readonly quorum: number;
        readonly owner: string;
        readonly approvers: readonly string[];
      }[];
      readonly missingEvidence: readonly string[];
    };
    readonly rovoPrompt: string;
  } {
    const nowIso = input.nowIso ?? new Date().toISOString();
    const rawQuery = input.query.trim();
    const focusService = input.focusService?.trim();
    const priorTurnsText = (input.priorTurns ?? [])
      .slice(-4)
      .map((t) => `${t.query} ${(t.impactedServices ?? []).join(' ')} ${(t.citedDecisionIds ?? []).join(' ')}`)
      .join(' ');
    const priorContext = [input.priorContext?.trim(), priorTurnsText.trim()]
      .filter(Boolean)
      .join(' ')
      .trim();
    const lower = rawQuery.toLowerCase();
    const combinedContext = [rawQuery, focusService, priorContext].filter(Boolean).join(' ');
    const combinedLower = combinedContext.toLowerCase();

    const taskCategory:
      | 'service-replacement'
      | 'database-migration'
      | 'authentication-redesign'
      | 'api-contract-change'
      | 'dependency-removal'
      | 'infrastructure-migration'
      | 'cross-team-change'
      | 'general' = /\b(remove|decommission|drop|eliminate)\b/i.test(lower)
      ? 'dependency-removal'
      : /\b(auth|authentication|authorization|oauth|oidc|jwt|sso|rbac)\b/i.test(lower)
        ? 'authentication-redesign'
        : /\b(database|postgres|postgresql|mysql|mongodb|dynamo|sql|migration|schema)\b/i.test(lower)
          ? 'database-migration'
          : /\b(api|contract|endpoint|graphql|grpc|rest|webhook|openapi)\b/i.test(lower)
            ? 'api-contract-change'
            : /\b(kubernetes|k8s|kafka|redis|sqs|infrastructure|cloud|queue|cache|terraform)\b/i.test(lower)
              ? 'infrastructure-migration'
              : /\b(replace|replacing|rewrite|swap)\b/i.test(lower)
                ? 'service-replacement'
                : /\b(cross-team|multiple teams|org-wide|approval|approver)\b/i.test(lower)
                  ? 'cross-team-change'
                  : 'general';

    const decisions = this.listDecisions();
    const rawBm25Hits = searchDecisionsBM25(
      combinedContext,
      decisions,
      { limit: 6, minScore: 0.2 },
    );
    // Avoid false-positive hits from generic words like "service"/"services" when no graph node matched
    const bm25Hits = rawBm25Hits.filter((h) => h.score >= 0.65);

    const matchNonDecisionNodes = (textLower: string) =>
      this.graph
        .listNodes()
        .filter((n) => n.type !== 'decision')
        .filter((n) => {
          const terms = [n.name, ...n.aliases].map((t) => t.toLowerCase());
          return terms.some((t) => t.length >= 3 && textLower.includes(t));
        });

    // Match services / components mentioned in query, falling back to focusService/priorTurns/priorContext
    const directMatchedNodes = matchNonDecisionNodes(lower);
    const priorServiceNames = (input.priorTurns ?? []).flatMap((t) => t.impactedServices ?? []);
    const priorMatchedNodes =
      directMatchedNodes.length === 0 && priorServiceNames.length > 0
        ? this.graph
            .listNodes()
            .filter((n) => n.type !== 'decision' && priorServiceNames.includes(n.name))
        : [];
    const contextNodes =
      directMatchedNodes.length > 0
        ? directMatchedNodes
        : priorMatchedNodes.length > 0
          ? priorMatchedNodes
          : combinedLower !== lower
            ? matchNonDecisionNodes(combinedLower)
            : [];
    const matchedNodes = directMatchedNodes.length > 0 ? directMatchedNodes : contextNodes;

    // Traverse inbound dependents (upstream callers affected by changes) & outbound dependencies
    const inboundDependentSet = new Set<string>();
    const outboundDependencySet = new Set<string>();
    for (const root of matchedNodes) {
      const seenIn = new Set<string>([root.id]);
      let inFrontier: string[] = [root.id];
      for (let hop = 0; hop < 3 && inFrontier.length > 0; hop += 1) {
        const next: string[] = [];
        for (const cur of inFrontier) {
          for (const edge of this.graph.getInboundEdges(cur)) {
            if (edge.type !== 'depends_on' && edge.type !== 'deployed_with') continue;
            const src = this.graph.getNode(edge.from);
            if (!src || src.type === 'decision' || seenIn.has(src.id)) continue;
            seenIn.add(src.id);
            inboundDependentSet.add(src.name);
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
          for (const edge of this.graph.getOutboundEdges(cur)) {
            if (edge.type !== 'depends_on' && edge.type !== 'deployed_with') continue;
            const dst = this.graph.getNode(edge.to);
            if (!dst || dst.type === 'decision' || seenOut.has(dst.id)) continue;
            seenOut.add(dst.id);
            outboundDependencySet.add(dst.name);
            next.push(dst.id);
          }
        }
        outFrontier = next;
      }
    }

    const graphPaths = this.graph.findGoverningPaths(matchedNodes.map((n) => n.id));
    const impactedServices = [
      ...new Set([
        ...matchedNodes.map((n) => n.name),
        ...inboundDependentSet,
        ...outboundDependencySet,
      ]),
    ];

    // Check explicit DEC-xxx mentions, prior-turn citations, & stored issue keys (e.g. PAY-101)
    const explicitDecIds = [
      ...new Set([
        ...[...rawQuery.matchAll(/\bDEC-\d{3,}\b/gi)].map((m) => m[0].toUpperCase()),
        ...(rawQuery.toLowerCase().includes('this') || rawQuery.toLowerCase().includes('support')
          ? (input.priorTurns ?? []).flatMap((t) => t.citedDecisionIds ?? [])
          : []),
      ]),
    ];
    const mentionedIssueKeys = [...rawQuery.matchAll(/\b[A-Z][A-Z0-9]+-\d+\b/g)].map((m) =>
      m[0].toUpperCase(),
    );
    const storedSubjectFromQuery = !input.issueSubject
      ? mentionedIssueKeys
          .map((key) => this.subjects.get(`ISSUE:${key}`) ?? this.subjects.get(key))
          .find((s): s is ChangeSubject => s !== undefined)
      : undefined;
    const effectiveIssueSubject = input.issueSubject ?? storedSubjectFromQuery;

    const pendingDecisionItems = decisions
      .filter((d) => d.status === 'In Review' || d.status === 'Proposed')
      .map((d) => {
        const canApprove =
          isAuthorizedDecisionReviewer(input.actorId, d, this.listPrincipals()) &&
          d.owner !== input.actorId &&
          d.proposedBy !== input.actorId &&
          !d.review.approvals.includes(input.actorId);
        return {
          id: d.id,
          title: d.title,
          status: d.status,
          approvals: d.review.approvals.length,
          quorum: d.review.quorum,
          userCanApprove: canApprove,
        };
      });

    const pendingExceptionItems = this.exceptions
      .filter((e) => e.status === 'pending')
      .map((e) => {
        const dec = this.decisions.get(e.decisionId);
        const canApprove =
          dec !== undefined &&
          isAuthorizedDecisionReviewer(input.actorId, dec, this.listPrincipals()) &&
          e.requestedBy !== input.actorId;
        return {
          id: e.id,
          decisionId: e.decisionId,
          subjectId: e.subjectId,
          reason: e.reason,
          status: e.status,
          userCanApprove: canApprove,
        };
      });

    const isApprovalOwnerQuery =
      /\b(which team|who must approve|who approves|required approver|approvers|must approve)\b/i.test(
        lower,
      );
    const isPendingIntent =
      !isApprovalOwnerQuery &&
      /\b(awaiting|pending|my approval|need my review|approve|approval|approvals|require approval|in review|unapproved)\b/i.test(
        lower,
      );
    const isWhatIfIntent =
      /\b(simulate|what-?if|remove decision|supersede)\b/i.test(lower) ||
      (/\b(replace|replacing)\b/i.test(lower) &&
        (explicitDecIds.length > 0 || !/\b(planning to|our|want to)\b/i.test(lower)));
    const isDependencyImpactIntent =
      /\b(affected|impact|depend|dependents|dependencies|downstream|upstream|modify|other services)\b/i.test(
        lower,
      );
    const isFollowUpReversal =
      Boolean(priorContext) &&
      /\b(remove|reverse|revert|decommission)\b/i.test(lower) &&
      /\b(this|that|dependency|proposed|change)\b/i.test(lower);
    const isChangeProposalIntent =
      isFollowUpReversal ||
      /\b(what happens|introduce|introducing|add|adopt|migrate|use|change|flag|conflict|conflicts|violate|violation|proposed change|planning to|replace|switch|remove)\b/i.test(
        lower,
      );

    let intent:
      | 'pending_approvals'
      | 'what_if'
      | 'ticket_analysis'
      | 'change_impact'
      | 'service_governance'
      | 'decision_lookup' = 'decision_lookup';
    let preflightEvaluation: GateAEvaluationResult | undefined;
    let whatIfSimulation: WhatIfSimulationResult | undefined;

    if (effectiveIssueSubject) {
      intent = 'ticket_analysis';
      preflightEvaluation = evaluateGateA({
        subject: effectiveIssueSubject,
        decisions,
        graph: this.graph,
        exceptions: this.exceptions,
        overrides: this.overrides,
        nowIso,
      });
    } else if (isPendingIntent) {
      intent = 'pending_approvals';
    } else if (isWhatIfIntent) {
      intent = 'what_if';
      const targetId =
        explicitDecIds[0] ?? bm25Hits.find((h) => h.score >= 1.0)?.decision.id;
      if (targetId && this.decisions.has(targetId)) {
        whatIfSimulation = simulateWhatIf({
          targetDecisionId: targetId,
          operation: 'archive',
          currentDecisions: decisions,
          currentGraph: this.graph,
          openSubjects: this.listSubjects(),
          exceptions: this.exceptions,
          overrides: this.overrides,
          nowIso,
        });
      }
    } else if (
      isFollowUpReversal &&
      (matchedNodes.length > 0 || bm25Hits.length > 0)
    ) {
      intent = 'change_impact';
      // Extract concrete tech/package terms mentioned in prior turn(s) and flip action strictly to removal
      const priorOnlyTerms = [
        ...new Set(
          priorContext
            .toLowerCase()
            .replace(/[^a-z0-9-_\s]/g, ' ')
            .split(/\s+/)
            .filter(
              (tok) =>
                tok.length >= 3 &&
                ![
                  'what',
                  'happens',
                  'introduce',
                  'introducing',
                  'into',
                  'the',
                  'service',
                  'services',
                  'change',
                  'proposed',
                  'with',
                  'this',
                  'that',
                  'our',
                ].includes(tok),
            ),
        ),
      ];
      preflightEvaluation = this.previewChangeImpact(
        {
          title: `Remove ${priorOnlyTerms.slice(0, 5).join(' ')}`.trim(),
          description: `Decommission and remove ${priorOnlyTerms.join(' ')} from ${matchedNodes.map((n) => n.name).join(', ')}`.trim(),
          componentNames: matchedNodes.map((n) => n.name),
        },
        nowIso,
      ).evaluation;
    } else if (
      !isApprovalOwnerQuery &&
      isChangeProposalIntent &&
      (matchedNodes.length > 0 || bm25Hits.length > 0)
    ) {
      intent = 'change_impact';
      preflightEvaluation = this.previewChangeImpact(
        {
          title: rawQuery,
          description: priorContext ? `${rawQuery} (context: ${priorContext})` : rawQuery,
          componentNames: matchedNodes.map((n) => n.name),
        },
        nowIso,
      ).evaluation;
    } else if (matchedNodes.length > 0) {
      intent = 'service_governance';
    }

    // Assemble deterministic answer blocks strictly from retrieved facts
    const answerBlocks: Array<{
      readonly heading: string;
      readonly detail: string;
      readonly decisionIds: readonly string[];
      readonly verdict?: string | undefined;
    }> = [];

    if (intent === 'pending_approvals') {
      const yours = pendingDecisionItems.filter((p) => p.userCanApprove);
      const excYours = pendingExceptionItems.filter((e) => e.userCanApprove);
      answerBlocks.push({
        heading: 'Pending Decision & Exception Approvals',
        detail:
          pendingDecisionItems.length === 0 && pendingExceptionItems.length === 0
            ? 'There are currently no proposals or exceptions awaiting approval in the registry.'
            : `${pendingDecisionItems.length} decision proposal(s) in review (${yours.length} actionable by you) and ${pendingExceptionItems.length} pending exception request(s) (${excYours.length} actionable by you).`,
        decisionIds: [
          ...pendingDecisionItems.map((p) => p.id),
          ...pendingExceptionItems.map((e) => e.decisionId),
        ],
      });
    }

    if (preflightEvaluation) {
      if (preflightEvaluation.findings.length > 0) {
        for (const f of preflightEvaluation.findings) {
          const pathText = f.graphPath ? ` via path [${f.graphPath.formatted}]` : '';
          answerBlocks.push({
            heading: `${f.decisionId}: ${f.decisionTitle}`,
            detail: `${f.verdict} (${f.confidence} confidence)${pathText}. Evidence: "${f.quotedEvidence}" — ${f.recommendation}`,
            decisionIds: [f.decisionId],
            verdict: f.verdict,
          });
        }
      } else {
        answerBlocks.push({
          heading: 'Gate A Evaluation',
          detail: preflightEvaluation.groundedExplanation.summary,
          decisionIds: [],
          verdict: preflightEvaluation.overallVerdict,
        });
      }
    }

    if (whatIfSimulation) {
      answerBlocks.push({
        heading: `Hypothetical Simulation: ${whatIfSimulation.targetDecisionId} (${whatIfSimulation.operation})`,
        detail: `${whatIfSimulation.flippedCount} of ${whatIfSimulation.totalSubjectsChecked} evaluated open change(s) would change verdict if ${whatIfSimulation.targetDecisionId} were archived/replaced.`,
        decisionIds: [whatIfSimulation.targetDecisionId],
      });
    }

    if (
      matchedNodes.length > 0 &&
      (isDependencyImpactIntent || inboundDependentSet.size > 0 || outboundDependencySet.size > 0)
    ) {
      const inboundList = [...inboundDependentSet];
      const outboundList = [...outboundDependencySet];
      const depDecisionIds = [...new Set(graphPaths.map((gp) => gp.decisionId))];
      answerBlocks.push({
        heading: `Service Impact & Dependency Map (${matchedNodes.map((n) => n.name).join(', ')})`,
        detail: [
          inboundList.length > 0
            ? `Inbound dependents affected downstream/upstream: ${inboundList.join(', ')}.`
            : 'No recorded inbound dependents.',
          outboundList.length > 0
            ? `Outbound dependencies relied upon: ${outboundList.join(', ')}.`
            : 'No recorded outbound dependencies.',
        ].join(' '),
        decisionIds: depDecisionIds,
      });
    }

    if (graphPaths.length > 0 && !preflightEvaluation) {
      const seenPaths = new Set<string>();
      for (const gp of graphPaths) {
        if (seenPaths.has(gp.formatted)) continue;
        seenPaths.add(gp.formatted);
        const dec = this.decisions.get(gp.decisionId);
        answerBlocks.push({
          heading: `${gp.decisionId}: ${dec?.title ?? gp.decisionId}`,
          detail: `Governs ${gp.startNodeName} via [${gp.formatted}] (${dec?.status ?? 'Unknown'}). ${dec?.statement ?? ''}`,
          decisionIds: [gp.decisionId],
        });
      }
    }

    if (
      answerBlocks.length === 0 &&
      bm25Hits.length > 0 &&
      (!isDependencyImpactIntent || matchedNodes.length > 0 || explicitDecIds.length > 0)
    ) {
      for (const hit of bm25Hits.slice(0, 4)) {
        answerBlocks.push({
          heading: `${hit.decision.id}: ${hit.decision.title}`,
          detail: `Status: ${hit.decision.status} · Owner: ${hit.decision.owner} · ${hit.decision.statement}`,
          decisionIds: [hit.decision.id],
        });
      }
    }

    // Include explicit DEC-xxx hits if not yet added
    for (const decId of explicitDecIds) {
      const dec = this.decisions.get(decId);
      if (dec && !answerBlocks.some((b) => b.decisionIds.includes(dec.id))) {
        answerBlocks.push({
          heading: `${dec.id}: ${dec.title}`,
          detail: `Status: ${dec.status} · Reversibility: ${dec.reversibility} · Blast: ${dec.blastRadius} · ${dec.statement}`,
          decisionIds: [dec.id],
        });
      }
    }

    const matchedDecisionMap = new Map<
      string,
      {
        readonly id: string;
        readonly title: string;
        readonly status: DecisionStatus;
        readonly domain?: string | undefined;
        readonly score: number;
        readonly statement: string;
      }
    >();
    for (const hit of bm25Hits) {
      matchedDecisionMap.set(hit.decision.id, {
        id: hit.decision.id,
        title: hit.decision.title,
        status: hit.decision.status,
        domain: hit.decision.domain,
        score: hit.score,
        statement: hit.decision.statement,
      });
    }
    for (const b of answerBlocks) {
      for (const id of b.decisionIds) {
        const d = this.decisions.get(id);
        if (d && !matchedDecisionMap.has(id)) {
          matchedDecisionMap.set(id, {
            id: d.id,
            title: d.title,
            status: d.status,
            domain: d.domain,
            score: 1,
            statement: d.statement,
          });
        }
      }
    }

    const retrievedIssues = input.retrievedJiraIssues ?? [];
    if (retrievedIssues.length > 0) {
      const relevantIssues = retrievedIssues.filter((iss) => {
        const hay = `${iss.id} ${iss.title} ${iss.description} ${(iss.componentNames ?? []).join(' ')}`.toLowerCase();
        return (
          matchedNodes.some((n) => (iss.componentNames ?? []).includes(n.name) || hay.includes(n.name.toLowerCase())) ||
          lower.split(/\s+/).some((w) => w.length >= 4 && hay.includes(w))
        );
      });
      if (relevantIssues.length > 0) {
        answerBlocks.push({
          heading: `Connected Jira Context (${relevantIssues.length} issue(s))`,
          detail: relevantIssues
            .slice(0, 4)
            .map((iss) => `${iss.id}: ${iss.title}${iss.componentNames?.length ? ` [${iss.componentNames.join(', ')}]` : ''}`)
            .join(' · '),
          decisionIds: [],
        });
      }
    }

    const matchedDecisions = [...matchedDecisionMap.values()];
    const approvalDecisionsForBreakdown = decisions.filter(
      (d) =>
        matchedDecisions.some((m) => m.id === d.id) ||
        explicitDecIds.includes(d.id) ||
        graphPaths.some((gp) => gp.decisionId === d.id),
    );
    const approvalRequirements = approvalDecisionsForBreakdown.map((d) => ({
      decisionId: d.id,
      tier: d.review.tier,
      quorum: d.review.quorum,
      owner: d.owner,
      approvers: d.approvers,
    }));

    if (isApprovalOwnerQuery && approvalRequirements.length > 0) {
      answerBlocks.push({
        heading: 'Approval & Team Ownership Requirements',
        detail: approvalRequirements
          .map(
            (req) =>
              `${req.decisionId} (${req.tier}, quorum ${req.quorum}): owner ${req.owner}, authorized approvers [${req.approvers.join(', ') || 'none assigned'}]`,
          )
          .join(' · '),
        decisionIds: approvalRequirements.map((r) => r.decisionId),
      });
    }

    const verifiedFacts: string[] = [];
    if (matchedNodes.length > 0) {
      verifiedFacts.push(`Matched graph nodes: ${matchedNodes.map((n) => n.name).join(', ')}`);
    }
    if (inboundDependentSet.size > 0) {
      verifiedFacts.push(`Inbound dependents: ${[...inboundDependentSet].join(', ')}`);
    }
    if (outboundDependencySet.size > 0) {
      verifiedFacts.push(`Outbound dependencies: ${[...outboundDependencySet].join(', ')}`);
    }
    if (effectiveIssueSubject) {
      verifiedFacts.push(`Retrieved Jira issue: ${effectiveIssueSubject.id} (${effectiveIssueSubject.title})`);
    }
    if (retrievedIssues.length > 0) {
      verifiedFacts.push(`Connected Jira issue pool inspected: ${retrievedIssues.length} issue(s)`);
    }

    const persistedDecisionsForBreakdown = decisions
      .filter((d) => matchedDecisions.some((m) => m.id === d.id))
      .map((d) => ({
        id: d.id,
        title: d.title,
        status: d.status,
        isSample: d.isSample,
      }));

    const missingEvidence: string[] = [];
    if (matchedNodes.length === 0 && !effectiveIssueSubject) {
      missingEvidence.push(
        `No services or components in the relationship graph matched "${rawQuery}".`,
      );
    }
    if (matchedDecisions.length === 0 && intent !== 'pending_approvals') {
      missingEvidence.push('No persisted architectural decisions matched this query.');
    }
    if (retrievedIssues.length === 0 && !effectiveIssueSubject) {
      missingEvidence.push('No live Jira issues were attached or matched for additional task context.');
    }

    const abstained =
      answerBlocks.length === 0 ||
      (matchedDecisions.length === 0 &&
        intent !== 'pending_approvals' &&
        !preflightEvaluation?.findings.length);

    const headline = abstained
      ? `No recorded architectural decisions or graph governance rules matched "${rawQuery}". Abstaining from speculation.`
      : intent === 'pending_approvals'
        ? `Found ${pendingDecisionItems.length} decision proposal(s) and ${pendingExceptionItems.length} pending exception(s).`
        : intent === 'what_if' && whatIfSimulation
          ? `What-if simulation for ${whatIfSimulation.targetDecisionId}: ${whatIfSimulation.flippedCount} verdict flip(s) across ${whatIfSimulation.totalSubjectsChecked} evaluated change(s).`
          : preflightEvaluation
            ? `Gate A verdict: ${preflightEvaluation.effectiveVerdict} (${preflightEvaluation.findings.length} finding(s)).`
            : `Retrieved ${matchedDecisions.length} governing decision(s) across ${impactedServices.length} matched service(s).`;

    const citedList = matchedDecisions.map((d) => d.id).join(', ');
    const rovoPrompt = [
      `Question: ${rawQuery}`,
      citedList ? `Relevant decisions in register: ${citedList}.` : 'No direct decision IDs matched locally.',
      impactedServices.length > 0 ? `Services referenced: ${impactedServices.join(', ')}.` : '',
      'Use your Archon-Deciso actions to verify details, cite exact decision IDs, and abstain if no recorded decision applies.',
    ]
      .filter(Boolean)
      .join(' ');

    return {
      query: rawQuery,
      intent,
      taskCategory,
      abstained,
      headline,
      answerBlocks,
      matchedDecisions,
      graphPaths,
      impactedServices,
      inboundDependents: [...inboundDependentSet],
      outboundDependencies: [...outboundDependencySet],
      ...(preflightEvaluation !== undefined ? { preflightEvaluation } : {}),
      ...(whatIfSimulation !== undefined ? { whatIfSimulation } : {}),
      pendingApprovals: {
        decisions: pendingDecisionItems,
        exceptions: pendingExceptionItems,
      },
      epistemicBreakdown: {
        verifiedFacts,
        persistedDecisions: persistedDecisionsForBreakdown,
        ...(preflightEvaluation !== undefined
          ? {
              deterministicEvaluation: {
                overallVerdict: preflightEvaluation.overallVerdict,
                effectiveVerdict: preflightEvaluation.effectiveVerdict,
                confidence: preflightEvaluation.confidence,
                findingsCount: preflightEvaluation.findings.length,
              },
            }
          : {}),
        ...(whatIfSimulation !== undefined
          ? {
              hypotheticalOutcome: `Hypothetical only (never enacted): ${whatIfSimulation.flippedCount} verdict flip(s) if ${whatIfSimulation.targetDecisionId} is ${whatIfSimulation.operation}d.`,
            }
          : intent === 'change_impact'
            ? { hypotheticalOutcome: 'Preview change-impact simulation only — no decision or policy rule was modified.' }
            : {}),
        approvalRequirements,
        missingEvidence,
      },
      rovoPrompt,
    };
  }

  /**
   * Grant exception via resolver (direct two-party grant; enforces approver != requester)
   */
  public async grantExceptionResolver(params: {
    decisionId: string;
    subjectId: string;
    reason: string;
    requestedBy: string;
    approvedBy: string;
    maxDays: number;
  }): Promise<ExceptionRecord> {
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + params.maxDays * 24 * 60 * 60 * 1000).toISOString();

    const result = this.grantException({
      subjectId: params.subjectId,
      decisionId: params.decisionId,
      requestedBy: params.requestedBy,
      approvedBy: params.approvedBy,
      reason: params.reason,
      createdAtIso: nowIso,
      expiresAtIso,
    });

    return result.exception;
  }

  /**
   * Step 1 of two-party exception workflow: authenticated requester submits a pending exception.
   */
  public requestException(input: {
    readonly decisionId: string;
    readonly subjectId: string;
    readonly requestedBy: string;
    readonly reason: string;
    readonly requestedDays: number;
    readonly nowIso?: string | undefined;
  }): ExceptionRecord {
    const nowIso = input.nowIso ?? new Date().toISOString();
    const decision = this.decisions.get(input.decisionId);
    if (!decision) {
      throw new Error(`Decision "${input.decisionId}" not found.`);
    }
    this.registerHumanPrincipal(input.requestedBy);

    const excId = `EXC-${String(this.nextExceptionSeq).padStart(4, '0')}`;
    this.nextExceptionSeq += 1;

    const exception = createExceptionRequest({
      id: excId,
      decision,
      subjectId: input.subjectId,
      requestedBy: input.requestedBy,
      reason: input.reason,
      requestedDays: input.requestedDays,
      createdAtIso: nowIso,
      isSample: false,
    });

    this.exceptions.push(exception);
    this.appendLedger({
      timestamp: nowIso,
      actor: input.requestedBy,
      action: 'exception.requested',
      subjectId: exception.subjectId,
      decisionId: exception.decisionId,
      summary: `${input.requestedBy} requested ${exception.requestedDays}-day exception ${excId} on ${exception.subjectId} for ${exception.decisionId}.`,
      evidenceSnapshot: {
        exceptionId: excId,
        requestedBy: input.requestedBy,
        requestedDays: exception.requestedDays,
        reason: exception.reason,
        status: exception.status,
      },
    });

    return exception;
  }

  /**
   * Step 2a: Authorized approver (not the requester) activates a pending exception.
   */
  public approveException(input: {
    readonly exceptionId: string;
    readonly approvedBy: string;
    readonly note?: string | undefined;
    readonly nowIso?: string | undefined;
  }): { readonly exception: ExceptionRecord; readonly updatedEvaluation?: GateAEvaluationResult | undefined } {
    const nowIso = input.nowIso ?? new Date().toISOString();
    const existing = this.exceptions.find((e) => e.id === input.exceptionId);
    if (!existing) {
      throw new Error(`Exception "${input.exceptionId}" not found.`);
    }
    const decision = this.decisions.get(existing.decisionId);
    if (!decision) {
      throw new Error(`Decision "${existing.decisionId}" not found.`);
    }

    const approved = approveExceptionRequest({
      exception: existing,
      decision,
      approvedBy: input.approvedBy,
      note: input.note,
      approvedAtIso: nowIso,
      principals: this.listPrincipals(),
    });

    this.exceptions = this.exceptions.map((e) =>
      e.id === existing.id ? approved : e,
    );

    this.appendLedger({
      timestamp: nowIso,
      actor: input.approvedBy,
      action: 'exception.approved',
      subjectId: approved.subjectId,
      decisionId: approved.decisionId,
      summary: `Authorized approver ${input.approvedBy} approved exception ${approved.id} on ${approved.subjectId} (${approved.decisionId}) until ${approved.expiresAt}.`,
      evidenceSnapshot: {
        exceptionId: approved.id,
        requestedBy: approved.requestedBy,
        approvedBy: input.approvedBy,
        expiresAt: approved.expiresAt,
        note: input.note ?? null,
      },
    });

    const subject = this.subjects.get(approved.subjectId);
    const updatedEvaluation = subject
      ? this.evaluateChangeGateA(subject, input.approvedBy, nowIso)
      : undefined;

    return {
      exception: approved,
      ...(updatedEvaluation !== undefined ? { updatedEvaluation } : {}),
    };
  }

  /**
   * Step 2b: Authorized approver (not the requester) rejects a pending exception.
   */
  public rejectException(input: {
    readonly exceptionId: string;
    readonly rejectedBy: string;
    readonly reason: string;
    readonly nowIso?: string | undefined;
  }): ExceptionRecord {
    const nowIso = input.nowIso ?? new Date().toISOString();
    const existing = this.exceptions.find((e) => e.id === input.exceptionId);
    if (!existing) {
      throw new Error(`Exception "${input.exceptionId}" not found.`);
    }
    const decision = this.decisions.get(existing.decisionId);
    if (!decision) {
      throw new Error(`Decision "${existing.decisionId}" not found.`);
    }

    const rejected = rejectExceptionRequest({
      exception: existing,
      decision,
      rejectedBy: input.rejectedBy,
      reason: input.reason,
      rejectedAtIso: nowIso,
      principals: this.listPrincipals(),
    });

    this.exceptions = this.exceptions.map((e) =>
      e.id === existing.id ? rejected : e,
    );

    this.appendLedger({
      timestamp: nowIso,
      actor: input.rejectedBy,
      action: 'exception.rejected',
      subjectId: rejected.subjectId,
      decisionId: rejected.decisionId,
      summary: `Authorized reviewer ${input.rejectedBy} rejected exception ${rejected.id} on ${rejected.subjectId}: ${rejected.decisionNote}`,
      evidenceSnapshot: {
        exceptionId: rejected.id,
        requestedBy: rejected.requestedBy,
        rejectedBy: input.rejectedBy,
        reason: rejected.decisionNote,
      },
    });

    return rejected;
  }

  /**
   * Revoke exception via resolver
   */
  public async revokeException(exceptionId: string, revocationReason: string, actorId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    const exception = this.exceptions.find(e => e.id === exceptionId);
    if (!exception) throw new Error(`Exception ${exceptionId} not found`);
    const decision = this.decisions.get(exception.decisionId);
    if (!decision || !isAuthorizedDecisionReviewer(actorId, decision, this.listPrincipals())) {
      throw new Error(`Principal "${actorId}" is not authorized to revoke ${exceptionId}.`);
    }

    const updatedExceptions = this.exceptions.map(e =>
      e.id === exceptionId
        ? { ...e, status: 'revoked' as const, revokedAt: nowIso, revokedBy: actorId, revocationReason }
        : e
    );
    this.exceptions = updatedExceptions;

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'exception.revoked',
      subjectId: exception.subjectId,
      decisionId: exception.decisionId,
      summary: `Revoked exception ${exceptionId} on ${exception.subjectId} for ${exception.decisionId}: ${revocationReason}`,
      evidenceSnapshot: { exceptionId, revocationReason, revokedBy: actorId },
    });

    // Re-evaluate the subject
    const subject = this.subjects.get(exception.subjectId);
    if (subject) {
      this.evaluateChangeGateA(subject, actorId, nowIso);
    }
  }

  /**
   * Extend exception via resolver
   */
  public async extendException(exceptionId: string, extensionDays: number, actorId: string): Promise<void> {
    if (
      typeof extensionDays !== 'number' ||
      !Number.isInteger(extensionDays) ||
      extensionDays < 1 ||
      extensionDays > 365
    ) {
      throw new Error('Exception extension duration must be an integer between 1 and 365 days.');
    }
    const nowIso = new Date().toISOString();
    const exception = this.exceptions.find(e => e.id === exceptionId);
    if (!exception) throw new Error(`Exception ${exceptionId} not found`);
    if (exception.status !== 'active') {
      throw new Error(`Only active exceptions can be extended (current status: "${exception.status}").`);
    }
    const decision = this.decisions.get(exception.decisionId);
    if (!decision || !isAuthorizedDecisionReviewer(actorId, decision, this.listPrincipals())) {
      throw new Error(`Principal "${actorId}" is not authorized to extend ${exceptionId}.`);
    }
    if (exception.requestedBy === actorId) {
      throw new Error(`Separation-of-duties violation: requester "${actorId}" cannot extend their own exception ${exceptionId}.`);
    }

    const newExpiresAt = new Date(exception.expiresAt).getTime() + extensionDays * 24 * 60 * 60 * 1000;
    const newExpiresAtIso = new Date(newExpiresAt).toISOString();

    const updatedExceptions = this.exceptions.map(e =>
      e.id === exceptionId ? { ...e, expiresAt: newExpiresAtIso } : e
    );
    this.exceptions = updatedExceptions;

    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'exception.extended',
      subjectId: exception.subjectId,
      decisionId: exception.decisionId,
      summary: `Extended exception ${exceptionId} on ${exception.subjectId} for ${exception.decisionId} by ${extensionDays} days (new expiry: ${newExpiresAtIso})`,
      evidenceSnapshot: { exceptionId, extensionDays, newExpiresAt: newExpiresAtIso, extendedBy: actorId },
    });
  }

  /**
   * Detect drift for a specific subject
   */
  public async detectDriftForSubject(subjectId: string): Promise<readonly DriftRecord[]> {
    const nowIso = new Date().toISOString();
    const allDrift = this.detectDrift(nowIso);
    return allDrift.filter(d => d.subjectId === subjectId);
  }

  /**
   * Propose a new decision using real principals, validated constraints, affected services/paths,
   * and Gate B Pass 0 evaluation. Never activates on submission.
   */
  public async proposeDecision(params: {
    id?: string | undefined;
    title: string;
    summary: string;
    rationale?: string | undefined;
    domain: string;
    reversibility: 'two-way-door' | 'one-way-door' | 'unknown';
    blastRadius: 'component' | 'org' | 'team' | 'cross-team';
    owner: string;
    ownerDisplayName?: string | undefined;
    proposedBy?: string | undefined;
    approvers: readonly string[];
    approverProfiles?: ReadonlyArray<{ accountId: string; displayName?: string }> | undefined;
    affectedServices?: readonly string[] | undefined;
    affectedPaths?: readonly string[] | undefined;
    affects: Array<{ type: 'path' | 'entity' | 'package'; pattern: string; negate?: boolean }>;
    constraints: Array<{
      id: string;
      polarity: 'forbid' | 'require';
      targetKind: 'package' | 'technology' | 'path' | 'practice';
      pattern: string;
      terms: string[];
      quote: string;
      recommendation: string;
    }>;
    quorum?: number | undefined;
    /** Optional audience restriction (accountIds). Owner, proposer and approvers are always included. */
    visibleTo?: readonly string[] | undefined;
  }): Promise<DecisionRecord> {
    const cleanTitle = params.title.trim();
    const cleanSummary = params.summary.trim();
    const cleanDomain = params.domain.trim();
    const cleanOwner = params.owner.trim();
    const proposer = (params.proposedBy ?? cleanOwner).trim();

    if (cleanTitle.length < 3 || cleanTitle.length > 120) {
      throw new Error('Decision title must be between 3 and 120 characters.');
    }
    if (cleanSummary.length < 10) {
      throw new Error('Decision statement must be at least 10 characters.');
    }
    if (!cleanDomain) {
      throw new Error('Domain is required.');
    }
    if (!cleanOwner) {
      throw new Error('Decision owner accountId is required.');
    }
    if (!params.constraints || params.constraints.length === 0) {
      throw new Error('At least one constraint (FORBID or REQUIRE) is required.');
    }
    for (const c of params.constraints) {
      const hasTerms = c.terms.some((t) => t.trim().length > 0);
      if (!hasTerms && !c.pattern.trim()) {
        throw new Error(`Constraint "${c.id}" must include at least one match term or pattern.`);
      }
    }

    const uniqueApprovers = [...new Set(params.approvers.map((a) => a.trim()).filter(Boolean))];
    if (uniqueApprovers.length === 0) {
      throw new Error('At least one required approver must be selected.');
    }
    const eligibleApprovers = uniqueApprovers.filter(
      (a) => a !== cleanOwner && a !== proposer,
    );
    if (eligibleApprovers.length === 0) {
      throw new Error(
        'Self-approval prohibited: at least one required approver must be a different Jira user than the decision owner and proposer.',
      );
    }

    const baselineDerived = deriveRequiredTierAndQuorum({
      reversibility: params.reversibility,
      blastRadius: params.blastRadius,
    });
    const requestedOrMinQuorum = Math.max(1, params.quorum ?? 1, baselineDerived.minQuorum);
    if (eligibleApprovers.length < requestedOrMinQuorum) {
      throw new Error(
        `Insufficient eligible approvers: decision requires a minimum quorum of ${requestedOrMinQuorum} distinct approver(s) other than the owner and proposer, but only ${eligibleApprovers.length} provided.`,
      );
    }

    // Register human principals using real Jira display names when provided
    this.registerHumanPrincipal(cleanOwner, params.ownerDisplayName ?? cleanOwner);
    if (proposer !== cleanOwner) {
      this.registerHumanPrincipal(proposer, proposer);
    }
    const profileMap = new Map(
      (params.approverProfiles ?? []).map((p) => [p.accountId, p.displayName ?? p.accountId]),
    );
    for (const approverId of uniqueApprovers) {
      this.registerHumanPrincipal(approverId, profileMap.get(approverId) ?? approverId);
    }

    const decisionId = params.id?.trim() ? params.id.trim().toUpperCase() : this.nextDecisionId();
    if (this.decisions.has(decisionId)) {
      throw new Error(`Decision ID "${decisionId}" already exists.`);
    }

    // Normalize affected services (registering/resolving graph nodes without governing edges until approved)
    const combinedAffects: Array<{ type: 'path' | 'entity' | 'package'; pattern: string; negate: boolean }> = [];
    const seenAffects = new Set<string>();
    const pushAffect = (type: 'path' | 'entity' | 'package', pattern: string, negate = false) => {
      const cleanPattern = pattern.trim();
      if (!cleanPattern) return;
      const key = `${type}:${cleanPattern.toLowerCase()}:${negate}`;
      if (seenAffects.has(key)) return;
      seenAffects.add(key);
      combinedAffects.push({ type, pattern: cleanPattern, negate });
    };

    for (const aff of params.affects) {
      if (aff.type === 'entity' && !aff.negate) {
        const node = this.ensureServiceNode(aff.pattern, cleanOwner);
        pushAffect('entity', node.id, false);
      } else {
        pushAffect(aff.type, aff.pattern, aff.negate ?? false);
      }
    }
    for (const svc of params.affectedServices ?? []) {
      const node = this.ensureServiceNode(svc, cleanOwner);
      pushAffect('entity', node.id, false);
    }
    for (const filePath of params.affectedPaths ?? []) {
      pushAffect('path', filePath, false);
    }
    if (combinedAffects.length === 0) {
      throw new Error('Specify at least one affected service or affected file path.');
    }

    const nowIso = new Date().toISOString();
    const adrIdMatch = decisionId.match(/(\d{4,})$/);
    const adrId = adrIdMatch?.[1] ?? decisionId.replace(/\D/g, '').padStart(4, '0').slice(-4);

    const normalizedConstraints = params.constraints.map((c, idx) => {
      const cleanTerms = [...new Set(c.terms.map((t) => t.trim()).filter(Boolean))];
      const cleanPattern = c.pattern.trim() || cleanTerms[0] || `rule-${idx + 1}`;
      return {
        id: c.id.trim() || `CONST-${idx + 1}`,
        polarity: c.polarity,
        targetKind: c.targetKind,
        pattern: cleanPattern,
        terms: cleanTerms.length > 0 ? cleanTerms : [cleanPattern],
        quote: c.quote.trim() || cleanSummary,
        recommendation:
          c.recommendation.trim() ||
          `Comply with ${decisionId}: ${cleanSummary}`,
      };
    });

    const requestedQuorum = requestedOrMinQuorum;

    const proposal: DecisionRecord = {
      id: decisionId,
      adrId,
      title: cleanTitle,
      status: 'Proposed',
      domain: cleanDomain,
      reversibility: params.reversibility,
      blastRadius: params.blastRadius,
      owner: cleanOwner,
      proposedBy: proposer,
      constraints: normalizedConstraints,
      affects: combinedAffects,
      supersedes: [],
      version: 1,
      date: nowIso.slice(0, 10),
      createdAt: nowIso,
      updatedAt: nowIso,
      isSample: false,
      statement: cleanSummary,
      rationale: params.rationale?.trim() ?? '',
      tags: [cleanDomain.toLowerCase().replace(/[^a-z0-9-]+/g, '-')],
      scope: params.blastRadius === 'org' ? 'org' : params.blastRadius === 'cross-team' ? 'domain' : 'component',
      deciders: [...eligibleApprovers],
      consulted: [],
      informed: [],
      approvers: uniqueApprovers,
      ...((params.visibleTo ?? []).map((v) => v.trim()).filter(Boolean).length > 0
        ? {
            visibleTo: [
              ...new Set([
                ...(params.visibleTo ?? []).map((v) => v.trim()).filter(Boolean),
                cleanOwner,
                proposer,
                ...uniqueApprovers,
              ]),
            ],
          }
        : {}),
      relatesTo: [],
      conflictsWith: [],
      sourceUrl: `#decisions/${decisionId}`,
      sourceLabel: `Archon-Deciso Register · ${decisionId}`,
      complianceControls: [],
      review: {
        tier: 'async',
        quorum: requestedQuorum,
        queuedAt: nowIso,
        slaDays: 7,
        approvals: [],
        objections: [],
      },
      provenance: {
        authoredBy: 'human',
      },
    };

    const preflightGateB = evaluateGateB({
      proposal,
      existingDecisions: this.listDecisions(),
      graph: this.graph,
      principals: this.listPrincipals(),
      evaluationDate: nowIso.slice(0, 10),
    });
    const fullDerived = deriveRequiredTierAndQuorum({
      reversibility: params.reversibility,
      blastRadius: params.blastRadius,
      gateBEscalated: preflightGateB.escalate,
    });
    const finalRequiredQuorum = Math.max(requestedQuorum, fullDerived.minQuorum);
    if (eligibleApprovers.length < finalRequiredQuorum) {
      throw new Error(
        `Insufficient eligible approvers: Gate B escalation requires a minimum quorum of ${finalRequiredQuorum} distinct approver(s) other than the owner and proposer, but only ${eligibleApprovers.length} provided.`,
      );
    }
    return this.submitDecisionProposalGateB(proposal, proposer, nowIso).decision;
  }

  /**
   * Approve a decision as an authorized reviewer (never auto-adds unauthorized callers;
   * enforces no self-approval; idempotent on duplicate vote; ratifies when quorum met).
   */
  public async approveDecision(
    decisionId: string,
    approver: string,
    nowIso = new Date().toISOString(),
  ): Promise<{ ratified: boolean; decision: DecisionRecord; alreadyApproved?: boolean }> {
    const cleanActor = approver.trim();
    if (!cleanActor) {
      throw new Error('Authenticated Jira accountId is required to approve a decision.');
    }
    const current = this.decisions.get(decisionId);
    if (!current) {
      throw new Error(`Decision "${decisionId}" not found.`);
    }
    if (current.status === 'Approved') {
      return { ratified: true, decision: current, alreadyApproved: true };
    }
    if (current.status === 'Reversed' || current.status === 'Superseded' || current.status === 'Archived') {
      throw new Error(`Decision ${decisionId} cannot be approved in status "${current.status}".`);
    }

    // Ensure caller principal exists in directory WITHOUT adding them to decision.approvers
    if (!this.principals.has(cleanActor)) {
      this.registerHumanPrincipal(cleanActor);
    }

    if (current.review.approvals.includes(cleanActor)) {
      const eligibility = checkRatificationEligibility(current);
      if (eligibility.eligible) {
        const ratified = this.ratifyProposal(decisionId, cleanActor, nowIso);
        return { ratified: true, decision: ratified, alreadyApproved: true };
      }
      return { ratified: false, decision: current, alreadyApproved: true };
    }

    const voted = this.voteApproveProposal(decisionId, cleanActor, nowIso);
    const eligibility = checkRatificationEligibility(voted);
    if (eligibility.eligible) {
      const ratified = this.ratifyProposal(decisionId, cleanActor, nowIso);
      return { ratified: true, decision: ratified };
    }
    return { ratified: false, decision: voted };
  }

  /**
   * Reject a decision proposal as an authorized reviewer (cannot self-review).
   */
  public async rejectDecision(
    decisionId: string,
    actorId: string,
    reason: string,
    nowIso = new Date().toISOString(),
  ): Promise<DecisionRecord> {
    const current = this.decisions.get(decisionId);
    if (!current) {
      throw new Error(`Decision "${decisionId}" not found.`);
    }
    if (!this.principals.has(actorId)) {
      this.registerHumanPrincipal(actorId);
    }
    const rejected = rejectDecisionProposal({
      decision: current,
      actorId,
      reason,
      nowIso,
      principals: this.listPrincipals(),
    });
    const versioned: DecisionRecord = {
      ...rejected,
      version: current.version + 1,
      updatedAt: nowIso,
    };
    this.decisions.set(decisionId, versioned);
    this.versions.push({
      decisionId,
      version: versioned.version,
      recordedAt: nowIso,
      actor: actorId,
      reason: `Rejected by ${actorId}: ${reason.trim()}`,
      snapshot: versioned,
      diffs: computeDecisionFieldDiffs(current, versioned),
    });
    this.appendLedger({
      timestamp: nowIso,
      actor: actorId,
      action: 'decision.rejected',
      decisionId,
      summary: `Proposal ${decisionId} rejected by ${actorId}: "${reason.trim()}".`,
      evidenceSnapshot: {
        version: versioned.version,
        reason: reason.trim(),
      },
    });
    return versioned;
  }

  /**
   * Object a decision
   */
  public async objectDecision(decisionId: string, objector: string, reason: string): Promise<void> {
    const nowIso = new Date().toISOString();
    this.registerHumanPrincipal(objector);
    this.raiseProposalObjection({ decisionId, actorId: objector, summary: reason, nowIso });
  }

  /**
   * Resolve an objection on a decision proposal
   */
  public async resolveObjectionResolver(
    decisionId: string,
    objectionId: string,
    actorId: string,
    resolutionNote: string,
  ): Promise<DecisionRecord> {
    const nowIso = new Date().toISOString();
    if (!this.principals.has(actorId)) {
      this.registerHumanPrincipal(actorId);
    }
    return this.resolveProposalObjection({
      decisionId,
      objectionId,
      actorId,
      resolutionNote,
      nowIso,
    });
  }

  /**
   * Query as-of (resolver convenience method)
   */
  public async queryAsOfResolver(decisionId: string, at: Date): Promise<AsOfQueryResult> {
    const asOfDate = at.toISOString().slice(0, 10);
    return this.queryAsOf({ asOfDate, targetNodeId: decisionId });
  }

  /**
   * Get audit ledger
   */
  public async getAuditLedger(decisionId?: string): Promise<AuditLedgerEntry[]> {
    const ledger = this.listLedger();
    if (decisionId) {
      return [...ledger.filter(e => e.decisionId === decisionId)];
    }
    return [...ledger];
  }
}
