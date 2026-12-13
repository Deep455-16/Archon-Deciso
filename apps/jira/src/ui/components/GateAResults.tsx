import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import {
  formatShortDate,
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  toSafeText,
  type UiException,
} from '../theme/styles';

interface GroundedExplanationObject {
  readonly abstained?: boolean;
  readonly summary?: string;
  readonly citedDecisionIds?: readonly string[];
  readonly citedPaths?: readonly string[];
}

interface ClassificationResult {
  readonly verdict: 'CONFIRMED_VIOLATION' | 'POTENTIAL_CONFLICT' | 'ALIGNED' | 'NOT_GOVERNED';
  readonly confidence?: string;
  readonly decisionId: string;
  readonly decisionTitle: string;
  readonly constraintIds: string[];
  readonly graphPath?: string;
  readonly activeExceptionId?: string;
  readonly recommendation?: string;
  readonly explanation: string;
  readonly evidence: Array<{ readonly type: string; readonly path: string; readonly snippet: string }>;
}

interface GateAEvaluation {
  readonly subjectId: string;
  readonly subjectType: 'issue' | 'pr' | 'commit';
  readonly overallVerdict: string;
  readonly effectiveVerdict?: string;
  readonly confidence?: string;
  readonly resolvedTargets?: Array<{ readonly nodeId: string; readonly nodeName: string; readonly matchedVia: string }>;
  readonly changedFiles?: string[];
  readonly groundedExplanation?: string | GroundedExplanationObject;
  readonly requiresHumanAction?: boolean;
  readonly issueExceptions?: UiException[];
  readonly classifications: ClassificationResult[];
  readonly deterministicChecks: Array<{ readonly ruleId: string; readonly passed: boolean; readonly message: string }>;
  readonly retrievalResults: Array<{ readonly decisionId: string; readonly score: number; readonly matchedTerms: string[] }>;
}

interface GateAResultsProps {
  readonly evaluation: unknown;
  readonly loading: boolean;
  readonly error: string | null;
  readonly rovoEnabled: boolean | null;
  readonly onReEvaluate: () => void;
}

export function GateAResults({
  evaluation,
  loading,
  error,
  rovoEnabled,
  onReEvaluate,
}: GateAResultsProps) {
  const { invoke } = useForge();
  const [waiverDecisionId, setWaiverDecisionId] = useState<string | null>(null);
  const [waiverReason, setWaiverReason] = useState('');
  const [waiverDays, setWaiverDays] = useState(14);
  const [waiverBusy, setWaiverBusy] = useState(false);
  const [waiverMessage, setWaiverMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [rovoInfo, setRovoInfo] = useState<string | null>(null);

  if (loading && !evaluation) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary, fontSize: '13px' }}>
        Running deterministic Gate A analysis...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <div style={{ marginBottom: '8px' }}>Error evaluating Gate A: {error}</div>
        <button type="button" onClick={onReEvaluate} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div style={{ ...SHARED_STYLES['card'], color: THEME.textSecondary, fontSize: '13px' }}>
        No evaluation available. Click Re-evaluate to run Gate A.
      </div>
    );
  }

  const evalResult = evaluation as GateAEvaluation;
  const groundedObj =
    evalResult.groundedExplanation &&
    typeof evalResult.groundedExplanation === 'object'
      ? evalResult.groundedExplanation
      : null;
  const groundedSummary = toSafeText(evalResult.groundedExplanation);
  const groundedCitedIds = groundedObj?.citedDecisionIds ?? [];
  const groundedCitedPaths = groundedObj?.citedPaths ?? [];
  const classifications = evalResult.classifications ?? [];
  const rawVerdict = evalResult.overallVerdict;
  const effectiveVerdict = evalResult.effectiveVerdict ?? rawVerdict;
  const violationsCount = classifications.filter((c) => c.verdict === 'CONFIRMED_VIOLATION').length;
  const conflictsCount = classifications.filter((c) => c.verdict === 'POTENTIAL_CONFLICT').length;
  const alignedCount = classifications.filter((c) => c.verdict === 'ALIGNED').length;

  const handleRequestWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waiverDecisionId) return;
    if (waiverReason.trim().length < 5) {
      setWaiverMessage({ kind: 'error', text: 'Provide a clear waiver justification (min 5 chars).' });
      return;
    }
    setWaiverBusy(true);
    setWaiverMessage(null);
    try {
      await invoke('requestException', {
        decisionId: waiverDecisionId,
        subjectId: evalResult.subjectId,
        reason: waiverReason.trim(),
        requestedDays: waiverDays,
      });
      setWaiverMessage({
        kind: 'success',
        text: `Time-boxed exception requested for ${waiverDecisionId} (${waiverDays}d). An authorized approver must approve it in Governance.`,
      });
      setWaiverDecisionId(null);
      setWaiverReason('');
      onReEvaluate();
    } catch (err) {
      setWaiverMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to request exception.',
      });
    } finally {
      setWaiverBusy(false);
    }
  };

  const handleAskRovo = async () => {
    setRovoInfo(null);
    const prompt = `Explain why Jira issue ${evalResult.subjectId} received Gate A verdict ${effectiveVerdict} (raw: ${rawVerdict}), summarize downstream service impact, and recommend next steps citing decision IDs.`;
    try {
      const enabled = rovoEnabled ?? (await rovo.isEnabled().catch(() => false));
      if (!enabled) {
        setRovoInfo(
          'Atlassian Rovo Chat is not active on this site; deterministic Gate A explanation is shown above.',
        );
        return;
      }
      await rovo.open({
        type: 'forge',
        agentKey: 'archon-deciso-rovo',
        agentName: 'Archon-Deciso Agent',
        prompt,
      });
    } catch (err) {
      setRovoInfo(err instanceof Error ? err.message : 'Could not open Rovo Chat.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Verdict Card */}
      <div style={SHARED_STYLES['card']}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
              Gate A: Change Impact Verdict
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
              <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(effectiveVerdict) }}>
                Effective: {effectiveVerdict}
              </span>
              {effectiveVerdict !== rawVerdict && (
                <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(rawVerdict) }}>
                  Raw: {rawVerdict} (Waived)
                </span>
              )}
              {evalResult.confidence && (
                <span style={{ fontSize: '12px', color: THEME.textSecondary }}>
                  Confidence: <strong style={{ color: THEME.textPrimary }}>{evalResult.confidence}</strong>
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleAskRovo}
              style={{
                ...SHARED_STYLES['btnSecondary'],
                borderColor: THEME.borderAccent,
                color: THEME.accentText,
              }}
            >
              Ask Rovo About Issue ↗
            </button>
            <button
              type="button"
              onClick={onReEvaluate}
              disabled={loading}
              style={SHARED_STYLES['btnPrimary']}
            >
              {loading ? 'Evaluating...' : 'Re-evaluate'}
            </button>
          </div>
        </div>

        {groundedSummary && (
          <div
            style={{
              margin: '12px 0 0',
              fontSize: '13px',
              color: THEME.textSecondary,
              lineHeight: 1.5,
              padding: '10px 12px',
              borderRadius: '8px',
              background: THEME.bgInput,
              border: `1px solid ${THEME.border}`,
            }}
          >
            <div>{groundedSummary}</div>
            {groundedCitedIds.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '8px' }}>
                {groundedCitedIds.map((id) => (
                  <code key={id} style={SHARED_STYLES['code']}>
                    {id}
                  </code>
                ))}
                {groundedCitedPaths.map((p) => (
                  <code key={p} style={{ ...SHARED_STYLES['code'], color: THEME.cyanText }}>
                    {p}
                  </code>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Resolved Targets */}
        {(evalResult.resolvedTargets ?? []).length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
            <span style={{ fontSize: '11px', color: THEME.textMuted, alignSelf: 'center' }}>
              Matched Graph Targets:
            </span>
            {(evalResult.resolvedTargets ?? []).map((t) => (
              <span key={t.nodeId} style={SHARED_STYLES['code']}>
                {t.nodeName} ({t.matchedVia})
              </span>
            ))}
          </div>
        )}

        {/* Compact Summary Row */}
        <div className="ad-stat-4col">
          <MiniStat label="Findings" value={classifications.length} color={THEME.textPrimary} />
          <MiniStat label="Violations" value={violationsCount} color={THEME.red} />
          <MiniStat label="Conflicts" value={conflictsCount} color={THEME.amber} />
          <MiniStat label="Aligned" value={alignedCount} color={THEME.emerald} />
        </div>
      </div>

      {rovoInfo && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            background: THEME.accentSoft,
            border: `1px solid ${THEME.borderAccent}`,
            color: THEME.accentText,
            fontSize: '12px',
          }}
        >
          {rovoInfo}
        </div>
      )}

      {waiverMessage && (
        <div
          role="status"
          style={
            waiverMessage.kind === 'error'
              ? SHARED_STYLES['errorBanner']
              : SHARED_STYLES['successBanner']
          }
        >
          {waiverMessage.text}
        </div>
      )}

      {/* Detailed Findings */}
      {classifications.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {classifications.map((c, idx) => (
            <div
              key={`${c.decisionId}-${idx}`}
              style={{
                ...SHARED_STYLES['card'],
                borderColor:
                  c.verdict === 'CONFIRMED_VIOLATION'
                    ? 'rgba(239, 68, 68, 0.38)'
                    : c.verdict === 'POTENTIAL_CONFLICT'
                      ? 'rgba(245, 158, 11, 0.38)'
                      : THEME.border,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(c.verdict) }}>
                    {c.verdict}
                  </span>
                  <code style={SHARED_STYLES['code']}>{c.decisionId}</code>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: THEME.textPrimary }}>
                    {c.decisionTitle}
                  </span>
                </div>
                {(c.verdict === 'CONFIRMED_VIOLATION' || c.verdict === 'POTENTIAL_CONFLICT') &&
                  !c.activeExceptionId && (
                    <button
                      type="button"
                      onClick={() => {
                        setWaiverDecisionId(
                          waiverDecisionId === c.decisionId ? null : c.decisionId,
                        );
                        setWaiverMessage(null);
                      }}
                      style={SHARED_STYLES['btnSecondary']}
                    >
                      Request Waiver
                    </button>
                  )}
              </div>

              {c.graphPath && (
                <div style={{ marginBottom: '8px' }}>
                  <div style={{ fontSize: '11px', color: THEME.textMuted, marginBottom: '3px' }}>
                    Transitive Graph Path
                  </div>
                  <div
                    style={{
                      ...SHARED_STYLES['code'],
                      display: 'block',
                      padding: '6px 9px',
                      color: THEME.cyanText,
                    }}
                  >
                    {toSafeText(c.graphPath)}
                  </div>
                </div>
              )}

              <p style={{ margin: '0 0 8px', fontSize: '13px', color: THEME.textPrimary, lineHeight: 1.45 }}>
                {c.explanation}
              </p>

              {c.recommendation && (
                <div style={{ fontSize: '12px', color: THEME.emerald, marginBottom: '8px' }}>
                  Recommendation: {c.recommendation}
                </div>
              )}

              {(c.evidence ?? []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {c.evidence.map((ev, eIdx) => (
                    <div
                      key={eIdx}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '6px',
                        background: THEME.bgInput,
                        border: `1px solid ${THEME.border}`,
                        fontSize: '12px',
                        color: THEME.textSecondary,
                      }}
                    >
                      <strong style={{ color: THEME.accentText }}>{ev.type}</strong> ·{' '}
                      <code style={SHARED_STYLES['code']}>{toSafeText(ev.path)}</code>
                      <div style={{ marginTop: '3px', color: THEME.textPrimary }}>
                        {toSafeText(ev.snippet)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Inline Waiver Request Form */}
              {waiverDecisionId === c.decisionId && (
                <form
                  onSubmit={handleRequestWaiver}
                  style={{
                    marginTop: '10px',
                    padding: '10px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.borderAccent}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textPrimary }}>
                    Request Time-Boxed Exception for {c.decisionId}
                  </div>
                  <textarea
                    rows={2}
                    value={waiverReason}
                    onChange={(e) => setWaiverReason(e.target.value)}
                    placeholder="Justification & scheduled remediation plan..."
                    style={SHARED_STYLES['input']}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <select
                      value={waiverDays}
                      onChange={(e) => setWaiverDays(Number(e.target.value))}
                      style={{ ...SHARED_STYLES['select'], width: 'auto' }}
                    >
                      <option value={7}>7 days</option>
                      <option value={14}>14 days</option>
                      <option value={30}>30 days</option>
                    </select>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setWaiverDecisionId(null)}
                        style={SHARED_STYLES['btnSecondary']}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={waiverBusy}
                        style={SHARED_STYLES['btnPrimary']}
                      >
                        {waiverBusy ? 'Submitting...' : 'Submit Request'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Exceptions Tied to Issue */}
      {(evalResult.issueExceptions ?? []).length > 0 && (
        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '8px' }}>
            Exceptions Linked to {evalResult.subjectId}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {(evalResult.issueExceptions ?? []).map((ex) => (
              <div
                key={ex.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: THEME.bgInput,
                  border: `1px solid ${THEME.border}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                }}
              >
                <div>
                  <code style={SHARED_STYLES['code']}>{ex.id}</code>{' '}
                  <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(ex.status) }}>
                    {ex.status}
                  </span>{' '}
                  <span style={{ color: THEME.textPrimary }}>{ex.reason}</span>
                </div>
                <span style={{ color: THEME.textMuted }}>Expires {formatShortDate(ex.expiresAt)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Graveyard Warnings */}
      {(evalResult.retrievalResults ?? []).length > 0 && (
        <div style={SHARED_STYLES['card']}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: THEME.textSecondary, marginBottom: '6px' }}>
            Related Superseded / Rejected Decisions (Graveyard Memory)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {evalResult.retrievalResults.map((r, i) => (
              <div key={i} style={{ fontSize: '12px', color: THEME.textSecondary }}>
                <code style={SHARED_STYLES['code']}>{r.decisionId}</code>{' '}
                {r.matchedTerms.join(' · ')}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MiniStat({
  label,
  value,
  color,
}: {
  readonly label: string;
  readonly value: number;
  readonly color: string;
}) {
  return (
    <div
      style={{
        padding: '8px 10px',
        borderRadius: '8px',
        background: THEME.bgInput,
        border: `1px solid ${THEME.border}`,
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: '18px', fontWeight: 700, color }}>{value}</div>
      <div style={{ fontSize: '11px', color: THEME.textMuted }}>{label}</div>
    </div>
  );
}
