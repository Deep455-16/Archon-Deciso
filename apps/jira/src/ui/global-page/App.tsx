import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import { DecisionDetailModal } from '../components/DecisionDetailModal';
import { DecisionRegistry } from '../components/DecisionRegistry';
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
  type UiActor,
  type UiAuditEntry,
  type UiDecision,
  type UiDriftRecord,
  type UiException,
  type UiGraphData,
} from '../theme/styles';
import { ThemeToggle } from '../theme/ThemeContext';

export type NavTab =
  | 'home'
  | 'rovo'
  | 'overview'
  | 'graph'
  | 'whatif'
  | 'pr'
  | 'registry'
  | 'governance';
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
  const { invoke, loading, error } = useForge();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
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
  }, [invoke]);

  useEffect(() => {
    void loadDashboard();
    rovo
      .isEnabled()
      .then((enabled) => setRovoEnabled(Boolean(enabled)))
      .catch(() => setRovoEnabled(false));
  }, [loadDashboard]);

  const pendingDecisionsCount = decisions.filter(
    (d) => d.status === 'In Review' || d.status === 'Proposed',
  ).length;
  const pendingExceptionsCount = exceptions.filter((e) => e.status === 'pending').length;

  const isLoadingOverview = loading['getDashboardOverview'] ?? false;
  const overviewError = error['getDashboardOverview'] ?? null;

  const navItems: Array<{
    readonly id: NavTab;
    readonly label: string;
    readonly hint: string;
    readonly badge?: number | undefined;
  }> = [
    { id: 'home', label: 'Product Overview', hint: 'Platform & pipeline' },
    { id: 'rovo', label: 'Rovo Intelligence', hint: 'Conversational core' },
    { id: 'overview', label: 'Dashboard', hint: 'Posture & queues' },
    { id: 'graph', label: 'Impact Cartographer', hint: `${graphData.nodes.length} nodes` },
    { id: 'whatif', label: 'What-If Studio', hint: 'Simulate flips' },
    { id: 'pr', label: 'PR Checks', hint: 'Bitbucket & diff gate' },
    {
      id: 'registry',
      label: 'Decision Registry',
      hint: `${decisions.length} records`,
      badge: pendingDecisionsCount > 0 ? pendingDecisionsCount : undefined,
    },
    {
      id: 'governance',
      label: 'Exceptions & Audit',
      hint: `${driftRecords.length} drift`,
      badge: pendingExceptionsCount > 0 ? pendingExceptionsCount : undefined,
    },
  ];

  return (
    <div className="ad-app-shell">
      {/* Compact Left Navigation Rail (collapses cleanly on small screens) */}
      <aside aria-label="Primary navigation" className="ad-nav-rail">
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
              <span
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '7px',
                  background: 'linear-gradient(135deg, #6366F1 0%, #06B6D4 100%)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 800,
                  color: '#FFFFFF',
                }}
              >
                AD
              </span>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
                  Archon-Deciso
                </div>
                <div style={{ fontSize: '11px', color: THEME.textMuted }}>
                  Decision Intelligence
                </div>
              </div>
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
            + New Decision
          </button>

          <nav className="ad-nav-list">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  style={{
                    textAlign: 'left',
                    padding: '9px 11px',
                    borderRadius: '8px',
                    border: active ? `1px solid ${THEME.borderAccent}` : '1px solid transparent',
                    background: active ? THEME.accentSoft : 'transparent',
                    color: active ? THEME.accentText : THEME.textSecondary,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div>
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
                  {item.badge !== undefined && (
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
              rovoEnabled={rovoEnabled}
              totalDecisions={decisions.length}
              approvedDecisions={decisions.filter((d) => d.status === 'Approved').length}
              pendingDecisions={pendingDecisionsCount}
              graphNodesCount={graphData.nodes.length}
              graphEdgesCount={graphData.edges.length}
              driftCount={driftRecords.length}
              onNavigate={(tab) => setActiveTab(tab)}
              onOpenNewDecision={() => setShowNewModal(true)}
            />
          )}

          {activeTab === 'rovo' && (
            <RovoIntelligenceCenter
              actor={actor}
              rovoEnabled={rovoEnabled}
              decisions={decisions}
              graphData={graphData}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              onNavigate={(tab) => setActiveTab(tab)}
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
              onNavigate={(tab) => setActiveTab(tab)}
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
