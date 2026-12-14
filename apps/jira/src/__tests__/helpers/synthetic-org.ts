import { kvs } from '@forge/kvs';
import { createSampleDataset, GovernanceEngineStore } from '@decision-intelligence/engine';

/**
 * TEST-ONLY synthetic organisation fixture (isSample: false, non-sample principals).
 * Derived structurally from the engine's sample dataset so tests can exercise the
 * Connected-mode code paths (org:* keyspace) without touching sample isolation guards.
 * This is a synthetic test fixture, NOT real organisation data.
 */
export async function seedSyntheticOrg(): Promise<void> {
  const seed = new GovernanceEngineStore();
  const iso = '2026-01-01T00:00:00.000Z';
  seed.loadSampleData('system:synthetic-seed', iso);
  const bundle = createSampleDataset();
  for (const subject of Object.values(bundle.demoSubjects)) {
    seed.evaluateChangeGateA(subject, 'system:synthetic-seed', iso);
  }
  const json = JSON.stringify(seed.exportSnapshot())
    .replace(/"isSample":true/g, '"isSample":false')
    .replace(/@maya-chen/g, 'acc-synth-maya')
    .replace(/@liam-patel/g, 'acc-synth-liam')
    .replace(/@alex-dev/g, 'acc-synth-alex');
  const size = 60_000;
  const chunkCount = Math.max(1, Math.ceil(json.length / size));
  for (let i = 0; i < chunkCount; i += 1) {
    await kvs.set(`org:v1:${i}`, json.slice(i * size, (i + 1) * size));
  }
  await kvs.set('org:head', { rev: 1, chunkCount, updatedAt: iso });
}
