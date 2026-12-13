import { evaluateGateB, lintDecisionCorpus, type CorpusLintIssue } from '../adrkit/gate-b.js';
import {
  createAuditEntry,
  verifyAuditLedgerChain,
  type AuditChainVerification,
} from '../audit/ledger.js';
import { evaluateGateA } from '../classify/gate-a.js';
import {
  createHumanVerdictOverride,
  createTimeBoxedException,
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
  PrincipalRecord,
  SubjectVerdictOverride,
  WhatIfSimulationResult,
} from '../model/types.js';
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
    const principal: PrincipalRecord = {
      ...existing,
      id: cleanId,
      displayName: displayName.trim() || cleanId,
      kind: 'human',
      active: true,
    };
    this.principals.set(cleanId, principal);
    return principal;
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
    return this.gateBEvaluations.get(decisionId);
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
      if (aff.type === 'entity' && !aff.negate && this.graph.getNode(aff.pattern)) {
        this.graph.upsertEdge({
          id: `${aff.pattern}|governed_by|${ratified.id}`,
          from: aff.pattern,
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
   * Simulate what-if scenario
   */
  public async simulateWhatIf(proposal: {
    decisionId: string;
    action: 'introduce' | 'remove' | 'modify';
    summary: string;
  }): Promise<WhatIfSimulationResult> {
    const nowIso = new Date().toISOString();
    const actorId = 'system:what-if-simulation';

    let operation: 'supersede' | 'modify' | 'archive' = 'modify';
    if (proposal.action === 'introduce') operation = 'modify';
    else if (proposal.action === 'remove') operation = 'archive';
    else operation = 'modify';

    const result = this.runWhatIfSimulation({
      targetDecisionId: proposal.decisionId,
      operation,
      actorId,
      nowIso,
    });

    return result;
  }

  /**
   * Grant exception via resolver (simplified API)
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
      actor: 'system:api',
      action: 'exception.revoked',
      subjectId: exception.subjectId,
      decisionId: exception.decisionId,
      summary: `Revoked exception ${exceptionId} on ${exception.subjectId} for ${exception.decisionId}: ${revocationReason}`,
      evidenceSnapshot: { exceptionId, revocationReason },
    });

    // Re-evaluate the subject
    const subject = this.subjects.get(exception.subjectId);
    if (subject) {
      this.evaluateChangeGateA(subject, 'system:api', nowIso);
    }
  }

  /**
   * Extend exception via resolver
   */
  public async extendException(exceptionId: string, extensionDays: number, actorId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    const exception = this.exceptions.find(e => e.id === exceptionId);
    if (!exception) throw new Error(`Exception ${exceptionId} not found`);
    const decision = this.decisions.get(exception.decisionId);
    if (!decision || !isAuthorizedDecisionReviewer(actorId, decision, this.listPrincipals())) {
      throw new Error(`Principal "${actorId}" is not authorized to extend ${exceptionId}.`);
    }

    const newExpiresAt = new Date(exception.expiresAt).getTime() + extensionDays * 24 * 60 * 60 * 1000;
    const newExpiresAtIso = new Date(newExpiresAt).toISOString();

    const updatedExceptions = this.exceptions.map(e =>
      e.id === exceptionId ? { ...e, expiresAt: newExpiresAtIso } : e
    );
    this.exceptions = updatedExceptions;

    this.appendLedger({
      timestamp: nowIso,
      actor: 'system:api',
      action: 'exception.extended',
      subjectId: exception.subjectId,
      decisionId: exception.decisionId,
      summary: `Extended exception ${exceptionId} on ${exception.subjectId} for ${exception.decisionId} by ${extensionDays} days (new expiry: ${newExpiresAtIso})`,
      evidenceSnapshot: { exceptionId, extensionDays, newExpiresAt: newExpiresAtIso },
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
   * Propose a new decision
   */
  public async proposeDecision(params: {
    id: string;
    title: string;
    summary: string;
    domain: string;
    reversibility: 'two-way-door' | 'one-way-door' | 'unknown';
    blastRadius: 'component' | 'org' | 'team' | 'cross-team';
    owner: string;
    approvers: readonly string[];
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
  }): Promise<DecisionRecord> {
    const nowIso = new Date().toISOString();
    const adrIdMatch = params.id.match(/(\d{4})$/);
    const adrId = adrIdMatch?.[1] ?? params.id.replace(/\D/g, '').padStart(4, '0').slice(-4);
    const proposal: DecisionRecord = {
        id: params.id,
        adrId,
        title: params.title,
        status: 'Proposed',
        domain: params.domain,
        reversibility: params.reversibility,
        blastRadius: params.blastRadius,
        owner: params.owner,
        constraints: params.constraints.map(c => ({
          id: c.id,
          polarity: c.polarity,
          targetKind: c.targetKind,
          pattern: c.pattern,
          terms: c.terms,
          quote: c.quote,
          recommendation: c.recommendation,
        })),
        affects: params.affects,
        supersedes: [],
        version: 1,
        date: nowIso.slice(0, 10),
        createdAt: nowIso,
        updatedAt: nowIso,
        isSample: false,
        statement: params.summary,
        rationale: '',
        tags: [],
        scope: 'component',
        deciders: [],
        consulted: [],
        informed: [],
        approvers: params.approvers,
        relatesTo: [],
        conflictsWith: [],
        sourceUrl: '',
        sourceLabel: '',
      complianceControls: [],
      review: {
        tier: 'async',
        quorum: 2,
        queuedAt: nowIso,
        slaDays: 7,
        approvals: [],
        objections: [],
      },
      provenance: {
        authoredBy: 'human',
      },
    };

    return this.submitDecisionProposalGateB(proposal, params.owner, nowIso).decision;
  }

  /**
   * Approve a decision and ratify if quorum met
   */
  public async approveDecision(decisionId: string, approver: string): Promise<{ ratified: boolean }> {
    const nowIso = new Date().toISOString();
    this.registerHumanPrincipal(approver);
    const voted = this.voteApproveProposal(decisionId, approver, nowIso);
    const eligibility = checkRatificationEligibility(voted);
    if (eligibility.eligible) {
      this.ratifyProposal(decisionId, approver, nowIso);
      return { ratified: true };
    }
    return { ratified: false };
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
   * Query as-of (resolver convenience method)
   */
  public async queryAsOfResolver(decisionId: string, at: Date): Promise<any> {
    const asOfDate = at.toISOString().slice(0, 10);
    return this.queryAsOf({ asOfDate, targetNodeId: decisionId });
  }

  /**
   * Get audit ledger
   */
  public async getAuditLedger(decisionId?: string): Promise<any[]> {
    const ledger = this.listLedger();
    if (decisionId) {
      return [...ledger.filter(e => e.decisionId === decisionId)];
    }
    return [...ledger];
  }
}
