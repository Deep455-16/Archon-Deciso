import React, { useEffect, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiActor,
  type UiAuditEntry,
  type UiDecision,
} from '../theme/styles';

interface DecisionDetailResponse {
  readonly decision: UiDecision;
  readonly versions: Array<{
    readonly version: number;
    readonly recordedAt: string;
    readonly actor: string;
    readonly reason: string;
  }>;
  readonly gateB: {
    readonly escalated?: boolean;
    readonly escalate?: boolean;
    readonly escalationReasons?: string[];
    readonly contradictedDecisionIds?: string[];
    readonly summary?: string;
  } | null;
  readonly ledgerEntries: UiAuditEntry[];
  readonly affectedServiceBlast: Array<{ readonly service: string; readonly dependentCount: number }>;
}

interface DecisionDetailModalProps {
  readonly decisionId: string;
  readonly actor: UiActor;
  readonly onClose: () => void;
  readonly onUpdated: () => void;
}

export function DecisionDetailModal({
  decisionId,
  actor,
  onClose,
  onUpdated,
}: DecisionDetailModalProps) {
  const { invoke } = useForge();
  const [detail, setDetail] = useState<DecisionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [objectionText, setObjectionText] = useState('');

  const loadDetail = async () => {
    setLoading(true);
    try {
      const res = (await invoke('getDecisionDetail', { decisionId })) as DecisionDetailResponse;
      setDetail(res);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to load decision details.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [decisionId]);

  const d = detail?.decision;
  const approverList = d?.approverProfiles ?? (d?.approvers ?? []).map((id) => ({ accountId: id, displayName: id }));
  const completedIds = new Set(d?.review?.approvals ?? []);
  const pendingApprovers = approverList.filter((a) => !completedIds.has(a.accountId));
  const completedApprovers = approverList.filter((a) => completedIds.has(a.accountId));

  const isReviewable = d?.status === 'In Review' || d?.status === 'Proposed';
  const isOwnerOrProposer =
    Boolean(actor.accountId) &&
    (d?.owner === actor.accountId || d?.proposedBy === actor.accountId);
  const isListedApprover =
    Boolean(actor.accountId) &&
    approverList.some((a) => a.accountId === actor.accountId);
  const alreadyVoted = Boolean(actor.accountId && completedIds.has(actor.accountId));
  const canApprove = Boolean(isReviewable && actor.authenticated && isListedApprover && !isOwnerOrProposer && !alreadyVoted);

  const handleApprove = async () => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = (await invoke('approveDecision', { decisionId })) as {
        ratified?: boolean;
        alreadyApproved?: boolean;
      };
      setFeedback({
        kind: 'success',
        text: res.ratified
          ? `Approval recorded — quorum met and ${decisionId} is now Approved and active in Gate A.`
          : 'Approval vote recorded. Awaiting remaining required approver(s).',
      });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Approval rejected by backend.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rejectReason.trim().length < 5) {
      setFeedback({ kind: 'error', text: 'Rejection reason must be at least 5 characters.' });
      return;
    }
    setActionBusy(true);
    setFeedback(null);
    try {
      await invoke('rejectDecision', { decisionId, reason: rejectReason.trim() });
      setFeedback({ kind: 'success', text: `Proposal ${decisionId} has been rejected (Reversed).` });
      setShowRejectBox(false);
      setRejectReason('');
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to reject decision.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRaiseObjection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (objectionText.trim().length < 5) {
      setFeedback({ kind: 'error', text: 'Objection note must be at least 5 characters.' });
      return;
    }
    setActionBusy(true);
    setFeedback(null);
    try {
      await invoke('objectDecision', { decisionId, reason: objectionText.trim() });
      setObjectionText('');
      setFeedback({ kind: 'success', text: 'Objection recorded on proposal.' });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to record objection.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveObjection = async (objectionId: string) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      await invoke('resolveObjection', {
        decisionId,
        objectionId,
        resolutionNote: 'Resolved during governance review',
      });
      setFeedback({ kind: 'success', text: `Objection ${objectionId} resolved.` });
      await loadDetail();
      onUpdated();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to resolve objection.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Decision ${decisionId} Details`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(4, 6, 12, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: THEME.bgSurface,
          border: `1px solid ${THEME.borderStrong}`,
          borderRadius: '14px',
          width: '100%',
          maxWidth: '860px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 22px',
            borderBottom: `1px solid ${THEME.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={SHARED_STYLES['code']}>{decisionId}</span>
              {d && (
                <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(d.status) }}>
                  {d.status}
                </span>
              )}
              {d?.isSample && (
                <span style={{ ...SHARED_STYLES['badge'], background: THEME.amberSoft, color: '#FCD34D' }}>
                  SAMPLE
                </span>
              )}
            </div>
            <h3 style={{ margin: '8px 0 0', fontSize: '17px', fontWeight: 700, color: THEME.textPrimary }}>
              {d?.title ?? 'Loading decision...'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            style={{ background: 'none', border: 'none', color: THEME.textSecondary, fontSize: '20px', cursor: 'pointer' }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {feedback && (
            <div style={feedback.kind === 'success' ? SHARED_STYLES['successBanner'] : SHARED_STYLES['errorBanner']}>
              {feedback.text}
            </div>
          )}

          {loading || !d ? (
            <div style={{ padding: '32px', textAlign: 'center', color: THEME.textSecondary }}>
              Loading decision governance record...
            </div>
          ) : (
            <>
              {/* Metadata summary strip */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '10px',
                }}
              >
                {[
                  { label: 'Domain', value: d.domain },
                  { label: 'Owner', value: d.ownerDisplayName ?? d.owner },
                  { label: 'Reversibility', value: d.reversibility },
                  { label: 'Blast Radius', value: d.blastRadius },
                  { label: 'Updated', value: formatShortDate(d.updatedAt ?? d.date) },
                ].map((m) => (
                  <div key={m.label} style={SHARED_STYLES['cardElevated']}>
                    <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '4px' }}>{m.label}</div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>{m.value}</div>
                  </div>
                ))}
              </div>

              {/* Statement & Rationale */}
              <div style={SHARED_STYLES['cardElevated']}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '6px' }}>
                  Decision Statement
                </div>
                <div style={{ fontSize: '14px', color: THEME.textPrimary, lineHeight: 1.55 }}>
                  {d.statement ?? d.summary}
                </div>
                {d.rationale && (
                  <div style={{ marginTop: '10px', fontSize: '13px', color: THEME.textSecondary }}>
                    <strong style={{ color: THEME.textPrimary }}>Rationale:</strong> {d.rationale}
                  </div>
                )}
              </div>

              {/* Scope & Constraints */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={SHARED_STYLES['cardElevated']}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '8px' }}>
                    Affected Services & Paths
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {(d.affectedServices ?? []).length === 0 ? (
                      <span style={{ fontSize: '12px', color: THEME.textMuted }}>No services attached</span>
                    ) : (
                      (d.affectedServices ?? []).map((svc) => (
                        <span key={svc} style={{ ...SHARED_STYLES['badge'], background: THEME.cyanSoft, color: '#67E8F9' }}>
                          {svc}
                        </span>
                      ))
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {(d.affectedPaths ?? []).map((p) => (
                      <code key={p} style={SHARED_STYLES['code']}>{p}</code>
                    ))}
                  </div>
                </div>

                <div style={SHARED_STYLES['cardElevated']}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '8px' }}>
                    Policy Constraints ({(d.constraints ?? []).length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(d.constraints ?? []).map((c) => (
                      <div
                        key={c.id}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '7px',
                          background: THEME.bgInput,
                          border: `1px solid ${THEME.border}`,
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '4px' }}>
                          <span
                            style={{
                              ...SHARED_STYLES['badge'],
                              background: c.polarity === 'forbid' ? THEME.redSoft : THEME.emeraldSoft,
                              color: c.polarity === 'forbid' ? '#FCA5A5' : '#6EE7B7',
                            }}
                          >
                            {c.polarity.toUpperCase()}
                          </span>
                          <span style={SHARED_STYLES['code']}>{c.targetKind}</span>
                          <span style={{ color: THEME.textPrimary, fontWeight: 600 }}>
                            {c.terms.join(', ')}
                          </span>
                        </div>
                        {c.recommendation && (
                          <div style={{ color: THEME.textSecondary, fontSize: '11px' }}>
                            Guidance: {c.recommendation}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Gate B Pass 0 Summary */}
              {detail.gateB && (
                <div style={SHARED_STYLES['cardElevated']}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#A5B4FC', marginBottom: '4px' }}>
                    Gate B Deterministic Pass-0 Evaluation (@adrkit/evaluator)
                  </div>
                  <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
                    {detail.gateB.summary ?? 'Evaluated against corpus.'}
                  </div>
                </div>
              )}

              {/* Approval Governance & Authorization */}
              <div style={SHARED_STYLES['cardElevated']}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>
                      Approval Governance ({completedApprovers.length} / {d.review?.quorum ?? 1} Required)
                    </div>
                    <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
                      {isReviewable
                        ? 'Awaiting authorized human approvals before Gate A activation.'
                        : d.status === 'Approved'
                          ? 'Decision is Approved and actively enforced by Gate A.'
                          : `Lifecycle status: ${d.status}`}
                    </div>
                  </div>
                  {isReviewable && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {canApprove && (
                        <>
                          <button
                            type="button"
                            onClick={handleApprove}
                            disabled={actionBusy}
                            style={SHARED_STYLES['btnSuccess']}
                          >
                            {actionBusy ? 'Recording...' : 'Approve Decision'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRejectBox((v) => !v)}
                            disabled={actionBusy}
                            style={SHARED_STYLES['btnDanger']}
                          >
                            Reject Proposal
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {isReviewable && !canApprove && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '7px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.border}`,
                      fontSize: '12px',
                      color: THEME.amber,
                      marginBottom: '10px',
                    }}
                  >
                    {isOwnerOrProposer
                      ? 'Self-approval blocked: as the owner/proposer of this decision, you cannot approve or reject it.'
                      : alreadyVoted
                        ? 'You have already recorded an approval vote for this proposal.'
                        : 'Authorization required: your Jira accountId is not listed among the designated approvers for this decision.'}
                  </div>
                )}

                {showRejectBox && (
                  <form onSubmit={handleReject} style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Rejection rationale (min 5 chars)..."
                      style={SHARED_STYLES['input']}
                    />
                    <button type="submit" disabled={actionBusy} style={SHARED_STYLES['btnDanger']}>
                      Confirm Reject
                    </button>
                  </form>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '12px' }}>
                  <div>
                    <div style={{ color: THEME.emerald, fontWeight: 600, marginBottom: '6px' }}>
                      Completed Approvals ({completedApprovers.length})
                    </div>
                    {completedApprovers.length === 0 ? (
                      <div style={{ color: THEME.textMuted }}>None recorded yet</div>
                    ) : (
                      completedApprovers.map((a) => (
                        <div key={a.accountId} style={{ color: THEME.textPrimary, marginBottom: '4px' }}>
                          ✓ {a.displayName} <span style={{ color: THEME.textMuted, fontFamily: 'monospace' }}>({a.accountId})</span>
                        </div>
                      ))
                    )}
                  </div>
                  <div>
                    <div style={{ color: THEME.amber, fontWeight: 600, marginBottom: '6px' }}>
                      Outstanding Approvers ({pendingApprovers.length})
                    </div>
                    {pendingApprovers.length === 0 ? (
                      <div style={{ color: THEME.textMuted }}>All designated approvers completed</div>
                    ) : (
                      pendingApprovers.map((a) => (
                        <div key={a.accountId} style={{ color: THEME.textSecondary, marginBottom: '4px' }}>
                          • {a.displayName} <span style={{ color: THEME.textMuted, fontFamily: 'monospace' }}>({a.accountId})</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Objections */}
                {isReviewable && (
                  <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: `1px solid ${THEME.border}` }}>
                    {(d.review?.objections ?? []).map((obj) => (
                      <div
                        key={obj.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '6px 10px',
                          background: THEME.bgInput,
                          borderRadius: '6px',
                          marginBottom: '6px',
                          fontSize: '12px',
                        }}
                      >
                        <span>
                          <strong style={{ color: obj.resolved ? THEME.emerald : THEME.amber }}>
                            [{obj.resolved ? 'Resolved' : 'Open Objection'}]
                          </strong>{' '}
                          {obj.by}: {obj.summary}
                        </span>
                        {!obj.resolved && canApprove && (
                          <button
                            type="button"
                            onClick={() => handleResolveObjection(obj.id)}
                            disabled={actionBusy}
                            style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 8px', fontSize: '11px' }}
                          >
                            Resolve
                          </button>
                        )}
                      </div>
                    ))}
                    <form onSubmit={handleRaiseObjection} style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                      <input
                        type="text"
                        value={objectionText}
                        onChange={(e) => setObjectionText(e.target.value)}
                        placeholder="Raise an architectural objection (blocks ratification until resolved)..."
                        style={SHARED_STYLES['input']}
                      />
                      <button type="submit" disabled={actionBusy} style={SHARED_STYLES['btnSecondary']}>
                        Object
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Lifecycle & Audit History */}
              <div style={SHARED_STYLES['cardElevated']}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '8px' }}>
                  Lifecycle & Audit History ({detail.ledgerEntries.length} events)
                </div>
                {detail.ledgerEntries.length === 0 ? (
                  <div style={{ fontSize: '12px', color: THEME.textMuted }}>No audit events recorded yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                    {detail.ledgerEntries.map((entry) => (
                      <div
                        key={entry.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: '12px',
                          padding: '6px 8px',
                          background: THEME.bgInput,
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      >
                        <span style={{ color: THEME.textPrimary }}>
                          <code style={{ ...SHARED_STYLES['code'], marginRight: '6px' }}>{entry.action}</code>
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
