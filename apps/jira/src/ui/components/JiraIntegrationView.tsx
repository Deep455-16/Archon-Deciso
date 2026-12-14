import React, { useCallback, useEffect, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import { SHARED_STYLES, statusBadgeStyle, THEME } from '../theme/styles';

interface JiraProjectSummary {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly projectTypeKey?: string;
  readonly leadDisplayName?: string;
}

interface JiraIntegrationStatusResponse {
  readonly connected: boolean;
  readonly permissionsOk: boolean;
  readonly accountId: string;
  readonly displayName: string;
  readonly projects: readonly JiraProjectSummary[];
  readonly syncedGraphNodes: number;
  readonly syncedSubjects: number;
  readonly error: string | null;
  readonly errorCategory: string | null;
}

interface SyncResponse {
  readonly synced: boolean;
  readonly syncedAt: string;
  readonly projects: readonly JiraProjectSummary[];
  readonly componentsSyncedCount: number;
  readonly issuesEvaluatedCount: number;
  readonly evaluatedIssues: ReadonlyArray<{
    readonly issueKey: string;
    readonly projectKey?: string;
    readonly summary: string;
    readonly components: readonly string[];
    readonly status: string;
    readonly effectiveVerdict: string;
    readonly findingsCount: number;
  }>;
}

export function JiraIntegrationView({
  onSynced,
}: {
  readonly onSynced: () => void;
}) {
  const { invoke } = useForge();
  const [status, setStatus] = useState<JiraIntegrationStatusResponse | null>(null);
  const [syncResult, setSyncResult] = useState<SyncResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [jql, setJql] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = (await invoke('getJiraIntegrationStatus', {})) as JiraIntegrationStatusResponse;
      setStatus(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to query Jira integration status.');
    } finally {
      setLoading(false);
    }
  }, [invoke]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSync = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = (await invoke('syncJiraWorkspaceContext', {
        jql: jql.trim() || undefined,
        maxIssues: 20,
      })) as SyncResponse;
      setSyncResult(res);
      await loadStatus();
      onSynced();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Jira workspace sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
              Jira Native Integration
            </h2>
            {status && (
              <span
                style={{
                  ...SHARED_STYLES['badge'],
                  background: status.connected ? THEME.emeraldSoft : THEME.redSoft,
                  color: status.connected ? THEME.emeraldText : THEME.redText,
                }}
              >
                {status.connected
                  ? 'Authenticated Jira Cloud REST v3 Connected'
                  : `Disconnected (${status.errorCategory ?? 'error'})`}
              </span>
            )}
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Imports real Jira projects, project components, issue links, and recent tickets directly into your Connected Organisation graph and Gate A evaluator using your Atlassian permissions (`asUser()`).
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => void loadStatus()} disabled={loading} style={SHARED_STYLES['btnSecondary']}>
            {loading ? 'Checking...' : 'Check Connection'}
          </button>
          <button type="button" onClick={() => void handleSync()} disabled={syncing} style={SHARED_STYLES['btnPrimary']}>
            {syncing ? 'Syncing Jira...' : 'Sync Projects & Issues'}
          </button>
        </div>
      </div>

      {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}
      {status?.error && (
        <div style={SHARED_STYLES['errorBanner']}>
          Jira API Diagnostics ({status.errorCategory ?? 'api_error'}): {status.error}
        </div>
      )}

      {status && (
        <div className="ad-stat-4col" style={SHARED_STYLES['card']}>
          <div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
              {status.projects.length}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>Accessible Jira Projects</div>
          </div>
          <div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: THEME.accentText }}>
              {status.syncedGraphNodes}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>Org Graph Nodes (Non-Sample)</div>
          </div>
          <div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: THEME.cyanText }}>
              {status.syncedSubjects}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>Evaluated Org Subjects</div>
          </div>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
              {status.displayName}
            </div>
            <div style={{ fontSize: '11px', color: THEME.textMuted }}>Atlassian Actor ({status.accountId})</div>
          </div>
        </div>
      )}

      <div style={{ ...SHARED_STYLES['card'], display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
        <label htmlFor="jira-sync-jql" style={{ ...SHARED_STYLES['label'], margin: 0 }}>
          Custom JQL (optional):
        </label>
        <input
          id="jira-sync-jql"
          type="text"
          value={jql}
          onChange={(e) => setJql(e.target.value)}
          placeholder="e.g. project = ENGS ORDER BY updated DESC"
          style={{ ...SHARED_STYLES['input'], flex: 1, minWidth: '220px' }}
        />
      </div>

      {status && (
        <div style={SHARED_STYLES['card']}>
          <h3 style={{ margin: '0 0 10px', fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
            Connected Jira Projects ({status.projects.length})
          </h3>
          {status.projects.length === 0 ? (
            <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
              {status.connected
                ? 'No accessible projects returned by /rest/api/3/project/search.'
                : 'Connect to Jira inside an authenticated Atlassian Forge session to list accessible projects.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {status.projects.map((p) => (
                <div
                  key={p.key}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    minWidth: '180px',
                  }}
                >
                  <code style={SHARED_STYLES['code']}>{p.key}</code>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary, marginTop: '4px' }}>
                    {p.name}
                  </div>
                  {p.leadDisplayName && (
                    <div style={{ fontSize: '11px', color: THEME.textMuted }}>Lead: {p.leadDisplayName}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {syncResult && (
        <div style={SHARED_STYLES['card']}>
          <h3 style={{ margin: '0 0 10px', fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
            Synced &amp; Evaluated Issues ({syncResult.issuesEvaluatedCount} · Components Added: {syncResult.componentsSyncedCount})
          </h3>
          {syncResult.evaluatedIssues.length === 0 ? (
            <div style={{ fontSize: '12px', color: THEME.textSecondary }}>No issues matched JQL.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {syncResult.evaluatedIssues.map((iss) => (
                <div
                  key={iss.issueKey}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    fontSize: '12px',
                  }}
                >
                  <div>
                    <code style={SHARED_STYLES['code']}>{iss.issueKey}</code>{' '}
                    <strong style={{ color: THEME.textPrimary }}>{iss.summary}</strong>
                    {iss.components.length > 0 && (
                      <span style={{ color: THEME.textMuted }}> · Components: {iss.components.join(', ')}</span>
                    )}
                  </div>
                  <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(iss.effectiveVerdict) }}>
                    {iss.effectiveVerdict}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
