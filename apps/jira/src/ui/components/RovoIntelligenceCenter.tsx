import React, { useCallback, useEffect, useRef, useState } from 'react';
import { rovo } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type AppTab,
  type UiActor,
  type UiDecision,
  type UiGraphData,
} from '../theme/styles';
import { ArchonLogo } from './ArchonLogo';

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
  readonly taskCategory?: string;
  readonly epistemicBreakdown?: {
    readonly verifiedFacts: readonly string[];
    readonly persistedDecisions: ReadonlyArray<{
      readonly id: string;
      readonly title: string;
      readonly status: string;
      readonly isSample: boolean;
    }>;
    readonly deterministicEvaluation?: {
      readonly overallVerdict: string;
      readonly effectiveVerdict: string;
      readonly confidence: string;
      readonly findingsCount: number;
    };
    readonly hypotheticalOutcome?: string;
    readonly approvalRequirements: ReadonlyArray<{
      readonly decisionId: string;
      readonly tier: string;
      readonly quorum: number;
      readonly owner: string;
      readonly approvers: readonly string[];
    }>;
    readonly missingEvidence: readonly string[];
  };
}

function EpistemicBreakdownView({
  breakdown,
}: {
  readonly breakdown: NonNullable<InvestigationResponse['epistemicBreakdown']>;
}) {
  const sections: Array<{ title: string; items: string[] }> = [
    { title: 'Verified facts', items: [...breakdown.verifiedFacts] },
    {
      title: 'Persisted decisions',
      items: breakdown.persistedDecisions.map(
        (d) => `${d.id} — ${d.title} (${d.status})${d.isSample ? ' [SAMPLE]' : ''}`,
      ),
    },
    {
      title: 'Deterministic evaluation',
      items: breakdown.deterministicEvaluation
        ? [
            `Effective verdict ${breakdown.deterministicEvaluation.effectiveVerdict} (${breakdown.deterministicEvaluation.confidence}), ${breakdown.deterministicEvaluation.findingsCount} finding(s)`,
          ]
        : [],
    },
    {
      title: 'Hypothetical outcome (not active)',
      items: breakdown.hypotheticalOutcome ? [breakdown.hypotheticalOutcome] : [],
    },
    {
      title: 'Approval requirements',
      items: breakdown.approvalRequirements.map(
        (a) => `${a.decisionId}: tier ${a.tier}, quorum ${a.quorum}, owner ${a.owner}`,
      ),
    },
    { title: 'Missing evidence', items: [...breakdown.missingEvidence] },
  ];
  const visible = sections.filter((s) => s.items.length > 0);
  if (visible.length === 0) return null;
  return (
    <details style={{ fontSize: '12px', color: THEME.textSecondary }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Evidence breakdown</summary>
      {visible.map((s) => (
        <div key={s.title} style={{ marginTop: '8px' }}>
          <div style={{ fontWeight: 600, color: THEME.textPrimary }}>{s.title}</div>
          <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
            {s.items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

interface PersistedTurn {
  readonly id: string;
  readonly query: string;
  readonly issueKey?: string | undefined;
  readonly focusService?: string | undefined;
  readonly createdAt: string;
  readonly result: InvestigationResponse;
}

interface PersistedInvestigation {
  readonly id: string;
  readonly title: string;
  readonly focusService?: string | undefined;
  readonly issueKey?: string | undefined;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly turns: readonly PersistedTurn[];
}

interface RovoIntelligenceCenterProps {
  readonly actor: UiActor;
  readonly rovoEnabled: boolean | null;
  readonly decisions: readonly UiDecision[];
  readonly graphData?: UiGraphData | undefined;
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onOpenNewDecision: () => void;
  readonly initialPrompt?: string | undefined;
  readonly onConsumeInitialPrompt?: (() => void) | undefined;
  readonly onNavigate: (tab: AppTab | 'overview') => void;
}

const STARTER_PROMPTS = [
  'What architectural decisions govern the payment service?',
  'What happens if we introduce Redis into the payment service?',
  'What services will be affected if we modify payment-processing-service?',
  'Why was PAY-101 flagged by Gate A?',
  'Which architectural decisions require approval?',
  'Simulate replacing DEC-002.',
];

export function RovoIntelligenceCenter({
  actor,
  rovoEnabled,
  decisions,
  graphData,
  onOpenDecision,
  onOpenNewDecision,
  onNavigate,
  initialPrompt,
  onConsumeInitialPrompt,
}: RovoIntelligenceCenterProps) {
  const { invoke, mode } = useForge();
  const [investigations, setInvestigations] = useState<PersistedInvestigation[]>([]);
  const [activeInvestigationId, setActiveInvestigationId] = useState<string | null>(null);
  const [isNewDraftMode, setIsNewDraftMode] = useState(true);
  // Bumped on every user-driven view change (New, open thread, delete, mode switch).
  // A request that finishes later may only move the view if this is unchanged;
  // otherwise a slow turn would pull the user back after they clicked New.
  const viewSeqRef = useRef(0);
  const draftTitleRef = useRef<HTMLInputElement>(null);

  // Composer / New Investigation Draft controls
  const [draftTitle, setDraftTitle] = useState('');
  const [draftFocusService, setDraftFocusService] = useState('');
  const [draftIssueKey, setDraftIssueKey] = useState('');
  const [query, setQuery] = useState(initialPrompt ?? '');

  const [loadingHistory, setLoadingHistory] = useState(false);
  const [running, setRunning] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rovoNotice, setRovoNotice] = useState<string | null>(null);

  const serviceOptions = (graphData?.nodes ?? [])
    .filter((n) => n.type !== 'decision')
    .map((n) => n.name);

  const loadHistory = useCallback(
    async (selectLatestIfIdle = false) => {
      setLoadingHistory(true);
      try {
        const res = await invoke('listInvestigations', {});
        if (Array.isArray(res)) {
          const list = res as PersistedInvestigation[];
          setInvestigations(list);
          if (selectLatestIfIdle && list.length > 0 && !activeInvestigationId && isNewDraftMode) {
            const first = list[0];
            if (first) {
              setActiveInvestigationId(first.id);
              setIsNewDraftMode(false);
            }
          }
        }
      } catch {
        // Non-fatal on mount if storage is unavailable
      } finally {
        setLoadingHistory(false);
      }
    },
    [activeInvestigationId, invoke, isNewDraftMode],
  );

  const prevModeRef = useRef<string | null>(null);
  const loadHistoryRef = useRef(loadHistory);
  loadHistoryRef.current = loadHistory;

  useEffect(() => {
    if (prevModeRef.current === mode) return;
    const isSwitch = prevModeRef.current !== null;
    prevModeRef.current = mode;
    if (isSwitch) {
      viewSeqRef.current += 1;
      setInvestigations([]);
      setActiveInvestigationId(null);
      setIsNewDraftMode(true);
      setConfirmDeleteId(null);
      setErrorMsg(null);
    }
    void loadHistoryRef.current(true);
  }, [mode]);

  useEffect(() => {
    if (!initialPrompt) return;
    setIsNewDraftMode(true);
    setActiveInvestigationId(null);
    setQuery(initialPrompt);
    onConsumeInitialPrompt?.();
  }, [initialPrompt, onConsumeInitialPrompt]);

  const activeInvestigation = isNewDraftMode
    ? null
    : investigations.find((inv) => inv.id === activeInvestigationId) ?? null;

  const latestTurn: PersistedTurn | null =
    activeInvestigation && activeInvestigation.turns.length > 0
      ? (activeInvestigation.turns[activeInvestigation.turns.length - 1] ?? null)
      : null;

  const handleStartNew = () => {
    viewSeqRef.current += 1;
    setIsNewDraftMode(true);
    setActiveInvestigationId(null);
    setDraftTitle('');
    setDraftFocusService('');
    setDraftIssueKey('');
    setQuery('');
    setConfirmDeleteId(null);
    setErrorMsg(null);
    setRovoNotice(null);
    // Visible feedback even when the view was already a blank draft.
    window.setTimeout(() => draftTitleRef.current?.focus(), 0);
  };

  const handleCreateEmptyThread = async () => {
    setErrorMsg(null);
    setRunning(true);
    const seq = viewSeqRef.current;
    try {
      const created = (await invoke('createInvestigation', {
        title: draftTitle.trim() || undefined,
        focusService: draftFocusService.trim() || undefined,
        issueKey: draftIssueKey.trim().toUpperCase() || undefined,
      })) as PersistedInvestigation;
      if (created && created.id) {
        setInvestigations((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        if (viewSeqRef.current === seq) {
          setActiveInvestigationId(created.id);
          setIsNewDraftMode(false);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create investigation.');
    } finally {
      setRunning(false);
    }
  };

  const handleDeleteInvestigation = async (investigationId: string) => {
    setDeletingId(investigationId);
    setErrorMsg(null);
    try {
      await invoke('deleteInvestigation', { investigationId });
      setInvestigations((prev) => prev.filter((inv) => inv.id !== investigationId));
      setConfirmDeleteId(null);
      if (activeInvestigationId === investigationId) {
        handleStartNew();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete investigation.');
    } finally {
      setDeletingId(null);
    }
  };

  const runInvestigation = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setRovoNotice(null);
    setRunning(true);
    const seq = viewSeqRef.current;

    try {
      const targetInvestigationId = !isNewDraftMode && activeInvestigation ? activeInvestigation.id : undefined;
      const effectiveIssueKey = (targetInvestigationId
        ? activeInvestigation?.issueKey
        : draftIssueKey
      )?.trim();
      const effectiveFocusService = (targetInvestigationId
        ? activeInvestigation?.focusService
        : draftFocusService
      )?.trim();

      const res = (await invoke('runInvestigationTurn', {
        ...(targetInvestigationId ? { investigationId: targetInvestigationId } : {}),
        ...(isNewDraftMode && draftTitle.trim() ? { title: draftTitle.trim() } : {}),
        ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
        ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
        query: trimmed,
      })) as { investigation?: PersistedInvestigation; turn?: PersistedTurn };

      if (res && res.investigation && res.turn) {
        const updatedInv = res.investigation;
        setInvestigations((prev) => [
          updatedInv,
          ...prev.filter((item) => item.id !== updatedInv.id),
        ]);
        if (viewSeqRef.current === seq) {
          setActiveInvestigationId(updatedInv.id);
          setIsNewDraftMode(false);
          setQuery('');
        }
      } else {
        // Fallback for unit mocks implementing only `investigateQuery`
        const fallback = (await invoke('investigateQuery', {
          query: trimmed,
          ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
          ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
        })) as InvestigationResponse;
        const nowIso = new Date().toISOString();
        const syntheticTurn: PersistedTurn = {
          id: `turn-${Date.now()}`,
          query: trimmed,
          ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
          ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
          createdAt: nowIso,
          result: fallback,
        };
        const newInv: PersistedInvestigation = {
          id: targetInvestigationId ?? `INV-${Date.now()}`,
          title:
            targetInvestigationId && activeInvestigation
              ? activeInvestigation.title
              : draftTitle.trim() || trimmed.slice(0, 72),
          ...(effectiveFocusService ? { focusService: effectiveFocusService } : {}),
          ...(effectiveIssueKey ? { issueKey: effectiveIssueKey } : {}),
          createdBy: actor.accountId ?? 'anonymous',
          createdAt: activeInvestigation?.createdAt ?? nowIso,
          updatedAt: nowIso,
          turns: targetInvestigationId && activeInvestigation
            ? [...activeInvestigation.turns, syntheticTurn]
            : [syntheticTurn],
        };
        setInvestigations((prev) => [newInv, ...prev.filter((i) => i.id !== newInv.id)]);
        if (viewSeqRef.current === seq) {
          setActiveInvestigationId(newInv.id);
          setIsNewDraftMode(false);
          setQuery('');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Investigation failed.');
    } finally {
      setRunning(false);
    }
  };

  const openInRovoChat = async (promptText: string) => {
    setRovoNotice(null);
    if (rovoEnabled === false) {
      setRovoNotice(
        'Atlassian Rovo Chat is disabled on this Jira site. Deterministic intelligence above remains active.',
      );
      return;
    }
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
          ? `Unable to launch Rovo chat panel: ${err.message}`
          : 'Unable to open Rovo panel in this environment.',
      );
    }
  };

  return (
    <div className="ad-responsive-rovo">
      {/* Left Column: Persisted Investigations Sidebar */}
      <aside
        style={{
          ...SHARED_STYLES['card'],
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
            Investigations ({investigations.length})
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              type="button"
              onClick={() => void loadHistory(false)}
              disabled={loadingHistory}
              aria-label="Refresh investigations"
              title="Refresh persisted investigations"
              style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 8px', fontSize: '11px' }}
            >
              {loadingHistory ? '...' : '↻'}
            </button>
            <button
              type="button"
              onClick={handleStartNew}
              data-testid="new-investigation-btn"
              style={{ ...SHARED_STYLES['btnPrimary'], padding: '4px 9px', fontSize: '11px' }}
            >
              + New
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, overflowY: 'auto' }}>
          {investigations.length === 0 ? (
            <div style={{ fontSize: '12px', color: THEME.textMuted, lineHeight: 1.5 }}>
              Start an engineering investigation to query decisions, dependencies, conflicts, or Gate A verdicts. All threads persist in Forge KVS.
            </div>
          ) : (
            investigations.map((inv) => {
              const active = !isNewDraftMode && inv.id === activeInvestigationId;
              const confirming = confirmDeleteId === inv.id;
              return (
                <div
                  key={inv.id}
                  style={{
                    borderRadius: '7px',
                    border: `1px solid ${active ? THEME.borderAccent : THEME.border}`,
                    background: active ? THEME.accentSoft : THEME.bgInput,
                    padding: '8px 10px',
                    minWidth: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      viewSeqRef.current += 1;
                      setIsNewDraftMode(false);
                      setActiveInvestigationId(inv.id);
                      setConfirmDeleteId(null);
                      setErrorMsg(null);
                    }}
                    style={{
                      width: '100%',
                      minWidth: 0,
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: active ? THEME.textPrimary : THEME.textSecondary,
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {inv.title}
                    </div>
                    <div style={{ fontSize: '10px', color: THEME.textMuted, marginTop: '3px' }}>
                      {inv.turns.length} turn(s)
                      {inv.focusService ? ` · ${inv.focusService}` : ''}
                      {inv.issueKey ? ` · ${inv.issueKey}` : ''} · {formatShortDate(inv.updatedAt)}
                    </div>
                  </button>

                  {confirming ? (
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <button
                        type="button"
                        disabled={deletingId === inv.id}
                        onClick={() => void handleDeleteInvestigation(inv.id)}
                        style={{
                          ...SHARED_STYLES['btnDanger'],
                          padding: '3px 7px',
                          fontSize: '10px',
                        }}
                      >
                        {deletingId === inv.id ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        style={{
                          ...SHARED_STYLES['btnSecondary'],
                          padding: '3px 7px',
                          fontSize: '10px',
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(inv.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: THEME.textMuted,
                          fontSize: '10px',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div
          style={{
            borderTop: `1px solid ${THEME.border}`,
            paddingTop: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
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
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Lozenge appearance="default">Rule-based lookup (not Rovo AI)</Lozenge>
              <Lozenge appearance={rovoEnabled === false ? 'moved' : 'success'}>
                {rovoEnabled === null
                  ? 'Checking Rovo...'
                  : rovoEnabled
                    ? 'Rovo available on site'
                    : 'Rovo Chat disabled on site'}
              </Lozenge>
            </div>
            <h2 style={{ margin: '8px 0 4px', fontSize: '18px', fontWeight: 600, color: token('color.text'), display: 'flex', alignItems: 'center', gap: '10px' }}>
              <ArchonLogo variant="symbol" size={26} />
              <span>
                {activeInvestigation
                  ? activeInvestigation.title
                  : `Ask about decisions — ${actor.displayName.split(' ')[0] || 'Engineer'}`}
              </span>
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: token('color.text.subtle') }}>
              Ask questions using your {decisions.length} recorded decision(s) and service map, or open Rovo for conversational AI.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {!isNewDraftMode && (
              <Button appearance="subtle" onClick={handleStartNew}>
                + New thread
              </Button>
            )}
            <Button
              appearance="primary"
              onClick={() =>
                void openInRovoChat(
                  latestTurn?.result.rovoPrompt ??
                    'Summarize active architectural decisions and pending governance reviews in Archon-Deciso.',
                )
              }
            >
              Open in Rovo
            </Button>
          </div>
        </div>

        <SectionMessage appearance="information">
          <p>
            <strong>Rule-based answers below:</strong> Quick lookups inside this tab come deterministically from your stored decisions and dependency map (not from an LLM). Click <strong>Open in Rovo</strong> for AI conversation.
          </p>
        </SectionMessage>

        {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}
        {rovoNotice && <div style={SHARED_STYLES['errorBanner']}>{rovoNotice}</div>}

        {/* New Draft Mode Panel vs Active Persisted Conversation Thread */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
          {isNewDraftMode || !activeInvestigation ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  padding: '14px',
                  borderRadius: '10px',
                  background: THEME.bgRail,
                  border: `1px solid ${THEME.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
                    New Investigation Scope (Optional)
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void handleCreateEmptyThread()}
                    style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 10px', fontSize: '11px' }}
                  >
                    Create Empty Thread
                  </button>
                </div>
                <div className="ad-responsive-equal-2col" style={{ gap: '8px', alignItems: 'start' }}>
                  <input
                    ref={draftTitleRef}
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="Investigation title (auto-named from 1st prompt if blank)"
                    aria-label="New investigation title"
                    style={SHARED_STYLES['input']}
                  />
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
                    <select
                      aria-label="Focus service"
                      value={draftFocusService}
                      onChange={(e) => setDraftFocusService(e.target.value)}
                      style={{ ...SHARED_STYLES['select'], flex: '1 1 160px', minWidth: 0 }}
                    >
                      <option value="">All services (auto-detect)</option>
                      {serviceOptions.map((svc) => (
                        <option key={svc} value={svc}>
                          {svc}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={draftIssueKey}
                      onChange={(e) => setDraftIssueKey(e.target.value)}
                      placeholder="Issue key (e.g. PAY-101)"
                      aria-label="Focus Jira issue key"
                      style={{ ...SHARED_STYLES['input'], flex: '0 1 145px', minWidth: 0 }}
                    />
                  </div>
                </div>
              </div>

              <div
                style={{
                  padding: '18px',
                  borderRadius: '10px',
                  background: THEME.bgRail,
                  border: `1px solid ${THEME.border}`,
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '12px' }}>
                  Suggested Engineering Investigations
                </div>
                <div className="ad-responsive-equal-2col" style={{ gap: '8px' }}>
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={running}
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
            </div>
          ) : activeInvestigation.turns.length === 0 ? (
            <div
              style={{
                padding: '22px',
                borderRadius: '10px',
                background: THEME.bgRail,
                border: `1px solid ${THEME.border}`,
                fontSize: '13px',
                color: THEME.textSecondary,
              }}
            >
              Thread ready. Ask your first question below using the deterministic engine & Rovo grounding.
            </div>
          ) : (
            activeInvestigation.turns.map((turn) => (
              <div key={turn.id} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* User Question Bubble */}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <div
                    style={{
                      maxWidth: '84%',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      background: THEME.accentSoft,
                      border: `1px solid ${THEME.borderAccent}`,
                      color: THEME.accentText,
                      fontSize: '13px',
                      fontWeight: 500,
                    }}
                  >
                    {turn.query}
                    {turn.issueKey && (
                      <span style={{ ...SHARED_STYLES['code'], marginLeft: '8px' }}>
                        {turn.issueKey}
                      </span>
                    )}
                    {turn.focusService && (
                      <span style={{ ...SHARED_STYLES['code'], marginLeft: '6px' }}>
                        {turn.focusService}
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
                      {turn.result.headline}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => void openInRovoChat(turn.result.rovoPrompt)}
                        style={{ ...SHARED_STYLES['btnPrimary'], padding: '5px 10px', fontSize: '12px' }}
                      >
                        Continue in Rovo ↗
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('whatif')}
                        style={{ ...SHARED_STYLES['btnSecondary'], padding: '5px 10px', fontSize: '12px' }}
                      >
                        What-If
                      </button>
                    </div>
                  </div>

                  {turn.result.abstained ? (
                    <div
                      style={{
                        padding: '12px',
                        borderRadius: '8px',
                        background: THEME.bgInput,
                        border: `1px solid ${THEME.border}`,
                        fontSize: '13px',
                        color: THEME.amberText,
                      }}
                    >
                      Evidence check abstained: no recorded decisions or dependency paths matched this query. Create a real decision in the Registry if this area should be governed.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {turn.result.answerBlocks.map((block, idx) => (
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

                  {turn.result.taskCategory && turn.result.taskCategory !== 'general' && (
                    <span style={{ ...SHARED_STYLES['badge'] }}>Task: {turn.result.taskCategory}</span>
                  )}
                  {turn.result.epistemicBreakdown && (
                    <EpistemicBreakdownView breakdown={turn.result.epistemicBreakdown} />
                  )}

                  {turn.result.pendingApprovals.decisions.length > 0 &&
                    turn.result.intent === 'pending_approvals' && (
                      <div style={{ borderTop: `1px solid ${THEME.border}`, paddingTop: '10px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '6px' }}>
                          Awaiting Review
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {turn.result.pendingApprovals.decisions.map((p) => (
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
            ))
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
          <div className="ad-rovo-composer-row">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                !isNewDraftMode && activeInvestigation
                  ? 'Ask a follow-up question in this investigation thread...'
                  : 'Ask about services, architectural decisions, Gate A violations, approvals, or what-if scenarios...'
              }
              aria-label="Ask Archon-Deciso Rovo Intelligence"
              style={{ ...SHARED_STYLES['input'], flex: 1 }}
            />
            {isNewDraftMode && (
              <input
                type="text"
                value={draftIssueKey}
                onChange={(e) => setDraftIssueKey(e.target.value)}
                placeholder="Issue key (opt)"
                aria-label="Optional Jira issue key"
                style={{ ...SHARED_STYLES['input'], width: '130px' }}
              />
            )}
            <button
              type="submit"
              disabled={running || !query.trim()}
              style={SHARED_STYLES['btnPrimary']}
            >
              {running ? 'Analyzing...' : !isNewDraftMode && activeInvestigation ? 'Ask Follow-Up' : 'Investigate'}
            </button>
          </div>
        </form>
      </section>

      {/* Right Rail: Evidence Sources & Graph Paths */}
      <aside
        style={{
          ...SHARED_STYLES['card'],
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
          Sources & Structural Evidence
        </div>

        {!latestTurn ? (
          <div style={{ fontSize: '12px', color: THEME.textMuted, lineHeight: 1.55 }}>
            Cited decisions, relationship graph hops, and impacted services appear here whenever you run an investigation.
          </div>
        ) : (
          <>
            <div>
              <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>
                Cited Decisions ({latestTurn.result.matchedDecisions.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {latestTurn.result.matchedDecisions.length === 0 ? (
                  <div style={{ fontSize: '12px', color: THEME.textMuted }}>None</div>
                ) : (
                  latestTurn.result.matchedDecisions.map((d) => (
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

            {latestTurn.result.impactedServices.length > 0 && (
              <div>
                <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>
                  Impacted Services ({latestTurn.result.impactedServices.length})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                  {latestTurn.result.impactedServices.map((svc) => (
                    <span
                      key={svc}
                      style={{
                        ...SHARED_STYLES['code'],
                        fontSize: '11px',
                      }}
                    >
                      {svc}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>
                Graph Traversal Paths ({latestTurn.result.graphPaths.length})
              </div>
              {latestTurn.result.graphPaths.length === 0 ? (
                <div style={{ fontSize: '12px', color: THEME.textMuted }}>No graph paths traversed</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {latestTurn.result.graphPaths.map((gp, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '7px 9px',
                        borderRadius: '7px',
                        background: THEME.bgInput,
                        border: `1px solid ${THEME.border}`,
                        fontSize: '11px',
                        color: THEME.cyanText,
                        fontFamily: 'monospace',
                        overflowWrap: 'anywhere',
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
