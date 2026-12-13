import { createHash } from 'node:crypto';
import { canonicalStringify } from '@adrkit/core';
import type { AuditActionType, AuditLedgerEntry } from '../model/types.js';

export const GENESIS_AUDIT_HASH = '0'.repeat(64);

function computeEntryHash(payload: {
  readonly id: string;
  readonly seq: number;
  readonly timestamp: string;
  readonly actor: string;
  readonly action: AuditActionType;
  readonly subjectId?: string | undefined;
  readonly decisionId?: string | undefined;
  readonly summary: string;
  readonly evidenceSnapshot: Readonly<Record<string, unknown>>;
  readonly prevHash: string;
}): string {
  const canonical = canonicalStringify({
    id: payload.id,
    seq: payload.seq,
    timestamp: payload.timestamp,
    actor: payload.actor,
    action: payload.action,
    subjectId: payload.subjectId ?? null,
    decisionId: payload.decisionId ?? null,
    summary: payload.summary,
    evidenceSnapshot: payload.evidenceSnapshot,
    prevHash: payload.prevHash,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export interface AppendAuditInput {
  readonly timestamp: string;
  readonly actor: string;
  readonly action: AuditActionType;
  readonly subjectId?: string | undefined;
  readonly decisionId?: string | undefined;
  readonly summary: string;
  readonly evidenceSnapshot: Readonly<Record<string, unknown>>;
}

export function createAuditEntry(
  previousEntries: readonly AuditLedgerEntry[],
  input: AppendAuditInput,
): AuditLedgerEntry {
  const last = previousEntries[previousEntries.length - 1];
  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? GENESIS_AUDIT_HASH;
  const id = `AUD-${String(seq).padStart(5, '0')}`;

  const hash = computeEntryHash({
    id,
    seq,
    timestamp: input.timestamp,
    actor: input.actor,
    action: input.action,
    subjectId: input.subjectId,
    decisionId: input.decisionId,
    summary: input.summary,
    evidenceSnapshot: input.evidenceSnapshot,
    prevHash,
  });

  return Object.freeze({
    id,
    seq,
    timestamp: input.timestamp,
    actor: input.actor,
    action: input.action,
    ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
    ...(input.decisionId !== undefined ? { decisionId: input.decisionId } : {}),
    summary: input.summary,
    evidenceSnapshot: input.evidenceSnapshot,
    prevHash,
    hash,
  });
}

export interface AuditChainVerification {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly brokenAtSeq?: number | undefined;
  readonly reason?: string | undefined;
}

export function verifyAuditLedgerChain(
  entries: readonly AuditLedgerEntry[],
): AuditChainVerification {
  let expectedPrevHash = GENESIS_AUDIT_HASH;
  for (let idx = 0; idx < entries.length; idx += 1) {
    const entry = entries[idx];
    if (!entry) continue;
    const expectedSeq = idx + 1;
    if (entry.seq !== expectedSeq) {
      return {
        valid: false,
        checkedCount: idx,
        brokenAtSeq: entry.seq,
        reason: `Expected sequence ${expectedSeq}, found ${entry.seq}.`,
      };
    }
    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: idx,
        brokenAtSeq: entry.seq,
        reason: `prevHash mismatch at seq ${entry.seq}.`,
      };
    }
    const recomputed = computeEntryHash(entry);
    if (recomputed !== entry.hash) {
      return {
        valid: false,
        checkedCount: idx,
        brokenAtSeq: entry.seq,
        reason: `SHA-256 content hash tampering detected at seq ${entry.seq}.`,
      };
    }
    expectedPrevHash = entry.hash;
  }

  return {
    valid: true,
    checkedCount: entries.length,
  };
}
