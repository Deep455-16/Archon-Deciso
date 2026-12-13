const fs = require('fs');
const out = {}, missing = [];
function patch(f, find, to) {
  const text = out[f] ?? fs.readFileSync(f, 'utf8');
  out[f] = text.replace(find, to);
  if (!find.test(text)) missing.push(f + ' : ' + find.source);
}
const W = 'src/ui/components/WhatIfSimulator.tsx', M = 'manifest.yml', A = 'src/rovo/actions.ts';

patch(W, /import \{ invoke \} from '@forge\/bridge';/, () => "import { invoke, rovo } from '@forge/bridge';");
patch(W, /\{result && \(/, () => `<button type="button" disabled={!proposal.decisionId} style={{ margin: 16 }}
        onClick={() => rovo.open({ type: 'forge', agentName: 'Archon-Deciso Agent', agentKey: 'archon-deciso-rovo',
          prompt: 'Run a what-if for removing decision ' + proposal.decisionId + '. Explain which tickets change verdict and the risks. My note: ' + proposal.summary })}>
        Ask Rovo about removing this decision
      </button>
      {result && (`);
patch(A, /$/, () => `
export async function askWhatIf(p: any) {
  const store: any = await loadStore();
  return await store.simulateWhatIf({ decisionId: p.decisionId, action: 'remove', summary: 'Asked in Rovo' });
}
`);
patch('src/index.ts', /askTicket \}/, () => 'askTicket, askWhatIf }');
patch(M, /- ask-ticket\n/, () => '- ask-ticket\n        - ask-whatif\n');
patch(M, /\n  function:\n/, () => `
    - key: ask-whatif
      name: Simulate removal
      function: askWhatIf
      description: Simulate removing a decision and list tickets whose verdict changes
      actionVerb: GET
      inputs:
        decisionId:
          title: Decision ID
          type: string
          required: true
          description: Decision ID such as DEC-002
  function:
    - key: askWhatIf
      handler: index.askWhatIf
`);

if (missing.length) { console.log('Nothing changed. Not found:\n' + missing.join('\n')); process.exit(1); }
for (const [f, text] of Object.entries(out)) fs.writeFileSync(f, text);
console.log('Patched OK');
