import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import { GateAResults } from '../components/GateAResults';
import { IssueContext } from '../components/IssueContext';
import { SHARED_STYLES, THEME } from '../theme/styles';
import { ThemeToggle } from '../theme/ThemeContext';

export function IssuePanelApp() {
  const { invoke, loading, error } = useForge();
  const [issueKey, setIssueKey] = useState<string>('');
  const [evaluation, setEvaluation] = useState<unknown | null>(null);
  const [context, setContext] = useState<unknown | null>(null);
  const [rovoEnabled, setRovoEnabled] = useState<boolean | null>(null);

  const evaluateIssue = useCallback(
    async (key: string) => {
      try {
        const result = await invoke('evaluateIssueGateA', { issueKey: key });
        setEvaluation(result);
      } catch (err) {
        console.error('Gate A evaluation failed:', err);
      }
    },
    [invoke],
  );

  const loadContext = useCallback(
    async (key: string) => {
      try {
        const result = await invoke('getIssueContext', { issueKey: key });
        setContext(result);
      } catch (err) {
        console.error('Failed to load issue context:', err);
      }
    },
    [invoke],
  );

  useEffect(() => {
    invoke('getCurrentIssueKey', {})
      .then((key: unknown) => {
        if (key && typeof key === 'string') {
          setIssueKey(key);
          void evaluateIssue(key);
          void loadContext(key);
        }
      })
      .catch(() => {
        // Handled cleanly in empty state below
      });

    rovo
      .isEnabled()
      .then((enabled) => setRovoEnabled(Boolean(enabled)))
      .catch(() => setRovoEnabled(false));
  }, [invoke, evaluateIssue, loadContext]);

  if (!issueKey) {
    return (
      <div
        style={{
          minHeight: '140px',
          background: THEME.bgCanvas,
          color: THEME.textSecondary,
          padding: '24px',
          textAlign: 'center',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif',
        }}
      >
        Loading Jira issue context...
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '160px',
        background: THEME.bgCanvas,
        color: THEME.textPrimary,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif',
      }}
    >
      <header
        style={{
          padding: '12px 16px',
          borderBottom: `1px solid ${THEME.border}`,
          background: THEME.bgRail,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '5px',
              background: 'linear-gradient(135deg, #6366F1 0%, #06B6D4 100%)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '10px',
              fontWeight: 800,
              color: '#FFFFFF',
            }}
          >
            AD
          </span>
          <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
            Archon-Deciso: Decision Intelligence
          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ThemeToggle compact />
          <span style={SHARED_STYLES['code']}>{issueKey}</span>
        </div>
      </header>

      <main style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <IssueContext
          context={context}
          loading={loading['getIssueContext'] ?? false}
          error={error['getIssueContext'] ?? null}
        />
        <GateAResults
          evaluation={evaluation}
          loading={loading['evaluateIssueGateA'] ?? false}
          error={error['evaluateIssueGateA'] ?? null}
          rovoEnabled={rovoEnabled}
          onReEvaluate={() => void evaluateIssue(issueKey)}
        />
      </main>
    </div>
  );
}
