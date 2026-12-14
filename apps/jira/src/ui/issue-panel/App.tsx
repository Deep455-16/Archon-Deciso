import React, { useCallback, useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import Spinner from '@atlaskit/spinner';
import TextArea from '@atlaskit/textarea';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import { formatShortDate, type UiException } from '../theme/styles';
import { ArchonLogo } from '../components/ArchonLogo';
import { presentVerdict, sanitizePlainSentence } from '../utils/plain-language';

interface ClassificationItem {
  readonly verdict: string;
  readonly decisionId: string;
  readonly decisionTitle: string;
  readonly graphPath?: string;
  readonly activeExceptionId?: string;
  readonly recommendation?: string;
  readonly explanation: string;
}

interface EvaluationData {
  readonly subjectId: string;
  readonly overallVerdict?: string;
  readonly effectiveVerdict?: string;
  readonly groundedExplanation?: unknown;
  readonly changedFiles?: readonly string[];
  readonly issueExceptions?: readonly UiException[];
  readonly classifications?: readonly ClassificationItem[];
  readonly deterministicChecks?: ReadonlyArray<{
    readonly ruleId: string;
    readonly passed: boolean;
    readonly message: string;
  }>;
}

interface ParsedIssueContext {
  readonly issueKey: string;
  readonly summary: string;
  readonly issueType: string;
  readonly status: string;
  readonly assignee: string;
  readonly components?: readonly string[];
  readonly changedFiles?: readonly string[];
  readonly linkedPRs?: readonly string[];
}

export function IssuePanelApp() {
  const { invoke, loading, error, mode } = useForge();
  const [issueKey, setIssueKey] = useState<string>('');
  const [evaluation, setEvaluation] = useState<EvaluationData | null>(null);
  const [context, setContext] = useState<ParsedIssueContext | null>(null);
  const [rovoEnabled, setRovoEnabled] = useState<boolean | null>(null);

  const [showWaiverForm, setShowWaiverForm] = useState(false);
  const [waiverReason, setWaiverReason] = useState('');
  const [waiverDays, setWaiverDays] = useState(14);
  const [waiverBusy, setWaiverBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );

  const evaluateIssue = useCallback(
    async (key: string) => {
      try {
        const result = (await invoke('evaluateIssueGateA', { issueKey: key })) as EvaluationData;
        setEvaluation(result);
      } catch {
        // Error state tracked cleanly via ForgeProvider
      }
    },
    [invoke],
  );

  const loadContext = useCallback(
    async (key: string) => {
      try {
        const result = (await invoke('getIssueContext', { issueKey: key })) as ParsedIssueContext;
        setContext(result);
      } catch {
        // Non-fatal; issue panel still renders evaluation
      }
    },
    [invoke],
  );

  useEffect(() => {
    invoke('getCurrentIssueKey', {})
      .then((key: unknown) => {
        if (key && typeof key === 'string') {
          setIssueKey(key);
          void evaluateIssue(key);
          void loadContext(key);
        }
      })
      .catch(() => {
        // Rendered safely by loading/empty fallback
      });

    rovo
      .isEnabled()
      .then((enabled) => setRovoEnabled(Boolean(enabled)))
      .catch(() => setRovoEnabled(false));
  }, [invoke, evaluateIssue, loadContext]);

  const evalLoading = loading['evaluateIssueGateA'] ?? false;
  const evalError = error['evaluateIssueGateA'] ?? null;

  if (!issueKey || (evalLoading && !evaluation)) {
    return (
      <div
        style={{
          padding: token('space.250', '20px'),
          display: 'flex',
          alignItems: 'center',
          gap: token('space.150', '12px'),
          color: token('color.text.subtle', '#44546f'),
        }}
      >
        <Spinner size="small" />
        <span>Checking recorded decisions for this issue...</span>
      </div>
    );
  }

  if (evalError && !evaluation) {
    return (
      <div style={{ padding: token('space.200', '16px') }}>
        <SectionMessage appearance="error" title="Could not check this issue">
          <p>{evalError}</p>
          <div style={{ marginTop: token('space.100', '8px') }}>
            <Button appearance="default" onClick={() => void evaluateIssue(issueKey)}>
              Try again
            </Button>
          </div>
        </SectionMessage>
      </div>
    );
  }

  const classifications = evaluation?.classifications ?? [];
  const verdict = presentVerdict(evaluation?.overallVerdict, evaluation?.effectiveVerdict);
  const effective = evaluation?.effectiveVerdict || evaluation?.overallVerdict || 'NOT_GOVERNED';
  const primaryFinding = classifications[0];
  const needsException =
    (effective === 'CONFIRMED_VIOLATION' || effective === 'POTENTIAL_CONFLICT') &&
    Boolean(primaryFinding);

  const reasonSentence = sanitizePlainSentence(
    primaryFinding?.explanation ?? evaluation?.groundedExplanation,
    verdict.summary,
  );

  const hasSample =
    mode === 'demo' || classifications.some((c) => c.decisionTitle.includes('[SAMPLE]'));

  const handleAskRovo = () => {
    if (!rovoEnabled) {
      setFeedback({ kind: 'info', text: 'Rovo Chat is not enabled on this Jira site.' });
      return;
    }
    const citedList = classifications.map((c) => c.decisionId).join(', ');
    const prompt = citedList
      ? `Explain why Jira issue ${issueKey} had verdict "${verdict.label}" referencing ${citedList}, and suggest next steps.`
      : `Check whether any recorded architectural decisions or dependencies relate to Jira issue ${issueKey}.`;
    void rovo.open({
      type: 'forge',
      agentName: 'Archon-Deciso Agent',
      agentKey: 'archon-deciso-rovo',
      prompt,
    });
  };

  const handleRequestWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryFinding) return;
    if (waiverReason.trim().length < 5) {
      setFeedback({
        kind: 'error',
        text: 'Enter a short reason (at least 5 characters) explaining why an exception is needed.',
      });
      return;
    }
    setWaiverBusy(true);
    setFeedback(null);
    try {
      await invoke('requestException', {
        decisionId: primaryFinding.decisionId,
        subjectId: evaluation?.subjectId ?? issueKey,
        reason: waiverReason.trim(),
        requestedDays: waiverDays,
      });
      setShowWaiverForm(false);
      setWaiverReason('');
      setFeedback({
        kind: 'success',
        text: `Exception requested for ${primaryFinding.decisionId}. A designated approver can review it in Archon-Deciso.`,
      });
      void evaluateIssue(issueKey);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit exception request.',
      });
    } finally {
      setWaiverBusy(false);
    }
  };

  return (
    <div
      style={{
        padding: token('space.200', '16px'),
        background: token('elevation.surface', '#ffffff'),
        color: token('color.text', '#172b4d'),
        display: 'flex',
        flexDirection: 'column',
        gap: token('space.150', '12px'),
      }}
    >
      {hasSample && (
        <SectionMessage appearance="warning">
          Sample data: this result references <Lozenge appearance="moved">[SAMPLE]</Lozenge> fixtures.
        </SectionMessage>
      )}

      {/* 1. Verdict lozenge + Archon-Deciso symbol */}
      <div style={{ display: 'flex', alignItems: 'center', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
        <ArchonLogo variant="symbol" size={20} />
        <Lozenge appearance={verdict.appearance} isBold>
          {verdict.label}
        </Lozenge>
        {hasSample && <Lozenge appearance="moved">[SAMPLE]</Lozenge>}
      </div>

      {/* 2. One-sentence reason */}
      <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.45, color: token('color.text', '#172b4d') }}>
        {reasonSentence}
      </p>

      {/* 3. The decision it cites */}
      <div
        style={{
          fontSize: '13px',
          color: token('color.text.subtle', '#44546f'),
          padding: `${token('space.100', '8px')} ${token('space.150', '12px')}`,
          borderRadius: token('radius.small', '4px'),
          background: token('elevation.surface.sunken', '#f7f8f9'),
          border: `1px solid ${token('color.border', '#091e4224')}`,
        }}
      >
        <strong style={{ color: token('color.text', '#172b4d') }}>Decision cited: </strong>
        {primaryFinding ? (
          <span>
            {primaryFinding.decisionId} — {primaryFinding.decisionTitle}
            {classifications.length > 1 ? ` (+${classifications.length - 1} more in Details)` : ''}
          </span>
        ) : (
          <span>None</span>
        )}
      </div>

      {/* 4. One next action */}
      {!showWaiverForm && (
        <div style={{ display: 'flex', alignItems: 'center', gap: token('space.100', '8px') }}>
          {needsException ? (
            <Button appearance="primary" onClick={() => setShowWaiverForm(true)}>
              Request exception
            </Button>
          ) : rovoEnabled ? (
            <Button appearance="default" onClick={handleAskRovo}>
              Ask Rovo about this issue
            </Button>
          ) : (
            <Button
              appearance="default"
              isDisabled={evalLoading}
              onClick={() => void evaluateIssue(issueKey)}
            >
              {evalLoading ? 'Checking...' : 'Re-check issue'}
            </Button>
          )}
        </div>
      )}

      {showWaiverForm && primaryFinding && (
        <form
          onSubmit={(e) => void handleRequestWaiver(e)}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: token('space.100', '8px'),
            padding: token('space.150', '12px'),
            borderRadius: token('radius.small', '4px'),
            background: token('elevation.surface.sunken', '#f7f8f9'),
            border: `1px solid ${token('color.border', '#091e4224')}`,
          }}
        >
          <label
            htmlFor="issue-waiver-reason"
            style={{ fontSize: '12px', fontWeight: 600, color: token('color.text', '#172b4d') }}
          >
            Temporary exception for {primaryFinding.decisionId}
          </label>
          <TextArea
            id="issue-waiver-reason"
            value={waiverReason}
            onChange={(e) => setWaiverReason(e.target.value)}
            placeholder="Why does this issue need a temporary exception?"
            minimumRows={2}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
            <select
              aria-label="Exception duration"
              value={waiverDays}
              onChange={(e) => setWaiverDays(Number(e.target.value))}
              style={{
                padding: '6px 8px',
                borderRadius: '4px',
                border: `1px solid ${token('color.border.bold', '#8590a2')}`,
                background: token('color.background.input', '#ffffff'),
                color: token('color.text', '#172b4d'),
              }}
            >
              <option value={7}>7 days</option>
              <option value={14}>14 days</option>
              <option value={30}>30 days</option>
            </select>
            <Button type="submit" appearance="primary" isDisabled={waiverBusy}>
              {waiverBusy ? 'Submitting...' : 'Submit request'}
            </Button>
            <Button appearance="subtle" onClick={() => setShowWaiverForm(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {feedback && (
        <SectionMessage
          appearance={
            feedback.kind === 'error'
              ? 'error'
              : feedback.kind === 'success'
                ? 'success'
                : 'information'
          }
        >
          <p>{feedback.text}</p>
        </SectionMessage>
      )}

      {/* 5. Collapsed Details */}
      <details
        style={{
          borderTop: `1px solid ${token('color.border', '#091e4224')}`,
          paddingTop: token('space.100', '8px'),
          fontSize: '12px',
          color: token('color.text.subtle', '#44546f'),
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, color: token('color.text', '#172b4d') }}>
          Details
        </summary>
        <div
          style={{
            marginTop: token('space.150', '12px'),
            display: 'flex',
            flexDirection: 'column',
            gap: token('space.100', '8px'),
          }}
        >
          <div style={{ display: 'flex', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
            <Button
              appearance="subtle"
              spacing="compact"
              isDisabled={evalLoading}
              onClick={() => void evaluateIssue(issueKey)}
            >
              {evalLoading ? 'Checking...' : 'Re-check issue'}
            </Button>
            {needsException && rovoEnabled && (
              <Button appearance="subtle" spacing="compact" onClick={handleAskRovo}>
                Ask Rovo about this issue
              </Button>
            )}
          </div>

          <div>
            <strong>Issue:</strong> {issueKey}
            {context ? ` (${context.issueType} · ${context.status} · Assignee: ${context.assignee})` : ''}
          </div>
          {context?.components && context.components.length > 0 && (
            <div>
              <strong>Components:</strong> {context.components.join(', ')}
            </div>
          )}
          {evaluation?.changedFiles && evaluation.changedFiles.length > 0 && (
            <div>
              <strong>Files referenced:</strong> {evaluation.changedFiles.join(', ')}
            </div>
          )}

          {classifications.map((c) => (
            <div
              key={c.decisionId}
              style={{
                padding: token('space.100', '8px'),
                borderRadius: '4px',
                border: `1px solid ${token('color.border', '#091e4224')}`,
              }}
            >
              <div>
                <strong>{c.decisionId}</strong> — {c.decisionTitle} ({presentVerdict(c.verdict).label})
              </div>
              {c.graphPath && (
                <div style={{ marginTop: '4px' }}>
                  <strong>Dependency path:</strong> {c.graphPath}
                </div>
              )}
              {c.recommendation && (
                <div style={{ marginTop: '4px' }}>
                  <strong>Suggested fix:</strong> {c.recommendation}
                </div>
              )}
            </div>
          ))}

          {(evaluation?.issueExceptions?.length ?? 0) > 0 && (
            <div>
              <strong>Recorded exceptions:</strong>{' '}
              {(evaluation?.issueExceptions ?? [])
                .map((ex) => `${ex.id} (${ex.status}, expires ${formatShortDate(ex.expiresAt)})`)
                .join('; ')}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
