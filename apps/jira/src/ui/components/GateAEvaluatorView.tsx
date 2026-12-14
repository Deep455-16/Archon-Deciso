import React, { useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import { SHARED_STYLES, THEME, type UiGraphData } from '../theme/styles';
import { GateAResults } from './GateAResults';

interface GateAEvaluatorViewProps {
  readonly graphData: UiGraphData;
  readonly rovoEnabled: boolean | null;
  readonly onRefreshOverview: () => void;
}

export function GateAEvaluatorView({
  graphData,
  rovoEnabled,
  onRefreshOverview,
}: GateAEvaluatorViewProps) {
  const { invoke } = useForge();
  const [evalMode, setEvalMode] = useState<'jira' | 'change'>('jira');

  // Jira Issue Mode
  const [issueKey, setIssueKey] = useState('');
  const [jiraEvaluation, setJiraEvaluation] = useState<unknown | null>(null);
  const [jiraIssueMeta, setJiraIssueMeta] = useState<{
    readonly issueKey: string;
    readonly summary: string;
    readonly status: string;
    readonly projectKey?: string;
    readonly components: readonly string[];
  } | null>(null);

  // Ad-hoc Change Proposal Preview Mode
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedService, setSelectedService] = useState('');
  const [changedFiles, setChangedFiles] = useState('');
  const [previewEvaluation, setPreviewEvaluation] = useState<unknown | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const serviceOptions = graphData.nodes.filter((n) => n.type !== 'decision').map((n) => n.name);

  const runJiraGateA = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = issueKey.trim().toUpperCase();
    if (!cleanKey) {
      setErrorMsg('Enter a Jira issue key (e.g., ENGS-30).');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setJiraEvaluation(null);
    setJiraIssueMeta(null);

    try {
      const [ctx, evalRes] = await Promise.all([
        invoke('getIssueContext', { issueKey: cleanKey }),
        invoke('evaluateIssueGateA', { issueKey: cleanKey }),
      ]);
      setJiraIssueMeta(ctx as typeof jiraIssueMeta);
      setJiraEvaluation(evalRes);
      onRefreshOverview();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to retrieve Jira issue or evaluate Gate A.',
      );
    } finally {
      setBusy(false);
    }
  };

  const runChangePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Enter a proposed engineering change title or requirement.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = (await invoke('previewChangeImpact', {
        title: title.trim(),
        description: description.trim() || title.trim(),
        componentNames: selectedService ? [selectedService] : [],
        changedFiles: changedFiles
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      })) as { evaluation: unknown };
      setPreviewEvaluation(res.evaluation);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gate A preview evaluation failed.');
    } finally {
      setBusy(false);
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
            Gate A — Deterministic Change Policy Evaluation
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: THEME.textSecondary }}>
            Evaluate a real Jira issue (live REST v3 lookup + ledger record) or preflight a proposed engineering change against active architectural constraints and transitive dependencies.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setEvalMode('jira');
              setErrorMsg(null);
            }}
            style={{
              ...SHARED_STYLES['btnSecondary'],
              background: evalMode === 'jira' ? THEME.accentSoft : THEME.bgSurface,
              borderColor: evalMode === 'jira' ? THEME.borderAccent : THEME.border,
            }}
          >
            Evaluate Live Jira Issue
          </button>
          <button
            type="button"
            onClick={() => {
              setEvalMode('change');
              setErrorMsg(null);
            }}
            style={{
              ...SHARED_STYLES['btnSecondary'],
              background: evalMode === 'change' ? THEME.accentSoft : THEME.bgSurface,
              borderColor: evalMode === 'change' ? THEME.borderAccent : THEME.border,
            }}
          >
            Preflight Proposed Change
          </button>
        </div>
      </div>

      {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}

      {evalMode === 'jira' ? (
        <>
          <form
            onSubmit={(e) => void runJiraGateA(e)}
            style={{
              ...SHARED_STYLES['card'],
              display: 'flex',
              gap: '10px',
              alignItems: 'flex-end',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="gate-a-issue-key" style={SHARED_STYLES['label']}>
                Jira Issue Key *
              </label>
              <input
                id="gate-a-issue-key"
                type="text"
                value={issueKey}
                onChange={(e) => setIssueKey(e.target.value)}
                placeholder="Enter connected Jira issue key (e.g. ENGS-30)"
                style={SHARED_STYLES['input']}
              />
            </div>
            <button type="submit" disabled={busy || !issueKey.trim()} style={SHARED_STYLES['btnPrimary']}>
              {busy ? 'Evaluating...' : 'Fetch & Run Gate A'}
            </button>
          </form>

          {jiraIssueMeta && (
            <div style={{ ...SHARED_STYLES['card'], fontSize: '12px', color: THEME.textSecondary }}>
              <strong style={{ color: THEME.textPrimary }}>{jiraIssueMeta.issueKey}:</strong>{' '}
              {jiraIssueMeta.summary} · Status: {jiraIssueMeta.status || 'Unknown'}
              {jiraIssueMeta.projectKey ? ` · Project: ${jiraIssueMeta.projectKey}` : ''}
              {jiraIssueMeta.components.length > 0
                ? ` · Components: ${jiraIssueMeta.components.join(', ')}`
                : ''}
            </div>
          )}

          {jiraEvaluation !== null && (
            <GateAResults
              evaluation={jiraEvaluation}
              loading={busy}
              error={errorMsg}
              rovoEnabled={rovoEnabled}
              onReEvaluate={() => {
                if (issueKey.trim()) {
                  void invoke('evaluateIssueGateA', { issueKey: issueKey.trim().toUpperCase() }).then(
                    (res) => setJiraEvaluation(res),
                  );
                }
              }}
            />
          )}
        </>
      ) : (
        <>
          <form
            onSubmit={(e) => void runChangePreview(e)}
            style={{ ...SHARED_STYLES['card'], display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="gate-a-change-title" style={SHARED_STYLES['label']}>
                Proposed Engineering Task or Change *
              </label>
              <input
                id="gate-a-change-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. We are introducing a new authentication provider into checkout-gateway"
                style={SHARED_STYLES['input']}
              />
            </div>

            <div className="ad-responsive-equal-2col" style={{ gap: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label htmlFor="gate-a-service" style={SHARED_STYLES['label']}>
                  Target Service / Component
                </label>
                <select
                  id="gate-a-service"
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                  style={SHARED_STYLES['select']}
                >
                  <option value="">Auto-detect from text / paths</option>
                  {serviceOptions.map((svc) => (
                    <option key={svc} value={svc}>
                      {svc}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label htmlFor="gate-a-files" style={SHARED_STYLES['label']}>
                  Changed File Paths (comma-separated, optional)
                </label>
                <input
                  id="gate-a-files"
                  type="text"
                  value={changedFiles}
                  onChange={(e) => setChangedFiles(e.target.value)}
                  placeholder="e.g. services/auth/provider.ts, package.json"
                  style={SHARED_STYLES['input']}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label htmlFor="gate-a-desc" style={SHARED_STYLES['label']}>
                Technical Details / Dependency Context
              </label>
              <textarea
                id="gate-a-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe database changes, API contract changes, packages, or architectural details..."
                style={SHARED_STYLES['input']}
              />
            </div>

            <div>
              <button type="submit" disabled={busy || !title.trim()} style={SHARED_STYLES['btnPrimary']}>
                {busy ? 'Running Gate A...' : 'Run Deterministic Preflight Check'}
              </button>
            </div>
          </form>

          {previewEvaluation !== null && (
            <GateAResults
              evaluation={previewEvaluation}
              loading={busy}
              error={errorMsg}
              rovoEnabled={rovoEnabled}
              onReEvaluate={() => void runChangePreview({ preventDefault: () => undefined } as React.FormEvent)}
            />
          )}
        </>
      )}
    </div>
  );
}
