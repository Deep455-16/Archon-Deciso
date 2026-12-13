import React, { useState, useEffect } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import { GateAResults } from '../components/GateAResults';
import { IssueContext } from '../components/IssueContext';

export function IssuePanelApp() {
  const { invoke, loading, error } = useForge();
  const [issueKey, setIssueKey] = useState<string>('');
  const [evaluation, setEvaluation] = useState<unknown | null>(null);
  const [context, setContext] = useState<unknown | null>(null);

  useEffect(() => {
    // Get the current issue key from the context
    invoke('getCurrentIssueKey', {}).then((key: unknown) => {
      if (key && typeof key === 'string') {
        setIssueKey(key);
        evaluateIssue(key);
        loadContext(key);
      }
    }).catch(() => {
      // Fallback: try to get from URL or use a default
    });
  }, []);

  const evaluateIssue = async (key: string) => {
    try {
      const result = await invoke('evaluateIssueGateA', { issueKey: key });
      setEvaluation(result);
    } catch (err) {
      console.error('Gate A evaluation failed:', err);
    }
  };

  const loadContext = async (key: string) => {
    try {
      const result = await invoke('getIssueContext', { issueKey: key });
      setContext(result);
    } catch (err) {
      console.error('Failed to load issue context:', err);
    }
  };

  if (!issueKey) {
    return (
      <div style={styles['container']}>
        <div style={styles['loading']}>Loading issue context...</div>
      </div>
    );
  }

  return (
    <div style={styles['container']}>
      <header style={styles['header']}>
        <h2 style={styles['title']}>Archon-Deciso: Change Analysis</h2>
        <span style={styles['issueKey']}>{issueKey}</span>
      </header>
      <main style={styles['main']}>
        <IssueContext context={context} loading={loading['getIssueContext'] ?? false} error={error['getIssueContext'] ?? null} />
        <GateAResults
          evaluation={evaluation}
          loading={loading['evaluateIssueGateA'] ?? false}
          error={error['evaluateIssueGateA'] ?? null}
          onReEvaluate={() => evaluateIssue(issueKey)}
        />
      </main>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    minHeight: '120px',
    display: 'flex',
    flexDirection: 'column',
    background: '#ffffff',
  },
  header: {
    padding: '12px 16px',
    borderBottom: '1px solid #dfe1e6',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    background: '#ffffff',
  },
  title: {
    margin: 0,
    fontSize: '16px',
    fontWeight: 600,
    color: '#172b4d',
  },
  issueKey: {
    fontSize: '12px',
    color: '#6b778c',
    background: '#f4f5f7',
    padding: '2px 8px',
    borderRadius: '3px',
    fontFamily: 'monospace',
  },
  main: {
    flex: 1,
    overflow: 'auto',
    padding: '16px',
  },
  loading: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '120px',
    color: '#6b778c',
  },
};