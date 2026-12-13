import React from 'react';
import { ReactFlow, Background, Controls } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

export function GraphVisualization({ graphData, onRefresh, loading, error }: any) {
  if (loading) return <p>Loading graph...</p>;
  if (error) return <p>Error loading graph: {error}</p>;
  const colors = ['#fff4e6', '#deebff', '#e3fcef', '#f4f5f7', '#eae6ff'];
  const types: string[] = [];
  const rows: number[] = [];
  const nodes = graphData.nodes.map((n: any) => {
    if (!types.includes(n.type)) types.push(n.type);
    const col = types.indexOf(n.type);
    rows[col] = (rows[col] ?? 0) + 1;
    return {
      id: n.id,
      position: { x: col * 260, y: (rows[col]! - 1) * 100 },
      data: { label: n.name + ' (' + n.type + ')' },
      style: { background: colors[col % colors.length], width: 200 },
    };
  });
  const edges = graphData.edges.map((e: any) => ({ id: e.id, source: e.source, target: e.target, label: e.type }));
  return (
    <div style={{ background: '#fff', padding: 16 }}>
      <h2>Decision Graph ({nodes.length} nodes, {edges.length} edges)</h2>
      <button onClick={onRefresh}>Refresh</button>
      <div style={{ width: '100%', height: 600 }}>
        <ReactFlow key={nodes.length + '-' + edges.length} defaultNodes={nodes} defaultEdges={edges} fitView>
          <Background />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}
