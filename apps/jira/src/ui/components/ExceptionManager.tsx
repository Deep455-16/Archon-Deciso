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

interface ExceptionManagerProps {
  readonly actor: UiActor;
  readonly exceptions: readonly UiException[];
  readonly decisions: readonly UiDecision[];
  readonly onRefresh: () => void;
  readonly loading: boolean;
  readonly error: string | null;
}

type FilterTab = 'all' | 'pending' | 'active' | 'expired' | 'closed';

export function ExceptionManager({
  actor,
  exceptions,
  decisions,
  onRefresh,
  loading,
  error,
}: ExceptionManagerProps) {
  const { invoke } = useForge();
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [showRequestForm, setShowRequestForm] = useState(false);

  // Request exception form state (requestedBy comes exclusively from backend context)
  const [decisionId, setDecisionId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [reason, setReason] = useState('');
  const [requestedDays, setRequestedDays] = useState(14);
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Inline action drawers (zero browser alert/prompt/confirm)
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [extendingId, setExtendingId] = useState<string | null>(null);
  const [extensionDays, setExtensionDays] = useState(14);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revocationReason, setRevocationReason] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const decisionMap = useMemo(() => {
    const map = new Map<string, UiDecision>();
    for (const d of decisions) map.set(d.id, d);
    return map;
  }, [decisions]);

  const counts = useMemo(
    () => ({
      all: exceptions.length,
      pending: exceptions.filter((e) => e.status === 'pending').length,
      active: exceptions.filter((e) => e.status === 'active').length,
      expired: exceptions.filter((e) => e.status === 'expired').length,
      closed: exceptions.filter((e) => e.status === 'revoked' || e.status === 'rejected').length,
    }),
    [exceptions],
  );

  const filtered = useMemo(() => {
    if (activeTab === 'all') return exceptions;
    if (activeTab === 'closed') {
      return exceptions.filter((e) => e.status === 'revoked' || e.status === 'rejected');
    }
    return exceptions.filter((e) => e.status === activeTab);
  }, [exceptions, activeTab]);

  const canActorDecide = (ex: UiException): { allowed: boolean; hint: string } => {
    if (!actor.accountId) {
      return { allowed: false, hint: 'Authenticated Jira account required.' };
    }
    if (ex.requestedBy === actor.accountId) {
      return { allowed: false, hint: 'Self-approval blocked (requester cannot approve).' };
    }
    const dec = decisionMap.get(ex.decisionId);
    if (dec) {
      if (dec.owner === actor.accountId || dec.proposedBy === actor.accountId) {
        return { allowed: false, hint: 'Decision owner/proposer cannot approve exceptions.' };
      }
      const approvers = dec.approvers ?? [];
      if (approvers.length > 0 && !approvers.includes(actor.accountId)) {
        return {
          allowed: false,
          hint: 'Only registered approvers of the governing decision may decide.',
        };
      }
    }
    return { allowed: true, hint: 'Authorized reviewer' };
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!decisionId.trim()) {
      setFeedback({ kind: 'error', text: 'Select the governing decision.' });
      return;
    }
    if (!subjectId.trim()) {
      setFeedback({ kind: 'error', text: 'Enter the Jira issue key or change subject ID.' });
      return;
    }
    if (reason.trim().length < 5) {
      setFeedback({ kind: 'error', text: 'Provide a clear justification (at least 5 characters).' });
      return;
    }

    setSubmittingRequest(true);
    try {
      await invoke('requestException', {
        decisionId: decisionId.trim(),
        subjectId: subjectId.trim(),
        reason: reason.trim(),
        requestedDays,
      });
      setFeedback({
        kind: 'success',
        text: `Exception request submitted for ${subjectId.trim()} (awaiting authorized approver).`,
      });
      setShowRequestForm(false);
      setDecisionId('');
      setSubjectId('');
      setReason('');
      setRequestedDays(14);
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit exception request.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleApprove = async (ex: UiException) => {
    setFeedback(null);
    setBusyId(ex.id);
    try {
      await invoke('approveException', {
        exceptionId: ex.id,
        note: 'Approved via Exception Governance Console',
      });
      setFeedback({ kind: 'success', text: `Exception ${ex.id} approved and activated.` });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Approval failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectConfirm = async (exceptionId: string) => {
    if (!rejectReason.trim()) {
      setFeedback({ kind: 'error', text: 'Enter a rejection reason.' });
      return;
    }
    setFeedback(null);
    setBusyId(exceptionId);
    try {
      await invoke('rejectException', {
        exceptionId,
        reason: rejectReason.trim(),
      });
      setRejectingId(null);
      setRejectReason('');
      setFeedback({ kind: 'success', text: `Exception ${exceptionId} rejected.` });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Rejection failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleExtendConfirm = async (exceptionId: string) => {
    setFeedback(null);
    setBusyId(exceptionId);
    try {
      await invoke('extendException', { exceptionId, extensionDays });
      setExtendingId(null);
      setFeedback({
        kind: 'success',
        text: `Extended ${exceptionId} by ${extensionDays} days.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to extend exception.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeConfirm = async (exceptionId: string) => {
    if (!revocationReason.trim()) {
      setFeedback({ kind: 'error', text: 'Provide a revocation reason.' });
      return;
    }
    setFeedback(null);
    setBusyId(exceptionId);
    try {
      await invoke('revokeException', {
        exceptionId,
        revocationReason: revocationReason.trim(),
      });
      setRevokingId(null);
      setRevocationReason('');
      setFeedback({ kind: 'success', text: `Exception ${exceptionId} revoked.` });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to revoke exception.',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (loading && exceptions.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary }}>
        Loading exceptions...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <div style={{ marginBottom: '8px' }}>Error loading exceptions: {error}</div>
        <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header */}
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
            Time-Boxed Exceptions
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Two-step waiver governance: requests bind to your Jira account and require an independent
            registered approver.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setShowRequestForm((prev) => !prev);
            }}
            style={SHARED_STYLES['btnPrimary']}
          >
            {showRequestForm ? 'Close Request Form' : '+ Request Exception'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          style={
            feedback.kind === 'error'
              ? SHARED_STYLES['errorBanner']
              : SHARED_STYLES['successBanner']
          }
        >
          {feedback.text}
        </div>
      )}

      {/* Request Exception Form */}
      {showRequestForm && (
        <form
          onSubmit={handleRequestSubmit}
          style={{
            ...SHARED_STYLES['cardElevated'],
            borderColor: THEME.borderAccent,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
              Request Time-Boxed Exception
            </div>
            <span style={{ fontSize: '12px', color: THEME.textSecondary }}>
              Requester (from Jira session):{' '}
              <strong style={{ color: THEME.textPrimary }}>{actor.displayName}</strong>
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px',
            }}
          >
            <div>
              <label style={SHARED_STYLES['label']} htmlFor="ex-decision">
                Governing Decision *
              </label>
              <select
                id="ex-decision"
                value={decisionId}
                onChange={(e) => setDecisionId(e.target.value)}
                style={{ ...SHARED_STYLES['select'], marginTop: '4px' }}
              >
                <option value="">Select decision...</option>
                {decisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} — {d.title} ({d.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={SHARED_STYLES['label']} htmlFor="ex-subject">
                Jira Issue Key / Subject *
              </label>
              <input
                id="ex-subject"
                type="text"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                placeholder="e.g. ENGS-30 or PAY-104"
                style={{ ...SHARED_STYLES['input'], marginTop: '4px' }}
              />
            </div>
            <div>
              <label style={SHARED_STYLES['label']} htmlFor="ex-days">
                Requested Duration *
              </label>
              <select
                id="ex-days"
                value={requestedDays}
                onChange={(e) => setRequestedDays(Number(e.target.value))}
                style={{ ...SHARED_STYLES['select'], marginTop: '4px' }}
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
                <option value={60}>60 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>
          </div>

          <div>
            <label style={SHARED_STYLES['label']} htmlFor="ex-reason">
              Architectural Justification & Remediation Plan *
            </label>
            <textarea
              id="ex-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why a temporary waiver is needed and when remediation completes..."
              style={{ ...SHARED_STYLES['input'], marginTop: '4px', resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setShowRequestForm(false)}
              style={SHARED_STYLES['btnSecondary']}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingRequest}
              style={{
                ...SHARED_STYLES['btnPrimary'],
                opacity: submittingRequest ? 0.6 : 1,
              }}
            >
              {submittingRequest ? 'Submitting...' : 'Submit Waiver Request'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {(
          [
            ['all', `All (${counts.all})`],
            ['pending', `Awaiting Approval (${counts.pending})`],
            ['active', `Active (${counts.active})`],
            ['expired', `Expired (${counts.expired})`],
            ['closed', `Revoked / Rejected (${counts.closed})`],
          ] as Array<[FilterTab, string]>
        ).map(([key, label]) => {
          const isCurrent = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                border: `1px solid ${isCurrent ? THEME.borderAccent : THEME.border}`,
                background: isCurrent ? THEME.accentSoft : THEME.bgSurface,
                color: isCurrent ? THEME.accentText : THEME.textSecondary,
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Exception List */}
      {filtered.length === 0 ? (
        <div
          style={{
            ...SHARED_STYLES['card'],
            textAlign: 'center',
            padding: '32px 16px',
            color: THEME.textSecondary,
          }}
        >
          No exceptions in this category.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {filtered.map((ex) => {
            const dec = decisionMap.get(ex.decisionId);
            const authCheck = canActorDecide(ex);
            const isBusy = busyId === ex.id;
            return (
              <div
                key={ex.id}
                style={{
                  ...SHARED_STYLES['card'],
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={SHARED_STYLES['code']}>{ex.id}</span>
                    <span
                      style={{
                        ...SHARED_STYLES['badge'],
                        ...statusBadgeStyle(ex.status),
                      }}
                    >
                      {ex.status.toUpperCase()}
                    </span>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>
                      {ex.subjectId}
                    </span>
                    <span style={{ fontSize: '12px', color: THEME.textSecondary }}>
                      vs <code style={SHARED_STYLES['code']}>{ex.decisionId}</code>
                      {dec ? ` (${dec.title})` : ''}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: THEME.textMuted }}>
                    Created {formatShortDate(ex.createdAt)} · Expires {formatShortDate(ex.expiresAt)}
                  </div>
                </div>

                <div style={{ fontSize: '13px', color: THEME.textPrimary, lineHeight: 1.45 }}>
                  {ex.reason}
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '16px',
                    fontSize: '12px',
                    color: THEME.textSecondary,
                  }}
                >
                  <span>
                    Requested by: <code style={SHARED_STYLES['code']}>{ex.requestedBy}</code>
                  </span>
                  {ex.approvedBy && (
                    <span>
                      Approved by: <code style={SHARED_STYLES['code']}>{ex.approvedBy}</code>
                    </span>
                  )}
                  {ex.requestedDays && <span>Duration: {ex.requestedDays}d</span>}
                  {ex.decisionNote && <span>Note: {ex.decisionNote}</span>}
                  {ex.revocationReason && <span>Revocation: {ex.revocationReason}</span>}
                </div>

                {/* Pending Actions */}
                {ex.status === 'pending' && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      paddingTop: '8px',
                      borderTop: `1px solid ${THEME.border}`,
                    }}
                  >
                    <span
                      style={{
                        fontSize: '12px',
                        color: authCheck.allowed ? THEME.emerald : THEME.amber,
                      }}
                    >
                      {authCheck.hint}
                    </span>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        disabled={isBusy || !authCheck.allowed}
                        onClick={() => handleApprove(ex)}
                        style={{
                          ...SHARED_STYLES['btnSuccess'],
                          opacity: isBusy || !authCheck.allowed ? 0.5 : 1,
                        }}
                      >
                        {isBusy ? 'Processing...' : 'Approve Waiver'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || !authCheck.allowed}
                        onClick={() => {
                          setRejectingId(rejectingId === ex.id ? null : ex.id);
                          setRejectReason('');
                        }}
                        style={{
                          ...SHARED_STYLES['btnDanger'],
                          opacity: isBusy || !authCheck.allowed ? 0.5 : 1,
                        }}
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}

                {rejectingId === ex.id && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      padding: '10px',
                      borderRadius: '8px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.borderStrong}`,
                    }}
                  >
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Rejection reason..."
                      style={{ ...SHARED_STYLES['input'], flex: 1, minWidth: '200px' }}
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRejectConfirm(ex.id)}
                      style={SHARED_STYLES['btnDanger']}
                    >
                      Confirm Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejectingId(null)}
                      style={SHARED_STYLES['btnSecondary']}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Active Actions */}
                {ex.status === 'active' && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'flex-end',
                      gap: '8px',
                      paddingTop: '8px',
                      borderTop: `1px solid ${THEME.border}`,
                    }}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setExtendingId(extendingId === ex.id ? null : ex.id);
                        setRevokingId(null);
                      }}
                      style={SHARED_STYLES['btnSecondary']}
                    >
                      Extend Expiry
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRevokingId(revokingId === ex.id ? null : ex.id);
                        setExtendingId(null);
                        setRevocationReason('');
                      }}
                      style={SHARED_STYLES['btnDanger']}
                    >
                      Revoke
                    </button>
                  </div>
                )}

                {extendingId === ex.id && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px',
                      borderRadius: '8px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.borderStrong}`,
                    }}
                  >
                    <span style={{ fontSize: '12px', color: THEME.textSecondary }}>
                      Extend by:
                    </span>
                    <select
                      value={extensionDays}
                      onChange={(e) => setExtensionDays(Number(e.target.value))}
                      style={{ ...SHARED_STYLES['select'], width: 'auto' }}
                    >
                      <option value={7}>7 days</option>
                      <option value={14}>14 days</option>
                      <option value={30}>30 days</option>
                    </select>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleExtendConfirm(ex.id)}
                      style={SHARED_STYLES['btnPrimary']}
                    >
                      Confirm Extend
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtendingId(null)}
                      style={SHARED_STYLES['btnSecondary']}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {revokingId === ex.id && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      padding: '10px',
                      borderRadius: '8px',
                      background: THEME.bgInput,
                      border: `1px solid ${THEME.borderStrong}`,
                    }}
                  >
                    <input
                      type="text"
                      value={revocationReason}
                      onChange={(e) => setRevocationReason(e.target.value)}
                      placeholder="Reason for revoking exception..."
                      style={{ ...SHARED_STYLES['input'], flex: 1, minWidth: '200px' }}
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRevokeConfirm(ex.id)}
                      style={SHARED_STYLES['btnDanger']}
                    >
                      Confirm Revoke
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevokingId(null)}
                      style={SHARED_STYLES['btnSecondary']}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
