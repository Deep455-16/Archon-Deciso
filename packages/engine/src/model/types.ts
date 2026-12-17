import type {
  Adr,
  AffectsMatcher,
  BlastRadius,
  Reversibility,
  Scope as AdrScope,
  Status as AdrStatus,
  TemporalStanding,
} from '@adrkit/core';
import type {
  EvaluationPatch,
  Pass0EscalationReason,
  Pass0Report,
  RouteTarget,
} from '@adrkit/evaluator';

export type {
  Adr,
  AffectsMatcher,
  BlastRadius,
  Reversibility,
  AdrScope,
  AdrStatus,
  TemporalStanding,
  EvaluationPatch,
  Pass0EscalationReason,
  Pass0Report,
  RouteTarget,
};

/* ------------------------------------------------------------------ *
 * 1. Decision Lifecycle & Governance Types
 * ------------------------------------------------------------------ */

export type DecisionStatus =
  | 'Draft'
  | 'Proposed'
  | 'In Review'
  | 'Approved'
  | 'Reversed'
  | 'Superseded'
  | 'Archived';

export type ReviewTier = 'auto' | 'async' | 'arb';
export type SlaState = 'not-queued' | 'within-sla' | 'due-today' | 'overdue' | 'decided';

export type ConstraintPolarity = 'forbid' | 'require';
export type ConstraintTargetKind = 'package' | 'technology' | 'path' | 'practice';
export type ChangeIntent = 'introduce' | 'remove' | 'modify' | 'mention';

export interface DecisionConstraint {
  readonly id: string;
  readonly polarity: ConstraintPolarity;
  readonly targetKind: ConstraintTargetKind;
  /** Package pattern (e.g. `redis` or `redis@>=4.0.0`), path glob, or canonical technology slug. */
  readonly pattern: string;
  /** Deterministic lexical aliases used for clause-level text intent extraction. */
  readonly terms: readonly string[];
  /** Exact verbatim quote from the decision's statement or rationale (never fabricated). */
  readonly quote: string;
  readonly recommendation: string;
}

export interface DecisionObjection {
  readonly id: string;
  readonly by: string;
  readonly summary: string;
  readonly createdAt: string;
  readonly resolved: boolean;
  readonly resolvedBy?: string | undefined;
  readonly resolvedAt?: string | undefined;
  readonly resolutionNote?: string | undefined;
}

export interface DecisionReviewState {
  readonly tier: ReviewTier;
  readonly tierReason?: string | undefined;
  readonly queuedAt?: string | undefined;
  readonly slaDays?: number | undefined;
  readonly quorum: number;
  readonly approvals: readonly string[];
  readonly objections: readonly DecisionObjection[];
  readonly decidedAt?: string | undefined;
  readonly routedHuman?: string | undefined;
  readonly routedVia?: string | undefined;
}

export interface DecisionProvenance {
  readonly authoredBy: 'human' | 'agent' | 'agent-drafted';
  readonly ratifiedBy?: string | undefined;
  readonly agentName?: string | undefined;
  readonly importedFrom?: {
    readonly sourceKind: 'confluence' | 'jira' | 'madr' | 'other';
    readonly sourceRef: string;
    readonly importedAt: string;
  } | undefined;
}

export interface DecisionRecord {
  /** Human-facing decision ID, e.g. `DEC-001`. */
  readonly id: string;
  /** 4-digit canonical ADR ID (`0001`) for `@adrkit/core` and `@adrkit/evaluator` interop. */
  readonly adrId: string;
  readonly version: number;
  readonly title: string;
  readonly status: DecisionStatus;
  /** Effective / recorded calendar date (`YYYY-MM-DD`). */
  readonly date: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly statement: string;
  readonly rationale: string;
  readonly tags: readonly string[];
  readonly scope: AdrScope;
  readonly domain?: string | undefined;
  readonly reversibility: Reversibility;
  readonly blastRadius: BlastRadius;
  /** Accountable owner (`@handle`, `team:slug`, or email). */
  readonly owner: string;
  /** Jira accountId of the authenticated user who submitted the proposal (never taken from form input). */
  readonly proposedBy?: string | undefined;
  readonly deciders: readonly string[];
  readonly consulted: readonly string[];
  readonly informed: readonly string[];
  /** Authorized human principals permitted to approve/reject/grant exceptions for this decision. */
  readonly approvers: readonly string[];
  /**
   * Optional audience restriction. Absent or empty = visible to everyone on the Jira site.
   * When non-empty only these accountIds (plus the owner, proposer, approvers, deciders,
   * members of approver teams and site admins) can see the decision.
   */
  readonly visibleTo?: readonly string[] | undefined;
  readonly supersedes: readonly string[];
  readonly supersededBy?: string | undefined;
  readonly relatesTo: readonly string[];
  readonly conflictsWith: readonly string[];
  readonly affects: readonly AffectsMatcher[];
  readonly constraints: readonly DecisionConstraint[];
  readonly sourceUrl: string;
  readonly sourceLabel: string;
  readonly reviewBy?: string | undefined;
  readonly complianceControls: readonly string[];
  readonly provenance: DecisionProvenance;
  readonly review: DecisionReviewState;
  /** Explicitly true for all bundled demo/seed records (`SAMPLE`). */
  readonly isSample: boolean;
}

export interface FieldDiff {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
}

export interface DecisionVersionSnapshot {
  readonly decisionId: string;
  readonly version: number;
  readonly recordedAt: string;
  readonly actor: string;
  readonly reason: string;
  readonly snapshot: DecisionRecord;
  readonly diffs: readonly FieldDiff[];
}

/* ------------------------------------------------------------------ *
 * 2. Typed Relationship Graph Types
 * ------------------------------------------------------------------ */

export type GraphNodeType =
  | 'decision'
  | 'service'
  | 'component'
  | 'repo'
  | 'package'
  | 'jira_issue'
  | 'pull_request';

export type GraphEdgeType = 'depends_on' | 'owns' | 'governed_by' | 'deployed_with';

/**
 * Controls how a `governed_by` edge propagates across structural edges:
 * - `self`: binds only the directly attached node (0 structural hops)
 * - `dependents`: binds nodes that depend on / deploy with the governed node (`X -> depends_on -> GovernedNode`)
 * - `dependencies`: binds nodes that the governed node depends on (`GovernedNode -> depends_on -> Y`)
 * - `both`: binds both direct, upstream dependents, and downstream dependencies
 */
export type PropagationMode = 'self' | 'dependents' | 'dependencies' | 'both';

export interface GraphNode {
  readonly id: string;
  readonly type: GraphNodeType;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly pathPrefixes?: readonly string[] | undefined;
  readonly projectKeys?: readonly string[] | undefined;
  readonly owners?: readonly string[] | undefined;
  readonly securitySurface?: boolean | undefined;
  readonly production?: boolean | undefined;
  readonly regulated?: boolean | undefined;
  readonly isSample?: boolean | undefined;
}

export interface GraphEdge {
  readonly id: string;
  readonly from: string;
  readonly type: GraphEdgeType;
  readonly to: string;
  /** Relevant on `governed_by` edges; defaults to `'both'`. */
  readonly propagation?: PropagationMode | undefined;
  readonly note?: string | undefined;
  readonly isSample?: boolean | undefined;
}

export interface GraphStep {
  readonly from: string;
  readonly fromName: string;
  readonly edgeType: GraphEdgeType;
  readonly traversalDirection: 'outbound' | 'inbound';
  readonly relationLabel: string;
  readonly to: string;
  readonly toName: string;
}

export interface GraphPath {
  readonly startNodeId: string;
  readonly startNodeName: string;
  readonly governedNodeId: string;
  readonly decisionId: string;
  /** Number of structural hops BEFORE the terminal `governed_by` edge (`0` = direct). */
  readonly structuralHops: number;
  readonly isDirect: boolean;
  readonly steps: readonly GraphStep[];
  /** Comma-joined explicit path, e.g. `checkout-service, depends_on, payment-processing-service, governed_by DEC-002`. */
  readonly formatted: string;
  /** Arrow-joined explicit path, e.g. `checkout-service —depends_on→ payment-processing-service —governed_by→ DEC-002`. */
  readonly arrowFormatted: string;
}

/* ------------------------------------------------------------------ *
 * 3. Change Subjects & Extraction Types (Gate A)
 * ------------------------------------------------------------------ */

export interface PackageJsonDiffInput {
  readonly path?: string | undefined;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

export interface ChangeSubject {
  readonly id: string;
  readonly kind: 'jira_issue' | 'unified_diff';
  readonly title: string;
  readonly description: string;
  readonly status?: 'open' | 'in_progress' | 'done' | 'merged' | 'closed' | undefined;
  readonly projectKey?: string | undefined;
  readonly componentNames?: readonly string[] | undefined;
  readonly labels?: readonly string[] | undefined;
  readonly changedFiles?: readonly string[] | undefined;
  readonly unifiedDiff?: string | undefined;
  readonly packageJsonDiff?: PackageJsonDiffInput | undefined;
  readonly author?: string | undefined;
  readonly createdAt?: string | undefined;
  readonly completedAt?: string | undefined;
  readonly sourceUrl?: string | undefined;
  readonly isSample?: boolean | undefined;
}

export interface ExtractedDependencyChange {
  readonly name: string;
  readonly version: string;
  readonly rawSpec: string;
  readonly previousVersion?: string | undefined;
  readonly intent: 'introduce' | 'remove' | 'modify';
  readonly sourceFile: string;
  readonly excerpt: string;
}

export interface ResolvedSubjectTarget {
  readonly nodeId: string;
  readonly nodeName: string;
  readonly nodeType: GraphNodeType;
  readonly matchedVia: 'component_field' | 'path_prefix' | 'text_alias' | 'package_diff';
  readonly evidence: string;
}

/* ------------------------------------------------------------------ *
 * 4. Gate A Classification & Verdict Types
 * ------------------------------------------------------------------ */

export type VerdictClass =
  | 'CONFIRMED_VIOLATION'
  | 'POTENTIAL_CONFLICT'
  | 'ALIGNED'
  | 'NOT_GOVERNED';

export type ConfidenceClass = 'deterministic' | 'structural' | 'retrieval' | 'none';

export interface DecisionFinding {
  readonly decisionId: string;
  readonly decisionVersion: number;
  readonly decisionTitle: string;
  readonly verdict: Exclude<VerdictClass, 'NOT_GOVERNED'>;
  readonly confidence: Exclude<ConfidenceClass, 'none'>;
  readonly matchedConstraintId?: string | undefined;
  readonly detectedIntent: ChangeIntent;
  readonly quotedEvidence: string;
  readonly subjectExcerpt: string;
  readonly sourceUrl: string;
  readonly sourceLabel: string;
  readonly graphPath?: GraphPath | undefined;
  readonly firedMatchers: readonly { readonly type: string; readonly pattern: string }[];
  readonly adrMarkers: readonly string[];
  readonly activeExceptionId?: string | undefined;
  readonly humanOverride?: {
    readonly action: 'approved' | 'rejected';
    readonly by: string;
    readonly reason: string;
    readonly at: string;
  } | undefined;
  readonly explanation: string;
  readonly recommendation: string;
  readonly routedApprovers: readonly string[];
}


export interface GraveyardNotice {
  readonly decisionId: string;
  readonly title: string;
  readonly status: 'Reversed' | 'Superseded' | 'Archived';
  readonly supersededBy?: string | undefined;
  readonly statement: string;
  readonly score: number;
  readonly warning: string;
}

export interface GroundedExplanation {
  /** True when no governing evidence exists — Rovo / UI MUST abstain rather than invent advice. */
  readonly abstained: boolean;
  readonly summary: string;
  readonly citedDecisionIds: readonly string[];
  readonly citedPaths: readonly string[];
}

export interface GateAEvaluationResult {
  readonly subjectId: string;
  readonly evaluatedAt: string;
  /** Raw deterministic verdict prior to exceptions or human overrides. */
  readonly overallVerdict: VerdictClass;
  /** Effective verdict after active, unexpired exceptions or authorized human review decisions. */
  readonly effectiveVerdict: VerdictClass;
  readonly confidence: ConfidenceClass;
  readonly resolvedTargets: readonly ResolvedSubjectTarget[];
  readonly changedFiles: readonly string[];
  readonly extractedDependencies: readonly ExtractedDependencyChange[];
  readonly adrMarkers: readonly string[];
  readonly findings: readonly DecisionFinding[];
  readonly graveyardNotices: readonly GraveyardNotice[];
  readonly groundedExplanation: GroundedExplanation;
  readonly requiresHumanAction: boolean;
  readonly routedApprovers: readonly string[];
}

/* ------------------------------------------------------------------ *
 * 5. Exceptions, Human Actions, Principal Directory & Gate B Types
 * ------------------------------------------------------------------ */

export interface PrincipalRecord {
  readonly id: string;
  readonly displayName: string;
  readonly kind: 'human' | 'team';
  readonly active: boolean;
  readonly isSiteAdmin?: boolean | undefined;
  readonly members?: readonly string[] | undefined;
}

/**
 * Exception lifecycle: `pending` (requested, awaiting an authorised approver) → `active`
 * (approved, time-boxed) → `expired` | `revoked`; or `pending` → `rejected`.
 * Only `active` exceptions affect Gate A.
 */
export type ExceptionStatus = 'pending' | 'active' | 'expired' | 'revoked' | 'rejected';

export interface ExceptionRecord {
  readonly id: string;
  readonly decisionId: string;
  readonly subjectId: string;
  readonly reason: string;
  /** Jira accountId of the requester (set from the authenticated actor, never from form input). */
  readonly requestedBy: string;
  /** Jira accountId of the approver; absent while the request is still `pending`. */
  readonly approvedBy?: string | undefined;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly status: ExceptionStatus;
  /** Requested duration in days (the expiry clock starts at approval time). */
  readonly requestedDays?: number | undefined;
  readonly decidedBy?: string | undefined;
  readonly decidedAt?: string | undefined;
  readonly decisionNote?: string | undefined;
  readonly expiredAt?: string | undefined;
  readonly revokedAt?: string | undefined;
  readonly revokedBy?: string | undefined;
  readonly revocationReason?: string | undefined;
  readonly isSample?: boolean | undefined;
}

export interface SubjectVerdictOverride {
  readonly id: string;
  readonly subjectId: string;
  readonly decisionId: string;
  readonly action: 'approved' | 'rejected';
  readonly actor: string;
  readonly reason: string;
  readonly createdAt: string;
}

export interface GateBEvaluationResult {
  readonly proposalDecisionId: string;
  readonly proposalAdrId: string;
  readonly evaluatedDate: string;
  readonly report: Pass0Report;
  readonly patch: EvaluationPatch;
  readonly contradictedDecisionIds: readonly string[];
  readonly escalate: boolean;
  readonly escalationReasons: readonly Pass0EscalationReason[];
  readonly routeTarget: RouteTarget;
  readonly canProceedWithoutEscalation: boolean;
  readonly summary: string;
}

/* ------------------------------------------------------------------ *
 * 6. What-If, As-Of, Drift & Audit Ledger Types
 * ------------------------------------------------------------------ */

export interface WhatIfSubjectFlip {
  readonly subjectId: string;
  readonly subjectTitle: string;
  readonly subjectKind: ChangeSubject['kind'];
  readonly beforeVerdict: VerdictClass;
  readonly afterVerdict: VerdictClass;
  readonly changed: boolean;
  readonly affectedPaths: readonly string[];
}

export interface WhatIfSimulationResult {
  readonly targetDecisionId: string;
  readonly operation: 'supersede' | 'modify' | 'archive';
  readonly replacementDecisionId?: string | undefined;
  readonly totalSubjectsChecked: number;
  readonly flippedCount: number;
  readonly flips: readonly WhatIfSubjectFlip[];
  readonly unchangedSubjects: readonly WhatIfSubjectFlip[];
}

export interface AsOfDecisionEntry {
  readonly decisionId: string;
  readonly title: string;
  readonly currentStatus: DecisionStatus;
  readonly standingOnDate: TemporalStanding;
  readonly opensOn: string;
  readonly closesOn: string | null;
  readonly closedByDecisionId?: string | undefined;
  readonly graphPath?: GraphPath | undefined;
}

export interface AsOfQueryResult {
  readonly asOfDate: string;
  readonly targetNodeId?: string | undefined;
  readonly filePath?: string | undefined;
  readonly governing: readonly AsOfDecisionEntry[];
  readonly activeProposals: readonly AsOfDecisionEntry[];
  readonly history: readonly AsOfDecisionEntry[];
  readonly notYetRecorded: readonly AsOfDecisionEntry[];
  readonly undetermined: readonly AsOfDecisionEntry[];
  readonly historicalLedgerCheck?: AuditLedgerEntry | undefined;
}

export interface DriftRecord {
  readonly subjectId: string;
  readonly subjectTitle: string;
  readonly completedAt: string;
  readonly touchedTargets: readonly string[];
  readonly governingDecisionIds: readonly string[];
  readonly reason: 'no_recorded_check' | 'expired_exception_unremediated' | 'unresolved_violation_merged';
}

export type AuditActionType =
  | 'sample.loaded'
  | 'decision.created'
  | 'decision.updated'
  | 'decision.lifecycle_changed'
  | 'decision.approved_vote'
  | 'decision.objection_raised'
  | 'decision.objection_resolved'
  | 'decision.ratified'
  | 'decision.superseded'
  | 'gate_a.evaluated'
  | 'gate_a.human_approved'
  | 'gate_a.human_rejected'
  | 'decision.rejected'
  | 'exception.requested'
  | 'exception.approved'
  | 'exception.rejected'
  | 'exception.granted'
  | 'exception.expired'
  | 'exception.revoked'
  | 'exception.extended'
  | 'gate_b.evaluated'
  | 'what_if.simulated';

export interface AuditLedgerEntry {
  readonly id: string;
  readonly seq: number;
  readonly timestamp: string;
  readonly actor: string;
  readonly action: AuditActionType;
  readonly subjectId?: string | undefined;
  readonly decisionId?: string | undefined;
  readonly summary: string;
  readonly evidenceSnapshot: Readonly<Record<string, unknown>>;
  readonly prevHash: string;
  readonly hash: string;
}
