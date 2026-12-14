import React from 'react';
import { SHARED_STYLES, THEME, type AppTab, type UiActor, type WorkspaceDataMode } from '../theme/styles';
import { ArchonLogo } from './ArchonLogo';
import { DecisionsHistory } from './DecisionsHistory';

interface LandingPageProps {
  readonly actor: UiActor;
  readonly mode: WorkspaceDataMode;
  readonly rovoEnabled: boolean | null;
  readonly onNavigate: (tab: AppTab, prefillPrompt?: string) => void;
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onOpenNewDecision: () => void;
  readonly historyRefreshSignal?: number;
}

const SECTION_LINKS: ReadonlyArray<{ readonly id: string; readonly label: string }> = [
  { id: 'sec-hero', label: '1. Overview' },
  { id: 'sec-problem', label: '2. Problem' },
  { id: 'sec-vision', label: '3. Purpose & Vision' },
  { id: 'sec-capabilities-list', label: '4. Capabilities' },
  { id: 'sec-how-it-works', label: '5. How It Works' },
  { id: 'sec-workspaces', label: '6. Core Workspaces' },
  { id: 'sec-architecture', label: '7. Architecture' },
  { id: 'sec-use-cases', label: '8. Use Cases' },
  { id: 'sec-decisions-history', label: '9. Decisions History' },
  { id: 'sec-get-started', label: '10. Get Started' },
];

const PROBLEMS: ReadonlyArray<{ readonly title: string; readonly detail: string }> = [
  {
    title: 'Scattered Architecture Knowledge',
    detail: 'Decisions live across disconnected docs, tickets, and threads where delivery teams cannot inspect them at implementation time.',
  },
  {
    title: 'Zero Change Consequence Visibility',
    detail: 'Engineers modify components without knowing which upstream or downstream architectural rules apply.',
  },
  {
    title: 'Overlooked Transitive Dependencies',
    detail: 'An indirect dependency two hops downstream violates a database, security, or retention rule silently.',
  },
  {
    title: 'Disconnected Jira & Bitbucket Workflows',
    detail: 'Jira planning and Bitbucket pull requests advance independently of architectural constraints.',
  },
  {
    title: 'Stale & Unversioned Rules',
    detail: 'Without temporal validity windows and supersession chains, teams follow obsolete ADRs or re-propose rejected ones.',
  },
  {
    title: 'Repeated Manual Investigations',
    detail: 'Senior architects re-answer the same dependency and policy questions because prior investigations are not preserved.',
  },
  {
    title: 'Late-Stage Governance Surprises',
    detail: 'Constraint violations surface during release sign-off or production incidents rather than during planning or PR review.',
  },
  {
    title: 'Untraceable Approvals & Waivers',
    detail: 'Informal Slack approvals and untracked temporary exceptions leave compliance and audit gaps.',
  },
  {
    title: 'Unintentional Policy Drift',
    detail: 'Changes ship to production with no Gate A evaluation record or expired waiver remediation.',
  },
];

const PIPELINE_STEPS: ReadonlyArray<{
  readonly step: string;
  readonly title: string;
  readonly detail: string;
}> = [
  {
    step: '01',
    title: 'Engineering Input',
    detail: 'A Jira ticket, Bitbucket PR diff, decision proposal, or natural-language task enters Archon-Deciso.',
  },
  {
    step: '02',
    title: 'Context Retrieval',
    detail: 'Retrieves relevant real Jira projects/issues, repository diffs, and persisted architectural decisions.',
  },
  {
    step: '03',
    title: 'Dependency Traversal',
    detail: 'Walks direct and multi-hop typed relationships (depends_on, owns, governed_by, deployed_with) to expose exact hop paths.',
  },
  {
    step: '04',
    title: 'Deterministic Evaluation',
    detail: 'Runs direction-aware Gate A change constraints and Gate B @adrkit/evaluator Pass-0 proposal rules deterministically.',
  },
  {
    step: '05',
    title: 'Rovo Grounding',
    detail: 'Atlassian Rovo explains evidence, cites exact decision IDs and paths, and abstains whenever records are missing.',
  },
  {
    step: '06',
    title: 'Human Governance',
    detail: 'Routes approvals, objections, and time-boxed exceptions to authorized Jira accountIds with backend no-self-approval.',
  },
  {
    step: '07',
    title: 'Persisted Decision Record',
    detail: 'Commits versioned state and SHA-256 hash-chained audit entries into Forge KVS for Decisions History.',
  },
];

const WORKSPACE_CAPABILITIES: ReadonlyArray<{
  readonly tag: string;
  readonly title: string;
  readonly detail: string;
  readonly cta: string;
  readonly tab: AppTab;
}> = [
  {
    tag: 'Atlassian Rovo · 10 Actions',
    title: 'Rovo Intelligence Center',
    detail: 'Conversational multi-turn investigations over real Jira context, persisted decisions, graph hops, and missing-evidence detection.',
    cta: 'Open Rovo Center',
    tab: 'rovo',
  },
  {
    tag: 'Relationship Graph',
    title: 'Impact Cartographer',
    detail: 'Interactive service, component, repo, package, and decision graph with live Gate A blast-radius overlay.',
    cta: 'Explore Impact Graph',
    tab: 'graph',
  },
  {
    tag: 'Simulation Sandbox',
    title: 'What-If Simulation Studio',
    detail: 'Non-mutating preflight evaluation for hypothetical technology changes or superseding active architectural rules.',
    cta: 'Open What-If Studio',
    tab: 'whatif',
  },
  {
    tag: 'Gate A Engine',
    title: 'Gate A Policy Evaluation',
    detail: 'Deterministic ticket and change evaluation with CONFIRMED_VIOLATION, POTENTIAL_CONFLICT, ALIGNED, and NOT_GOVERNED verdicts.',
    cta: 'Run Gate A Evaluation',
    tab: 'gate-a',
  },
  {
    tag: 'Gate B Engine (@adrkit)',
    title: 'Gate B Decision Lifecycle',
    detail: 'Pass-0 conflict and escalation validation before proposed or superseding architectural decisions become active.',
    cta: 'Inspect Registry',
    tab: 'registry',
  },
  {
    tag: 'Authoritative Governance',
    title: 'Decision Registry',
    detail: 'Filterable governance registry supporting real decision proposals, Jira user picker approvers, and quorum ratification.',
    cta: 'Open Decision Registry',
    tab: 'registry',
  },
  {
    tag: 'Quorum & Accountability',
    title: 'Approval Center',
    detail: 'Real-time pending approval queues for decisions and exceptions with server-enforced Jira accountId separation of duties.',
    cta: 'Open Approval Center',
    tab: 'approvals',
  },
  {
    tag: 'Waivers & Auditability',
    title: 'Exceptions & Audit',
    detail: 'Time-boxed waiver workflows with expiry detection, architectural drift surfacing, and SHA-256 ledger verification.',
    cta: 'Open Exceptions & Audit',
    tab: 'governance',
  },
  {
    tag: 'Companion Forge App',
    title: 'Bitbucket PR Checks',
    detail: 'Non-blocking advisory merge checks and idempotent PR comment reports verified via SHA-256 governance snapshots.',
    cta: 'Open PR Checks',
    tab: 'pr',
  },
  {
    tag: 'Atlassian Cloud REST v3',
    title: 'Jira Native Governance',
    detail: 'Project, component, issue-link, and issue-panel integration querying live Jira data with user permissions.',
    cta: 'Open Jira Integration',
    tab: 'jira',
  },
];

const USE_CASES: ReadonlyArray<{
  readonly title: string;
  readonly prompt: string;
  readonly summary: string;
}> = [
  {
    title: 'Microservice Dependency Changes',
    prompt: 'We are planning to introduce a new runtime dependency between services. Which existing decisions apply?',
    summary: 'Traces direct and transitive consumers up to multi-hop boundaries before introducing unintended coupling.',
  },
  {
    title: 'Database Migrations',
    prompt: 'We want to migrate the customer database to a new persistence engine. What risks and decisions govern this?',
    summary: 'Evaluates ACID, retention, and approved persistence policies across dependent services and schemas.',
  },
  {
    title: 'API Contract Modifications',
    prompt: 'This pull request changes the shared API contract. Which downstream consumers and policies are affected?',
    summary: 'Identifies inbound callers and compatibility requirements before breaking downstream integrations.',
  },
  {
    title: 'Authentication Redesigns',
    prompt: 'We are introducing a new authentication provider across core services. Which security rules apply?',
    summary: 'Surfaces recorded security constraints and flags missing governance coverage honestly when unrecorded.',
  },
  {
    title: 'Infrastructure Migrations',
    prompt: 'We are migrating infrastructure queuing and caching components. What constraints and approvals apply?',
    summary: 'Evaluates technology-level FORBID/REQUIRE constraints and package manifests deterministically.',
  },
  {
    title: 'Cross-Team Engineering Changes',
    prompt: 'Which teams and authorized approvers must sign off on a cross-service architectural change?',
    summary: 'Maps service owners, blast radius tiers, and required quorum approvers across participating teams.',
  },
  {
    title: 'Large Pull Requests',
    prompt: 'Analyze changed file globs and package dependencies across a multi-file pull request diff.',
    summary: 'Extracts added vs removed dependencies across multiple files and posts an idempotent advisory PR report.',
  },
  {
    title: 'Conflicting Architectural Decisions',
    prompt: 'Simulate replacing an existing decision and check for contradictory rules in the registry.',
    summary: 'Detects contradicting rules via Gate B Pass 0 and forecasts ticket verdict flips before ratification.',
  },
];

export function LandingPage({
  actor,
  mode,
  rovoEnabled,
  onNavigate,
  onOpenDecision,
  onOpenNewDecision,
  historyRefreshSignal = 0,
}: LandingPageProps) {
  const jumpTo = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1240px' }}>
      {/* Quick Section Jump Nav */}
      <nav
        aria-label="Product overview sections"
        style={{
          ...SHARED_STYLES['card'],
          padding: '10px 12px',
          display: 'flex',
          gap: '6px',
          overflowX: 'auto',
          alignItems: 'center',
        }}
      >
        {SECTION_LINKS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => jumpTo(sec.id)}
            style={{
              ...SHARED_STYLES['btnSecondary'],
              padding: '5px 10px',
              fontSize: '11px',
              whiteSpace: 'nowrap',
            }}
          >
            {sec.label}
          </button>
        ))}
      </nav>

      {/* 1. HERO — ARCHON-DECISO */}
      <section
        id="sec-hero"
        style={{
          ...SHARED_STYLES['cardElevated'],
          padding: '28px',
          borderColor: THEME.borderAccent,
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', alignItems: 'center' }}>
          <ArchonLogo variant="full" size={142} />

          <div style={{ flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: THEME.accentSoft,
                  color: THEME.accentText,
                  border: `1px solid ${THEME.borderAccent}`,
                }}
              >
                Archon-Deciso · Engineering Decision Intelligence
              </span>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: mode === 'demo' ? THEME.amberSoft : THEME.emeraldSoft,
                  color: mode === 'demo' ? THEME.amberText : THEME.emeraldText,
                }}
              >
                {mode === 'demo' ? 'Demo Sandbox Active' : 'Connected Organisation Mode'}
              </span>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: rovoEnabled === false ? THEME.amberSoft : THEME.cyanSoft,
                  color: rovoEnabled === false ? THEME.amberText : THEME.cyanText,
                }}
              >
                {rovoEnabled === null
                  ? 'Checking Atlassian Rovo...'
                  : rovoEnabled
                    ? 'Atlassian Rovo Agent Connected'
                    : 'Deterministic Engine Active'}
              </span>
              <span style={{ ...SHARED_STYLES['code'], fontSize: '11px' }}>
                {actor.displayName}
              </span>
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: '28px',
                lineHeight: 1.2,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: THEME.textPrimary,
              }}
            >
              Engineering Decisions. Intelligent Impact. Enforceable Governance.
            </h1>

            <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: THEME.textSecondary }}>
              Archon-Deciso is an Engineering Decision Intelligence platform that connects engineering work,
              architectural knowledge, dependency intelligence, and governance to help organisations
              understand the consequences of technical decisions before they become costly problems.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => onNavigate('rovo')}
                style={SHARED_STYLES['btnPrimary']}
              >
                Launch Rovo Intelligence
              </button>
              <button
                type="button"
                onClick={() => onNavigate('graph')}
                style={SHARED_STYLES['btnSecondary']}
              >
                Explore Decision Intelligence
              </button>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                style={SHARED_STYLES['btnSecondary']}
              >
                Explore Decisions History
              </button>
              <button
                type="button"
                onClick={onOpenNewDecision}
                style={SHARED_STYLES['btnSecondary']}
              >
                + Propose Decision
              </button>
            </div>
          </div>
        </div>

        <div
          style={{
            borderTop: `1px solid ${THEME.border}`,
            paddingTop: '14px',
            fontSize: '12px',
            color: THEME.textSecondary,
            lineHeight: 1.55,
          }}
        >
          <strong style={{ color: THEME.textPrimary }}>How it works in practice:</strong> Jira tasks,
          Bitbucket pull requests, and natural-language engineering questions are mapped to services in a
          typed dependency graph, evaluated deterministically by Gate A &amp; Gate B, explained with
          verifiable citations through Atlassian Rovo, and governed by authenticated Jira reviewers.
        </div>
      </section>

      {/* 2. THE PROBLEM */}
      <section id="sec-problem" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Why Engineering Decision Intelligence Matters
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Static ADRs and keyword checks break down as soon as software topology crosses multiple teams and repositories.
          </p>
        </div>

        <div className="ad-landing-grid-3">
          {PROBLEMS.map((prob) => (
            <div key={prob.title} style={SHARED_STYLES['card']}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '5px' }}>
                {prob.title}
              </div>
              <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                {prob.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. PURPOSE AND VISION */}
      <section id="sec-vision" style={SHARED_STYLES['card']}>
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
          Purpose and Vision
        </h2>
        <p style={{ margin: '0 0 12px', fontSize: '13px', color: THEME.textSecondary, lineHeight: 1.6 }}>
          Archon-Deciso exists to connect daily engineering execution directly with architectural
          decision-making and verifiable human governance — replacing forgotten markdown files with
          living, graph-aware constraints.
        </p>
        <div className="ad-landing-grid-2">
          {[
            'Preserve institutional architectural knowledge alongside active delivery workflows',
            'Understand direct and multi-hop consequences of proposed changes before coding begins',
            'Detect policy conflicts early across Jira tickets, PR diffs, and draft proposals',
            'Evaluate technical changes deterministically using traceable evidence and quoted rules',
            'Coordinate authorised human approvals, objections, and time-boxed waivers',
            'Maintain a tamper-evident SHA-256 history of engineering decisions and their outcomes',
          ].map((point) => (
            <div
              key={point}
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: THEME.bgInput,
                border: `1px solid ${THEME.border}`,
                fontSize: '12px',
                color: THEME.textPrimary,
              }}
            >
              ✓ {point}
            </div>
          ))}
        </div>
      </section>

      {/* 4. WHAT ARCHON-DECISO ACTUALLY DOES */}
      <section id="sec-capabilities-list" style={SHARED_STYLES['card']}>
        <h2 style={{ margin: '0 0 10px', fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
          What Archon-Deciso Actually Does
        </h2>
        <div className="ad-landing-grid-3">
          {[
            'Engineering context retrieval from live Jira projects, components & issue links',
            'Architectural decision intelligence combining Gate A & Gate B Pass 0',
            'Typed relationship graph traversal across services, repos & packages',
            'Transitive impact analysis returning explicit multi-hop causal paths',
            'Non-mutating What-If simulation for change & supersession previews',
            'Direction-aware FORBID / REQUIRE policy evaluation across globs & semver',
            'Enforced lifecycle governance (Draft → Proposed → In Review → Approved)',
            'Jira accountId quorum approvals with strict backend no-self-approval',
            'Time-boxed exceptions with expiration sweep and drift detection',
            'Bitbucket companion PR unified diff & package.json dependency analysis',
            'Jira Issue Panel and Global Page embedded engineering intelligence',
            'Atlassian Rovo 10-action conversational reasoning with explicit abstention',
            'Evidence-backed recommendations traceable to real decision records',
          ].map((item) => (
            <div
              key={item}
              style={{
                padding: '9px 11px',
                borderRadius: '8px',
                background: THEME.bgInput,
                border: `1px solid ${THEME.border}`,
                fontSize: '12px',
                color: THEME.textSecondary,
                lineHeight: 1.45,
              }}
            >
              {item}
            </div>
          ))}
        </div>
      </section>

      {/* 5. HOW THE INTELLIGENCE WORKS */}
      <section id="sec-how-it-works" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={SHARED_STYLES['card']}>
          <h2 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            How the Intelligence Works
          </h2>
          <p style={{ margin: '0 0 14px', fontSize: '13px', color: THEME.textSecondary }}>
            Deterministic policy evaluation always executes before conversational synthesis — Atlassian Rovo never replaces the Decision Engine as governance authority.
          </p>

          <div className="ad-landing-grid-3" style={{ marginBottom: '14px' }}>
            {PIPELINE_STEPS.map((st) => (
              <div
                key={st.step}
                style={{
                  padding: '12px',
                  borderRadius: '8px',
                  background: THEME.bgInput,
                  border: `1px solid ${THEME.border}`,
                }}
              >
                <div style={{ fontFamily: 'monospace', fontSize: '11px', fontWeight: 700, color: THEME.cyanText }}>
                  STEP {st.step}
                </div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary, margin: '4px 0' }}>
                  {st.title}
                </div>
                <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                  {st.detail}
                </div>
              </div>
            ))}
          </div>

          <div className="ad-landing-grid-2">
            <div style={{ padding: '12px', borderRadius: '8px', background: THEME.accentSoft, border: `1px solid ${THEME.borderAccent}` }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.accentText, marginBottom: '4px' }}>
                Atlassian Rovo Conversational Layer
              </div>
              <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                Interprets natural-language questions, maintains multi-turn investigation continuity, orchestrates 10 grounded Forge actions, summarizes evidence, and abstains cleanly when context is absent.
              </div>
            </div>
            <div style={{ padding: '12px', borderRadius: '8px', background: THEME.emeraldSoft, border: '1px solid rgba(16, 185, 129, 0.35)' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.emeraldText, marginBottom: '4px' }}>
                Deterministic Archon-Deciso Engine
              </div>
              <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                Sole authority for decision state, BFS dependency traversal, Gate A direction-aware constraints, Gate B Pass-0 conflict evaluation, Jira accountId quorum checks, and SHA-256 ledger hashing.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. CORE CAPABILITIES */}
      <section id="sec-workspaces" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Core Capabilities &amp; Workspaces
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Every capability card below navigates directly to its implemented workspace module.
          </p>
        </div>

        <div className="ad-landing-grid-3">
          {WORKSPACE_CAPABILITIES.map((cap) => (
            <button
              key={cap.title}
              type="button"
              onClick={() => onNavigate(cap.tab)}
              style={{
                ...SHARED_STYLES['card'],
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: THEME.accentText, marginBottom: '4px' }}>
                  {cap.tag}
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '6px' }}>
                  {cap.title}
                </div>
                <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                  {cap.detail}
                </div>
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.accentBright }}>
                {cap.cta} →
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 7. ARCHITECTURE AND TECHNOLOGY */}
      <section id="sec-architecture" style={SHARED_STYLES['card']}>
        <h2 style={{ margin: '0 0 10px', fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
          Architecture and Technology
        </h2>
        <div className="ad-landing-grid-2">
          {[
            {
              name: 'Atlassian Forge (Apps: Jira & Bitbucket)',
              detail: 'Runs serverless Node.js resolvers, triggers, Custom UI React bundles, and isolated @forge/kvs optimistic-CAS storage entirely within Atlassian.',
            },
            {
              name: 'Jira Cloud REST v3 Integration',
              detail: 'Uses authenticated asUser() calls to read accessible Jira projects, project components, issue links, issues, and Jira accountIds.',
            },
            {
              name: 'Bitbucket Companion App',
              detail: 'Independent Forge app processing pull request triggers and non-blocking merge checks against SHA-256 verified .archon-deciso/governance.json snapshots.',
            },
            {
              name: 'Atlassian Rovo + Deterministic Engine',
              detail: '10 registered Rovo actions invoke pure TypeScript engine modules (@decision-intelligence/engine + @adrkit/core & @adrkit/evaluator).',
            },
          ].map((tech) => (
            <div
              key={tech.name}
              style={{
                padding: '12px',
                borderRadius: '8px',
                background: THEME.bgInput,
                border: `1px solid ${THEME.border}`,
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '4px' }}>
                {tech.name}
              </div>
              <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                {tech.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 8. ENTERPRISE USE CASES */}
      <section id="sec-use-cases" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Enterprise Use Cases
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Representative architectural governance scenarios supported by Archon-Deciso (launch any scenario into Rovo Intelligence against your active store).
          </p>
        </div>

        <div className="ad-landing-grid-2">
          {USE_CASES.map((uc) => (
            <div
              key={uc.title}
              style={{
                ...SHARED_STYLES['card'],
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '4px' }}>
                  {uc.title}
                </div>
                <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                  {uc.summary}
                </div>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate('rovo', uc.prompt)}
                  style={{ ...SHARED_STYLES['btnSecondary'], fontSize: '12px', padding: '5px 10px' }}
                >
                  Investigate Scenario in Rovo →
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 9. DECISIONS HISTORY (Live Persisted Records Only) */}
      <section id="sec-decisions-history">
        <DecisionsHistory
          embedded
          onOpenDecision={onOpenDecision}
          onProposeDecision={onOpenNewDecision}
          onOpenRovo={() => onNavigate('rovo')}
          refreshSignal={historyRefreshSignal}
        />
      </section>

      {/* 10. GET STARTED */}
      <section
        id="sec-get-started"
        style={{
          ...SHARED_STYLES['cardElevated'],
          borderColor: THEME.borderAccent,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ArchonLogo variant="symbol" size={38} />
          <div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: THEME.textPrimary }}>
              Get Started with Archon-Deciso
            </div>
            <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
              Start an investigation, sync your Jira workspace, propose an architectural decision, or review Decisions History.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" onClick={() => onNavigate('rovo')} style={SHARED_STYLES['btnPrimary']}>
            Start a Rovo Investigation
          </button>
          <button type="button" onClick={onOpenNewDecision} style={SHARED_STYLES['btnSecondary']}>
            Create / Evaluate Decision
          </button>
          <button type="button" onClick={() => onNavigate('registry')} style={SHARED_STYLES['btnSecondary']}>
            Inspect Decision Registry
          </button>
          <button type="button" onClick={() => onNavigate('history')} style={SHARED_STYLES['btnSecondary']}>
            View Decisions History
          </button>
          <button type="button" onClick={() => onNavigate('graph')} style={SHARED_STYLES['btnSecondary']}>
            Explore Dependency Graph
          </button>
        </div>
      </section>
    </div>
  );
}
