import React, { useMemo, useState } from 'react';
import Button from '@atlaskit/button/new';
import EmptyState from '@atlaskit/empty-state';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import { token } from '@atlaskit/tokens';
import {
  formatShortDate,
  SHARED_STYLES,
  THEME,
  type UiAuditEntry,
  type UiDriftRecord,
} from '../theme/styles';

interface DriftDashboardProps {
  readonly driftRecords: readonly UiDriftRecord[];
  readonly ledger: readonly UiAuditEntry[];
  readonly ledgerVerification: {
    readonly valid: boolean;
    readonly checkedCount: number;
    readonly brokenAtSeq?: number;
  };
  readonly onRefresh: () => void;
  readonly onOpenDecision?: (decisionId: string) => void;
  readonly loading: boolean;
  readonly error: string | null;
}

const REASON_META: Record<
  UiDriftRecord['reason'],
  { readonly label: string; readonly appearance: 'moved' | 'removed' }
> = {
  no_recorded_check: {
    label: 'Changed without recorded check',
    appearance: 'moved',
  },
  expired_exception_unremediated: {
    label: 'Expired temporary exception',
    appearance: 'removed',
  },
  unresolved_violation_merged: {
    label: 'Merged with unresolved conflict',
    appearance: 'removed',
  },
};

export function DriftDashboard({
  driftRecords,
  ledger,
  ledgerVerification,
  onRefresh,
  onOpenDecision,
  loading,
  error,
}: DriftDashboardProps) {
  const [ledgerQuery, setLedgerQuery] = useState('');

  const stats = useMemo(
    () => ({
      total: driftRecords.length,
      noCheck: driftRecords.filter((r) => r.reason === 'no_recorded_check').length,
      expiredException: driftRecords.filter(
        (r) => r.reason === 'expired_exception_unremediated',
      ).length,
      unresolvedViolation: driftRecords.filter(
        (r) => r.reason === 'unresolved_violation_merged',
      ).length,
    }),
    [driftRecords],
  );

  const filteredLedger = useMemo(() => {
    const ordered = [...ledger].reverse();
    const q = ledgerQuery.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(
      (entry) =>
        entry.action.toLowerCase().includes(q) ||
        entry.actor.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        (entry.decisionId ?? '').toLowerCase().includes(q) ||
        (entry.subjectId ?? '').toLowerCase().includes(q),
    );
  }, [ledger, ledgerQuery]);

  if (loading && driftRecords.length === 0 && ledger.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary }}>
        Loading drift & audit ledger...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <div style={{ marginBottom: '8px' }}>Error loading drift records: {error}</div>
        <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: token('color.text') }}>
            Unreviewed changes ({stats.total})
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: token('color.text.subtle') }}>
            Completed work on covered services that skipped a check, has an expired exception, or has an unresolved conflict.
          </p>
        </div>
        <Button appearance="subtle" onClick={onRefresh} isDisabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </Button>
      </div>

      {driftRecords.length === 0 ? (
        <div style={SHARED_STYLES['card']}>
          <EmptyState
            header="No unreviewed changes right now"
            description="All completed changes on covered services have a recorded decision check or an active temporary exception."
            primaryAction={
              <Button appearance="default" onClick={onRefresh}>
                Refresh checks
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
            }}
          >
            <StatTile label="Total follow-ups" value={stats.total} accent={token('color.text')} />
            <StatTile label="No recorded check" value={stats.noCheck} accent={token('color.text.warning')} />
            <StatTile label="Expired exceptions" value={stats.expiredException} accent={token('color.text.danger')} />
            <StatTile label="Unresolved conflicts" value={stats.unresolvedViolation} accent={token('color.text.danger')} />
          </div>

          <div style={{ ...SHARED_STYLES['card'], padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr
                  style={{
                    background: THEME.bgSurfaceElevated,
                    borderBottom: `1px solid ${THEME.border}`,
                    textAlign: 'left',
                  }}
                >
                  <th style={thStyle}>Item</th>
                  <th style={thStyle}>Title</th>
                  <th style={thStyle}>Completed</th>
                  <th style={thStyle}>Affected services</th>
                  <th style={thStyle}>Decisions</th>
                  <th style={thStyle}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {driftRecords.map((record, idx) => {
                  const meta = REASON_META[record.reason];
                  return (
                    <tr
                      key={`${record.subjectId}-${idx}`}
                      style={{ borderBottom: `1px solid ${THEME.border}` }}
                    >
                      <td style={tdStyle}>
                        <code style={SHARED_STYLES['code']}>{record.subjectId}</code>
                      </td>
                      <td style={{ ...tdStyle, color: token('color.text') }}>{record.subjectTitle}</td>
                      <td style={{ ...tdStyle, color: token('color.text.subtle') }}>
                        {formatShortDate(record.completedAt)}
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {record.touchedTargets.map((target) => (
                            <code key={target} style={SHARED_STYLES['code']}>
                              {target}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {record.governingDecisionIds.map((id) =>
                            onOpenDecision ? (
                              <button
                                key={id}
                                type="button"
                                onClick={() => onOpenDecision(id)}
                                style={{
                                  ...SHARED_STYLES['code'],
                                  cursor: 'pointer',
                                  color: token('color.link'),
                                }}
                              >
                                {id}
                              </button>
                            ) : (
                              <code key={id} style={SHARED_STYLES['code']}>
                                {id}
                              </code>
                            ),
                          )}
                        </div>
                      </td>
                      <td style={tdStyle}>
                        <Lozenge appearance={meta.appearance} isBold>
                          {meta.label}
                        </Lozenge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Audit history collapsed inside Details */}
      <details
        style={{
          border: `1px solid ${token('color.border')}`,
          borderRadius: token('radius.small', '4px'),
          padding: token('space.150', '12px'),
          background: token('elevation.surface.sunken'),
          fontSize: '12px',
          color: token('color.text.subtle'),
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, color: token('color.text') }}>
          Details — Audit history ({ledger.length} events ·{' '}
          {ledgerVerification.valid
            ? `SHA-256 verified (${ledgerVerification.checkedCount})`
            : `Check alert #${ledgerVerification.brokenAtSeq ?? 'unknown'}`}
          )
        </summary>
        <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {!ledgerVerification.valid && (
            <SectionMessage appearance="error">
              <p>Audit chain verification alert at entry #{ledgerVerification.brokenAtSeq ?? 'unknown'}.</p>
            </SectionMessage>
          )}
          <input
            type="search"
            value={ledgerQuery}
            onChange={(e) => setLedgerQuery(e.target.value)}
            placeholder="Filter audit events by action, actor, decision ID, or summary..."
            style={SHARED_STYLES['input']}
          />
          <div style={{ ...SHARED_STYLES['card'], padding: 0, overflowX: 'auto' }}>
            {filteredLedger.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: token('color.text.subtlest') }}>
                No matching audit events.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr
                    style={{
                      background: THEME.bgSurfaceElevated,
                      borderBottom: `1px solid ${THEME.border}`,
                      textAlign: 'left',
                    }}
                  >
                    <th style={thStyle}>Seq</th>
                    <th style={thStyle}>Timestamp</th>
                    <th style={thStyle}>Action</th>
                    <th style={thStyle}>Actor</th>
                    <th style={thStyle}>Target</th>
                    <th style={thStyle}>Summary</th>
                    <th style={thStyle}>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} style={{ borderBottom: `1px solid ${THEME.border}` }}>
                      <td style={{ ...tdStyle, color: THEME.textMuted }}>#{entry.seq}</td>
                      <td style={{ ...tdStyle, color: THEME.textSecondary, whiteSpace: 'nowrap' }}>
                        {formatShortDate(entry.timestamp)}
                      </td>
                      <td style={tdStyle}>
                        <code style={SHARED_STYLES['code']}>{entry.action}</code>
                      </td>
                      <td style={{ ...tdStyle, color: THEME.textSecondary }}>{entry.actor}</td>
                      <td style={tdStyle}>
                        {entry.decisionId && onOpenDecision ? (
                          <button
                            type="button"
                            onClick={() => onOpenDecision(entry.decisionId as string)}
                            style={{
                              ...SHARED_STYLES['code'],
                              cursor: 'pointer',
                              color: token('color.link'),
                            }}
                          >
                            {entry.decisionId}
                          </button>
                        ) : (
                          <span style={{ color: THEME.textSecondary }}>
                            {entry.decisionId ?? entry.subjectId ?? '—'}
                          </span>
                        )}
                      </td>
                      <td style={{ ...tdStyle, color: token('color.text') }}>{entry.summary}</td>
                      <td
                        style={{ ...tdStyle, fontFamily: 'monospace', color: THEME.textMuted }}
                        title={`hash: ${entry.hash}\nprevHash: ${entry.prevHash}`}
                      >
                        {entry.hash.slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}

function StatTile({
  label,
  value,
  accent,
}: {
  readonly label: string;
  readonly value: number;
  readonly accent: string;
}) {
  return (
    <div style={SHARED_STYLES['card']}>
      <div style={{ fontSize: '24px', fontWeight: 700, color: accent }}>{value}</div>
      <div style={{ fontSize: '12px', color: THEME.textSecondary, marginTop: '4px' }}>{label}</div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '10px 14px',
  fontSize: '11px',
  fontWeight: 600,
  color: THEME.textSecondary,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const tdStyle: React.CSSProperties = {
  padding: '10px 14px',
  verticalAlign: 'top',
};
