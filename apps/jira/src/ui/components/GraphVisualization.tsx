import React, { useMemo, useState } from 'react';
import { ReactFlow, Background, Controls } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiDecision,
  type UiGraphData,
} from '../theme/styles';
import { useTheme } from '../theme/ThemeContext';

interface GraphVisualizationProps {
  readonly graphData: UiGraphData;
  readonly decisions: readonly UiDecision[];
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onRefresh: () => void;
  readonly loading: boolean;
  readonly error: string | null;
}

interface PreviewImpactResult {
  readonly evaluation: {
    readonly overallVerdict: string;
    readonly effectiveVerdict: string;
    readonly classifications: Array<{
      readonly verdict: string;
      readonly decisionId: string;
      readonly decisionTitle: string;
      readonly graphPath?: string;
      readonly explanation: string;
    }>;
  };
  readonly downstreamDependents: Array<{
    readonly serviceId: string;
    readonly serviceName: string;
    readonly dependentCount: number;
  }>;
}

const NODE_COLORS: Record<string, { bg: string; border: string; text: string }> = {
  decision: { bg: '#1E1B4B', border: '#818CF8', text: '#E0E7FF' },
  service: { bg: '#0C2438', border: '#06B6D4', text: '#CFFAFE' },
  component: { bg: '#0D2B24', border: '#10B981', text: '#D1FAE5' },
  repo: { bg: '#1F2430', border: '#6B7280', text: '#E5E7EB' },
  package: { bg: '#2B1F0E', border: '#F59E0B', text: '#FEF3C7' },
};

export function GraphVisualization({
  graphData,
  decisions,
  onOpenDecision,
  onRefresh,
  loading,
  error,
}: GraphVisualizationProps) {
  const { invoke } = useForge();
  const { theme } = useTheme();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [blastTitle, setBlastTitle] = useState('');
  const [blastDiff, setBlastDiff] = useState('');
  const [blastResult, setBlastResult] = useState<PreviewImpactResult | null>(null);
  const [blastLoading, setBlastLoading] = useState(false);

  const hotServices = useMemo(
    () =>
      [...graphData.nodes]
        .filter((n) => n.type === 'service' || n.type === 'component')
        .sort((a, b) => (b.dependentCount ?? 0) - (a.dependentCount ?? 0)),
    [graphData.nodes],
  );

  const selectedNode = useMemo(
    () => graphData.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graphData.nodes, selectedNodeId],
  );

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graphData.edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id,
    );
  }, [graphData.edges, selectedNode]);

  const flowElements = useMemo(() => {
    const types: string[] = [];
    const rows: number[] = [];
    const rfNodes = graphData.nodes.map((n) => {
      if (!types.includes(n.type)) types.push(n.type);
      const col = types.indexOf(n.type);
      rows[col] = (rows[col] ?? 0) + 1;
      const palette = NODE_COLORS[n.type] ?? { bg: THEME.bgSurfaceElevated, border: THEME.borderStrong, text: THEME.textPrimary };
      const isSelected = n.id === selectedNodeId;
      return {
        id: n.id,
        position: { x: col * 265, y: ((rows[col] ?? 1) - 1) * 100 },
        data: { label: `${n.name} (${n.type})` },
        style: {
          background: palette.bg,
          color: palette.text,
          border: `2px solid ${isSelected ? '#FFFFFF' : palette.border}`,
          borderRadius: '8px',
          padding: '8px 10px',
          fontSize: '12px',
          fontWeight: 600,
          width: 215,
        },
      };
    });

    const rfEdges = graphData.edges.map((e) => {
      const highlighted =
        selectedNodeId !== null &&
        (e.source === selectedNodeId || e.target === selectedNodeId);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.type,
        animated: highlighted,
        style: {
          stroke: highlighted ? '#818CF8' : '#4B5563',
          strokeWidth: highlighted ? 2.5 : 1.5,
        },
        labelStyle: { fill: '#9CA3AF', fontSize: 10 },
      };
    });

    return { rfNodes, rfEdges };
  }, [graphData, selectedNodeId]);

  const handleBlast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blastTitle.trim() && !blastDiff.trim()) return;
    setBlastLoading(true);
    try {
      const res = (await invoke('previewChangeImpact', {
        title: blastTitle.trim() || 'Proposed Diff Impact',
        componentNames: selectedNode ? [selectedNode.name] : [],
        unifiedDiff: blastDiff.trim() || undefined,
      })) as PreviewImpactResult;
      setBlastResult(res);
    } finally {
      setBlastLoading(false);
    }
  };

  if (loading && graphData.nodes.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], padding: '48px', textAlign: 'center', color: THEME.textSecondary }}>
        Loading relationship graph...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <p style={{ margin: '0 0 8px' }}>Error loading graph: {error}</p>
        <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="ad-responsive-graph">
      {/* Left Rail: Stats & Load-Bearing Services */}
      <aside style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '11px', color: THEME.textMuted, textTransform: 'uppercase', marginBottom: '8px' }}>
            Topology Stats
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
            <span style={{ color: THEME.textSecondary }}>Nodes</span>
            <strong style={{ color: THEME.textPrimary }}>{graphData.nodes.length}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
            <span style={{ color: THEME.textSecondary }}>Typed Edges</span>
            <strong style={{ color: THEME.textPrimary }}>{graphData.edges.length}</strong>
          </div>
        </div>

        <div style={{ ...SHARED_STYLES['card'], flex: 1 }}>
          <div style={{ fontSize: '11px', color: THEME.textMuted, textTransform: 'uppercase', marginBottom: '8px' }}>
            Load-Bearing Services
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {hotServices.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => setSelectedNodeId(svc.id)}
                style={{
                  textAlign: 'left',
                  padding: '7px 9px',
                  borderRadius: '7px',
                  border: `1px solid ${selectedNodeId === svc.id ? THEME.borderAccent : THEME.border}`,
                  background: selectedNodeId === svc.id ? THEME.accentSoft : THEME.bgInput,
                  color: THEME.textPrimary,
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {svc.name}
                </span>
                <span style={{ color: THEME.cyan, fontWeight: 600 }}>
                  {svc.dependentCount ?? 0} dep
                </span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Center Interactive Graph */}
      <section style={{ ...SHARED_STYLES['card'], padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: THEME.textPrimary }}>
              Engineering Impact Explorer
            </h2>
            <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
              Click any service, package, or decision node to inspect direct and transitive governance paths.
            </div>
          </div>
          <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
            Refresh
          </button>
        </div>

        <div
          style={{
            width: '100%',
            height: 540,
            borderRadius: '9px',
            background: THEME.bgCanvas,
            border: `1px solid ${THEME.border}`,
          }}
        >
          <ReactFlow
            key={`${flowElements.rfNodes.length}-${flowElements.rfEdges.length}`}
            defaultNodes={flowElements.rfNodes}
            defaultEdges={flowElements.rfEdges}
            onNodeClick={(_evt: unknown, node: { id: string }) => setSelectedNodeId(node.id)}
            fitView
          >
            <Background color={theme === 'light' ? '#CBD5E1' : '#1F2937'} gap={18} />
            <Controls />
          </ReactFlow>
        </div>
      </section>

      {/* Right Rail: Context Inspector + Diff Blast */}
      <aside style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary, marginBottom: '8px' }}>
            {selectedNode ? `Selected: ${selectedNode.name}` : 'Select a Node'}
          </div>
          {!selectedNode ? (
            <div style={{ fontSize: '12px', color: THEME.textMuted }}>
              Click a service or decision in the graph or left rail to inspect governing relationships.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
              <div>
                <span style={{ ...SHARED_STYLES['code'], marginRight: '6px' }}>{selectedNode.type}</span>
                {selectedNode.type === 'decision' && (
                  <button
                    type="button"
                    onClick={() => onOpenDecision(selectedNode.id)}
                    style={{ ...SHARED_STYLES['btnSecondary'], padding: '3px 8px', fontSize: '11px' }}
                  >
                    Open Decision
                  </button>
                )}
              </div>
              {connectedEdges.map((edge) => {
                const isGov = edge.type === 'governed_by';
                const dec = isGov ? decisions.find((d) => d.id === edge.target) : undefined;
                return (
                  <div
                    key={edge.id}
                    style={{
                      padding: '7px 9px',
                      borderRadius: '7px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.border}`,
                    }}
                  >
                    <div style={{ color: THEME.accentText, fontWeight: 600 }}>{edge.type}</div>
                    <div style={{ color: THEME.textSecondary }}>
                      {edge.source} → {edge.target}
                    </div>
                    {dec && (
                      <div style={{ color: THEME.textPrimary, marginTop: '3px' }}>{dec.title}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Blast a Change / Diff */}
        <form onSubmit={handleBlast} style={{ ...SHARED_STYLES['card'], display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textPrimary }}>
            Blast a Change / Unified Diff
          </div>
          <input
            type="text"
            value={blastTitle}
            onChange={(e) => setBlastTitle(e.target.value)}
            placeholder="e.g., Introduce Redis cache in checkout"
            style={SHARED_STYLES['input']}
          />
          <textarea
            rows={4}
            value={blastDiff}
            onChange={(e) => setBlastDiff(e.target.value)}
            placeholder="Optional unified diff (package.json or file paths)..."
            style={{ ...SHARED_STYLES['input'], fontFamily: 'monospace', fontSize: '11px' }}
          />
          <button type="submit" disabled={blastLoading} style={SHARED_STYLES['btnPrimary']}>
            {blastLoading ? 'Evaluating...' : 'Analyze Impact'}
          </button>

          {blastResult && (
            <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: THEME.textSecondary }}>Verdict:</span>
                <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(blastResult.evaluation.effectiveVerdict) }}>
                  {blastResult.evaluation.effectiveVerdict}
                </span>
              </div>
              {blastResult.evaluation.classifications.map((c, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '7px 9px',
                    borderRadius: '7px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    fontSize: '11px',
                  }}
                >
                  <strong style={{ color: THEME.textPrimary }}>{c.decisionId}</strong>:{' '}
                  <span style={{ color: THEME.textSecondary }}>{c.explanation}</span>
                </div>
              ))}
            </div>
          )}
        </form>
      </aside>
    </div>
  );
}
