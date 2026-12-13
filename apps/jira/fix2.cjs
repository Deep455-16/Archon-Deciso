const fs = require('fs');
const R = 'src/resolvers/index.ts';
const W = 'src/ui/components/WhatIfSimulator.tsx';
const files = { [R]: fs.readFileSync(R, 'utf8'), [W]: fs.readFileSync(W, 'utf8') };
const missing = [];
function patch(file, find, replace) {
  if (!find.test(files[file])) return missing.push(file + '  ' + find.source.slice(0, 60));
  files[file] = files[file].replace(find, () => replace);
}

const helper = `import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import { GovernanceEngineStore } from '@decision-intelligence/engine';

const SIZE = 60000; // stay under the per-value storage limit

export async function loadStore(): Promise<GovernanceEngineStore> {
  const count = (await kvs.get('state:count')) as number | undefined;
  if (!count) {
    const fresh = new GovernanceEngineStore();
    fresh.loadSampleData('system:seed', new Date().toISOString());
    await saveStore(fresh);
    return fresh;
  }
  let json = '';
  for (let i = 0; i < count; i++) json += (await kvs.get('state:' + i)) as string;
  return new GovernanceEngineStore(JSON.parse(json));
}

export async function saveStore(store: GovernanceEngineStore): Promise<void> {
  const json = JSON.stringify(store.exportSnapshot());
  const count = Math.ceil(json.length / SIZE);
  for (let i = 0; i < count; i++) await kvs.set('state:' + i, json.slice(i * SIZE, (i + 1) * SIZE));
  await kvs.set('state:count', count);
}

function toText(node: any): string {
  if (!node) return '';
  if (node.text) return node.text;
  return (node.content ?? []).map(toText).join(' ');
}

export async function fetchIssue(key: string) {
  const res = await api.asUser().requestJira(
    route\`/rest/api/3/issue/\${key}?fields=summary,description,issuetype,status,assignee,labels,components,created\`,
  );
  if (!res.ok) throw new Error('Jira returned ' + res.status + ' for ' + key);
  const f: any = ((await res.json()) as any).fields;
  return {
    issueKey: key,
    summary: f.summary as string,
    description: toText(f.description),
    issueType: f.issuetype?.name ?? '',
    status: f.status?.name ?? '',
    assignee: f.assignee?.displayName ?? 'Unassigned',
    labels: (f.labels ?? []) as string[],
    components: (f.components ?? []).map((c: any) => c.name as string),
    changedFiles: [] as string[],
    linkedPRs: [] as string[],
    created: f.created as string,
  };
}
`;

patch(R, /\/\/ Initialize the engine store[\s\S]*?return engineStore;\n\}/,
`// Engine state is loaded from Forge storage on each invocation
let engineStore: GovernanceEngineStore | null = null;
let ledgerAtLoad = 0;

async function getEngineStore(): Promise<GovernanceEngineStore> {
  if (!engineStore) {
    engineStore = await loadStore();
    ledgerAtLoad = engineStore.listLedger().length;
  }
  return engineStore;
}`);

patch(R, /import \{ GovernanceEngineStore \} from '@decision-intelligence\/engine';/,
`import { GovernanceEngineStore } from '@decision-intelligence/engine';
import { loadStore, saveStore, fetchIssue } from './jira-store';`);

patch(R, /resolver\.define<\{ issueKey: string \}, any>\('evaluateIssueGateA'[\s\S]*?\n\}\);/,
`resolver.define<{ issueKey: string }, any>('evaluateIssueGateA', async (req: Request<{ issueKey: string }>) => {
  const store = await getEngineStore();
  const issue = await fetchIssue(req.payload.issueKey);
  const subject: any = {
    id: issue.issueKey,
    kind: 'jira_issue',
    title: issue.summary,
    description: issue.description,
    status: 'open',
    labels: issue.labels,
    componentNames: issue.components,
    changedFiles: [],
    isSample: false,
    createdAt: issue.created,
  };
  const result: any = store.evaluateChangeGateA(subject, 'system:issue-panel', new Date().toISOString());
  return {
    subjectId: issue.issueKey,
    subjectType: 'issue',
    overallVerdict: result.overallVerdict,
    classifications: result.findings.map((f: any) => ({
      verdict: f.verdict,
      decisionId: f.decisionId,
      decisionTitle: store.getDecision(f.decisionId)?.title ?? '',
      constraintIds: f.matchedConstraintId ? [f.matchedConstraintId] : [],
      explanation: f.quotedEvidence || f.detectedIntent || '',
      evidence: [],
    })),
    deterministicChecks: [],
    retrievalResults: [],
  };
});`);

patch(R, /resolver\.define<\{ issueKey: string \}, any>\('getIssueContext'[\s\S]*?\n\}\);/,
`resolver.define<{ issueKey: string }, any>('getIssueContext', async (req: Request<{ issueKey: string }>) => {
  return fetchIssue(req.payload.issueKey);
});`);

patch(R, /export const handler = resolver\.getDefinitions\(\);/,
`const definitions: any = resolver.getDefinitions();

export const handler = async (...args: any[]) => {
  engineStore = null;
  const response = await definitions(...args);
  const used = engineStore as GovernanceEngineStore | null;
  if (used && used.listLedger().length !== ledgerAtLoad) await saveStore(used);
  return response;
};`);

patch(W, /import React, \{ useState \} from 'react';/,
`import React, { useState } from 'react';
import { invoke } from '@forge/bridge';`);
patch(W, /await window\.__FORGE_INVOKE__\?\.\(/, 'await invoke(');
patch(W, /\{result && \([\s\S]*?\n      \)\}(?=\n    <\/div>\n  \);\n\}\n\nfunction AffectedTab)/,
`{result && (
        <div style={styles['resultSection']}>
          <h3 style={styles['subTitle']}>Simulation Results</h3>
          <p>
            {(result as any).flippedCount} of {(result as any).totalSubjectsChecked} open ticket(s) would change verdict.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
            {JSON.stringify((result as any).flips, null, 2)}
          </pre>
        </div>
      )}`);

if (missing.length) {
  console.log('Nothing changed. Could not find:\n' + missing.join('\n'));
  process.exit(1);
}
for (const [file, text] of Object.entries(files)) {
  fs.copyFileSync(file, file + '.bak');
  fs.writeFileSync(file, text);
}
fs.writeFileSync('src/resolvers/jira-store.ts', helper);
console.log('Patched OK');
