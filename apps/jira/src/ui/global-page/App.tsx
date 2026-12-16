import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import Badge from '@atlaskit/badge';
import Button from '@atlaskit/button/new';
import { DropdownItem, DropdownItemGroup } from '@atlaskit/dropdown-menu';
import { DropdownMenu } from '@atlaskit/dropdown-menu/dropdown-menu';
import Lozenge from '@atlaskit/lozenge';
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import PageHeader from '@atlaskit/page-header';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import Tabs, { Tab, TabList, TabPanel } from '@atlaskit/tabs';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import { AboutTab } from '../components/AboutTab';
import { ApprovalCenter } from '../components/ApprovalCenter';
import { ArchonLogo } from '../components/ArchonLogo';
import { DecisionDetailModal } from '../components/DecisionDetailModal';
import { DecisionsTab } from '../components/DecisionsTab';
import { DownloadMenu } from '../components/DownloadMenu';
import { DriftDashboard } from '../components/DriftDashboard';
import { ExceptionManager } from '../components/ExceptionManager';
import { ImpactTab } from '../components/ImpactTab';
import { JiraIntegrationView } from '../components/JiraIntegrationView';
import { NewDecisionModal } from '../components/NewDecisionModal';
import { RovoIntelligenceCenter } from '../components/RovoIntelligenceCenter';
import type { ExportPrincipalLike } from '../utils/export-downloads';
import {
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

interface GovernanceSnapshotExportBundle {
  readonly isSample?: boolean;
  readonly checksum?: string;
  readonly exportedAt?: string;
  readonly decisions?: UiDecision[];
  readonly principals?: ExportPrincipalLike[];
}

export function App() {
  const { invoke, loading, error, mode, setMode } = useForge();
  const [selectedTabIndex, setSelectedTabIndex] = useState(0);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);
  const [prefillPrompt, setPrefillPrompt] = useState<string | undefined>(undefined);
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
  const [showJiraModal, setShowJiraModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [exportBundle, setExportBundle] = useState<GovernanceSnapshotExportBundle | null>(null);
  const [exportIsSample, setExportIsSample] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportCopied, setExportCopied] = useState(false);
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
      .then((enabled: boolean) => setRovoEnabled(enabled))
      .catch(() => setRovoEnabled(false));
  }, [loadDashboard, mode]);

  const openExportModal = async () => {
    setShowExportModal(true);
    setExportBusy(true);
    setExportError(null);
    setExportCopied(false);
    try {
      const bundle = (await invoke('exportGovernanceSnapshot', {})) as GovernanceSnapshotExportBundle;
      setExportBundle(bundle);
      setExportIsSample(Boolean(bundle?.isSample || mode === 'demo'));
      setExportJson(JSON.stringify(bundle, null, 2));
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export rules for Bitbucket.');
      setExportJson(null);
      setExportBundle(null);
    } finally {
      setExportBusy(false);
    }
  };

  const handleCopyExportJson = async () => {
    if (!exportJson) return;
    try {
      await navigator.clipboard.writeText(exportJson);
      setExportCopied(true);
    } catch {
      setExportCopied(false);
      setExportError('Clipboard access was blocked by the browser. Use Download instead.');
    }
  };

  const navigateFromChild = (tab: NavTab, prompt?: string) => {
    setPrefillPrompt(prompt);
    switch (tab) {
      case 'approvals':
        setSelectedTabIndex(1);
        break;
      case 'graph':
      case 'whatif':
      case 'gate-a':
      case 'pr':
        setSelectedTabIndex(2);
        break;
      case 'governance':
        setSelectedTabIndex(3);
        break;
      case 'rovo':
        setSelectedTabIndex(4);
        break;
      case 'jira':
        setShowJiraModal(true);
        break;
      case 'home':
      case 'registry':
      case 'history':
      case 'overview':
      default:
        setSelectedTabIndex(0);
        break;
    }
  };

  const pendingDecisionsCount = decisions.filter(
    (d) => d.status === 'In Review' || d.status === 'Proposed',
  ).length;
  const pendingExceptionsCount = exceptions.filter((e) => e.status === 'pending').length;
  const waitingForApprovalCount = pendingDecisionsCount + pendingExceptionsCount;
  const followUpsCount = driftRecords.length + pendingExceptionsCount;

  const isLoadingOverview = loading['getDashboardOverview'] ?? false;
  const overviewError = error['getDashboardOverview'] ?? null;

  const headerActions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
      {mode === 'connected' ? (
        <Button appearance="subtle" spacing="compact" onClick={() => setMode('demo')}>
          Try demo decisions
        </Button>
      ) : (
        <Button appearance="warning" spacing="compact" onClick={() => setMode('connected')}>
          Exit demo decisions
        </Button>
      )}
      <Button
        appearance="subtle"
        spacing="compact"
        onClick={() => void loadDashboard()}
        isDisabled={isLoadingOverview}
      >
        {isLoadingOverview ? 'Refreshing...' : 'Refresh'}
      </Button>
      <ThemeToggle compact />
      <DropdownMenu trigger="More">
        <DropdownItemGroup>
          <DropdownItem onClick={() => setShowJiraModal(true)}>Sync Jira projects</DropdownItem>
          <DropdownItem onClick={() => void openExportModal()}>Export for Bitbucket</DropdownItem>
          {mode === 'connected' ? (
            <DropdownItem onClick={() => setMode('demo')}>Try with sample data</DropdownItem>
          ) : (
            <DropdownItem onClick={() => setMode('connected')}>Return to live data</DropdownItem>
          )}
        </DropdownItemGroup>
      </DropdownMenu>
    </div>
  );

  return (
    <div
      style={{
        minHeight: '100vh',
        background: token('elevation.surface'),
        color: token('color.text'),
        padding: `${token('space.200', '16px')} ${token('space.300', '24px')}`,
        maxWidth: '1280px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: token('space.200', '16px'),
      }}
    >
      {mode === 'demo' && (
        <SectionMessage
          appearance="warning"
          title="Sample data active ([SAMPLE])"
          actions={[
            <SectionMessageAction key="return-live" onClick={() => setMode('connected')}>
              Return to live data
            </SectionMessageAction>,
          ]}
        >
          <p>
            You are viewing isolated [SAMPLE] data. Your live Jira decisions and projects are not affected.
          </p>
        </SectionMessage>
      )}

      {toast && (
        <SectionMessage
          appearance="success"
          actions={[
            <SectionMessageAction key="dismiss-toast" onClick={() => setToast(null)}>
              Dismiss
            </SectionMessageAction>,
          ]}
        >
          <p>{toast}</p>
        </SectionMessage>
      )}

<div className="ad-page-header">
      <PageHeader actions={headerActions} disableTitleStyles={false}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <ArchonLogo variant="symbol" size={30} />
          <span>Archon-Deciso</span>
          {mode === 'demo' && <Lozenge appearance="moved">SAMPLE</Lozenge>}
        </span>
      </PageHeader>
</div>

      <Tabs
        id="archon-main-tabs"
        shouldUnmountTabPanelOnChange
        selected={selectedTabIndex}
        onChange={(index) => setSelectedTabIndex(index)}
      >
        <TabList>
          <Tab>Decisions</Tab>
          <Tab>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span>Approvals</span>
              {waitingForApprovalCount > 0 && (
                <Badge appearance="primary">{waitingForApprovalCount}</Badge>
              )}
            </span>
          </Tab>
          <Tab>Impact</Tab>
          <Tab>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span>Follow-ups</span>
              {followUpsCount > 0 && <Badge appearance="default">{followUpsCount}</Badge>}
            </span>
          </Tab>
          <Tab>Ask</Tab>
          <Tab>About</Tab>
        </TabList>

        <TabPanel>
          <div style={{ width: '100%', paddingTop: token('space.200', '16px') }}>
            <DecisionsTab
              decisions={decisions}
              ledgerVerification={ledgerVerification}
              domainCounts={domainCounts}
              mode={mode}
              setMode={setMode}
              loading={isLoadingOverview}
              error={overviewError}
              refreshSignal={historyRefreshSignal}
              onSelectDecision={(id) => setModalDecisionId(id)}
              onCreateDecision={() => setShowNewModal(true)}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div style={{ width: '100%', paddingTop: token('space.200', '16px') }}>
            <ApprovalCenter
              actor={actor}
              decisions={decisions}
              exceptions={exceptions}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              onRefresh={() => void loadDashboard()}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div style={{ width: '100%', paddingTop: token('space.200', '16px') }}>
            <ImpactTab
              graphData={graphData}
              decisions={decisions}
              rovoEnabled={rovoEnabled}
              loading={isLoadingOverview}
              error={overviewError}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onRefresh={() => void loadDashboard()}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div
            style={{
              width: '100%',
              paddingTop: token('space.200', '16px'),
              display: 'flex',
              flexDirection: 'column',
              gap: token('space.300', '24px'),
            }}
          >
            <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
              Follow up on unreviewed changes to covered services and manage temporary exceptions.
            </p>
            <ExceptionManager
              actor={actor}
              exceptions={exceptions}
              decisions={decisions}
              onRefresh={() => void loadDashboard()}
              loading={isLoadingOverview}
              error={overviewError}
            />
            <DriftDashboard
              driftRecords={driftRecords}
              ledger={ledger}
              ledgerVerification={ledgerVerification}
              onRefresh={() => void loadDashboard()}
              onOpenDecision={(id) => setModalDecisionId(id)}
              loading={isLoadingOverview}
              error={overviewError}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div style={{ width: '100%', paddingTop: token('space.200', '16px') }}>
            <RovoIntelligenceCenter
              actor={actor}
              rovoEnabled={rovoEnabled}
              decisions={decisions}
              graphData={graphData}
              onOpenDecision={(id) => setModalDecisionId(id)}
              onOpenNewDecision={() => setShowNewModal(true)}
              onNavigate={(tab) => navigateFromChild(tab)}
              initialPrompt={prefillPrompt}
              onConsumeInitialPrompt={() => setPrefillPrompt(undefined)}
            />
          </div>
        </TabPanel>

        <TabPanel>
          <div style={{ width: '100%', paddingTop: token('space.200', '16px') }}>
            <AboutTab onGoToDecisions={() => setSelectedTabIndex(0)} />
          </div>
        </TabPanel>
      </Tabs>

      {showNewModal && (
        <NewDecisionModal
          actor={actor}
          graphData={graphData}
          onClose={() => setShowNewModal(false)}
          onCreated={(decisionId) => {
            setShowNewModal(false);
            setToast(`Proposed ${decisionId} — waiting for required approver sign-off.`);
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

      <ModalTransition>
        {showJiraModal && (
          <ModalDialog
            width="large"
            onClose={() => setShowJiraModal(false)}
            label="Sync Jira projects"
          >
            <ModalHeader hasCloseButton closeButtonLabel="Close sync Jira projects">
              <ModalTitle>Sync Jira projects</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <JiraIntegrationView onSynced={() => void loadDashboard()} />
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setShowJiraModal(false)}>
                Close
              </Button>
            </ModalFooter>
          </ModalDialog>
        )}
      </ModalTransition>

      <ModalTransition>
        {showExportModal && (
          <ModalDialog
            width="large"
            onClose={() => setShowExportModal(false)}
            label="Export for Bitbucket"
          >
            <ModalHeader hasCloseButton closeButtonLabel="Close export for Bitbucket">
              <ModalTitle>Export for Bitbucket</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.150', '12px') }}>
                <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
                  Commit this file at <code>.archon-deciso/governance.json</code> in your Bitbucket repository so pull request checks run with your approved decisions.
                </p>

                {exportIsSample && (
                  <SectionMessage appearance="warning" title="Sample export ([SAMPLE])">
                    <p>
                      This export contains [SAMPLE] decisions from the sample workspace. Do not commit it to a production repository.
                    </p>
                  </SectionMessage>
                )}

                {exportError && (
                  <SectionMessage appearance="error">
                    <p>{exportError}</p>
                  </SectionMessage>
                )}

                {exportBusy ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '16px 0' }}>
                    <Spinner size="medium" />
                    <span>Generating governance.json...</span>
                  </div>
                ) : (
                  exportJson && (
                    <>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <DownloadMenu
                          decisions={Array.isArray(exportBundle?.decisions) ? exportBundle.decisions : decisions}
                          principals={exportBundle?.principals}
                          exportedAt={exportBundle?.exportedAt}
                          isSample={exportIsSample}
                          rawJson={exportJson}
                          baseFilename="governance"
                          onError={(m) => setExportError(m)}
                        />
                        <Button appearance="default" onClick={() => void handleCopyExportJson()}>
                          {exportCopied ? 'Copied JSON' : 'Copy JSON'}
                        </Button>
                        <span style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                          Only .json works with the Bitbucket check.
                        </span>
                      </div>
                      <pre
                        style={{
                          margin: 0,
                          padding: token('space.150', '12px'),
                          borderRadius: token('radius.small', '4px'),
                          border: `1px solid ${token('color.border')}`,
                          background: token('elevation.surface.sunken'),
                          color: token('color.text'),
                          fontSize: '11px',
                          maxHeight: '320px',
                          overflow: 'auto',
                        }}
                      >
                        {exportJson}
                      </pre>
                    </>
                  )
                )}
              </div>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setShowExportModal(false)}>
                Close
              </Button>
            </ModalFooter>
          </ModalDialog>
        )}
      </ModalTransition>
    </div>
  );
}
