import {
  AdrFrontmatter,
  sortFindingsCanonical,
  validateCorpusInvariants,
  type Adr,
  type Assertion,
  type Finding,
  type LintCorpusResult,
  type Status as AdrStatus,
} from '@adrkit/core';
import {
  createAssertionEngineRegistry,
  createJsonPathEngine,
  createPackageTargetResolver,
  createPathTargetResolver,
  createTargetResolutionRegistry,
  evaluatePass0,
  makeAssertionKey,
  makeTargetId,
  type AssertionInputSnapshot,
  type CanonicalTargetKey,
  type CodeownersRule,
  type IdentityDirectorySnapshot,
  type JsonValue,
  type Pass0Input,
  type RoutingTriggerEvidence,
  type ScopeContradictionEvidence,
  type TargetInventorySnapshots,
  type TargetResolverPort,
} from '@adrkit/evaluator';
import { extractTermIntent } from '../extract/intent.js';
import type { RelationshipGraph } from '../graph/relationship-graph.js';
import type {
  DecisionConstraint,
  DecisionRecord,
  DecisionStatus,
  GateBEvaluationResult,
  PrincipalRecord,
} from '../model/types.js';

/**
 * adrkit's `Identity` schema only accepts `@handle` (`[A-Za-z0-9-]+`), `team:slug` or an email.
 * Atlassian account IDs (e.g. `712020:uuid`, `557058:uuid`) contain `:` and are rejected, which
 * surfaced as `invalid decider format` for Gate B. Canonical identity inside our store stays the
 * ORIGINAL account ID; this reversible encoding is applied ONLY at the adrkit boundary.
 * Encoding: already-valid ids pass through; otherwise `@` + each char outside [A-Za-z0-9] as `-xHH-`
 * (hex code point), which is injective and decodable.
 */
const ADR_IDENTITY_VALID = /^(@[A-Za-z0-9-]+|team:[a-z0-9-]+|[^@\s]+@[^@\s]+\.[^@\s]+)$/;
const ADR_ENCODED = /^@acct-([A-Za-z0-9-]+)$/;

export function toAdrIdentity(id: string): string {
  if (id.length === 0 || /\s/.test(id)) return id; // leave malformed ids invalid so they are still rejected
  if (ADR_IDENTITY_VALID.test(id)) return id;
  let out = '@acct-';
  for (const ch of id) {
    out += /[A-Za-z0-9]/.test(ch) ? ch : `-x${(ch.codePointAt(0) ?? 0).toString(16)}-`;
  }
  return out;
}

export function fromAdrIdentity(id: string): string {
  const m = ADR_ENCODED.exec(id);
  if (!m) return id;
  return (m[1] ?? '').replace(/-x([0-9a-f]+)-/g, (_s, hex: string) =>
    String.fromCodePoint(parseInt(hex, 16)),
  );
}

function decodeAdrIdentitiesInText(text: string): string {
  return text.replace(/@acct-[A-Za-z0-9-]+/g, (token) => fromAdrIdentity(token));
}

export function toAdrStatus(status: DecisionStatus): AdrStatus {
  switch (status) {
    case 'Draft':
      return 'draft';
    case 'Proposed':
    case 'In Review':
      return 'proposed';
    case 'Approved':
      return 'accepted';
    case 'Reversed':
      return 'rejected';
    case 'Superseded':
      return 'superseded';
    case 'Archived':
      return 'deprecated';
  }
}

export function slugifyConstraintId(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    return slug;
  }
  return `rule-${slug || '0'}`;
}

function slugifyTag(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return /^[a-z0-9][a-z0-9-]*$/.test(slug) ? slug : `tag-${slug || '0'}`;
}

export function decisionIdToAdrId(
  ref: string,
  byDecisionId: ReadonlyMap<string, DecisionRecord>,
): string {
  const found = byDecisionId.get(ref);
  if (found) return found.adrId;
  const digits = ref.replace(/\D+/g, '');
  if (digits.length > 0) {
    return digits.padStart(4, '0');
  }
  return '0000';
}

export function virtualAdrPath(decision: DecisionRecord): string {
  return `kvs/decisions/${decision.adrId}.md`;
}

/**
 * Projects a structured `DecisionRecord` stored in KVS into a schema-validated
 * `@adrkit/core` `Adr` in memory (no filesystem writes).
 */
export function projectDecisionToAdr(
  decision: DecisionRecord,
  byDecisionId: ReadonlyMap<string, DecisionRecord>,
): { readonly adr?: Adr; readonly findings: readonly Finding[] } {
  const path = virtualAdrPath(decision);
  const adrStatus = toAdrStatus(decision.status);
  const uniqueTags = [...new Set(decision.tags.map(slugifyTag))];

  const assertions: Assertion[] =
    adrStatus === 'accepted'
      ? decision.constraints.map((c) => {
          const id = slugifyConstraintId(c.id);
          return {
            id,
            description: c.quote,
            engine: 'jsonpath',
            expression: `$.compliant["${id}"]`,
            input: 'custom',
            severity: 'error',
          };
        })
      : [];

  const candidateFrontmatter: Record<string, unknown> = {
    schemaVersion: '0.2.0',
    id: decision.adrId,
    title: decision.title,
    status: adrStatus,
    date: decision.date,
    deciders: decision.deciders.map(toAdrIdentity),
    consulted: decision.consulted.map(toAdrIdentity),
    informed: decision.informed.map(toAdrIdentity),
    tags: uniqueTags,
    scope: decision.scope,
    ...(decision.domain !== undefined ? { domain: decision.domain } : {}),
    reversibility: decision.reversibility,
    blastRadius: decision.blastRadius,
    supersedes: [
      ...new Set(decision.supersedes.map((id) => decisionIdToAdrId(id, byDecisionId))),
    ],
    ...(adrStatus === 'superseded' && decision.supersededBy !== undefined
      ? { supersededBy: decisionIdToAdrId(decision.supersededBy, byDecisionId) }
      : {}),
    relatesTo: [
      ...new Set(decision.relatesTo.map((id) => decisionIdToAdrId(id, byDecisionId))),
    ],
    conflictsWith: [
      ...new Set(decision.conflictsWith.map((id) => decisionIdToAdrId(id, byDecisionId))),
    ],
    affects: decision.affects.map((a) => ({
      type: a.type,
      pattern: a.pattern,
      negate: a.negate ?? false,
      ...(a.repo !== undefined ? { repo: a.repo } : {}),
      ...(a.note !== undefined ? { note: a.note } : {}),
    })),
    assertions,
    provenance: {
      authoredBy: decision.provenance.authoredBy,
      ...(decision.provenance.ratifiedBy !== undefined
        ? { ratifiedBy: toAdrIdentity(decision.provenance.ratifiedBy) }
        : {}),
      ...(decision.provenance.agentName !== undefined
        ? { agent: { name: decision.provenance.agentName } }
        : {}),
    },
    review: {
      tier: decision.review.tier,
      ...(decision.review.tierReason !== undefined
        ? { tierReason: decision.review.tierReason }
        : {}),
      quorum: Math.max(1, decision.review.quorum),
      approvals: decision.review.approvals.map(toAdrIdentity),
      objections: decision.review.objections.map((o) => ({
        by: toAdrIdentity(o.by),
        summary: o.summary,
        resolved: o.resolved,
      })),
    },
    externalRefs: decision.sourceUrl.startsWith('http')
      ? [{ type: 'doc', url: decision.sourceUrl, label: decision.sourceLabel }]
      : [],
    complianceControls: [...new Set(decision.complianceControls)],
    ...(decision.reviewBy !== undefined ? { reviewBy: decision.reviewBy } : {}),
  };

  const parsed = AdrFrontmatter.safeParse(candidateFrontmatter);
  if (!parsed.success) {
    const schemaFindings: Finding[] = parsed.error.issues.map((issue) => ({
      rule: 'schema-invalid',
      severity: 'error',
      message: `${issue.path.join('.') || 'frontmatter'}: ${issue.message}`,
      path,
      id: decision.adrId,
    }));
    return { findings: schemaFindings };
  }

  const body = `# ${decision.id}: ${decision.title}\n\n## Statement\n${decision.statement}\n\n## Rationale\n${decision.rationale}\n`;
  return {
    adr: {
      frontmatter: parsed.data,
      body,
      path,
    },
    findings: [],
  };
}

function createEntityTargetResolver(): TargetResolverPort {
  return {
    type: 'entity',
    resolve(matcher, context) {
      const inventory = context.inventory.entities;
      if (inventory === undefined) {
        return { status: 'inert', ids: [], reason: 'affects-resolvable.backing-absent' };
      }
      const lower = matcher.pattern.toLowerCase();
      const matched = inventory
        .filter((e) => e.id.toLowerCase() === lower)
        .map((e) => makeTargetId('entity', e.id));
      return {
        status: 'resolved',
        ids: matched,
        reason:
          matched.length > 0
            ? 'affects-resolvable.ok'
            : 'affects-resolvable.zero-targets',
      };
    },
  };
}

function synthesizeSamplePathFromGlob(globPattern: string): string {
  if (!globPattern.includes('*')) {
    return globPattern.replace(/^\.\//, '');
  }
  return globPattern
    .replace(/^\.\//, '')
    .replace(/\/\*\*\/\*$/, '/index.ts')
    .replace(/\/\*\*$/, '/index.ts')
    .replace(/\*\*/g, 'sub')
    .replace(/\*/g, 'sample');
}

function constraintsContradict(
  accepted: DecisionRecord,
  acceptedConstraint: DecisionConstraint,
  proposal: DecisionRecord,
): boolean {
  // If proposal explicitly supersedes this accepted decision, check whether caller wants pre-ratification alert;
  // note: even a superseding proposal that reverses a core rule should escalate for human ARB review!
  if (
    proposal.conflictsWith.includes(accepted.id) ||
    proposal.conflictsWith.includes(accepted.adrId)
  ) {
    return true;
  }

  const acceptedTerms = new Set(
    [
      acceptedConstraint.pattern.split('@')[0]?.toLowerCase() ?? '',
      ...acceptedConstraint.terms.map((t) => t.toLowerCase()),
    ].filter((s) => s.length > 0),
  );

  // 1. Structured opposite-polarity constraint on the same technology/package/path
  for (const propConstraint of proposal.constraints) {
    const propTerms = [
      propConstraint.pattern.split('@')[0]?.toLowerCase() ?? '',
      ...propConstraint.terms.map((t) => t.toLowerCase()),
    ];
    const sharesSubject = propTerms.some((t) => acceptedTerms.has(t));
    if (sharesSubject && propConstraint.polarity !== acceptedConstraint.polarity) {
      return true;
    }
  }

  // 2. Clause-level text polarity check on proposal statement/title
  const proposalIntent = extractTermIntent(
    [proposal.title, proposal.statement],
    [...acceptedTerms],
  );
  if (!proposalIntent) return false;

  if (acceptedConstraint.polarity === 'forbid' && proposalIntent.intent === 'introduce') {
    return true;
  }
  if (acceptedConstraint.polarity === 'require' && proposalIntent.intent === 'remove') {
    return true;
  }
  return false;
}

export interface EvaluateGateBInput {
  readonly proposal: DecisionRecord;
  readonly existingDecisions: readonly DecisionRecord[];
  readonly graph: RelationshipGraph;
  readonly principals: readonly PrincipalRecord[];
  /** Caller-supplied YYYY-MM-DD evaluation date (deterministic; no hidden clock). */
  readonly evaluationDate: string;
  readonly humanRequestedBy?: string | undefined;
}

/**
 * Gate B (Decision Gate): builds an in-memory `Pass0Input` snapshot bundle from KVS records,
 * graph nodes, and principal directory, then runs `@adrkit/evaluator@0.20.1` `evaluatePass0`.
 * Never touches `node:fs` or `git`; routes escalations to a named human and never auto-approves.
 */
export function evaluateGateB(input: EvaluateGateBInput): GateBEvaluationResult {
  const allDecisions = [
    ...input.existingDecisions.filter((d) => d.id !== input.proposal.id),
    input.proposal,
  ];
  const byDecisionId = new Map<string, DecisionRecord>(
    allDecisions.map((d) => [d.id, d]),
  );
  const adrIdToDecisionId = new Map<string, string>(
    allDecisions.map((d) => [d.adrId, d.id]),
  );

  const projectedAdrs: Adr[] = [];
  const schemaFindings: Finding[] = [];

  for (const d of allDecisions) {
    const projected = projectDecisionToAdr(d, byDecisionId);
    if (projected.adr) {
      projectedAdrs.push(projected.adr);
    }
    schemaFindings.push(...projected.findings);
  }

  projectedAdrs.sort((a, b) => a.frontmatter.id.localeCompare(b.frontmatter.id));
  const corpusFindings = sortFindingsCanonical([
    ...validateCorpusInvariants(projectedAdrs),
    ...schemaFindings,
  ]);

  const corpus: LintCorpusResult = {
    checked: allDecisions.length,
    findings: corpusFindings,
    records: projectedAdrs,
  };

  // Build in-memory TargetInventorySnapshots from RelationshipGraph + decision affects globs
  const trackedPathsSet = new Set<string>();
  const dependencyMap = new Map<string, string>();
  const entityIds = new Set<string>();
  const catalogOwners: Record<string, readonly string[]> = {};
  const codeowners: CodeownersRule[] = [];

  const securityTargets = new Set<CanonicalTargetKey>();
  const regulatedTargets = new Set<CanonicalTargetKey>();
  const productionTargets = new Set<CanonicalTargetKey>();

  for (const node of input.graph.listNodes()) {
    if (node.type === 'decision') continue;
    if (node.type === 'package') {
      dependencyMap.set(node.name, '5.0.0');
      continue;
    }
    entityIds.add(node.id);
    entityIds.add(node.name);
    if (node.owners && node.owners.length > 0) {
      catalogOwners[node.id] = node.owners;
      catalogOwners[node.name] = node.owners;
    }
    for (const prefix of node.pathPrefixes ?? []) {
      const cleanPrefix = prefix.replace(/\/$/, '');
      const sampleFile = `${cleanPrefix}/index.ts`;
      trackedPathsSet.add(sampleFile);
      if (node.owners && node.owners.length > 0) {
        codeowners.push({ pattern: `${cleanPrefix}/**`, owners: node.owners });
      }
      if (node.securitySurface) securityTargets.add(`path:${sampleFile}`);
      if (node.regulated) regulatedTargets.add(`path:${sampleFile}`);
      if (node.production !== false) productionTargets.add(`path:${sampleFile}`);
    }
    if (node.securitySurface) {
      securityTargets.add(`entity:${node.id}`);
      securityTargets.add(`entity:${node.name}`);
    }
    if (node.regulated) {
      regulatedTargets.add(`entity:${node.id}`);
      regulatedTargets.add(`entity:${node.name}`);
    }
    if (node.production !== false) {
      productionTargets.add(`entity:${node.id}`);
      productionTargets.add(`entity:${node.name}`);
    }
  }

  for (const d of allDecisions) {
    for (const aff of d.affects) {
      if (aff.type === 'path') {
        trackedPathsSet.add(synthesizeSamplePathFromGlob(aff.pattern));
      } else if (aff.type === 'package') {
        const pkgName = aff.pattern.split('@')[0] ?? aff.pattern;
        if (pkgName && !dependencyMap.has(pkgName)) {
          dependencyMap.set(pkgName, '5.0.0');
        }
      } else if (aff.type === 'entity') {
        entityIds.add(aff.pattern);
      }
    }
  }

  const targets: TargetInventorySnapshots = {
    trackedPaths: [...trackedPathsSet].sort(),
    dependencies: [...dependencyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, version]) => ({ name, version })),
    entities: [...entityIds].sort().map((id) => ({ id })),
  };

  const targetRegistry = createTargetResolutionRegistry([
    createPathTargetResolver(),
    createPackageTargetResolver(),
    createEntityTargetResolver(),
  ]);

  // Build JSONPath assertion inputs & baseInputs for accepted decisions so evaluatePass0
  // natively proves `contradicts-accepted-adr` and `scope-hierarchy`
  const inputsRecord: Record<string, { readonly document: JsonValue }> = {};
  const baseInputsRecord: Record<string, { readonly document: JsonValue }> = {};
  const contradictedSet = new Set<string>();

  for (const existing of input.existingDecisions) {
    if (existing.status !== 'Approved' || existing.id === input.proposal.id) continue;
    const acceptedPath = virtualAdrPath(existing);
    for (const c of existing.constraints) {
      const slug = slugifyConstraintId(c.id);
      const key = makeAssertionKey(undefined, acceptedPath, slug);
      const contradicts = constraintsContradict(existing, c, input.proposal);
      if (contradicts) {
        contradictedSet.add(existing.id);
      }
      inputsRecord[key] = {
        document: {
          compliant: contradicts ? {} : { [slug]: true },
        },
      };
      baseInputsRecord[key] = {
        document: {
          compliant: { [slug]: true },
        },
      };
    }
  }

  const assertionInputs: AssertionInputSnapshot = {
    sources: {},
    inputs: inputsRecord,
  };
  const scopeEvidence: ScopeContradictionEvidence = {
    baseInputs: baseInputsRecord,
  };

  const identity: IdentityDirectorySnapshot = {
    principals: input.principals.map((p) => ({
      id: toAdrIdentity(p.id),
      active: p.active,
      kind: p.kind,
    })),
    teams: input.principals
      .filter((p) => p.kind === 'team')
      .map((t) => ({
        id: toAdrIdentity(t.id),
        members: (t.members ?? []).map(toAdrIdentity),
      })),
    codeowners: codeowners.map((r) => ({ ...r, owners: r.owners.map(toAdrIdentity) })),
    catalogOwners: Object.fromEntries(
      Object.entries(catalogOwners).map(([k, v]) => [k, v.map(toAdrIdentity)]),
    ),
  };

  const routingEvidence: RoutingTriggerEvidence = {
    securitySurfaceTargets: securityTargets,
    regulatedTargets,
    productionTargets,
    ...(input.proposal.tags.includes('data-residency')
      ? { dataResidency: { present: true } }
      : {}),
    ...(input.humanRequestedBy !== undefined
      ? { humanRequested: { requester: toAdrIdentity(input.humanRequestedBy) } }
      : {}),
  };

  const proposalPath = virtualAdrPath(input.proposal);
  const pass0Input: Pass0Input = {
    corpus,
    proposalPath,
    targets,
    targetRegistry,
    assertionInputs,
    assertionEngines: createAssertionEngineRegistry({
      jsonpath: createJsonPathEngine(),
    }),
    identity,
    scopeEvidence,
    routingEvidence,
    evaluationDate: input.evaluationDate,
  };

  const evaluated = evaluatePass0(pass0Input);
  if (evaluated.kind === 'input-error') {
    throw new Error(
      `Gate B requires a Draft/Proposed/In Review candidate; ${input.proposal.id} has mapped status "${evaluated.error.actualStatus}"`,
    );
  }

  const { report, patch } = evaluated.result;

  // Map any overlapping/contradicted ADR refs back to DEC-xxx IDs
  for (const ruleRes of report.results) {
    if (ruleRes.rule === 'scope-hierarchy' && ruleRes.status === 'fail') {
      for (const f of ruleRes.findings) {
        if (f.adr) {
          const decId = adrIdToDecisionId.get(f.adr);
          if (decId) contradictedSet.add(decId);
        }
      }
    }
  }

  const contradictedDecisionIds = [...contradictedSet].sort();
  const failedRules = report.results
    .filter((r) => r.status === 'fail')
    .map((r) => `${r.rule} (${r.severity ?? 'warn'})`);

  const decodedTarget =
    report.routing.target.kind === 'resolved'
      ? { ...report.routing.target, human: fromAdrIdentity(report.routing.target.human) }
      : report.routing.target;

  const decodedReport: typeof report = {
    ...report,
    routing: {
      ...report.routing,
      target: decodedTarget,
    },
    results: report.results.map((r) => ({
      ...r,
      findings: r.findings.map((f) =>
        f.message !== undefined
          ? { ...f, message: decodeAdrIdentitiesInText(f.message) }
          : f,
      ),
    })),
  };

  const decodedPatch: typeof patch = {
    ...patch,
    deterministicFindings: patch.deterministicFindings.map((f) =>
      f.message !== undefined
        ? { ...f, message: decodeAdrIdentitiesInText(f.message) }
        : f,
    ),
  };

  const targetDesc =
    decodedTarget.kind === 'resolved'
      ? `routed to ${decodedTarget.human} (via ${decodedTarget.via})`
      : decodedTarget.kind === 'unresolved'
        ? 'escalation required (named human target unresolved — requires admin assignment)'
        : 'no mandatory escalation trigger proven';

  const summaryParts = [
    `Gate B Pass 0 (${decodedReport.rubricVersion}): outcome=${decodedReport.outcome}`,
    failedRules.length > 0 ? `failed rules=[${failedRules.join(', ')}]` : 'all structural rules passed',
    decodedReport.routing.escalate
      ? `ESCALATE (${decodedReport.routing.reasons.join(', ')}) -> ${targetDesc}`
      : targetDesc,
  ];
  if (contradictedDecisionIds.length > 0) {
    summaryParts.push(`contradicts accepted decisions: ${contradictedDecisionIds.join(', ')}`);
  }

  return {
    proposalDecisionId: input.proposal.id,
    proposalAdrId: input.proposal.adrId,
    evaluatedDate: input.evaluationDate,
    report: decodedReport,
    patch: decodedPatch,
    contradictedDecisionIds,
    escalate: decodedReport.routing.escalate,
    escalationReasons: decodedReport.routing.reasons,
    routeTarget: decodedTarget,
    canProceedWithoutEscalation: decodedReport.outcome === 'ok' && !decodedReport.routing.escalate,
    summary: summaryParts.join(' · '),
  };
}

export interface CorpusLintIssue {
  readonly rule: string;
  readonly severity: 'error' | 'warn' | 'info';
  readonly decisionId?: string | undefined;
  readonly relatedDecisionId?: string | undefined;
  readonly message: string;
}

/**
 * Lints the full decision corpus for supersession cycles, dangling references,
 * symmetry mismatches (via `@adrkit/core` `validateCorpusInvariants`), and silent
 * contradictions between two currently `Approved` decisions.
 */
export function lintDecisionCorpus(
  decisions: readonly DecisionRecord[],
): readonly CorpusLintIssue[] {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const byAdrId = new Map(decisions.map((d) => [d.adrId, d.id]));
  const adrs: Adr[] = [];
  const issues: CorpusLintIssue[] = [];

  for (const d of decisions) {
    const proj = projectDecisionToAdr(d, byId);
    if (proj.adr) adrs.push(proj.adr);
    for (const f of proj.findings) {
      issues.push({
        rule: f.rule,
        severity: f.severity,
        decisionId: d.id,
        message: f.message,
      });
    }
  }

  for (const inv of validateCorpusInvariants(adrs)) {
    const mappedId = inv.id ? byAdrId.get(inv.id) ?? inv.id : undefined;
    issues.push({
      rule: inv.rule,
      severity: inv.severity,
      ...(mappedId !== undefined ? { decisionId: mappedId } : {}),
      message: inv.message,
    });
  }

  // Detect silent contradictions among active Approved decisions
  const approved = decisions.filter((d) => d.status === 'Approved');
  for (let i = 0; i < approved.length; i += 1) {
    const a = approved[i];
    if (!a) continue;
    const aEntities = new Set(a.affects.map((m) => `${m.type}:${m.pattern.toLowerCase()}`));
    for (let j = i + 1; j < approved.length; j += 1) {
      const b = approved[j];
      if (!b) continue;
      const overlaps =
        a.scope === 'org' ||
        b.scope === 'org' ||
        b.affects.some((m) => aEntities.has(`${m.type}:${m.pattern.toLowerCase()}`));
      if (!overlaps) continue;

      const silentlyContradicts = a.constraints.some((ca) =>
        constraintsContradict(a, ca, b),
      );
      if (
        silentlyContradicts &&
        !a.conflictsWith.includes(b.id) &&
        !b.conflictsWith.includes(a.id)
      ) {
        issues.push({
          rule: 'silent-active-contradiction',
          severity: 'error',
          decisionId: a.id,
          relatedDecisionId: b.id,
          message: `Active decisions ${a.id} and ${b.id} overlap in scope and carry opposing constraints without supersession or explicit conflictsWith declaration.`,
        });
      }
    }
  }

  return issues;
}
