import React, { useMemo, useState } from 'react';
import Button from '@atlaskit/button/new';
import EmptyState from '@atlaskit/empty-state';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  type UiActor,
  type UiDecision,
  type UiException,
} from '../theme/styles';
import { presentDecisionStatus, sanitizePlainSentence } from '../utils/plain-language';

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
      return { allowed: false, reason: 'Sign in with Jira to review approvals.' };
    }
    if (d.owner === actor.accountId || d.proposedBy === actor.accountId) {
      return {
        allowed: false,
        reason: 'You proposed or own this decision, so another reviewer must sign off.',
      };
    }
    const approvers = d.approvers ?? [];
    if (!approvers.includes(actor.accountId)) {
      return { allowed: false, reason: 'Assigned to other listed approvers on this decision.' };
    }
    if ((d.review?.approvals ?? []).includes(actor.accountId)) {
      return { allowed: false, reason: 'You already signed off on this proposal.' };
    }
    return { allowed: true, reason: 'Waiting for your sign-off' };
  };

  const canActorDecideException = (ex: UiException): { allowed: boolean; reason: string } => {
    if (!actor.accountId) {
      return { allowed: false, reason: 'Sign in with Jira to review exceptions.' };
    }
    if (ex.requestedBy === actor.accountId) {
      return { allowed: false, reason: 'Requesters cannot approve their own exception.' };
    }
    const gov = decisionMap.get(ex.decisionId);
    if (gov) {
      if (gov.owner === actor.accountId || gov.proposedBy === actor.accountId) {
        return { allowed: false, reason: 'Decision owner cannot approve this exception.' };
      }
      const approvers = gov.approvers ?? [];
      if (approvers.length > 0 && !approvers.includes(actor.accountId)) {
        return { allowed: false, reason: 'Assigned to listed approvers of the decision.' };
      }
    }
    return { allowed: true, reason: 'Waiting for your sign-off' };
  };

  const handleApproveDecision = async (decisionId: string) => {
    setBusyKey(`dec:${decisionId}`);
    setFeedback(null);
    try {
      const res = (await invoke('approveDecision', { decisionId })) as { ratified?: boolean };
      setFeedback({
        kind: 'success',
        text: res.ratified
          ? `Decision ${decisionId} is now approved and active.`
          : `Your approval for ${decisionId} was recorded. Waiting for remaining approvers.`,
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
      setFeedback({ kind: 'success', text: `Proposal ${decisionId} was rejected.` });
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
      await invoke('approveException', { exceptionId });
      setFeedback({ kind: 'success', text: `Temporary exception ${exceptionId} approved.` });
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
      setFeedback({ kind: 'error', text: 'Rejection reason must be at least 5 characters.' });
      return;
    }
    setBusyKey(`exc-rej:${exceptionId}`);
    setFeedback(null);
    try {
      await invoke('rejectException', {
        exceptionId,
        reason: rejectExceptionReason.trim(),
      });
      setFeedback({ kind: 'success', text: `Exception request ${exceptionId} rejected.` });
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

  const actionableDecisions = pendingDecisions.filter((d) => canActorApproveDecision(d).allowed);
  const otherDecisions = pendingDecisions.filter((d) => !canActorApproveDecision(d).allowed);
  const actionableExceptions = pendingExceptions.filter((ex) => canActorDecideException(ex).allowed);
  const otherExceptions = pendingExceptions.filter((ex) => !canActorDecideException(ex).allowed);

  const cardStyle: React.CSSProperties = {
    border: `1px solid ${token('color.border')}`,
    borderRadius: token('radius.small', '4px'),
    background: token('elevation.surface.raised'),
    padding: token('space.200', '16px'),
    display: 'flex',
    flexDirection: 'column',
    gap: token('space.150', '12px'),
  };

  const rowStyle: React.CSSProperties = {
    border: `1px solid ${token('color.border')}`,
    borderRadius: token('radius.small', '4px'),
    background: token('elevation.surface.sunken'),
    padding: token('space.150', '12px'),
    display: 'flex',
    flexDirection: 'column',
    gap: token('space.100', '8px'),
  };

  const renderDecisionRow = (d: UiDecision) => {
    const auth = canActorApproveDecision(d);
    const statusMeta = presentDecisionStatus(d.status);
    const approvalsCount = d.review?.approvals.length ?? 0;
    const quorum = d.review?.quorum ?? 1;
    const unresolvedObjections = (d.review?.objections ?? []).filter((o) => !o.resolved).length;
    const isSampleRow = d.isSample === true || mode === 'demo';

    return (
      <div key={d.id} style={rowStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <code style={SHARED_STYLES['code']}>{d.id}</code>
              <strong style={{ fontSize: '14px', color: token('color.text') }}>{d.title}</strong>
              <Lozenge appearance={statusMeta.appearance} isBold>
                {statusMeta.label}
              </Lozenge>
              {isSampleRow && <Lozenge appearance="moved">SAMPLE</Lozenge>}
              {unresolvedObjections > 0 && (
                <Lozenge appearance="removed">
                  {unresolvedObjections} open concern{unresolvedObjections === 1 ? '' : 's'}
                </Lozenge>
              )}
            </div>
            <div style={{ fontSize: '12px', color: token('color.text.subtle') }}>
              {sanitizePlainSentence(d.statement ?? d.summary, 'Proposed decision rule.')}
            </div>
            <div style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
              Owner: {d.ownerDisplayName ?? d.owner} · Domain: {d.domain} · Sign-offs: {approvalsCount}/{quorum} · Created {formatShortDate(d.createdAt)}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <Button appearance="subtle" onClick={() => onOpenDecision(d.id)}>
              View details
            </Button>
            <Button
              appearance="primary"
              isDisabled={!auth.allowed || busyKey !== null}
              onClick={() => void handleApproveDecision(d.id)}
            >
              {busyKey === `dec:${d.id}` ? 'Approving...' : 'Approve'}
            </Button>
            {auth.allowed && (
              <Button
                appearance="danger"
                isDisabled={busyKey !== null}
                onClick={() => {
                  setRejectingDecisionId(rejectingDecisionId === d.id ? null : d.id);
                  setRejectDecisionReason('');
                }}
              >
                Reject
              </Button>
            )}
          </div>
        </div>

        <div
          style={{
            fontSize: '12px',
            color: auth.allowed ? token('color.text.success') : token('color.text.subtle'),
          }}
        >
          {auth.reason}
        </div>

        {rejectingDecisionId === d.id && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: '220px' }}>
              <Textfield
                aria-label="Decision rejection reason"
                value={rejectDecisionReason}
                onChange={(e) => setRejectDecisionReason((e.target as HTMLInputElement).value)}
                placeholder="Reason for rejecting (at least 5 characters)..."
              />
            </div>
            <Button
              appearance="danger"
              isDisabled={busyKey !== null}
              onClick={() => void handleRejectDecision(d.id)}
            >
              Confirm reject
            </Button>
          </div>
        )}
      </div>
    );
  };

  const renderExceptionRow = (ex: UiException) => {
    const auth = canActorDecideException(ex);
    const isSampleRow = mode === 'demo';
    return (
      <div key={ex.id} style={rowStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <code style={SHARED_STYLES['code']}>{ex.id}</code>
              <strong style={{ fontSize: '14px', color: token('color.text') }}>
                Temporary exception for {ex.subjectId} ({ex.decisionId})
              </strong>
              <Lozenge appearance="inprogress" isBold>
                Waiting for approval
              </Lozenge>
              {isSampleRow && <Lozenge appearance="moved">SAMPLE</Lozenge>}
            </div>
            <div style={{ fontSize: '13px', color: token('color.text.subtle') }}>{ex.reason}</div>
            <div style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
              Expires {formatShortDate(ex.expiresAt)}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <Button appearance="subtle" onClick={() => onOpenDecision(ex.decisionId)}>
              View {ex.decisionId}
            </Button>
            <Button
              appearance="primary"
              isDisabled={!auth.allowed || busyKey !== null}
              onClick={() => void handleApproveException(ex.id)}
            >
              {busyKey === `exc:${ex.id}` ? 'Approving...' : 'Approve exception'}
            </Button>
            {auth.allowed && (
              <Button
                appearance="danger"
                isDisabled={busyKey !== null}
                onClick={() => {
                  setRejectingExceptionId(rejectingExceptionId === ex.id ? null : ex.id);
                  setRejectExceptionReason('');
                }}
              >
                Reject exception
              </Button>
            )}
          </div>
        </div>

        <div
          style={{
            fontSize: '12px',
            color: auth.allowed ? token('color.text.success') : token('color.text.subtle'),
          }}
        >
          {auth.reason}
        </div>

        {rejectingExceptionId === ex.id && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: '220px' }}>
              <Textfield
                aria-label="Exception rejection reason"
                value={rejectExceptionReason}
                onChange={(e) => setRejectExceptionReason((e.target as HTMLInputElement).value)}
                placeholder="Reason for rejecting exception (at least 5 characters)..."
              />
            </div>
            <Button
              appearance="danger"
              isDisabled={busyKey !== null}
              onClick={() => void handleRejectException(ex.id)}
            >
              Confirm reject
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
      {/* Screen purpose + one primary action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: token('space.150', '12px'),
        }}
      >
        <p style={{ margin: 0, fontSize: '14px', color: token('color.text.subtle') }}>
          Review decisions and temporary exceptions waiting for your sign-off.
        </p>
        <Button appearance="primary" onClick={onOpenNewDecision}>
          Create decision
        </Button>
      </div>

      {feedback && (
        <SectionMessage appearance={feedback.kind === 'success' ? 'success' : 'error'}>
          <p>{feedback.text}</p>
        </SectionMessage>
      )}

      {pendingDecisions.length === 0 && pendingExceptions.length === 0 ? (
        <EmptyState
          header="Nothing waiting for approval"
          description="New decision proposals and temporary exception requests will appear here when they need a reviewer to sign off."
          primaryAction={
            <Button appearance="primary" onClick={onOpenNewDecision}>
              Create decision
            </Button>
          }
        />
      ) : (
        <>
          {/* Section 1: Waiting for signed-in user */}
          <section style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: token('color.text') }}>
                Waiting for you
              </h2>
              <Lozenge appearance="inprogress">
                {actionableDecisions.length + actionableExceptions.length}
              </Lozenge>
            </div>
            {actionableDecisions.length === 0 && actionableExceptions.length === 0 ? (
              <p style={{ margin: 0, fontSize: '13px', color: token('color.text.subtlest') }}>
                No pending decisions or exceptions are assigned to your Jira account right now.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.100', '8px') }}>
                {actionableDecisions.map(renderDecisionRow)}
                {actionableExceptions.map(renderExceptionRow)}
              </div>
            )}
          </section>

          {/* Section 2: Waiting on other reviewers */}
          {(otherDecisions.length > 0 || otherExceptions.length > 0) && (
            <section style={cardStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: token('color.text') }}>
                  Waiting on other reviewers
                </h2>
                <Lozenge appearance="default">
                  {otherDecisions.length + otherExceptions.length}
                </Lozenge>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.100', '8px') }}>
                {otherDecisions.map(renderDecisionRow)}
                {otherExceptions.map(renderExceptionRow)}
              </div>
            </section>
          )}
        </>
      )}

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
          Details
        </summary>
        <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div>
            Backend authorization checks your authenticated Jira <code>accountId</code> and blocks self-approval by owners, proposers, and exception requesters.
          </div>
          <div>
            Pending totals: {pendingDecisions.length} decision proposal(s) and {pendingExceptions.length} exception request(s).
          </div>
        </div>
      </details>
    </div>
  );
}
