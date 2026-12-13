const fs = require('fs');
const out = {}, missing = [];
const read = f => out[f] ?? (out[f] = fs.readFileSync(f, 'utf8'));
function patch(f, find, to) {
  if (!find.test(read(f))) return missing.push(f + ' : ' + find.source.slice(0, 50));
  out[f] = out[f].replace(find, () => to);
}
const R = 'src/resolvers/index.ts', J = 'src/resolvers/jira-store.ts', M = 'manifest.yml';
const E = 'src/ui/components/ExceptionManager.tsx';

// Exceptions: connect the buttons and show errors
patch(E, /import React, \{ useState \} from 'react';/, "import React, { useState } from 'react';\nimport { invoke } from '@forge/bridge';");
for (let i = 0; i < 3; i++) patch(E, /await window\.__FORGE_INVOKE__\?\.\(/, 'await invoke(');
patch(E, /if \(!confirm\('Revoke this exception\?'\)\) return;/, '');
patch(E, /prompt\('Extend by how many days\?', '14'\)/, "'14'");
patch(E, /const \[showGrantModal, setShowGrantModal\] = useState\(false\);/, "const [showGrantModal, setShowGrantModal] = useState(false);\n  const [failure, setFailure] = useState('');");
for (let i = 0; i < 3; i++) patch(E, /alert\(('Failed)/, 'setFailure(' + "'Failed");
patch(E, /<form onSubmit/, "{failure && <p style={{ color: '#de350b' }}>{failure}</p>}\n          <form onSubmit");

// Demo-only approver, limited to SAMPLE decisions
patch(R, /const exception = await store\.grantExceptionResolver\(\{[\s\S]*?\}\);/, String.raw`const decision: any = store.getDecision(req.payload.decisionId);
  if (!decision?.title?.startsWith('[SAMPLE]')) throw new Error('Real decisions need a real approver (not built yet)');
  const exception = store.grantException({
    decisionId: req.payload.decisionId,
    subjectId: req.payload.subjectId.trim(),
    reason: req.payload.reason,
    requestedBy: req.payload.requestedBy,
    approvedBy: '@maya-chen',
    createdAtIso: new Date().toISOString(),
    expiresAtIso: new Date(Date.now() + Number(req.payload.maxDays) * 86400000).toISOString(),
  }).exception;`);

// Drift: completed tickets count as done
patch(J, /created: f\.created as string,/, "created: f.created as string,\n    done: f.status?.statusCategory?.key === 'done',");
patch(R, /status: 'open',\n    labels: issue\.labels,/, "status: issue.done ? 'done' : 'open',\n    labels: issue.labels,");

// Graph
out['src/ui/components/GraphVisualization.tsx'] = String.raw`import React from 'react';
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
`;

// Rovo: plain action functions
out['src/rovo/actions.ts'] = String.raw`import { loadStore, saveStore, fetchIssue } from '../resolvers/jira-store';

export async function askSearch(p: any) {
  const store: any = await loadStore();
  return { results: await store.searchDecisions(p.query, 5) };
}
export async function askDecision(p: any) {
  const store = await loadStore();
  return { decision: store.getDecision(p.decisionId) ?? 'Not found' };
}
export async function askTicket(p: any) {
  const store: any = await loadStore();
  const i = await fetchIssue(p.issueKey);
  const subject = { id: i.issueKey, kind: 'jira_issue', title: i.summary, description: i.description,
    status: i.done ? 'done' : 'open', labels: i.labels, componentNames: i.components,
    changedFiles: [], isSample: false, createdAt: i.created };
  const result = store.evaluateChangeGateA(subject, 'system:rovo', new Date().toISOString());
  await saveStore(store);
  return { verdict: result.overallVerdict, findings: result.findings };
}
`;
patch('src/index.ts', /$/, "\nexport { askSearch, askDecision, askTicket } from './rovo/actions';\n");

const input = (name, title) => '      inputs:\n        ' + name + ':\n          title: ' + title + '\n          type: string\n          required: true\n          description: ' + title + '\n';
const action = (key, name, fn, text, inp) => '    - key: ' + key + '\n      name: ' + name + '\n      function: ' + fn + '\n      description: ' + text + '\n      actionVerb: GET\n' + inp;
patch(M, /      prompt: \|[\s\S]*?\n  action:/, '      prompt: |\n        You are Archon-Deciso. Use your actions to look up engineering decisions and check Jira tickets against them.\n        Cite decision IDs. Say when no recorded decision applies. You cannot approve decisions or exceptions.\n      actions:\n        - ask-search\n        - ask-decision\n        - ask-ticket\n  action:');
patch(M, /  action:\n[\s\S]*?\n  trigger:/, '  action:\n'
  + action('ask-search', 'Search decisions', 'askSearch', 'Search recorded decisions', input('query', 'Search words'))
  + action('ask-decision', 'Get decision', 'askDecision', 'Get one decision by ID', input('decisionId', 'Decision ID'))
  + action('ask-ticket', 'Check ticket', 'askTicket', 'Check a Jira ticket against decisions', input('issueKey', 'Jira issue key'))
  + '  function:\n    - key: archonResolver\n      handler: index.handler\n'
  + ['askSearch', 'askDecision', 'askTicket'].map(f => '    - key: ' + f + '\n      handler: index.' + f + '\n').join('')
  + '    - key: driftCheckTrigger\n      handler: index.decisionDriftCheckTrigger\n  trigger:');

if (missing.length) { console.log('Nothing changed. Not found:\n' + missing.join('\n')); process.exit(1); }
for (const [f, text] of Object.entries(out)) {
  if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak');
  fs.writeFileSync(f, text);
}
console.log('Patched OK');
