import React, { useEffect, useState } from 'react';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  type UiActor,
  type UiAuditEntry,
  type UiDecision,
} from '../theme/styles';
import {
  presentDecisionStatus,
  presentImpactScope,
  presentReversibility,
  sanitizePlainSentence,
} from '../utils/plain-language';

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
  const { invoke, mode } = useForge();
  const [detail, setDetail] = useState<DecisionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [objectionText, setObjectionText] = useState('');

  const loadDetail = async (id: string) => {
    setLoading(true);
    try {
      const res = (await invoke('getDecisionDetail', { decisionId: id })) as DecisionDetailResponse;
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
    void loadDetail(decisionId);
  }, [decisionId, invoke]);

  const d = detail?.decision;
  const approverList =
    d?.approverProfiles ?? (d?.approvers ?? []).map((id) => ({ accountId: id, displayName: id }));
  const completedIds = new Set(d?.review?.approvals ?? []);
  const pendingApprovers = approverList.filter((a) => !completedIds.has(a.accountId));
  const completedApprovers = approverList.filter((a) => completedIds.has(a.accountId));

  const isReviewable = d?.status === 'In Review' || d?.status === 'Proposed';
  const isOwnerOrProposer =
    Boolean(actor.accountId) &&
    (d?.owner === actor.accountId || d?.proposedBy === actor.accountId);
  const isListedApprover =
    Boolean(actor.accountId) && approverList.some((a) => a.accountId === actor.accountId);
  const alreadyVoted = Boolean(actor.accountId && completedIds.has(actor.accountId));
  const canApprove = Boolean(
    isReviewable && actor.authenticated && isListedApprover && !isOwnerOrProposer && !alreadyVoted,
  );
  const isSampleRecord = Boolean(d?.isSample || mode === 'demo');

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
          ? `Approval recorded. Required approvals met and ${decisionId} is now Approved and active.`
          : 'Approval vote recorded. Waiting for remaining required approvers.',
      });
      await loadDetail(decisionId);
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
      setFeedback({ kind: 'success', text: `Proposal ${decisionId} has been rejected.` });
      setShowRejectBox(false);
      setRejectReason('');
      await loadDetail(decisionId);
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
      await loadDetail(decisionId);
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
      await loadDetail(decisionId);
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

  const statusPresentation = d ? presentDecisionStatus(d.status) : null;

  return (
    <ModalTransition>
      <ModalDialog width="large" onClose={onClose} label={`Decision ${decisionId}`}>
        <ModalHeader hasCloseButton closeButtonLabel="Close decision details">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <code style={SHARED_STYLES['code']}>{decisionId}</code>
              {statusPresentation && (
                <Lozenge appearance={statusPresentation.appearance} isBold>
                  {statusPresentation.label}
                </Lozenge>
              )}
              {isSampleRecord && <Lozenge appearance="moved">SAMPLE</Lozenge>}
            </div>
            <ModalTitle>{d?.title ?? 'Loading decision...'}</ModalTitle>
          </div>
        </ModalHeader>

        <ModalBody>
          <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
            {feedback && (
              <SectionMessage appearance={feedback.kind === 'success' ? 'success' : 'error'}>
                <p>{feedback.text}</p>
              </SectionMessage>
            )}

            {loading || !d ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: token('space.100', '8px'),
                  padding: token('space.400', '32px'),
                  color: token('color.text.subtle'),
                }}
              >
                <Spinner size="medium" />
                <span>Loading decision record...</span>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: token('space.100', '8px'),
                  }}
                >
                  {[
                    { label: 'Domain', value: d.domain },
                    { label: 'Owner', value: d.ownerDisplayName ?? d.owner },
                    { label: 'How easy to undo', value: presentReversibility(d.reversibility) },
                    { label: 'Impact scope', value: presentImpactScope(d.blastRadius) },
                    { label: 'Updated', value: formatShortDate(d.updatedAt ?? d.date) },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        border: `1px solid ${token('color.border')}`,
                        borderRadius: token('radius.small', '4px'),
                        padding: token('space.150', '12px'),
                        background: token('elevation.surface.sunken'),
                      }}
                    >
                      <div style={{ fontSize: '11px', color: token('color.text.subtlest') }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: token('color.text'), marginTop: '2px' }}>
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    border: `1px solid ${token('color.border')}`,
                    borderRadius: token('radius.small', '4px'),
                    padding: token('space.200', '16px'),
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: token('color.text.subtle'), marginBottom: '6px' }}>
                    Decision rule
                  </div>
                  <div style={{ fontSize: '14px', color: token('color.text'), lineHeight: 1.55 }}>
                    {d.statement ?? d.summary}
                  </div>
                  {d.rationale && (
                    <div style={{ marginTop: '10px', fontSize: '13px', color: token('color.text.subtle') }}>
                      <strong style={{ color: token('color.text') }}>Why:</strong> {d.rationale}
                    </div>
                  )}
                </div>

                <div className="ad-responsive-equal-2col">
                  <div
                    style={{
                      border: `1px solid ${token('color.border')}`,
                      borderRadius: token('radius.small', '4px'),
                      padding: token('space.150', '12px'),
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 600, color: token('color.text.subtle'), marginBottom: '8px' }}>
                      Applies to services and paths
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                      {(d.affectedServices ?? []).length === 0 ? (
                        <span style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                          No services attached
                        </span>
                      ) : (
                        (d.affectedServices ?? []).map((svc) => (
                          <Lozenge key={svc} appearance="inprogress">
                            {svc}
                          </Lozenge>
                        ))
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {(d.affectedPaths ?? []).map((p) => (
                        <code key={p} style={SHARED_STYLES['code']}>
                          {p}
                        </code>
                      ))}
                    </div>
                  </div>

                  <div
                    style={{
                      border: `1px solid ${token('color.border')}`,
                      borderRadius: token('radius.small', '4px'),
                      padding: token('space.150', '12px'),
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 600, color: token('color.text.subtle'), marginBottom: '8px' }}>
                      Checks ({(d.constraints ?? []).length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {(d.constraints ?? []).map((c) => (
                        <div
                          key={c.id}
                          style={{
                            padding: '8px 10px',
                            borderRadius: token('radius.small', '4px'),
                            background: token('elevation.surface.sunken'),
                            border: `1px solid ${token('color.border')}`,
                            fontSize: '12px',
                          }}
                        >
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <Lozenge appearance={c.polarity === 'forbid' ? 'removed' : 'success'} isBold>
                              {c.polarity === 'forbid' ? 'Must not use' : 'Must use'}
                            </Lozenge>
                            <span style={{ color: token('color.text'), fontWeight: 600 }}>
                              {c.terms.join(', ')}
                            </span>
                          </div>
                          {c.recommendation && (
                            <div style={{ color: token('color.text.subtle'), fontSize: '11px', marginTop: '4px' }}>
                              Guidance: {c.recommendation}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Approval Governance */}
                <div
                  style={{
                    border: `1px solid ${token('color.border')}`,
                    borderRadius: token('radius.small', '4px'),
                    padding: token('space.200', '16px'),
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '10px',
                      flexWrap: 'wrap',
                      gap: '8px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: token('color.text') }}>
                        Approvals ({completedApprovers.length} / {d.review?.quorum ?? 1} required)
                      </div>
                      <div style={{ fontSize: '12px', color: token('color.text.subtle') }}>
                        {isReviewable
                          ? 'Waiting for required approver sign-off before this rule becomes active.'
                          : d.status === 'Approved'
                            ? 'Approved and actively checked against Jira issues and pull requests.'
                            : `Status: ${presentDecisionStatus(d.status).label}`}
                      </div>
                    </div>
                    {isReviewable && canApprove && (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <Button
                          appearance="primary"
                          onClick={() => void handleApprove()}
                          isDisabled={actionBusy}
                        >
                          {actionBusy ? 'Recording...' : 'Approve decision'}
                        </Button>
                        <Button
                          appearance="danger"
                          onClick={() => setShowRejectBox((v) => !v)}
                          isDisabled={actionBusy}
                        >
                          Reject proposal
                        </Button>
                      </div>
                    )}
                  </div>

                  {isReviewable && !canApprove && (
                    <div style={{ marginBottom: '10px' }}>
                      <SectionMessage appearance="warning">
                        <p>
                          {isOwnerOrProposer
                            ? 'Self-approval blocked: as the owner or proposer of this decision, you cannot approve or reject it.'
                            : alreadyVoted
                              ? 'You have already recorded an approval vote for this proposal.'
                              : 'Only designated approvers listed on this decision can approve it.'}
                        </p>
                      </SectionMessage>
                    </div>
                  )}

                  {showRejectBox && (
                    <form
                      onSubmit={(e) => void handleReject(e)}
                      style={{ display: 'flex', gap: '8px', marginBottom: '12px', alignItems: 'center' }}
                    >
                      <div style={{ flex: 1 }}>
                        <Textfield
                          aria-label="Rejection reason"
                          value={rejectReason}
                          onChange={(e) => setRejectReason((e.target as HTMLInputElement).value)}
                          placeholder="Reason for rejecting this proposal (at least 5 characters)..."
                        />
                      </div>
                      <Button type="submit" appearance="danger" isDisabled={actionBusy}>
                        Confirm reject
                      </Button>
                    </form>
                  )}

                  <div className="ad-responsive-equal-2col" style={{ fontSize: '12px' }}>
                    <div>
                      <div style={{ color: token('color.text.success'), fontWeight: 600, marginBottom: '4px' }}>
                        Signed off ({completedApprovers.length})
                      </div>
                      {completedApprovers.length === 0 ? (
                        <div style={{ color: token('color.text.subtlest') }}>None recorded yet</div>
                      ) : (
                        completedApprovers.map((a) => (
                          <div key={a.accountId} style={{ color: token('color.text'), marginBottom: '4px' }}>
                            {a.displayName}
                          </div>
                        ))
                      )}
                    </div>
                    <div>
                      <div style={{ color: token('color.text.warning'), fontWeight: 600, marginBottom: '4px' }}>
                        Waiting for ({pendingApprovers.length})
                      </div>
                      {pendingApprovers.length === 0 ? (
                        <div style={{ color: token('color.text.subtlest') }}>All required approvers completed</div>
                      ) : (
                        pendingApprovers.map((a) => (
                          <div key={a.accountId} style={{ color: token('color.text.subtle'), marginBottom: '4px' }}>
                            {a.displayName}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {isReviewable && (
                    <div
                      style={{
                        marginTop: '12px',
                        paddingTop: '12px',
                        borderTop: `1px solid ${token('color.border')}`,
                      }}
                    >
                      {(d.review?.objections ?? []).map((obj) => (
                        <div
                          key={obj.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 10px',
                            background: token('elevation.surface.sunken'),
                            borderRadius: token('radius.small', '4px'),
                            marginBottom: '6px',
                            fontSize: '12px',
                            gap: '8px',
                          }}
                        >
                          <span>
                            <Lozenge appearance={obj.resolved ? 'success' : 'moved'}>
                              {obj.resolved ? 'Resolved' : 'Open concern'}
                            </Lozenge>{' '}
                            {obj.by}: {obj.summary}
                          </span>
                          {!obj.resolved && canApprove && (
                            <Button
                              appearance="subtle"
                              spacing="compact"
                              onClick={() => void handleResolveObjection(obj.id)}
                              isDisabled={actionBusy}
                            >
                              Resolve
                            </Button>
                          )}
                        </div>
                      ))}
                      <form
                        onSubmit={(e) => void handleRaiseObjection(e)}
                        style={{ display: 'flex', gap: '8px', marginTop: '6px', alignItems: 'center' }}
                      >
                        <div style={{ flex: 1 }}>
                          <Textfield
                            aria-label="Raise a concern"
                            value={objectionText}
                            onChange={(e) => setObjectionText((e.target as HTMLInputElement).value)}
                            placeholder="Raise a concern that must be resolved before approval..."
                          />
                        </div>
                        <Button type="submit" appearance="default" isDisabled={actionBusy}>
                          Raise concern
                        </Button>
                      </form>
                    </div>
                  )}
                </div>

                {/* Technical details collapsed by default */}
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
                  <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {detail.gateB && (
                      <div>
                        <strong>Proposal conflict check:</strong>{' '}
                        {sanitizePlainSentence(detail.gateB.summary, 'Evaluated against existing decisions.')}
                      </div>
                    )}
                    <div>
                      <strong>Raw constraint definitions:</strong>{' '}
                      {(d.constraints ?? [])
                        .map((c) => `${c.id} (${c.polarity} ${c.targetKind}: ${c.pattern || c.terms.join(', ')})`)
                        .join(' · ') || 'None'}
                    </div>
                    <div>
                      <strong>Audit events ({detail.ledgerEntries.length}):</strong>
                      {detail.ledgerEntries.length === 0 ? (
                        <span> None recorded yet.</span>
                      ) : (
                        <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {detail.ledgerEntries.map((entry) => (
                            <div
                              key={entry.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                gap: '12px',
                                padding: '4px 8px',
                                background: token('elevation.surface'),
                                borderRadius: token('radius.small', '4px'),
                              }}
                            >
                              <span>
                                <code style={{ ...SHARED_STYLES['code'], marginRight: '6px' }}>{entry.action}</code>
                                {entry.summary}
                              </span>
                              <span style={{ whiteSpace: 'nowrap' }}>{formatShortDate(entry.timestamp)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </details>
              </>
            )}
          </div>
        </ModalBody>

        <ModalFooter>
          <Button appearance="subtle" onClick={onClose}>
            Close
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalTransition>
  );
}
