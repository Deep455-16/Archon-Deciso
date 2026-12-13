import React, { useState, useEffect } from 'react';
import { DecisionRegistry } from '../components/DecisionRegistry';
import { GraphVisualization } from '../components/GraphVisualization';
import { DriftDashboard } from '../components/DriftDashboard';
import { ExceptionManager } from '../components/ExceptionManager';
import { WhatIfSimulator } from '../components/WhatIfSimulator';
import { useForge } from '../../hooks/ForgeProvider';

export function App() {
  const { invoke, loading, error } = useForge();
  const [activeTab, setActiveTab] = useState<'registry' | 'graph' | 'drift' | 'exceptions' | 'whatif'>('registry');
  const [decisions, setDecisions] = useState<unknown[]>([]);
  const [graphData, setGraphData] = useState<{ nodes: unknown[]; edges: unknown[] }>({ nodes: [], edges: [] });
  const [driftRecords, setDriftRecords] = useState<unknown[]>([]);
  const [exceptions, setExceptions] = useState<unknown[]>([]);

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    try {
      const [decisionsResult, graphResult, driftResult, exceptionsResult] = await Promise.all([
        invoke('getDecisions', {}),
        invoke('getGraph', {}),
        invoke('getDriftRecords', {}),
        invoke('getExceptions', {}),
      ]);
      setDecisions(decisionsResult as unknown[]);
      setGraphData(graphResult as { nodes: unknown[]; edges: unknown[] });
      setDriftRecords(driftResult as unknown[]);
      setExceptions(exceptionsResult as unknown[]);
    } catch (err) {
      console.error('Failed to load initial data:', err);
    }
  };

  const tabs = [
    { id: 'registry', label: 'Decision Registry', icon: '📋' },
    { id: 'graph', label: 'Decision Graph', icon: '🕸️' },
    { id: 'drift', label: 'Drift Dashboard', icon: '⚠️' },
    { id: 'exceptions', label: 'Exceptions', icon: '⏱️' },
    { id: 'whatif', label: 'What-If Simulator', icon: '🔮' },
  ];

  return (
    <div style={styles['container']}>
      <header style={styles['header']}>
        <h1 style={styles['title']}>Archon-Deciso Decision Intelligence</h1>
        <nav style={styles['tabs']}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              style={{
                ...styles['tab'],
                ...(activeTab === tab.id ? styles['tabActive'] : {}),
              }}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
            >
              <span>{tab.icon}</span> {tab.label}
            </button>
          ))}
        </nav>
      </header>
      <main style={styles['main']}>
        {activeTab === 'registry' && (
          <DecisionRegistry
            decisions={decisions}
            onRefresh={loadInitialData}
            loading={loading['getDecisions'] ?? false}
            error={error['getDecisions'] ?? null}
          />
        )}
        {activeTab === 'graph' && (
          <GraphVisualization
            graphData={graphData}
            onRefresh={loadInitialData}
            loading={loading['getGraph'] ?? false}
            error={error['getGraph'] ?? null}
          />
        )}
        {activeTab === 'drift' && (
          <DriftDashboard
            driftRecords={driftRecords}
            onRefresh={loadInitialData}
            loading={loading['getDriftRecords'] ?? false}
            error={error['getDriftRecords'] ?? null}
          />
        )}
        {activeTab === 'exceptions' && (
          <ExceptionManager
            exceptions={exceptions}
            decisions={decisions}
            onRefresh={loadInitialData}
            loading={loading['getExceptions'] ?? false}
            error={error['getExceptions'] ?? null}
          />
        )}
        {activeTab === 'whatif' && (
          <WhatIfSimulator
            decisions={decisions}
            graphData={graphData}
            onRefresh={loadInitialData}
            loading={loading['simulateWhatIf'] ?? false}
            error={error['simulateWhatIf'] ?? null}
          />
        )}
      </main>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: '#f4f5f7',
  },
  header: {
    padding: '16px 24px',
    background: '#ffffff',
    borderBottom: '1px solid #dfe1e6',
  },
  title: {
    margin: '0 0 16px 0',
    fontSize: '24px',
    fontWeight: 600,
    color: '#172b4d',
  },
  tabs: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
  },
  tab: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 16px',
    border: '1px solid #dfe1e6',
    borderRadius: '4px',
    background: '#ffffff',
    color: '#42526e',
    fontSize: '14px',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  tabActive: {
    background: '#0052cc',
    borderColor: '#0052cc',
    color: '#ffffff',
  },
  main: {
    flex: 1,
    padding: '24px',
    overflow: 'auto',
  },
};