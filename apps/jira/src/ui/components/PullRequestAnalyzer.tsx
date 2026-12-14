import React, { useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import { SHARED_STYLES, statusBadgeStyle, THEME, toSafeText } from '../theme/styles';
import { GateAResults } from './GateAResults';

interface PullRequestCheckUiResult {
  readonly prSubjectId: string;
  readonly advisoryMergeCheck: {
    readonly success: boolean;
    readonly advisoryOnly: boolean;
    readonly verdict: string;
    readonly citedDecisionIds: string[];
    readonly message: string;
  };
  readonly markdownReport: string;
  readonly evaluation: unknown;
}

const IOREDIS_PRESET = {
  prId: 101,
  repositorySlug: 'payment-processing-service',
  title: 'feat(payments): introduce ioredis cache client for session lookups',
  description: 'Adds ioredis dependency to payment-processing-service package manifest.',
  sourceBranch: 'feat/ioredis-cache',
  destinationBranch: 'main',
  unifiedDiff: [
    'diff --git a/services/payment-processing/package.json b/services/payment-processing/package.json',
    '--- a/services/payment-processing/package.json',
    '+++ b/services/payment-processing/package.json',
    '@@ -8,5 +8,6 @@',
    '   "dependencies": {',
    '     "pg": "^8.13.0",',
    '+    "ioredis": "^5.4.1"',
    '   }',
  ].join('\n'),
};

export function PullRequestAnalyzer({
  rovoEnabled,
}: {
  readonly rovoEnabled: boolean | null;
}) {
  const { invoke, mode } = useForge();
  const [prId, setPrId] = useState('');
  const [repositorySlug, setRepositorySlug] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [unifiedDiff, setUnifiedDiff] = useState('');

  React.useEffect(() => {
    if (mode === 'connected') {
      setPrId('');
      setRepositorySlug('');
      setTitle('');
      setDescription('');
      setUnifiedDiff('');
      setResult(null);
    }
  }, [mode]);

  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<PullRequestCheckUiResult | null>(null);

  const [snapshotJson, setSnapshotJson] = useState<string | null>(null);
  const [snapshotCopied, setSnapshotCopied] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  const handleEvaluate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg('Enter a pull request title.');
      return;
    }
    if (!unifiedDiff.trim()) {
      setErrorMsg('Paste a unified git diff (or load the ioredis preset).');
      return;
    }

    setRunning(true);
    try {
      const res = (await invoke('evaluatePullRequestDiff', {
        prId,
        repositorySlug: repositorySlug.trim(),
        title: title.trim(),
        description: description.trim(),
        sourceBranch: 'feature',
        destinationBranch: 'main',
        unifiedDiff,
      })) as PullRequestCheckUiResult;
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PR evaluation failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleExportSnapshot = async () => {
    setExportBusy(true);
    setErrorMsg(null);
    setSnapshotCopied(false);
    try {
      const bundle = await invoke('exportGovernanceSnapshot', {});
      setSnapshotJson(JSON.stringify(bundle, null, 2));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Snapshot export failed.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleCopySnapshot = async () => {
    if (!snapshotJson) return;
    try {
      await navigator.clipboard.writeText(snapshotJson);
      setSnapshotCopied(true);
    } catch {
      setSnapshotCopied(false);
      setErrorMsg('Clipboard access was blocked by the browser frame. Use Download JSON instead.');
    }
  };

  const handleDownloadSnapshot = () => {
    if (!snapshotJson) return;
    const blob = new Blob([snapshotJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'governance.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header Banner */}
      <div
        style={{
          ...SHARED_STYLES['card'],
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                ...SHARED_STYLES['badge'],
                background: THEME.accentSoft,
                color: THEME.accentText,
                border: `1px solid ${THEME.borderAccent}`,
              }}
            >
              Phase 2 · Bitbucket PR Checks
            </span>
            <span
              style={{
                ...SHARED_STYLES['badge'],
                background: THEME.emeraldSoft,
                color: THEME.emeraldText,
              }}
            >
              Advisory Only · Merge Not Blocked
            </span>
          </div>
          <h2 style={{ margin: '8px 0 4px', fontSize: '18px', fontWeight: 700, color: THEME.textPrimary }}>
            Bitbucket Pull Request Diff & Dependency Gate
          </h2>
          <p style={{ margin: 0, fontSize: '13px', color: THEME.textSecondary }}>
            Evaluates PR file changes and <code style={SHARED_STYLES['code']}>package.json</code>{' '}
            dependency diffs against active Jira decisions using the companion{' '}
            <code style={SHARED_STYLES['code']}>apps/bitbucket</code> engine pipeline.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {mode === 'demo' && (
            <button
              type="button"
              onClick={() => {
                setPrId(String(IOREDIS_PRESET.prId));
                setRepositorySlug(IOREDIS_PRESET.repositorySlug);
                setTitle(IOREDIS_PRESET.title);
                setDescription(IOREDIS_PRESET.description);
                setUnifiedDiff(IOREDIS_PRESET.unifiedDiff);
              }}
              style={SHARED_STYLES['btnSecondary']}
            >
              Load [SAMPLE] ioredis fixture
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleExportSnapshot()}
            disabled={exportBusy}
            style={SHARED_STYLES['btnPrimary']}
          >
            {exportBusy ? 'Exporting...' : 'Export .archon-deciso/governance.json'}
          </button>
        </div>
      </div>

      {errorMsg && <div style={SHARED_STYLES['errorBanner']}>{errorMsg}</div>}

      {/* Snapshot Export Drawer (Cross-Product Jira <-> Bitbucket Bridge) */}
      {snapshotJson && (
        <div
          style={{
            ...SHARED_STYLES['cardElevated'],
            borderColor: THEME.borderAccent,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary }}>
                Signed Governance Snapshot (.archon-deciso/governance.json)
              </div>
              <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
                Forge KVS storage is isolated between Jira sites and Bitbucket workspaces. Commit
                this SHA-256-verified snapshot to your Bitbucket repo so{' '}
                <code style={SHARED_STYLES['code']}>apps/bitbucket</code> enforces your live Jira decisions offline.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => void handleCopySnapshot()} style={SHARED_STYLES['btnSecondary']}>
                {snapshotCopied ? 'Copied!' : 'Copy JSON'}
              </button>
              <button type="button" onClick={handleDownloadSnapshot} style={SHARED_STYLES['btnSecondary']}>
                Download governance.json
              </button>
              <button type="button" onClick={() => setSnapshotJson(null)} style={SHARED_STYLES['btnSecondary']}>
                Close
              </button>
            </div>
          </div>
          <pre
            style={{
              margin: 0,
              maxHeight: '180px',
              overflow: 'auto',
              padding: '10px',
              borderRadius: '8px',
              background: THEME.bgInput,
              border: `1px solid ${THEME.border}`,
              fontSize: '11px',
              color: THEME.cyanText,
            }}
          >
            {snapshotJson}
          </pre>
        </div>
      )}

      <div className="ad-responsive-2col">
        {/* Left: PR Diff Input */}
        <form
          onSubmit={(e) => void handleEvaluate(e)}
          style={{
            ...SHARED_STYLES['card'],
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
            Pull Request Payload & Unified Diff
          </h3>

          <div className="ad-responsive-equal-2col">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={SHARED_STYLES['label']} htmlFor="pr-id-input">
                PR Number
              </label>
              <input
                id="pr-id-input"
                type="text"
                value={prId}
                onChange={(e) => setPrId(e.target.value)}
                style={SHARED_STYLES['input']}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={SHARED_STYLES['label']} htmlFor="pr-repo-input">
                Bitbucket Repository / Service
              </label>
              <input
                id="pr-repo-input"
                type="text"
                value={repositorySlug}
                onChange={(e) => setRepositorySlug(e.target.value)}
                style={SHARED_STYLES['input']}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <label style={SHARED_STYLES['label']} htmlFor="pr-title-input">
              PR Title *
            </label>
            <input
              id="pr-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={SHARED_STYLES['input']}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <label style={SHARED_STYLES['label']} htmlFor="pr-desc-input">
              PR Description
            </label>
            <input
              id="pr-desc-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={SHARED_STYLES['input']}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <label style={SHARED_STYLES['label']} htmlFor="pr-diff-input">
              Unified Diff *
            </label>
            <textarea
              id="pr-diff-input"
              rows={9}
              value={unifiedDiff}
              onChange={(e) => setUnifiedDiff(e.target.value)}
              style={{
                ...SHARED_STYLES['input'],
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '12px',
              }}
            />
          </div>

          <button type="submit" disabled={running} style={SHARED_STYLES['btnPrimary']}>
            {running ? 'Evaluating PR Diff...' : 'Run Advisory PR Decision Check'}
          </button>
        </form>

        {/* Right: Advisory Verdict & PR Comment Preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {!result ? (
            <div style={{ ...SHARED_STYLES['card'], padding: '32px', textAlign: 'center', color: THEME.textMuted }}>
              Run a PR check to inspect <code style={SHARED_STYLES['code']}>bitbucket:mergeCheck</code>{' '}
              advisory status, Decision IDs, and generated Bitbucket PR Markdown comment.
            </div>
          ) : (
            <>
              <div style={SHARED_STYLES['cardElevated']}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: THEME.textPrimary }}>
                    Bitbucket Merge Check Output (bitbucket:mergeCheck)
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <span style={{ ...SHARED_STYLES['badge'], background: THEME.emeraldSoft, color: THEME.emeraldText }}>
                      success: {String(result.advisoryMergeCheck.success)} (Non-Blocking)
                    </span>
                    <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(result.advisoryMergeCheck.verdict) }}>
                      {result.advisoryMergeCheck.verdict}
                    </span>
                  </div>
                </div>
                <div style={{ marginTop: '8px', fontSize: '13px', color: THEME.textSecondary }}>
                  {toSafeText(result.advisoryMergeCheck.message)}
                </div>
              </div>

              <div style={SHARED_STYLES['card']}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: THEME.textSecondary, marginBottom: '6px' }}>
                  Bitbucket PR Comment Preview (POST .../pullrequests/{prId}/comments)
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px',
                    borderRadius: '8px',
                    background: THEME.bgInput,
                    border: `1px solid ${THEME.border}`,
                    fontSize: '11px',
                    color: THEME.textPrimary,
                    whiteSpace: 'pre-wrap',
                    overflowX: 'auto',
                  }}
                >
                  {result.markdownReport}
                </pre>
              </div>

              <GateAResults
                evaluation={result.evaluation}
                loading={running}
                error={null}
                rovoEnabled={rovoEnabled}
                onReEvaluate={() => void handleEvaluate()}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
