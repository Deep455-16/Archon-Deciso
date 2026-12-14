import React, { useMemo, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiActor,
  type UiDecision,
  type UiException,
} from '../theme/styles';

interface ApprovalCenterProps {
  readonly actor: UiActor;
  readonly decisions: readonly UiDecision[];
  readonly exceptions: readonly UiException[];
  readonly onOpenDecision: (decisionId: string) => void;
  readonly onOpenNewDecision: () => void;
  readonly onRefresh: () => void;
}

export function ApprovalCenter({
  actor,
  decisions,
  exceptions,
  onOpenDecision,
  onOpenNewDecision,
  onRefresh,
}: ApprovalCenterProps) {
  const { invoke, mode } = useForge();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [rejectingDecisionId, setRejectingDecisionId] = useState<string | null>(null);
  const [rejectDecisionReason, setRejectDecisionReason] = useState('');
  const [rejectingExceptionId, setRejectingExceptionId] = useState<string | null>(null);
  const [rejectExceptionReason, setRejectExceptionReason] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const decisionMap = useMemo(() => new Map(decisions.map((d) => [d.id, d])), [decisions]);
  const pendingDecisions = useMemo(
    () => decisions.filter((d) => d.status === 'In Review' || d.status === 'Proposed'),
    [decisions],
  );
  const pendingExceptions = useMemo(
    () => exceptions.filter((e) => e.status === 'pending'),
    [exceptions],
  );

  const canActorApproveDecision = (d: UiDecision): { allowed: boolean; reason: string } => {
    if (!actor.accountId) {
      return { allowed: false, reason: 'Authenticated Jira account required.' };
    }
    if (d.owner === actor.accountId || d.proposedBy === actor.accountId) {
      return { allowed: false, reason: 'Self-approval blocked: proposer/owner cannot approve.' };
    }
    const approvers = d.approvers ?? [];
    if (!approvers.includes(actor.accountId)) {
      return { allowed: false, reason: 'Your Jira account is not listed as an approver.' };
    }
    if ((d.review?.approvals ?? []).includes(actor.accountId)) {
      return { allowed: false, reason: 'You already recorded an approval vote.' };
    }
    return { allowed: true, reason: 'Authorized approver' };
  };

  const canActorDecideException = (ex: UiException): { allowed: boolean; reason: string } => {
    if (!actor.accountId) {
      return { allowed: false, reason: 'Authenticated Jira account required.' };
    }
    if (ex.requestedBy === actor.accountId) {
      return { allowed: false, reason: 'Self-approval blocked: requester cannot approve.' };
    }
    const gov = decisionMap.get(ex.decisionId);
    if (gov) {
      if (gov.owner === actor.accountId || gov.proposedBy === actor.accountId) {
        return { allowed: false, reason: 'Decision owner/proposer cannot approve exception.' };
      }
      const approvers = gov.approvers ?? [];
      if (approvers.length > 0 && !approvers.includes(actor.accountId)) {
        return { allowed: false, reason: 'Only registered approvers on the decision may approve.' };
      }
    }
    return { allowed: true, reason: 'Authorized reviewer' };
  };

  const handleApproveDecision = async (decisionId: string) => {
    setBusyKey(`dec:${decisionId}`);
    setFeedback(null);
    try {
      const res = (await invoke('approveDecision', { decisionId })) as { ratified?: boolean };
      setFeedback({
        kind: 'success',
        text: res.ratified
          ? `Decision ${decisionId} ratified and activated in Gate A.`
          : `Approval recorded on ${decisionId}. Awaiting remaining quorum votes.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : `Failed to approve ${decisionId}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectDecision = async (decisionId: string) => {
    if (rejectDecisionReason.trim().length < 5) {
      setFeedback({ kind: 'error', text: 'Rejection reason must be at least 5 characters.' });
      return;
    }
    setBusyKey(`dec-rej:${decisionId}`);
    setFeedback(null);
    try {
      await invoke('rejectDecision', { decisionId, reason: rejectDecisionReason.trim() });
      setFeedback({ kind: 'success', text: `Proposal ${decisionId} rejected (Reversed).` });
      setRejectingDecisionId(null);
      setRejectDecisionReason('');
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : `Failed to reject ${decisionId}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveException = async (exceptionId: string) => {
    setBusyKey(`exc:${exceptionId}`);
    setFeedback(null);
    try {
      await invoke('approveException', {
        exceptionId,
        note: 'Approved via Approval Center',
      });
      setFeedback({ kind: 'success', text: `Exception ${exceptionId} approved and activated.` });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : `Failed to approve ${exceptionId}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectException = async (exceptionId: string) => {
    if (rejectExceptionReason.trim().length < 5) {
      setFeedback({ kind: 'error', text: 'Exception rejection reason must be at least 5 characters.' });
      return;
    }
    setBusyKey(`exc-rej:${exceptionId}`);
    setFeedback(null);
    try {
      await invoke('rejectException', {
        exceptionId,
        reason: rejectExceptionReason.trim(),
      });
      setFeedback({ kind: 'success', text: `Exception ${exceptionId} rejected.` });
      setRejectingExceptionId(null);
      setRejectExceptionReason('');
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : `Failed to reject ${exceptionId}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Approval Center ({pendingDecisions.length} decisions · {pendingExceptions.length} exceptions)
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Backend-enforced quorum governance for {mode === 'demo' ? 'Demo Sandbox [SAMPLE]' : 'Connected Organisation'} proposals and time-boxed waivers. Self-approval is always rejected.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
            Refresh Queue
          </button>
          <button type="button" onClick={onOpenNewDecision} style={SHARED_STYLES['btnPrimary']}>
            + Propose Decision
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          style={
            feedback.kind === 'error'
              ? SHARED_STYLES['errorBanner']
              : SHARED_STYLES['successBanner']
          }
        >
          {feedback.text}
        </div>
      )}

      {/* Pending Decision Proposals */}
      <section style={SHARED_STYLES['card']}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
            Decision Proposals Awaiting Quorum ({pendingDecisions.length})
          </h3>
        </div>

        {pendingDecisions.length === 0 ? (
          <div style={{ fontSize: '13px', color: THEME.textMuted, padding: '12px 0' }}>
            No architectural decision proposals are currently awaiting approval in {mode === 'demo' ? 'Demo Sandbox' : 'Connected Organisation'} mode.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {pendingDecisions.map((d) => {
              const auth = canActorApproveDecision(d);
              const approvalsCount = d.review?.approvals.length ?? 0;
              const quorum = d.review?.quorum ?? 1;
              const unresolvedObjections = (d.review?.objections ?? []).filter((o) => !o.resolved).length;
              return (
                <div
                  key={d.id}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    border: `1px solid ${THEME.border}`,
                    background: THEME.bgInput,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={SHARED_STYLES['code']}>{d.id}</span>
                        <strong style={{ fontSize: '14px', color: THEME.textPrimary }}>{d.title}</strong>
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(d.status) }}>
                          {d.status}
                        </span>
                        <span style={SHARED_STYLES['badge']}>
                          Quorum {approvalsCount}/{quorum}
                        </span>
                        {unresolvedObjections > 0 && (
                          <span style={{ ...SHARED_STYLES['badge'], background: THEME.redSoft, color: THEME.redText }}>
                            {unresolvedObjections} unresolved objection(s)
                          </span>
                        )}
                      </div>
                      <div style={{ marginTop: '4px', fontSize: '12px', color: THEME.textSecondary }}>
                        Owner: {d.ownerDisplayName ?? d.owner} · Domain: {d.domain} · Created: {formatShortDate(d.createdAt)}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onOpenDecision(d.id)}
                        style={SHARED_STYLES['btnSecondary']}
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        disabled={!auth.allowed || busyKey !== null}
                        title={auth.reason}
                        onClick={() => void handleApproveDecision(d.id)}
                        style={{
                          ...SHARED_STYLES['btnPrimary'],
                          opacity: auth.allowed ? 1 : 0.5,
                          cursor: auth.allowed ? 'pointer' : 'not-allowed',
                        }}
                      >
                        {busyKey === `dec:${d.id}` ? 'Approving...' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setRejectingDecisionId(rejectingDecisionId === d.id ? null : d.id);
                          setRejectDecisionReason('');
                        }}
                        style={SHARED_STYLES['btnDanger']}
                      >
                        Reject
                      </button>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: auth.allowed ? THEME.emeraldText : THEME.amberText }}>
                    Authorization check ({actor.accountId ?? 'anonymous'}): {auth.reason}
                  </div>

                  {rejectingDecisionId === d.id && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                      <input
                        type="text"
                        value={rejectDecisionReason}
                        onChange={(e) => setRejectDecisionReason(e.target.value)}
                        placeholder="Rejection reason (min 5 chars)..."
                        style={{ ...SHARED_STYLES['input'], flex: 1, minWidth: '220px' }}
                      />
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleRejectDecision(d.id)}
                        style={SHARED_STYLES['btnDanger']}
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pending Exception Requests */}
      <section style={SHARED_STYLES['card']}>
        <h3 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 700, color: THEME.textPrimary }}>
          Time-Boxed Exception Requests Awaiting Review ({pendingExceptions.length})
        </h3>
        {pendingExceptions.length === 0 ? (
          <div style={{ fontSize: '13px', color: THEME.textMuted, padding: '8px 0' }}>
            No pending exception requests require approval right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {pendingExceptions.map((ex) => {
              const auth = canActorDecideException(ex);
              return (
                <div
                  key={ex.id}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    border: `1px solid ${THEME.border}`,
                    background: THEME.bgInput,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={SHARED_STYLES['code']}>{ex.id}</span>
                        <strong style={{ fontSize: '13px', color: THEME.textPrimary }}>
                          Waiver for {ex.subjectId} against {ex.decisionId}
                        </strong>
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(ex.status) }}>
                          {ex.status}
                        </span>
                      </div>
                      <div style={{ marginTop: '4px', fontSize: '12px', color: THEME.textSecondary }}>
                        {ex.reason}
                      </div>
                      <div style={{ marginTop: '4px', fontSize: '11px', color: THEME.textMuted }}>
                        Requested by {ex.requestedBy} · Expires {formatShortDate(ex.expiresAt)}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => onOpenDecision(ex.decisionId)}
                        style={SHARED_STYLES['btnSecondary']}
                      >
                        Inspect {ex.decisionId}
                      </button>
                      <button
                        type="button"
                        disabled={!auth.allowed || busyKey !== null}
                        title={auth.reason}
                        onClick={() => void handleApproveException(ex.id)}
                        style={{
                          ...SHARED_STYLES['btnPrimary'],
                          opacity: auth.allowed ? 1 : 0.5,
                          cursor: auth.allowed ? 'pointer' : 'not-allowed',
                        }}
                      >
                        {busyKey === `exc:${ex.id}` ? 'Approving...' : 'Approve Waiver'}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setRejectingExceptionId(rejectingExceptionId === ex.id ? null : ex.id);
                          setRejectExceptionReason('');
                        }}
                        style={SHARED_STYLES['btnDanger']}
                      >
                        Reject Waiver
                      </button>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: auth.allowed ? THEME.emeraldText : THEME.amberText }}>
                    Authorization check ({actor.accountId ?? 'anonymous'}): {auth.reason}
                  </div>

                  {rejectingExceptionId === ex.id && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                      <input
                        type="text"
                        value={rejectExceptionReason}
                        onChange={(e) => setRejectExceptionReason(e.target.value)}
                        placeholder="Waiver rejection reason (min 5 chars)..."
                        style={{ ...SHARED_STYLES['input'], flex: 1, minWidth: '220px' }}
                      />
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleRejectException(ex.id)}
                        style={SHARED_STYLES['btnDanger']}
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
