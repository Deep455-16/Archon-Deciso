import React from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiActor,
  type UiAuditEntry,
  type UiDecision,
  type UiDriftRecord,
  type UiException,
} from '../theme/styles';

interface IntelligenceDashboardProps {
  readonly actor: UiActor;
  readonly decisions: readonly UiDecision[];
  readonly exceptions: readonly UiException[];
  readonly driftRecords: readonly UiDriftRecord[];
  readonly ledger: readonly UiAuditEntry[];
  readonly domainCounts: Readonly<Record<string, number>>;
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onNavigate: (tab: 'home' | 'rovo' | 'overview' | 'graph' | 'whatif' | 'registry' | 'governance' | 'pr') => void;
}

export function IntelligenceDashboard({
  actor,
  decisions,
  exceptions,
  driftRecords,
  ledger,
  domainCounts,
  onOpenDecision,
  onNavigate,
}: IntelligenceDashboardProps) {
  const { mode } = useForge();
  const activeDecisions = decisions.filter((d) => d.status === 'Approved');
  const pendingDecisions = decisions.filter(
    (d) => d.status === 'In Review' || d.status === 'Proposed',
  );
  const myPendingDecisions = pendingDecisions.filter((d) => {
    const approvers = d.approvers ?? [];
    const done = d.review?.approvals ?? [];
    return (
      Boolean(actor.accountId) &&
      approvers.includes(actor.accountId as string) &&
      d.owner !== actor.accountId &&
      d.proposedBy !== actor.accountId &&
      !done.includes(actor.accountId as string)
    );
  });

  const pendingExceptions = exceptions.filter((e) => e.status === 'pending');
  const activeExceptions = exceptions.filter((e) => e.status === 'active');
  const maxDomainCount = Math.max(1, ...Object.values(domainCounts));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Engineering Intelligence Overview
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            {mode === 'demo'
              ? 'Demo Sandbox: figures below come from [SAMPLE] data, not your organisation.'
              : 'Live posture derived from Forge KVS governance state, relationship graph, and Gate A evaluations.'}
          </p>
        </div>
        <button type="button" onClick={() => onNavigate('rovo')} style={SHARED_STYLES['btnPrimary']}>
          Ask Rovo Intelligence
        </button>
      </div>

      {/* Compact posture row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
        {[
          { label: 'Active Decisions', value: activeDecisions.length, color: THEME.emerald },
          { label: 'Pending Proposals', value: pendingDecisions.length, color: THEME.accentBright },
          { label: 'Awaiting Your Approval', value: myPendingDecisions.length, color: THEME.cyan },
          { label: 'Pending / Active Exceptions', value: `${pendingExceptions.length} / ${activeExceptions.length}`, color: THEME.amber },
          { label: 'Policy Drift Alerts', value: driftRecords.length, color: driftRecords.length > 0 ? THEME.red : THEME.emerald },
        ].map((item) => (
          <div key={item.label} style={SHARED_STYLES['card']}>
            <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '6px' }}>{item.label}</div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: item.color }}>{item.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: '14px' }}>
        {/* Approval & Escalation Queue */}
        <div style={SHARED_STYLES['card']}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
              Approval & Escalation Queue ({pendingDecisions.length + pendingExceptions.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('registry')}
              style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 10px', fontSize: '11px' }}
            >
              Open Registry
            </button>
          </div>

          {pendingDecisions.length === 0 && pendingExceptions.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px', color: THEME.textMuted }}>
              No proposals or exceptions awaiting review.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {pendingDecisions.map((d) => {
                const mine = myPendingDecisions.some((m) => m.id === d.id);
                return (
                  <div
                    key={d.id}
                    onClick={() => onOpenDecision(d.id)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: THEME.bgInput,
                      border: `1px solid ${mine ? THEME.borderAccent : THEME.border}`,
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                        <code style={SHARED_STYLES['code']}>{d.id}</code>
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(d.status) }}>
                          {d.status}
                        </span>
                        {mine && (
                          <span style={{ ...SHARED_STYLES['badge'], background: THEME.cyanSoft, color: THEME.cyanText }}>
                            Action Needed
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>
                        {d.title}
                      </div>
                    </div>
                    <div style={{ fontSize: '12px', color: THEME.textSecondary, whiteSpace: 'nowrap' }}>
                      {d.review?.approvals.length ?? 0}/{d.review?.quorum ?? 1} votes
                    </div>
                  </div>
                );
              })}

              {pendingExceptions.map((exc) => (
                <div
                  key={exc.id}
                  onClick={() => onNavigate('governance')}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <code style={SHARED_STYLES['code']}>{exc.id}</code>{' '}
                    <span style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>
                      Exception request for {exc.subjectId} ({exc.decisionId})
                    </span>
                  </div>
                  <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(exc.status) }}>
                    pending
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Decisions by Domain */}
        <div style={SHARED_STYLES['card']}>
          <h3 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
            Decisions by Domain
          </h3>
          {Object.keys(domainCounts).length === 0 ? (
            <div style={{ fontSize: '12px', color: THEME.textMuted }}>No domain data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Object.entries(domainCounts)
                .sort((a, b) => b[1] - a[1])
                .map(([domainName, count]) => (
                  <div key={domainName} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                      <span style={{ color: THEME.textPrimary, fontWeight: 500 }}>{domainName}</span>
                      <span style={{ color: THEME.textSecondary }}>{count}</span>
                    </div>
                    <div style={{ height: '6px', borderRadius: '999px', background: THEME.bgInput, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.round((count / maxDomainCount) * 100)}%`,
                          height: '100%',
                          background: 'linear-gradient(90deg, #6366F1, #06B6D4)',
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Engineering Decision Activity */}
      <div style={SHARED_STYLES['card']}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
            Recent Engineering Decision Activity ({ledger.length} total ledger entries)
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('governance')}
            style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 10px', fontSize: '11px' }}
          >
            View Full Ledger
          </button>
        </div>
        {ledger.length === 0 ? (
          <div style={{ fontSize: '12px', color: THEME.textMuted }}>No ledger activity recorded yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {[...ledger]
              .reverse()
              .slice(0, 6)
              .map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '8px 10px',
                    borderRadius: '7px',
                    background: THEME.bgInput,
                    fontSize: '12px',
                  }}
                >
                  <span style={{ color: THEME.textPrimary }}>
                    <code style={{ ...SHARED_STYLES['code'], marginRight: '8px' }}>{entry.action}</code>
                    {entry.summary}
                  </span>
                  <span style={{ color: THEME.textMuted, whiteSpace: 'nowrap' }}>
                    {formatShortDate(entry.timestamp)}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
