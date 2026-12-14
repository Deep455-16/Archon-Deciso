import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import { DecisionDetailModal } from '../components/DecisionDetailModal';
import { ApprovalCenter } from '../components/ApprovalCenter';
import { ArchonLogo } from '../components/ArchonLogo';
import { DecisionRegistry } from '../components/DecisionRegistry';
import { DecisionsHistory } from '../components/DecisionsHistory';
import { GateAEvaluatorView } from '../components/GateAEvaluatorView';
import { JiraIntegrationView } from '../components/JiraIntegrationView';
import { DriftDashboard } from '../components/DriftDashboard';
import { ExceptionManager } from '../components/ExceptionManager';
import { GraphVisualization } from '../components/GraphVisualization';
import { IntelligenceDashboard } from '../components/IntelligenceDashboard';
import { LandingPage } from '../components/LandingPage';
import { NewDecisionModal } from '../components/NewDecisionModal';
import { PullRequestAnalyzer } from '../components/PullRequestAnalyzer';
import { RovoIntelligenceCenter } from '../components/RovoIntelligenceCenter';
import { WhatIfSimulator } from '../components/WhatIfSimulator';
import {
  SHARED_STYLES,
  THEME,
  type AppTab,
  type UiActor,
  type UiAuditEntry,
  type UiDecision,
  type UiDriftRecord,
  type UiException,
  type UiGraphData,
} from '../theme/styles';
import { ThemeToggle } from '../theme/ThemeContext';

export type NavTab = AppTab | 'overview';
type GovernanceSubTab = 'exceptions' | 'drift';

interface DashboardOverviewResponse {
  readonly decisions: UiDecision[];
  readonly graph: UiGraphData;
  readonly driftRecords: UiDriftRecord[];
  readonly exceptions: UiException[];
  readonly ledger: UiAuditEntry[];
  readonly ledgerVerification: {
    readonly valid: boolean;
    readonly checkedCount: number;
    readonly brokenAtSeq?: number;
  };
  readonly metrics: {
    readonly totalDecisions: number;
    readonly approvedDecisions: number;
    readonly pendingDecisions: number;
    readonly pendingExceptions: number;
    readonly activeExceptions: number;
    readonly driftCount: number;
    readonly domainCounts: Record<string, number>;
  };
}

export function App() {
  const { invoke, loading, error, mode, setMode } = useForge();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('archon-deciso-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);
  const [prefillPrompt, setPrefillPrompt] = useState<string | undefined>(undefined);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('archon-deciso-sidebar-collapsed', next ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  };

  const navigate = (tab: NavTab, prompt?: string) => {
    setPrefillPrompt(prompt);
    setActiveTab(tab);
    setDrawerOpen(false);
  };
  const [govSubTab, setGovSubTab] = useState<GovernanceSubTab>('exceptions');
  const [rovoEnabled, setRovoEnabled] = useState<boolean | null>(null);

  const [actor, setActor] = useState<UiActor>({
    authenticated: false,
    accountId: null,
    displayName: 'Loading...',
  });
  const [decisions, setDecisions] = useState<UiDecision[]>([]);
  const [graphData, setGraphData] = useState<UiGraphData>({ nodes: [], edges: [] });
  const [driftRecords, setDriftRecords] = useState<UiDriftRecord[]>([]);
  const [exceptions, setExceptions] = useState<UiException[]>([]);
  const [ledger, setLedger] = useState<UiAuditEntry[]>([]);
  const [ledgerVerification, setLedgerVerification] = useState<{
    readonly valid: boolean;
    readonly checkedCount: number;
    readonly brokenAtSeq?: number;
  }>({ valid: true, checkedCount: 0 });
  const [domainCounts, setDomainCounts] = useState<Record<string, number>>({});

  const [showNewModal, setShowNewModal] = useState(false);
  const [modalDecisionId, setModalDecisionId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const [actorRes, overviewRes] = await Promise.all([
        invoke('getCurrentActor', {}).catch(() => null),
        invoke('getDashboardOverview', {}),
      ]);

      if (actorRes && typeof actorRes === 'object') {
        setActor(actorRes as UiActor);
      }
      if (overviewRes && typeof overviewRes === 'object') {
        const data = overviewRes as DashboardOverviewResponse;
        setDecisions(data.decisions ?? []);
        setGraphData(data.graph ?? { nodes: [], edges: [] });
        setDriftRecords(data.driftRecords ?? []);
        setExceptions(data.exceptions ?? []);
        setLedger(data.ledger ?? []);
        setLedgerVerification(data.ledgerVerification ?? { valid: true, checkedCount: 0 });
        setDomainCounts(data.metrics?.domainCounts ?? {});
      }
    } catch (err) {
      console.error('Failed to load Archon-Deciso dashboard:', err);
    }
    setHistoryRefreshSignal((n) => n + 1);
  }, [invoke]);

  useEffect(() => {
    void loadDashboard();
    rovo
      .isEnabled()
      .then((enabled) => setRovoEnabled(Boolean(enabled)))
      .catch(() => setRovoEnabled(false));
  }, [loadDashboard, mode]);

  const pendingDecisionsCount = decisions.filter(
    (d) => d.status === 'In Review' || d.status === 'Proposed',
  ).length;
  const pendingExceptionsCount = exceptions.filter((e) => e.status === 'pending').length;

  const isLoadingOverview = loading['getDashboardOverview'] ?? false;
  const overviewError = error['getDashboardOverview'] ?? null;

  const navItems: Array<{
    readonly id: NavTab;
    readonly icon: string;
    readonly label: string;
    readonly hint: string;
    readonly badge?: number | undefined;
  }> = [
    { id: 'home', icon: '⌂', label: 'Product Overview', hint: 'Platform & pipeline' },
    { id: 'rovo', icon: '✦', label: 'Rovo Intelligence', hint: 'Conversational core' },
    { id: 'overview', icon: '◫', label: 'Dashboard', hint: 'Posture & queues' },
    { id: 'graph', icon: '◈', label: 'Impact Cartographer', hint: `${graphData.nodes.length} nodes` },
    { id: 'whatif', icon: '⇄', label: 'What-If Studio', hint: 'Simulate flips' },
    { id: 'pr', icon: '⎇', label: 'PR Checks', hint: 'Bitbucket & diff gate' },
    { id: 'gate-a', icon: '⚑', label: 'Gate A Evaluation', hint: 'Jira / change check' },
    { id: 'jira', icon: '◎', label: 'Jira Integration', hint: 'Projects & sync' },
    { id: 'history', icon: '◷', label: 'Decisions History', hint: 'Real decisions only' },
    {
      id: 'approvals',
      icon: '✓',
      label: 'Approval Center',
      hint: 'Quorum & waivers',
      badge:
        pendingDecisionsCount + pendingExceptionsCount > 0
          ? pendingDecisionsCount + pendingExceptionsCount
          : undefined,
    },
    {
      id: 'registry',
      icon: '▤',
      label: 'Decision Registry',
      hint: `${decisions.length} records`,
      badge: pendingDecisionsCount > 0 ? pendingDecisionsCount : undefined,
    },
    {
      id: 'governance',
      icon: '⚖',
      label: 'Exceptions & Audit',
      hint: `${driftRecords.length} drift`,
      badge: pendingExceptionsCount > 0 ? pendingExceptionsCount : undefined,
    },
  ];

  return (
    <div className="ad-app-shell">
      {/* Compact Left Navigation Rail (collapses cleanly on small screens) */}
      <aside
        aria-label="Primary navigation"
        className={`ad-nav-rail${collapsed ? ' collapsed' : ''} ad-mobile-drawer${drawerOpen ? ' open' : ''}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ padding: '0 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '9px',
                background: 'transparent',
                border: 'none',
                padding: 0,
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <ArchonLogo variant="symbol" size={28} showWordmark={!collapsed} />
            </button>
            <button
              type="button"
              className="ad-collapse-btn"
              onClick={toggleCollapsed}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              style={SHARED_STYLES['btnSecondary']}
            >
              {collapsed ? '»' : '«'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            style={{
              ...SHARED_STYLES['btnPrimary'],
              width: '100%',
              justifyContent: 'center',
            }}
          >
            {collapsed ? '+' : '+ New Decision'}
          </button>

          <nav className="ad-nav-list">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  style={{
                    textAlign: 'left',
                    padding: collapsed ? '8px' : '9px 11px',
                    borderRadius: '8px',
                    border: active ? `1px solid ${THEME.borderAccent}` : '1px solid transparent',
                    background: active ? THEME.accentSoft : 'transparent',
                    color: active ? THEME.accentText : THEME.textSecondary,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: collapsed ? 'center' : 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '6px',
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '13px',
                        fontWeight: 700,
                        background: active ? THEME.accentSoft : THEME.bgInput,
                        color: active ? THEME.accentText : THEME.textSecondary,
                        border: `1px solid ${active ? THEME.borderAccent : THEME.border}`,
                      }}
                    >
                      {item.icon}
                    </span>
                    <div style={collapsed ? { display: 'none' } : undefined}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: active ? 600 : 500,
                          color: active ? THEME.accentText : THEME.textPrimary,
                        }}
                      >
                        {item.label}
                      </div>
                      <div style={{ fontSize: '11px', color: THEME.textMuted }}>{item.hint}</div>
                    </div>
                  </div>
                  {item.badge !== undefined && !collapsed && (
                    <span
                      style={{
                        ...SHARED_STYLES['badge'],
                        background: THEME.amberSoft,
                        color: THEME.amberText,
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="ad-rail-footer">
          <div style={{ fontSize: '11px', color: THEME.textSecondary, padding: '0 6px' }}>
            <div style={{ color: THEME.textMuted, marginBottom: '2px' }}>Authenticated Jira Actor</div>
            <div style={{ fontWeight: 600, color: THEME.textPrimary }}>{actor.displayName}</div>
            {actor.accountId && (
              <div style={{ fontFamily: 'monospace', fontSize: '10px', color: THEME.textMuted }}>
                {actor.accountId}
              </div>
            )}
          </div>
          <div style={{ padding: '0 6px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <span
              style={{
                ...SHARED_STYLES['badge'],
                background: ledgerVerification.valid ? THEME.emeraldSoft : THEME.redSoft,
                color: ledgerVerification.valid ? THEME.emeraldText : THEME.redText,
                border: `1px solid ${
                  ledgerVerification.valid
                    ? 'rgba(16, 185, 129, 0.35)'
                    : 'rgba(239, 68, 68, 0.4)'
                }`,
              }}
            >
              {ledgerVerification.valid
                ? `SHA-256 Ledger OK (${ledgerVerification.checkedCount})`
                : 'Ledger Check Alert'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header
          style={{
            padding: '12px 20px',
            borderBottom: `1px solid ${THEME.border}`,
            background: THEME.bgRail,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="ad-drawer-toggle"
              aria-label="Open navigation menu"
              onClick={() => setDrawerOpen((o) => !o)}
              style={SHARED_STYLES['btnSecondary']}
            >
              ☰
            </button>
            <span style={{ fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
            <span
              style={{
                ...SHARED_STYLES['badge'],
                background: rovoEnabled ? THEME.cyanSoft : THEME.codeBg,
                color: rovoEnabled ? THEME.cyanText : THEME.textSecondary,
                border: `1px solid ${
                  rovoEnabled ? 'rgba(6, 182, 212, 0.35)' : THEME.border
                }`,
              }}
            >
              {rovoEnabled === null
                ? 'Rovo: Checking'
                : rovoEnabled
                  ? 'Rovo Bridge Active'
                  : 'Deterministic Engine Mode'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
            <div role="group" aria-label="Data mode" style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                aria-pressed={mode === 'connected'}
                onClick={() => setMode('connected')}
                style={mode === 'connected' ? SHARED_STYLES['btnPrimary'] : SHARED_STYLES['btnSecondary']}
              >
                Connected
              </button>
              <button
                type="button"
                aria-pressed={mode === 'demo'}
                onClick={() => setMode('demo')}
                style={mode === 'demo' ? SHARED_STYLES['btnPrimary'] : SHARED_STYLES['btnSecondary']}
              >
                Demo Sandbox
              </button>
            </div>
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={isLoadingOverview}
              style={SHARED_STYLES['btnSecondary']}
            >
              {isLoadingOverview ? 'Syncing...' : 'Sync Data'}
            </button>
          </div>
        </header>

        <main className="ad-main-content">
          {mode === 'demo' && (
            <div role="alert" style={{ ...SHARED_STYLES['successBanner'], marginBottom: '16px', background: THEME.amberSoft, color: THEME.amberText }}>
              Demo Sandbox: showing [SAMPLE] data stored separately from your organisation records.
            </div>
          )}
          {toast && (
            <div
              role="status"
              style={{
                ...SHARED_STYLES['successBanner'],
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: THEME.emeraldText,
                  cursor: 'pointer',
                  fontSize: '12px',
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'home' && (
            <LandingPage
              actor={actor}
              mode={mode}
              rovoEnabled={rovoEnabled}
              onNavigate={(tab, prompt) => navigate(tab, prompt)}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              historyRefreshSignal={historyRefreshSignal}
            />
          )}

          {activeTab === 'history' && (
            <DecisionsHistory
              onOpenDecision={(id) => setModalDecisionId(id)}
              onProposeDecision={() => setShowNewModal(true)}
              onOpenRovo={() => navigate('rovo')}
              refreshSignal={historyRefreshSignal}
            />
          )}

          {activeTab === 'approvals' && (
            <ApprovalCenter
              actor={actor}
              decisions={decisions}
              exceptions={exceptions}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              onRefresh={() => void loadDashboard()}
            />
          )}

          {activeTab === 'gate-a' && (
            <GateAEvaluatorView
              graphData={graphData}
              rovoEnabled={rovoEnabled}
              onRefreshOverview={() => void loadDashboard()}
            />
          )}

          {activeTab === 'jira' && <JiraIntegrationView onSynced={() => void loadDashboard()} />}

          {activeTab === 'rovo' && (
            <RovoIntelligenceCenter
              actor={actor}
              rovoEnabled={rovoEnabled}
              decisions={decisions}
              graphData={graphData}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              onNavigate={(tab) => navigate(tab)}
              initialPrompt={prefillPrompt}
              onConsumeInitialPrompt={() => setPrefillPrompt(undefined)}
            />
          )}

          {activeTab === 'overview' && (
            <IntelligenceDashboard
              actor={actor}
              decisions={decisions}
              exceptions={exceptions}
              driftRecords={driftRecords}
              ledger={ledger}
              domainCounts={domainCounts}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onNavigate={(tab) => navigate(tab)}
            />
          )}

          {activeTab === 'graph' && (
            <GraphVisualization
              graphData={graphData}
              decisions={decisions}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onRefresh={() => void loadDashboard()}
              loading={isLoadingOverview}
              error={overviewError}
            />
          )}

          {activeTab === 'whatif' && (
            <WhatIfSimulator
              decisions={decisions}
              graphData={graphData}
              onRefresh={() => void loadDashboard()}
              loading={isLoadingOverview}
              error={overviewError}
            />
          )}

          {activeTab === 'pr' && <PullRequestAnalyzer rovoEnabled={rovoEnabled} />}

          {activeTab === 'registry' && (
            <DecisionRegistry
              decisions={decisions}
              graphData={graphData}
              actor={actor}
              onRefresh={() => void loadDashboard()}
              loading={isLoadingOverview}
              error={overviewError}
            />
          )}

          {activeTab === 'governance' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setGovSubTab('exceptions')}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: `1px solid ${
                      govSubTab === 'exceptions' ? THEME.borderAccent : THEME.border
                    }`,
                    background:
                      govSubTab === 'exceptions' ? THEME.accentSoft : THEME.bgSurface,
                    color: govSubTab === 'exceptions' ? THEME.accentText : THEME.textSecondary,
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Time-Boxed Exceptions ({exceptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGovSubTab('drift')}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: `1px solid ${
                      govSubTab === 'drift' ? THEME.borderAccent : THEME.border
                    }`,
                    background: govSubTab === 'drift' ? THEME.accentSoft : THEME.bgSurface,
                    color: govSubTab === 'drift' ? THEME.accentText : THEME.textSecondary,
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Drift & SHA-256 Audit Ledger ({driftRecords.length} drift · {ledger.length} entries)
                </button>
              </div>

              {govSubTab === 'exceptions' ? (
                <ExceptionManager
                  actor={actor}
                  exceptions={exceptions}
                  decisions={decisions}
                  onRefresh={() => void loadDashboard()}
                  loading={isLoadingOverview}
                  error={overviewError}
                />
              ) : (
                <DriftDashboard
                  driftRecords={driftRecords}
                  ledger={ledger}
                  ledgerVerification={ledgerVerification}
                  onRefresh={() => void loadDashboard()}
                  onOpenDecision={(id) => setModalDecisionId(id)}
                  loading={isLoadingOverview}
                  error={overviewError}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {showNewModal && (
        <NewDecisionModal
          actor={actor}
          graphData={graphData}
          onClose={() => setShowNewModal(false)}
          onCreated={(decisionId) => {
            setShowNewModal(false);
            setToast(`Proposed ${decisionId} — awaiting registered approver votes.`);
            setModalDecisionId(decisionId);
            void loadDashboard();
          }}
        />
      )}

      {modalDecisionId && (
        <DecisionDetailModal
          decisionId={modalDecisionId}
          actor={actor}
          onClose={() => setModalDecisionId(null)}
          onUpdated={() => void loadDashboard()}
        />
      )}
    </div>
  );
}
