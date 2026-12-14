import React from 'react';
import { SHARED_STYLES, THEME, type UiActor } from '../theme/styles';

type AppTab =
  | 'home'
  | 'rovo'
  | 'overview'
  | 'graph'
  | 'whatif'
  | 'pr'
  | 'registry'
  | 'governance';

interface LandingPageProps {
  readonly actor: UiActor;
  readonly rovoEnabled: boolean | null;
  readonly totalDecisions: number;
  readonly approvedDecisions: number;
  readonly pendingDecisions: number;
  readonly graphNodesCount: number;
  readonly graphEdgesCount: number;
  readonly driftCount: number;
  readonly onNavigate: (tab: AppTab) => void;
  readonly onOpenNewDecision: () => void;
}

const CAPABILITIES: ReadonlyArray<{
  readonly tag: string;
  readonly title: string;
  readonly description: string;
  readonly cta: string;
  readonly tab: AppTab;
}> = [
  {
    tag: 'Atlassian Rovo · 10 Actions',
    title: 'Rovo Intelligence Center',
    description:
      'Ask architectural questions in natural language. Multi-turn investigations persist in Forge KVS with deterministic Gate A citations and abstention.',
    cta: 'Open Rovo Center',
    tab: 'rovo',
  },
  {
    tag: 'Transitive Topology',
    title: 'Impact Cartographer',
    description:
      'Traverse inbound dependents and outbound dependencies across services, repos, and packages to uncover indirect policy violations with explicit hop paths.',
    cta: 'Explore Impact Graph',
    tab: 'graph',
  },
  {
    tag: 'Change Gate (Gate A)',
    title: 'Jira Issue & Change Evaluation',
    description:
      'Direction-aware constraint evaluation distinguishes introducing from removing a forbidden dependency, with Jira Issue Panel integration.',
    cta: 'View Posture Overview',
    tab: 'overview',
  },
  {
    tag: 'Decision Gate (Gate B)',
    title: 'Real Lifecycle & Quorum',
    description:
      'Submit proposals evaluated by @adrkit/evaluator Pass 0. Enforces Jira accountId approvers, quorum voting, and backend anti-self-approval.',
    cta: 'Open Decision Registry',
    tab: 'registry',
  },
  {
    tag: 'Hypothetical Sandbox',
    title: 'What-If Simulation Studio',
    description:
      'Simulate introducing a technology change or superseding an active decision to measure exact verdict flips before touching production rules.',
    cta: 'Launch What-If Studio',
    tab: 'whatif',
  },
  {
    tag: 'Companion Forge App',
    title: 'Bitbucket Advisory PR Checks',
    description:
      'Analyze unified git diffs and package.json dependency changes using SHA-256 signed governance snapshots with transparent advisory merge checks.',
    cta: 'Inspect PR Gate',
    tab: 'pr',
  },
  {
    tag: 'Auditability & Waivers',
    title: 'Time-Boxed Exceptions & SHA-256 Ledger',
    description:
      'Grant expiring two-party exceptions, detect ungoverned drift automatically, and verify tamper-evident cryptographic audit ledger chains.',
    cta: 'Open Exceptions & Audit',
    tab: 'governance',
  },
];

const PIPELINE_STEPS: ReadonlyArray<{
  readonly step: string;
  readonly label: string;
  readonly detail: string;
}> = [
  {
    step: '01',
    label: 'Change or Question',
    detail: 'Jira ticket, Bitbucket PR diff, proposal draft, or Rovo prompt enters the platform.',
  },
  {
    step: '02',
    label: 'Graph Traversal',
    detail: 'Resolves affected services & traverses direct + transitive dependencies with hop paths.',
  },
  {
    step: '03',
    label: 'Gate A & Gate B',
    detail: 'Runs direction-aware constraints & @adrkit/evaluator Pass 0 deterministically first.',
  },
  {
    step: '04',
    label: 'Rovo Grounding',
    detail: 'Rovo agent cites decision IDs, evidence snippets & paths — or explicitly abstains.',
  },
  {
    step: '05',
    label: 'Quorum & Ledger',
    detail: 'Authorized human reviewers approve, reject, or grant time-boxed exceptions to SHA-256 ledger.',
  },
];

const PILLARS: ReadonlyArray<{
  readonly title: string;
  readonly subtitle: string;
  readonly bullets: readonly string[];
}> = [
  {
    title: 'Atlassian Rovo Agent',
    subtitle: 'Natural-language reasoning over 10 Forge actions',
    bullets: [
      'ask-search, ask-decision, ask-ticket, ask-whatif, ask-impact',
      'ask-pending, ask-preflight, ask-pr-diff, ask-evaluate-proposal, ask-exceptions',
      'Strictly cites engine outputs and never self-approves decisions',
    ],
  },
  {
    title: 'Deterministic Decision Engine',
    subtitle: 'Authoritative Gate A + Gate B + BM25 + Graph',
    bullets: [
      'Direction-aware FORBID / REQUIRE matching across globs & semver',
      'Time-travel as-of queries and graveyard recall for reversed ADRs',
      'Zero external databases or external LLM providers — pure TypeScript',
    ],
  },
  {
    title: 'Jira Native Governance',
    subtitle: 'Forge Custom UI + @forge/kvs CAS Storage',
    bullets: [
      'Live Jira Issue Panel verdict & grounded explanation on every ticket',
      'Optimistic revision-claim CAS prevents concurrent KVS write loss',
      'Jira user picker + server-enforced accountId no-self-approval controls',
    ],
  },
  {
    title: 'Bitbucket PR Checks',
    subtitle: 'Registered companion Forge app (advisory-only)',
    bullets: [
      'Triggers on pullrequest created/updated + non-blocking mergeCheck',
      'Verifies .archon-deciso/governance.json SHA-256 snapshot digest',
      'Surfaces ANALYSIS FAILED / UNAVAILABLE honestly without blocking merges',
    ],
  },
];

export function LandingPage({
  actor,
  rovoEnabled,
  totalDecisions,
  approvedDecisions,
  pendingDecisions,
  graphNodesCount,
  graphEdgesCount,
  driftCount,
  onNavigate,
  onOpenNewDecision,
}: LandingPageProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1220px' }}>
      {/* 1. Hero Section */}
      <section
        style={{
          ...SHARED_STYLES['cardElevated'],
          padding: '28px',
          borderColor: THEME.borderAccent,
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              ...SHARED_STYLES['badge'],
              background: THEME.accentSoft,
              color: THEME.accentText,
              border: `1px solid ${THEME.borderAccent}`,
            }}
          >
            Atlassian Forge · Rovo-Powered Platform
          </span>
          <span
            style={{
              ...SHARED_STYLES['badge'],
              background: rovoEnabled === false ? THEME.amberSoft : THEME.emeraldSoft,
              color: rovoEnabled === false ? THEME.amberText : THEME.emeraldText,
            }}
          >
            {rovoEnabled === null
              ? 'Connecting Atlassian Rovo...'
              : rovoEnabled
                ? 'Rovo Agent Live (10 Actions)'
                : 'Deterministic Mode Active'}
          </span>
          <span style={{ ...SHARED_STYLES['code'], fontSize: '11px' }}>
            Signed in: {actor.displayName}
          </span>
        </div>

        <div>
          <h1
            style={{
              margin: '0 0 10px',
              fontSize: '28px',
              lineHeight: 1.2,
              fontWeight: 800,
              letterSpacing: '-0.02em',
              color: THEME.textPrimary,
            }}
          >
            Engineering decisions. Intelligent impact. Enforceable governance.
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: '820px',
              fontSize: '14px',
              lineHeight: 1.6,
              color: THEME.textSecondary,
            }}
          >
            Archon-Deciso connects architectural decisions directly to Jira tickets and Bitbucket pull
            requests — traversing transitive service dependencies, classifying changes with deterministic
            Gate A &amp; Gate B checks, explaining evidence through Atlassian Rovo, and routing approvals
            to authorized engineers.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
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
            Explore Impact Graph
          </button>
          <button
            type="button"
            onClick={() => onNavigate('whatif')}
            style={SHARED_STYLES['btnSecondary']}
          >
            Simulate What-If Scenario
          </button>
          <button
            type="button"
            onClick={onOpenNewDecision}
            style={SHARED_STYLES['btnSecondary']}
          >
            + Propose Decision
          </button>
        </div>

        {/* Live Telemetry Strip (derived exclusively from Forge KVS state) */}
        <div
          className="ad-stat-4col"
          style={{
            borderTop: `1px solid ${THEME.border}`,
            paddingTop: '14px',
            marginTop: '4px',
          }}
        >
          <div>
            <div style={{ fontSize: '20px', fontWeight: 700, color: THEME.textPrimary }}>
              {approvedDecisions} / {totalDecisions}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>
              Approved / Total Decisions
            </div>
          </div>
          <div>
            <div style={{ fontSize: '20px', fontWeight: 700, color: THEME.accentText }}>
              {graphNodesCount} / {graphEdgesCount}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>
              Graph Nodes / Typed Edges
            </div>
          </div>
          <div>
            <div style={{ fontSize: '20px', fontWeight: 700, color: THEME.amberText }}>
              {pendingDecisions}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>
              Proposals Awaiting Quorum
            </div>
          </div>
          <div>
            <div
              style={{
                fontSize: '20px',
                fontWeight: 700,
                color: driftCount > 0 ? THEME.redText : THEME.emeraldText,
              }}
            >
              {driftCount}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>
              Ungoverned Drift Findings
            </div>
          </div>
        </div>
      </section>

      {/* 2. Problem Section: Why ADRs & Keyword Matchers Fail */}
      <section className="ad-landing-grid-3">
        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: THEME.redText, textTransform: 'uppercase', marginBottom: '6px' }}>
            Beyond Static Wiki ADRs
          </div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '6px' }}>
            Wiki pages do not travel to Jira or PRs
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.55 }}>
            Architecture docs rot inside Confluence folders. Archon-Deciso evaluates changes automatically in Jira issues, Rovo investigations, and Bitbucket diffs.
          </p>
        </div>

        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: THEME.amberText, textTransform: 'uppercase', marginBottom: '6px' }}>
            Beyond Keyword Matching
          </div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '6px' }}>
            Direction-aware &amp; transitive intent
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.55 }}>
            Adding Redis triggers a violation while decommissioning Redis classifies as ALIGNED — even when introduced through an upstream orchestrator dependency.
          </p>
        </div>

        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: THEME.emeraldText, textTransform: 'uppercase', marginBottom: '6px' }}>
            Enforceable Accountability
          </div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '6px' }}>
            Verified human quorum governance
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.55 }}>
            No AI agent or proposal author can self-approve a policy or exception. Every approval and waiver records authenticated Jira accountIds in a SHA-256 ledger.
          </p>
        </div>
      </section>

      {/* 3. Interactive Capabilities Grid (Every card routes to live workspace functionality) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: THEME.textPrimary }}>
            Core Decision Intelligence Capabilities
          </h2>
          <span style={{ fontSize: '12px', color: THEME.textMuted }}>
            Click any capability to launch its live workspace view
          </span>
        </div>

        <div className="ad-landing-grid-3">
          {CAPABILITIES.map((cap) => (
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
                  {cap.description}
                </div>
              </div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.accentBright }}>
                {cap.cta} →
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 4. 5-Step Operational Pipeline */}
      <section style={SHARED_STYLES['card']}>
        <div style={{ marginBottom: '12px' }}>
          <h2 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700, color: THEME.textPrimary }}>
            How Archon-Deciso Evaluates Every Engineering Change
          </h2>
          <p style={{ margin: 0, fontSize: '12px', color: THEME.textSecondary }}>
            Deterministic policy enforcement always precedes conversational synthesis.
          </p>
        </div>

        <div className="ad-landing-pipeline">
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
              <div style={{ fontFamily: 'monospace', fontSize: '11px', fontWeight: 700, color: THEME.cyanText, marginBottom: '4px' }}>
                STEP {st.step}
              </div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '4px' }}>
                {st.label}
              </div>
              <div style={{ fontSize: '11px', color: THEME.textSecondary, lineHeight: 1.5 }}>
                {st.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 5. 4-Pillar Platform Architecture */}
      <section className="ad-landing-grid-2">
        {PILLARS.map((pillar) => (
          <div key={pillar.title} style={SHARED_STYLES['card']}>
            <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
              {pillar.title}
            </div>
            <div style={{ fontSize: '12px', color: THEME.accentText, marginBottom: '8px' }}>
              {pillar.subtitle}
            </div>
            <ul style={{ margin: 0, paddingLeft: '16px', fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.6 }}>
              {pillar.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {/* 6. Final CTA Bar */}
      <section
        style={{
          ...SHARED_STYLES['cardElevated'],
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
            Ready to govern an architectural decision or inspect a service change?
          </div>
          <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
            Every workflow runs live against persisted Forge storage on Atlassian Cloud.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onNavigate('rovo')}
            style={SHARED_STYLES['btnPrimary']}
          >
            Start Rovo Investigation
          </button>
          <button
            type="button"
            onClick={() => onNavigate('registry')}
            style={SHARED_STYLES['btnSecondary']}
          >
            Browse Decision Registry
          </button>
        </div>
      </section>
    </div>
  );
}
