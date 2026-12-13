import React, { useState } from 'react';
import { invoke, rovo } from '@forge/bridge';

interface WhatIfResult {
  proposal: {
    decisionId: string;
    action: 'introduce' | 'remove' | 'modify';
    summary: string;
  };
  affectedNodes: Array<{
    nodeId: string;
    nodeType: string;
    nodeName: string;
    impact: 'HIGH' | 'MEDIUM' | 'LOW';
    reason: string;
    paths: string[][];
  }>;
  blastRadius: {
    totalNodes: number;
    highImpact: number;
    mediumImpact: number;
    lowImpact: number;
    maxDepth: number;
  };
  violations: Array<{
    decisionId: string;
    constraintId: string;
    severity: 'CONFIRMED_VIOLATION' | 'POTENTIAL_CONFLICT';
    explanation: string;
  }>;
}

interface WhatIfSimulatorProps {
  decisions: unknown[];
  graphData: { nodes: unknown[]; edges: unknown[] };
  onRefresh: () => void;
  loading: boolean;
  error: string | null;
}

export function WhatIfSimulator({ decisions, graphData, onRefresh, loading, error }: WhatIfSimulatorProps) {
  const [proposal, setProposal] = useState({
    decisionId: '',
    action: 'remove' as 'introduce' | 'remove' | 'modify',
    summary: '',
  });
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const decisionList = decisions as Array<{ id: string; title: string }>;
  const nodeList = graphData.nodes as Array<{ id: string; type: string; name: string }>;

  const handleSimulate = async () => {
    setSimError(null);
    try {
      const res = await invoke('simulateWhatIf', { proposal });
      if (res) {
        setResult(res as WhatIfResult);
      }
    } catch (err) {
      console.error('What-if simulation failed:', err);
      setSimError('Simulation failed: ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
  };

  if (loading) {
    return <div style={styles['loading']}>Loading what-if simulator...</div>;
  }

  if (error) {
    return (
      <div style={styles['error']}>
        <p>Error: {error}</p>
        <button onClick={onRefresh} style={styles['button']}>Retry</button>
      </div>
    );
  }

  return (
    <div style={styles['container']}>
      <div style={styles['toolbar']}>
        <h2 style={styles['sectionTitle']}>What-If Simulator</h2>
      </div>

      <div style={styles['formSection']}>
        <h3 style={styles['subTitle']}>Propose a Decision Change</h3>
        {simError && <div style={styles['formError']}>{simError}</div>}
        <form onSubmit={e => { e.preventDefault(); handleSimulate(); }} style={styles['form']}>
          <div style={styles['formRow']}>
            <FormField label="Decision" required>
              <select
                value={proposal.decisionId}
                onChange={e => setProposal({ ...proposal, decisionId: e.target.value })}
                style={styles['select']}
              >
                <option value="">Select decision...</option>
                {decisionList.map(d => (
                  <option key={d.id} value={d.id}>{d.id} — {d.title}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Action" required>
              <select
                value={proposal.action}
                onChange={e => setProposal({ ...proposal, action: e.target.value as 'introduce' | 'remove' | 'modify' })}
                style={styles['select']}
              >
                <option value="remove">Remove (reverse decision)</option>
              </select>
            </FormField>
          </div>
          <FormField label="Summary" required>
            <textarea
              value={proposal.summary}
              onChange={e => setProposal({ ...proposal, summary: e.target.value })}
              placeholder="Describe the proposed change..."
              rows={3}
              style={styles['textarea']}
            />
          </FormField>
          <div style={styles['formActions']}>
            <button type="submit" style={styles['buttonPrimary']} disabled={!proposal.decisionId || !proposal.summary.trim()}>
              Simulate Blast Radius
            </button>
          </div>
        </form>
      </div>

      <button type="button" disabled={!proposal.decisionId} style={{ margin: 16 }}
        onClick={() => rovo.open({ type: 'forge', agentName: 'Archon-Deciso Agent', agentKey: 'archon-deciso-rovo',
          prompt: 'Run a what-if for removing decision ' + proposal.decisionId + '. Explain which tickets change verdict and the risks. My note: ' + proposal.summary })}>
        Ask Rovo about removing this decision
      </button>
      {result && (
        <div style={styles['resultSection']}>
          <h3 style={styles['subTitle']}>Simulation Results</h3>
          <p>
            {(result as any).flippedCount} of {(result as any).totalSubjectsChecked} open ticket(s) would change verdict.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
            {JSON.stringify((result as any).flips, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

function AffectedTab({ title, nodes, color }: { title: string; nodes: WhatIfResult['affectedNodes']; color: string }) {
  return (
    <div style={styles['affectedTab']}>
      <div style={{ ...styles['affectedTabTitle'], borderLeft: `4px solid ${color}` }}>{title}</div>
      {nodes.length === 0 ? (
        <div style={styles['emptyState']}>No nodes with this impact level</div>
      ) : (
        <div style={styles['affectedList']}>
          {nodes.map((node, i) => (
            <div key={i} style={styles['affectedItem']}>
              <div style={styles['affectedMain']}>
                <div style={styles['affectedNodeId']}><code>{node.nodeId}</code></div>
                <div style={styles['affectedNodeInfo']}>
                  <span style={{ ...styles['nodeTypeBadge'], background: getTypeColor(node.nodeType) }}>{node.nodeType}</span>
                  <span>{node.nodeName}</span>
                </div>
              </div>
              <div style={styles['affectedReason']}>{node.reason}</div>
              {node.paths.length > 0 && (
                <div style={styles['affectedPaths']}>
                  <strong>Paths:</strong>
                  {node.paths.map((path, pi) => (
                    <div key={pi} style={styles['pathItem']}>
                      {path.map((p, pj) => (
                        <React.Fragment key={pj}>
                          <code>{p}</code>
                          {pj < path.length - 1 && <span style={styles['pathArrow']}> → </span>}
                        </React.Fragment>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatBox({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div style={styles['statBox']}>
      <div style={{ ...styles['statBoxValue'], color }}>{value}</div>
      <div style={styles['statBoxLabel']}>{label}</div>
    </div>
  );
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div style={styles['formField']}>
      <label style={styles['formLabel']}>{label} {required && <span style={styles['required']}>*</span>}</label>
      {children}
    </div>
  );
}

function getViolationStyle(severity: string): React.CSSProperties {
  const styles: Record<string, React.CSSProperties> = {
    CONFIRMED_VIOLATION: { background: '#ffebe6', color: '#de350b' },
    POTENTIAL_CONFLICT: { background: '#fff4e6', color: '#b14c00' },
  };
  return styles[severity] || { background: '#f4f5f7', color: '#42526e' };
}

function getTypeColor(type: string): string {
  const colors: Record<string, string> = {
    decision: '#fff4e6',
    service: '#deebff',
    component: '#e3fcef',
    repo: '#f4f5f7',
    package: '#fafafa',
  };
  return colors[type] || '#f4f5f7';
}

const styles: Record<string, React.CSSProperties> = {
  container: { background: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 2px rgba(9,30,66,0.1)', overflow: 'hidden' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  sectionTitle: { margin: 0, fontSize: '18px', fontWeight: 600, color: '#172b4d' },
  subTitle: { margin: '0 0 16px 0', fontSize: '14px', fontWeight: 600, color: '#42526e' },
  formSection: { padding: '16px 24px', borderBottom: '1px solid #dfe1e6' },
  form: { display: 'flex', flexDirection: 'column', gap: '16px' },
  formRow: { display: 'flex', gap: '16px', flexWrap: 'wrap' },
  formField: { display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minWidth: '200px' },
  formLabel: { fontSize: '13px', fontWeight: 500, color: '#172b4d' },
  required: { color: '#de350b' },
  select: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%' },
  textarea: { padding: '8px 12px', border: '1px solid #dfe1e6', borderRadius: '4px', fontSize: '14px', width: '100%', fontFamily: 'inherit', resize: 'vertical' },
  formActions: { display: 'flex', justifyContent: 'flex-end' },
  buttonPrimary: { padding: '10px 20px', background: '#0052cc', color: '#ffffff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 },
  resultSection: { padding: '16px 24px' },
  blastRadiusCard: { background: '#fafafa', border: '1px solid #dfe1e6', borderRadius: '8px', padding: '16px', marginBottom: '24px' },
  blastRadiusHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' },
  blastRadiusTitle: { fontSize: '16px', fontWeight: 600, color: '#172b4d' },
  blastRadiusSubtitle: { fontSize: '13px', color: '#42526e', marginTop: '4px' },
  blastRadiusStats: { display: 'flex', gap: '16px', flexWrap: 'wrap' },
  statBox: { textAlign: 'center', minWidth: '80px' },
  statBoxValue: { fontSize: '24px', fontWeight: 700, lineHeight: 1 },
  statBoxLabel: { fontSize: '11px', color: '#6b778c', marginTop: '4px' },
  violationsSection: { marginBottom: '24px' },
  violationsList: { display: 'flex', flexDirection: 'column', gap: '12px' },
  violationCard: { border: '1px solid #ff8f73', borderRadius: '8px', padding: '16px', background: '#fffafa' },
  violationHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  violationBadge: { padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 500 },
  violationDetail: { fontSize: '12px', color: '#42526e', lineHeight: 1.8 },
  affectedSection: {},
  affectedTabs: { display: 'flex', flexDirection: 'column', gap: '16px' },
  affectedTab: { border: '1px solid #dfe1e6', borderRadius: '8px', overflow: 'hidden' },
  affectedTabTitle: { padding: '12px 16px', fontSize: '13px', fontWeight: 600, color: '#172b4d', background: '#fafafa', borderBottom: '1px solid #dfe1e6' },
  affectedList: { padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' },
  affectedItem: { border: '1px solid #dfe1e6', borderRadius: '6px', padding: '12px', background: '#ffffff' },
  affectedMain: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' },
  affectedNodeId: { fontSize: '13px', fontWeight: 600, color: '#172b4d' },
  affectedNodeInfo: { display: 'flex', alignItems: 'center', gap: '8px' },
  nodeTypeBadge: { padding: '1px 6px', borderRadius: '3px', fontSize: '10px', fontWeight: 500, color: '#42526e' },
  affectedReason: { fontSize: '12px', color: '#42526e', marginBottom: '8px' },
  affectedPaths: { fontSize: '11px', color: '#6b778c' },
  pathItem: { display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px', flexWrap: 'wrap' },
  pathArrow: { color: '#999' },
  emptyState: { padding: '16px', textAlign: 'center', color: '#6b778c' },
  loading: { padding: '48px', textAlign: 'center', color: '#6b778c' },
  error: { padding: '24px', color: '#de350b', background: '#ffebe6', borderRadius: '8px', margin: '16px' },
  formError: { color: '#de350b', fontSize: '12px', background: '#ffebe6', padding: '8px 12px', borderRadius: '4px', marginBottom: '16px' },
};