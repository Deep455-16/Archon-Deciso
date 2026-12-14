import { describe, it, expect } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';
import type { GraphNode, GraphEdge } from '../src/model/types.js';

/**
 * SYNTHETIC enterprise dataset (isSample:false, generated in-test). Results are
 * synthetic-benchmark numbers, NOT measurements of any real organisation.
 */
const ISO = '2026-12-10T10:00:00Z';
const owner = 'acc-owner';
const rev1 = 'acc-rev-1';
const rev2 = 'acc-rev-2';

function svc(name: string): GraphNode {
  return {
    id: `svc:${name}`,
    type: 'service',
    name,
    aliases: [name],
    production: true,
    isSample: false,
  };
}
function dep(from: string, to: string): GraphEdge {
  return {
    id: `svc:${from}|depends_on|svc:${to}`,
    from: `svc:${from}`,
    type: 'depends_on',
    to: `svc:${to}`,
    isSample: false,
  };
}

async function buildStore() {
  const store = new GovernanceEngineStore();
  const services = [
    'ledger-service',
    'payment-api',
    'checkout-web',
    'identity-service',
    'notification-service',
    'reporting-service',
  ];
  for (const s of services) store.getGraph().upsertNode(svc(s));
  store.getGraph().upsertEdge(dep('payment-api', 'ledger-service'));
  store.getGraph().upsertEdge(dep('checkout-web', 'payment-api'));
  store.getGraph().upsertEdge(dep('reporting-service', 'ledger-service'));

  const propose = async (
    title: string,
    summary: string,
    service: string,
    paths: string[],
    id: string,
    kind: 'technology' | 'package',
    terms: string[],
  ) => {
    const d = await store.proposeDecision({
      title,
      summary,
      domain: 'platform',
      reversibility: 'two-way-door',
      blastRadius: 'component',
      owner,
      proposedBy: owner,
      approvers: [rev1, rev2],
      affectedServices: [service],
      affectedPaths: paths,
      affects: [],
      constraints: [
        {
          id,
          polarity: 'forbid',
          targetKind: kind,
          pattern: terms[0] ?? '',
          terms,
          quote: summary,
          recommendation: 'Use the approved alternative.',
        },
      ],
      quorum: 2,
    });
    await store.approveDecision(d.id, rev1);
    const r = await store.approveDecision(d.id, rev2);
    expect(r.decision.status).toBe('Approved');
    return d.id;
  };

  const mongo = await propose(
    'Ledger must not use MongoDB',
    'Ledger service must never introduce MongoDB.',
    'ledger-service',
    ['services/ledger/**'],
    'C-MONGO',
    'technology',
    ['mongodb', 'mongoose'],
  );
  const kafka = await propose(
    'Notifications must not adopt Kafka',
    'Notification service must not introduce Kafka.',
    'notification-service',
    ['services/notification/**'],
    'C-KAFKA',
    'technology',
    ['kafka', 'kafkajs'],
  );
  return { store, mongo, kafka };
}

interface Case {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly components: string[];
  readonly files: string[];
  readonly expectViolation: boolean;
  readonly decisionKey?: 'mongo' | 'kafka';
}

const CASES: Case[] = [
  { name: 'direct mongo on ledger', title: 'Add MongoDB cache to ledger-service', description: 'Introduce mongodb client', components: ['ledger-service'], files: ['services/ledger/cache.ts'], expectViolation: true, decisionKey: 'mongo' },
  { name: 'direct kafka on notifications', title: 'Introduce Kafka queue in notification-service', description: 'Add kafkajs producer', components: ['notification-service'], files: ['services/notification/q.ts'], expectViolation: true, decisionKey: 'kafka' },
  { name: 'unrelated change on ledger', title: 'Fix rounding in ledger-service', description: 'Adjust decimal rounding', components: ['ledger-service'], files: ['services/ledger/round.ts'], expectViolation: false },
  { name: 'unrelated service', title: 'Update reporting dashboard colours', description: 'CSS only', components: ['reporting-service'], files: ['services/reporting/ui.css'], expectViolation: false },
  { name: 'removal of mongo is aligned', title: 'Remove MongoDB from ledger-service', description: 'Drop mongodb dependency', components: ['ledger-service'], files: ['services/ledger/package.json'], expectViolation: false },
  { name: 'kafka in unrelated identity-service', title: 'Add Kafka consumer to identity-service', description: 'kafkajs', components: ['identity-service'], files: ['services/identity/k.ts'], expectViolation: false },
];

describe('Enterprise synthetic scenarios (isSample:false)', () => {
  it('classifies a labelled synthetic case set and reports measured accuracy and latency', async () => {
    const { store, mongo, kafka } = await buildStore();
    const ids = { mongo, kafka };
    let correct = 0;
    const latencies: number[] = [];
    const rows: string[] = [];

    for (const [i, c] of CASES.entries()) {
      const t0 = performance.now();
      const res = store.evaluateChangeGateA(
        {
          id: `SYN-${i + 1}`,
          kind: 'jira_issue',
          title: c.title,
          description: c.description,
          status: 'open',
          componentNames: c.components,
          changedFiles: c.files,
          isSample: false,
        },
        owner,
        ISO,
      );
      latencies.push(performance.now() - t0);
      const flagged = res.findings.some(
        (f) =>
          f.verdict === 'CONFIRMED_VIOLATION' &&
          (c.decisionKey === undefined || f.decisionId === ids[c.decisionKey]),
      );
      const ok = flagged === c.expectViolation;
      if (ok) correct += 1;
      rows.push(`${ok ? 'PASS' : 'FAIL'} ${c.name}: expected=${c.expectViolation} flagged=${flagged}`);
    }
    const sorted = [...latencies].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
    // eslint-disable-next-line no-console
    console.log(`SYNTHETIC ACCURACY ${correct}/${CASES.length}; p95 latency ${p95.toFixed(2)}ms\n${rows.join('\n')}`);
    expect(correct).toBe(CASES.length);
  });

  it('transitive: a change on a dependent service is evaluated through the graph', async () => {
    const { store, mongo } = await buildStore();
    const res = store.evaluateChangeGateA(
      {
        id: 'SYN-T1',
        kind: 'jira_issue',
        title: 'Add MongoDB read model to checkout-web',
        description: 'checkout-web will store session data in mongodb',
        status: 'open',
        componentNames: ['checkout-web'],
        changedFiles: [],
        isSample: false,
      },
      owner,
      ISO,
    );
    const hit = res.findings.find((f) => f.decisionId === mongo);
    // eslint-disable-next-line no-console
    console.log(`TRANSITIVE finding for ${mongo}: ${hit ? hit.verdict : 'none'}`);
    expect(hit).toBeDefined();
  });

  it('scale: 500 synthetic services, 200 decisions-worth of evaluations complete quickly', async () => {
    const store = new GovernanceEngineStore();
    for (let i = 0; i < 500; i += 1) {
      store.getGraph().upsertNode(svc(`svc-${i}`));
      if (i > 0) store.getGraph().upsertEdge(dep(`svc-${i}`, `svc-${i - 1}`));
    }
    const t0 = performance.now();
    for (let i = 0; i < 200; i += 1) {
      store.evaluateChangeGateA(
        {
          id: `SCALE-${i}`,
          kind: 'jira_issue',
          title: `Change ${i}`,
          description: 'neutral change',
          status: 'open',
          componentNames: [`svc-${i}`],
          changedFiles: [],
          isSample: false,
        },
        owner,
        ISO,
      );
    }
    const total = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`SCALE 200 evaluations over 500-node chain: ${total.toFixed(0)}ms total`);
    expect(total).toBeLessThan(30_000);
  });
});
