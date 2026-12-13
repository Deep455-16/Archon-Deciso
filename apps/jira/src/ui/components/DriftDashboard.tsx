import React, { useMemo, useState } from 'react';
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
  { readonly label: string; readonly bg: string; readonly color: string; readonly border: string }
> = {
  no_recorded_check: {
    label: 'No Gate A Check',
    bg: THEME.amberSoft,
    color: THEME.amberText,
    border: 'rgba(245, 158, 11, 0.35)',
  },
  expired_exception_unremediated: {
    label: 'Expired Exception',
    bg: THEME.redSoft,
    color: THEME.redText,
    border: 'rgba(239, 68, 68, 0.4)',
  },
  unresolved_violation_merged: {
    label: 'Unresolved Violation',
    bg: THEME.redSoft,
    color: THEME.redText,
    border: 'rgba(239, 68, 68, 0.4)',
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
  const [section, setSection] = useState<'drift' | 'ledger'>('drift');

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
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: THEME.textPrimary }}>
            Drift Monitor & Cryptographic Audit Ledger
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Track unverified changes on governed components and inspect the tamper-evident SHA-256
            governance trail.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              ...SHARED_STYLES['badge'],
              background: ledgerVerification.valid ? THEME.emeraldSoft : THEME.redSoft,
              color: ledgerVerification.valid ? THEME.emeraldText : THEME.redText,
              border: `1px solid ${
                ledgerVerification.valid ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.4)'
              }`,
            }}
          >
            {ledgerVerification.valid
              ? `Chain Verified (${ledgerVerification.checkedCount})`
              : `Chain Integrity Issue${ledgerVerification.brokenAtSeq ? ` #${ledgerVerification.brokenAtSeq}` : ''}`}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            style={SHARED_STYLES['btnSecondary']}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          type="button"
          onClick={() => setSection('drift')}
          style={{
            padding: '7px 14px',
            borderRadius: '8px',
            border: `1px solid ${section === 'drift' ? THEME.borderAccent : THEME.border}`,
            background: section === 'drift' ? THEME.accentSoft : THEME.bgSurface,
            color: section === 'drift' ? THEME.accentText : THEME.textSecondary,
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Architectural Drift ({driftRecords.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('ledger')}
          style={{
            padding: '7px 14px',
            borderRadius: '8px',
            border: `1px solid ${section === 'ledger' ? THEME.borderAccent : THEME.border}`,
            background: section === 'ledger' ? THEME.accentSoft : THEME.bgSurface,
            color: section === 'ledger' ? THEME.accentText : THEME.textSecondary,
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          SHA-256 Audit Ledger ({ledger.length})
        </button>
      </div>

      {section === 'drift' ? (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
            }}
          >
            <StatTile label="Total Drift Records" value={stats.total} accent={THEME.textPrimary} />
            <StatTile label="No Gate A Check" value={stats.noCheck} accent={THEME.amber} />
            <StatTile label="Expired Exceptions" value={stats.expiredException} accent={THEME.red} />
            <StatTile label="Unresolved Violations" value={stats.unresolvedViolation} accent={THEME.red} />
          </div>

          <div style={{ ...SHARED_STYLES['card'], padding: 0, overflowX: 'auto' }}>
            {driftRecords.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: THEME.textSecondary }}>
                No drift detected. All completed changes on governed components have recorded Gate A
                checks or active waivers.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr
                    style={{
                      background: THEME.bgSurfaceElevated,
                      borderBottom: `1px solid ${THEME.border}`,
                      textAlign: 'left',
                    }}
                  >
                    <th style={thStyle}>Subject</th>
                    <th style={thStyle}>Title</th>
                    <th style={thStyle}>Completed</th>
                    <th style={thStyle}>Touched Targets</th>
                    <th style={thStyle}>Governing Decisions</th>
                    <th style={thStyle}>Drift Reason</th>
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
                        <td style={{ ...tdStyle, color: THEME.textPrimary }}>{record.subjectTitle}</td>
                        <td style={{ ...tdStyle, color: THEME.textSecondary }}>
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
                                    color: THEME.accentText,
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
                          <span
                            style={{
                              ...SHARED_STYLES['badge'],
                              background: meta.bg,
                              color: meta.color,
                              border: `1px solid ${meta.border}`,
                            }}
                          >
                            {meta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <input
            type="search"
            value={ledgerQuery}
            onChange={(e) => setLedgerQuery(e.target.value)}
            placeholder="Filter ledger by action, actor accountId, decision ID, or summary..."
            style={SHARED_STYLES['input']}
          />

          <div style={{ ...SHARED_STYLES['card'], padding: 0, overflowX: 'auto' }}>
            {filteredLedger.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: THEME.textSecondary }}>
                No matching audit ledger entries.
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
                    <th style={thStyle}>SHA-256 Hash</th>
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
                              color: '#A5B4FC',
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
                      <td style={{ ...tdStyle, color: THEME.textPrimary }}>{entry.summary}</td>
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
      )}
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
