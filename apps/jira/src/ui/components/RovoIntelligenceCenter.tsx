import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiActor,
  type UiDecision,
} from '../theme/styles';

interface InvestigationResponse {
  readonly query: string;
  readonly intent: string;
  readonly abstained: boolean;
  readonly headline: string;
  readonly answerBlocks: Array<{
    readonly heading: string;
    readonly detail: string;
    readonly decisionIds: string[];
    readonly verdict?: string;
  }>;
  readonly matchedDecisions: Array<{
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly domain?: string;
    readonly score: number;
    readonly statement: string;
  }>;
  readonly graphPaths: Array<{
    readonly decisionId: string;
    readonly startNodeName: string;
    readonly structuralHops: number;
    readonly formatted: string;
  }>;
  readonly impactedServices: string[];
  readonly pendingApprovals: {
    readonly decisions: Array<{
      readonly id: string;
      readonly title: string;
      readonly status: string;
      readonly approvals: number;
      readonly quorum: number;
      readonly userCanApprove: boolean;
    }>;
    readonly exceptions: Array<{
      readonly id: string;
      readonly decisionId: string;
      readonly subjectId: string;
      readonly reason: string;
      readonly status: string;
      readonly userCanApprove: boolean;
    }>;
  };
  readonly rovoPrompt: string;
}

interface ConversationTurn {
  readonly id: string;
  readonly question: string;
  readonly issueKey?: string | undefined;
  readonly timestamp: string;
  readonly response: InvestigationResponse;
}

interface RovoIntelligenceCenterProps {
  readonly actor: UiActor;
  readonly rovoEnabled: boolean | null;
  readonly decisions: readonly UiDecision[];
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onOpenNewDecision: () => void;
  readonly onNavigate: (tab: 'rovo' | 'overview' | 'graph' | 'whatif' | 'registry' | 'governance') => void;
}

const STARTER_PROMPTS = [
  'What architectural decisions govern the payment service?',
  'What happens if we introduce Redis into the payment service?',
  'Which existing decisions conflict with introducing MongoDB to ledger-service?',
  'What services will be affected if we modify payment-processing-service?',
  'Which decisions are awaiting my approval?',
  'Simulate replacing DEC-002.',
];

export function RovoIntelligenceCenter({
  actor,
  rovoEnabled,
  decisions,
  onOpenDecision,
  onOpenNewDecision,
  onNavigate,
}: RovoIntelligenceCenterProps) {
  const { invoke } = useForge();
  const [query, setQuery] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rovoNotice, setRovoNotice] = useState<string | null>(null);

  const activeTurn =
    turns.find((t) => t.id === selectedTurnId) ?? turns[turns.length - 1] ?? null;

  const runInvestigation = async (rawPrompt: string) => {
    const clean = rawPrompt.trim();
    if (!clean || running) return;
    setRunning(true);
    setErrorMsg(null);
    setRovoNotice(null);
    try {
      const payload: { query: string; issueKey?: string } = { query: clean };
      if (issueKey.trim()) payload.issueKey = issueKey.trim().toUpperCase();
      const res = (await invoke('investigateQuery', payload)) as InvestigationResponse;
      const turn: ConversationTurn = {
        id: `turn-${Date.now()}`,
        question: clean,
        issueKey: payload.issueKey,
        timestamp: new Date().toISOString(),
        response: res,
      };
      setTurns((prev) => [...prev, turn]);
      setSelectedTurnId(turn.id);
      setQuery('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Investigation failed.');
    } finally {
      setRunning(false);
    }
  };

  const openInRovoChat = async (promptText: string) => {
    setRovoNotice(null);
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'archon-deciso-rovo',
        agentName: 'Archon-Deciso Agent',
        prompt: promptText,
      });
    } catch (err) {
      setRovoNotice(
        err instanceof Error
          ? `Rovo Chat bridge returned: ${err.message}`
          : 'Unable to open Rovo Chat in this Jira context.',
      );
    }
  };

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '240px minmax(0, 1fr) 310px',
        gap: '14px',
        minHeight: 'calc(100vh - 140px)',
      }}
    >
      {/* Left Rail: Investigation Threads & Quick Actions */}
      <aside
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
            Investigations
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedTurnId(null);
              setQuery('');
            }}
            style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 8px', fontSize: '11px' }}
          >
            + New
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', overflowY: 'auto', flex: 1 }}>
          {turns.length === 0 ? (
            <div style={{ fontSize: '12px', color: THEME.textMuted, lineHeight: 1.5 }}>
              Ask a natural-language question or select a starter prompt to inspect your engineering architecture with Rovo + Gate A.
            </div>
          ) : (
            [...turns].reverse().map((t) => {
              const active = activeTurn?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTurnId(t.id)}
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '7px',
                    border: `1px solid ${active ? THEME.borderAccent : THEME.border}`,
                    background: active ? THEME.accentSoft : THEME.bgInput,
                    color: active ? THEME.textPrimary : THEME.textSecondary,
                    fontSize: '12px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.question}
                  </div>
                  <div style={{ fontSize: '10px', color: THEME.textMuted, marginTop: '3px' }}>
                    {t.response.matchedDecisions.length} citation(s) · {t.response.intent}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div style={{ borderTop: `1px solid ${THEME.border}`, paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: THEME.textMuted, textTransform: 'uppercase' }}>
            Direct Workflows
          </div>
          <button type="button" onClick={onOpenNewDecision} style={SHARED_STYLES['btnPrimary']}>
            + Propose Decision
          </button>
          <button type="button" onClick={() => onNavigate('whatif')} style={SHARED_STYLES['btnSecondary']}>
            Open What-If Studio
          </button>
          <button type="button" onClick={() => onNavigate('graph')} style={SHARED_STYLES['btnSecondary']}>
            Explore Impact Graph
          </button>
        </div>
      </aside>

      {/* Center Column: Conversational Intelligence Canvas */}
      <section
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: THEME.accentSoft,
                  color: '#A5B4FC',
                  border: `1px solid ${THEME.borderAccent}`,
                }}
              >
                Rovo Intelligence Center
              </span>
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: rovoEnabled === false ? THEME.amberSoft : THEME.emeraldSoft,
                  color: rovoEnabled === false ? '#FCD34D' : '#6EE7B7',
                }}
              >
                {rovoEnabled === null
                  ? 'Checking Rovo...'
                  : rovoEnabled
                    ? 'Rovo Agent Connected'
                    : 'Rovo Chat Disabled on Site (Deterministic Engine Active)'}
              </span>
            </div>
            <h2 style={{ margin: '8px 0 4px', fontSize: '20px', fontWeight: 700, color: THEME.textPrimary }}>
              Hello, {actor.displayName.split(' ')[0] || 'Engineer'} — Ask Archon-Deciso
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: THEME.textSecondary }}>
              Deterministic graph & Gate A reasoning runs first against {decisions.length} persisted decisions; launch Atlassian Rovo Chat anytime for conversational follow-up.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void openInRovoChat(
                activeTurn?.response.rovoPrompt ??
                  'Summarize active architectural decisions and pending governance reviews in Archon-Deciso.',
              )
            }
            style={SHARED_STYLES['btnSecondary']}
          >
            Open Rovo Agent Chat ↗
          </button>
        </div>

        {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}
        {rovoNotice && <div style={SHARED_STYLES['errorBanner']}>{rovoNotice}</div>}

        {/* Conversation Feed or Welcome Starters */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}>
          {!activeTurn ? (
            <div
              style={{
                padding: '22px',
                borderRadius: '10px',
                background: THEME.bgRail,
                border: `1px solid ${THEME.border}`,
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '12px' }}>
                Suggested Engineering Investigations
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void runInvestigation(prompt)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: `1px solid ${THEME.border}`,
                      background: THEME.bgSurface,
                      color: THEME.textPrimary,
                      fontSize: '12px',
                      lineHeight: 1.45,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: THEME.accentBright, marginRight: '6px' }}>✦</span>
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* User Question Bubble */}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div
                  style={{
                    maxWidth: '82%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: THEME.accentSoft,
                    border: `1px solid ${THEME.borderAccent}`,
                    color: '#EEF2FF',
                    fontSize: '13px',
                    fontWeight: 500,
                  }}
                >
                  {activeTurn.question}
                  {activeTurn.issueKey && (
                    <span style={{ ...SHARED_STYLES['code'], marginLeft: '8px' }}>
                      {activeTurn.issueKey}
                    </span>
                  )}
                </div>
              </div>

              {/* Grounded Engine + Rovo Answer */}
              <div
                style={{
                  ...SHARED_STYLES['cardElevated'],
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
                    {activeTurn.response.headline}
                  </div>
                  <button
                    type="button"
                    onClick={() => void openInRovoChat(activeTurn.response.rovoPrompt)}
                    style={{ ...SHARED_STYLES['btnPrimary'], padding: '5px 10px', fontSize: '12px' }}
                  >
                    Continue in Rovo ↗
                  </button>
                </div>

                {activeTurn.response.abstained ? (
                  <div
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.border}`,
                      fontSize: '13px',
                      color: THEME.amber,
                    }}
                  >
                    Evidence check abstained: no recorded decisions or dependency paths matched this query. Create a real decision in the Registry if this area should be governed.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {activeTurn.response.answerBlocks.map((block, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          background: THEME.bgInput,
                          border: `1px solid ${THEME.border}`,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <strong style={{ fontSize: '13px', color: THEME.textPrimary }}>
                            {block.heading}
                          </strong>
                          {block.verdict && (
                            <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(block.verdict) }}>
                              {block.verdict}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: THEME.textSecondary, lineHeight: 1.55 }}>
                          {block.detail}
                        </div>
                        {block.decisionIds.length > 0 && (
                          <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                            {block.decisionIds.map((id) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => onOpenDecision(id)}
                                style={{
                                  ...SHARED_STYLES['code'],
                                  cursor: 'pointer',
                                  borderColor: THEME.borderAccent,
                                }}
                              >
                                Inspect {id}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {activeTurn.response.pendingApprovals.decisions.length > 0 &&
                  activeTurn.response.intent === 'pending_approvals' && (
                    <div style={{ borderTop: `1px solid ${THEME.border}`, paddingTop: '10px' }}>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '6px' }}>
                        Awaiting Review
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {activeTurn.response.pendingApprovals.decisions.map((p) => (
                          <div
                            key={p.id}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '8px 10px',
                              borderRadius: '7px',
                              background: THEME.bgInput,
                              fontSize: '12px',
                            }}
                          >
                            <span>
                              <code style={SHARED_STYLES['code']}>{p.id}</code> {p.title} ({p.approvals}/{p.quorum})
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenDecision(p.id)}
                              style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 9px', fontSize: '11px' }}
                            >
                              {p.userCanApprove ? 'Review & Approve' : 'View'}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runInvestigation(query);
          }}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '12px',
            borderRadius: '10px',
            background: THEME.bgRail,
            border: `1px solid ${THEME.borderStrong}`,
          }}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask about services, architectural decisions, Gate A violations, approvals, or what-if scenarios..."
              aria-label="Ask Archon-Deciso Rovo Intelligence"
              style={{ ...SHARED_STYLES['input'], flex: 1 }}
            />
            <input
              type="text"
              value={issueKey}
              onChange={(e) => setIssueKey(e.target.value)}
              placeholder="Issue key (opt)"
              aria-label="Optional Jira issue key"
              style={{ ...SHARED_STYLES['input'], width: '130px' }}
            />
            <button
              type="submit"
              disabled={running || !query.trim()}
              style={SHARED_STYLES['btnPrimary']}
            >
              {running ? 'Analyzing...' : 'Investigate'}
            </button>
          </div>
        </form>
      </section>

      {/* Right Rail: Evidence Sources & Graph Paths */}
      <aside
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
          Sources & Structural Evidence
        </div>

        {!activeTurn ? (
          <div style={{ fontSize: '12px', color: THEME.textMuted, lineHeight: 1.55 }}>
            Cited decisions, relationship graph hops, and impacted services appear here whenever you run an investigation.
          </div>
        ) : (
          <>
            <div>
              <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>
                Cited Decisions ({activeTurn.response.matchedDecisions.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {activeTurn.response.matchedDecisions.length === 0 ? (
                  <div style={{ fontSize: '12px', color: THEME.textMuted }}>None</div>
                ) : (
                  activeTurn.response.matchedDecisions.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onOpenDecision(d.id)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: '7px',
                        border: `1px solid ${THEME.border}`,
                        background: THEME.bgInput,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <code style={SHARED_STYLES['code']}>{d.id}</code>
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(d.status), fontSize: '10px' }}>
                          {d.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textPrimary }}>
                        {d.title}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>
                Graph Traversal Paths ({activeTurn.response.graphPaths.length})
              </div>
              {activeTurn.response.graphPaths.length === 0 ? (
                <div style={{ fontSize: '12px', color: THEME.textMuted }}>No graph paths traversed</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {activeTurn.response.graphPaths.map((gp, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '7px 9px',
                        borderRadius: '7px',
                        background: THEME.bgInput,
                        border: `1px solid ${THEME.border}`,
                        fontSize: '11px',
                        color: '#67E8F9',
                        fontFamily: 'monospace',
                      }}
                    >
                      {gp.formatted}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
