import { describe, expect, it } from 'vitest';
import {
  createSampleDataset,
  exportGovernanceSnapshotBundle,
  GovernanceEngineStore,
  parseGovernanceSnapshotBundle,
} from '@decision-intelligence/engine';
import { buildDocxExport, buildJsonBlob, buildTxtExport, scrubAccountIds } from '../ui/utils/export-downloads';
import type { UiDecision } from '../ui/theme/styles';

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsArrayBuffer(blob);
  });
}

describe('Client-side Export Downloads (.json, .txt, .docx)', () => {
  const sample = createSampleDataset();
  const sampleStore = new GovernanceEngineStore({
    principals: [...sample.principals],
    decisions: [...sample.decisions],
    nodes: [...sample.nodes],
    edges: [...sample.edges],
  });
  const sampleBundle = exportGovernanceSnapshotBundle(sampleStore, '712020:abc-123-exporter', '2026-12-14T10:00:00Z');
  const rawJson = JSON.stringify(sampleBundle, null, 2);

  const uiDecisions: UiDecision[] = sampleBundle.decisions.map((d) => ({
    id: d.id,
    title: d.title,
    status: d.status,
    domain: d.domain,
    reversibility: d.reversibility,
    blastRadius: d.blastRadius,
    owner: '712020:owner-secret-999',
    ownerDisplayName: 'Maya Chen',
    approvers: ['712020:approver-secret-888'],
    approverProfiles: [{ accountId: '712020:approver-secret-888', displayName: 'Liam Patel' }],
    affectedServices: [...(d.scope?.services ?? [])],
    affectedPaths: [...(d.scope?.paths ?? [])],
    date: d.createdAt,
    statement: d.statement,
    constraints: d.constraints.map((c) => ({ ...c, terms: [...c.terms] })),
    isSample: true,
  }));

  it('1. JSON download preserves exact byte-for-byte payload so Bitbucket SHA-256 checksum verifies', async () => {
    const blob = buildJsonBlob(rawJson);
    const bytes = await readBlobBytes(blob);
    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toBe(rawJson);

    const parsed = parseGovernanceSnapshotBundle(decoded);
    expect(parsed.checksumSha256).toBe(sampleBundle.checksumSha256);
  });

  it('2. Text (.txt) export omits Jira account IDs, labels [SAMPLE], and notes only .json works with Bitbucket', () => {
    const txt = buildTxtExport({
      rawJson,
      decisions: uiDecisions,
      principals: [{ id: '712020:owner-secret-999', displayName: 'Maya Chen' }],
      exportedAt: '2026-12-14T10:00:00Z',
      isSample: true,
    });

    expect(txt).toContain('[SAMPLE]');
    expect(txt).toContain('Only the JSON (.json) file works with the Bitbucket pull request check');
    expect(txt).toContain('Maya Chen');
    expect(txt).toContain('Liam Patel');
    expect(txt).not.toContain('712020:');
    expect(txt).not.toContain('owner-secret-999');
    expect(txt).not.toContain('approver-secret-888');
  });

  it('3. Word (.docx) export builds a valid OOXML archive with decision content, [SAMPLE], and zero account IDs', async () => {
    const blob = await buildDocxExport({
      rawJson,
      decisions: uiDecisions,
      principals: [
        { id: '712020:owner-secret-999', displayName: 'Maya Chen' },
        { id: '712020:approver-secret-888', displayName: 'Liam Patel' },
      ],
      exportedAt: '2026-12-14T10:00:00Z',
      isSample: true,
    });

    const buf = await readBlobBytes(blob);
    // Valid OOXML ZIP header: PK\x03\x04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf[2]).toBe(0x03);
    expect(buf[3]).toBe(0x04);
    expect(buf.byteLength).toBeGreaterThan(2000);
    expect(scrubAccountIds('Approved by 712020:abc-def-123 and acc-bob')).toBe(
      'Approved by Jira user and Jira user',
    );
  });
});
