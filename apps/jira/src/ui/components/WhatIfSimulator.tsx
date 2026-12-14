import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
  THEME,
  type UiDecision,
  type UiGraphData,
} from '../theme/styles';
import { presentVerdict } from '../utils/plain-language';

interface WhatIfSimulatorProps {
  readonly decisions: readonly UiDecision[];
  readonly graphData: UiGraphData;
  readonly onRefresh: () => void;
  readonly loading: boolean;
  readonly error: string | null;
}

interface DecisionSimResult {
  readonly targetDecisionId: string;
  readonly operation: string;
  readonly totalSubjectsChecked: number;
  readonly flippedCount: number;
  readonly flips: Array<{
    readonly subjectId: string;
    readonly subjectTitle: string;
    readonly beforeVerdict: string;
    readonly afterVerdict: string;
    readonly affectedPaths: string[];
  }>;
}

interface ChangePreviewResult {
  readonly evaluation: {
    readonly overallVerdict: string;
    readonly effectiveVerdict: string;
    readonly confidence: string;
    readonly resolvedTargets: Array<{ readonly nodeName: string; readonly matchedVia: string }>;
    readonly classifications: Array<{
      readonly decisionId: string;
      readonly decisionTitle: string;
      readonly verdict: string;
      readonly graphPath?: string;
      readonly explanation: string;
      readonly recommendation?: string;
    }>;
  };
  readonly downstreamDependents: Array<{
    readonly serviceName: string;
    readonly dependentCount: number;
  }>;
}

export function WhatIfSimulator({
  decisions,
  graphData,
  onRefresh,
  loading,
  error,
}: WhatIfSimulatorProps) {
  const { invoke } = useForge();
  const [mode, setMode] = useState<'change' | 'decision'>('change');

  // Mode 1: Hypothetical Engineering Change
  const [changeTitle, setChangeTitle] = useState('');
  const [changeService, setChangeService] = useState('');
  const [changePaths, setChangePaths] = useState('');
  const [changeResult, setChangeResult] = useState<ChangePreviewResult | null>(null);

  // Mode 2: Decision Change Simulation
  const [decisionId, setDecisionId] = useState('');
  const [action, setAction] = useState<'remove' | 'modify'>('remove');
  const [summary, setSummary] = useState('');
  const [decisionSimResult, setDecisionSimResult] = useState<DecisionSimResult | null>(null);

  const [running, setRunning] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  const serviceChoices = graphData.nodes.filter(
    (n) => n.type === 'service' || n.type === 'component',
  );

  const handleSimulateChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeTitle.trim()) return;
    setRunning(true);
    setSimError(null);
    try {
      const res = (await invoke('previewChangeImpact', {
        title: changeTitle.trim(),
        componentNames: changeService ? [changeService] : [],
        changedFiles: changePaths
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
      })) as ChangePreviewResult;
      setChangeResult(res);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Change simulation failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleSimulateDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionId || !summary.trim()) return;
    setRunning(true);
    setSimError(null);
    try {
      const res = (await invoke('simulateWhatIf', {
        proposal: { decisionId, action, summary: summary.trim() },
      })) as DecisionSimResult;
      setDecisionSimResult(res);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Decision simulation failed.');
    } finally {
      setRunning(false);
    }
  };

  const formatPlainOutcome = (verdictCode: string) => presentVerdict(verdictCode, verdictCode);

  if (loading && decisions.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], padding: '32px', textAlign: 'center', color: token('color.text.subtle') }}>
        Loading impact checker...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <p style={{ margin: '0 0 8px' }}>Error: {error}</p>
        <Button appearance="default" onClick={onRefresh}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div id="check-impact-section" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <SectionMessage appearance="information">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span>
            <strong>Preview only:</strong> Checking impact never changes live decisions or creates Jira records.
          </span>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <Button appearance={mode === 'change' ? 'primary' : 'subtle'} spacing="compact" onClick={() => setMode('change')}>
              Test a proposed change
            </Button>
            <Button appearance={mode === 'decision' ? 'primary' : 'subtle'} spacing="compact" onClick={() => setMode('decision')}>
              Test changing a decision
            </Button>
          </div>
        </div>
      </SectionMessage>

      {simError && (
        <SectionMessage appearance="error">
          <p>{simError}</p>
        </SectionMessage>
      )}

      <div className="ad-responsive-2col">
        {/* Left: Scenario Controls */}
        <div style={SHARED_STYLES['card']}>
          {mode === 'change' ? (
            <form onSubmit={handleSimulateChange} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: token('color.text') }}>
                  Check impact of a proposed change
                </h3>
                <Button
                  appearance="subtle"
                  spacing="compact"
                  onClick={() => {
                    setChangeTitle('Introduce Redis caching in payment-processing-service');
                    setChangeService('payment-processing-service');
                    setChangePaths('services/payment-processing/cache.ts');
                  }}
                >
                  Load Redis example
                </Button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Proposed change description *</label>
                <textarea
                  rows={3}
                  value={changeTitle}
                  onChange={(e) => setChangeTitle(e.target.value)}
                  placeholder="e.g., Introduce Redis caching in checkout-payment-orchestrator"
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Service</label>
                <select
                  value={changeService}
                  onChange={(e) => setChangeService(e.target.value)}
                  style={SHARED_STYLES['select']}
                >
                  <option value="">Auto-detect from text / paths</option>
                  {serviceChoices.map((s) => (
                    <option key={s.id} value={s.name}>{s.name} ({s.type})</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Changed file paths (comma-separated, optional)</label>
                <input
                  type="text"
                  value={changePaths}
                  onChange={(e) => setChangePaths(e.target.value)}
                  placeholder="e.g., services/payment-processing/cache.ts"
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button type="submit" appearance="primary" isDisabled={running || !changeTitle.trim()}>
                  {running ? 'Checking...' : 'Check impact'}
                </Button>
                <button
                  type="button"
                  disabled={!changeTitle.trim()}
                  onClick={() =>
                    void rovo.open({
                      type: 'forge',
                      agentKey: 'archon-deciso-rovo',
                      agentName: 'Archon-Deciso Agent',
                      prompt: `Analyze this hypothetical engineering change: "${changeTitle}" targeting ${changeService || 'affected services'}. Which architectural decisions apply and what risks exist?`,
                    })
                  }
                  style={SHARED_STYLES['btnSecondary']}
                >
                  Ask Rovo ↗
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSimulateDecision} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: token('color.text') }}>
                Test changing or removing a decision
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Decision *</label>
                <select
                  value={decisionId}
                  onChange={(e) => setDecisionId(e.target.value)}
                  style={SHARED_STYLES['select']}
                >
                  <option value="">Select decision...</option>
                  {decisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.id} — {d.title}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>What-if change</label>
                <select
                  value={action}
                  onChange={(e) => setAction(e.target.value as 'remove' | 'modify')}
                  style={SHARED_STYLES['select']}
                >
                  <option value="remove">Remove or archive decision</option>
                  <option value="modify">Modify or relax rules</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Reason for scenario *</label>
                <textarea
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Describe the change you want to preview..."
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button type="submit" appearance="primary" isDisabled={running || !decisionId || !summary.trim()}>
                  {running ? 'Checking...' : 'Check impact'}
                </Button>
                <Button
                  appearance="subtle"
                  isDisabled={!decisionId}
                  onClick={() =>
                    void rovo.open({
                      type: 'forge',
                      agentKey: 'archon-deciso-rovo',
                      agentName: 'Archon-Deciso Agent',
                      prompt: `Run a what-if simulation for ${action} on decision ${decisionId}. Explain which Jira issues flip verdict and downstream risks. Context: ${summary}`,
                    })
                  }
                >
                  Open in Rovo
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Preview Output */}
        <div style={SHARED_STYLES['card']}>
          <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 600, color: token('color.text') }}>
            Preview result and affected services
          </h3>

          {mode === 'change' ? (
            !changeResult ? (
              <div style={{ padding: '32px', textAlign: 'center', fontSize: '13px', color: token('color.text.subtlest') }}>
                Describe a proposed change on the left to see which decisions and connected services it touches.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13px', color: token('color.text.subtle') }}>Preview outcome:</span>
                  <Lozenge appearance={formatPlainOutcome(changeResult.evaluation.effectiveVerdict).appearance} isBold>
                    {formatPlainOutcome(changeResult.evaluation.effectiveVerdict).label}
                  </Lozenge>
                </div>

                {changeResult.downstreamDependents.length > 0 && (
                  <div style={{ fontSize: '12px', color: token('color.text.subtle') }}>
                    <strong style={{ color: token('color.text') }}>Connected services:</strong>{' '}
                    {changeResult.downstreamDependents
                      .map((d) => `${d.serviceName} (${d.dependentCount} dependent(s))`)
                      .join(', ')}
                  </div>
                )}

                {changeResult.evaluation.classifications.length === 0 ? (
                  <div style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                    No active decision rules conflict with this proposed change.
                  </div>
                ) : (
                  changeResult.evaluation.classifications.map((c, idx) => {
                    const meta = formatPlainOutcome(c.verdict);
                    return (
                      <div
                        key={idx}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          background: THEME.bgInput,
                          border: `1px solid ${THEME.border}`,
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <code style={SHARED_STYLES['code']}>{c.decisionId}</code>
                          <Lozenge appearance={meta.appearance} isBold>
                            {meta.label}
                          </Lozenge>
                        </div>
                        <div style={{ color: token('color.text'), marginBottom: '4px' }}>{c.explanation}</div>
                        {c.recommendation && (
                          <div style={{ color: token('color.text.brand') }}>Suggested next step: {c.recommendation}</div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )
          ) : !decisionSimResult ? (
            <div style={{ padding: '32px', textAlign: 'center', fontSize: '13px', color: token('color.text.subtlest') }}>
              Select a decision to see which checked Jira issues or changes would change verdict.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '13px', color: token('color.text') }}>
                <strong>{decisionSimResult.flippedCount}</strong> of{' '}
                <strong>{decisionSimResult.totalSubjectsChecked}</strong> checked change(s) would change outcome if{' '}
                <code>{decisionSimResult.targetDecisionId}</code> were changed.
              </div>
              {decisionSimResult.flips.length === 0 ? (
                <div style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                  No checked Jira issues would change outcome right now.
                </div>
              ) : (
                decisionSimResult.flips.map((flip) => {
                  const before = formatPlainOutcome(flip.beforeVerdict);
                  const after = formatPlainOutcome(flip.afterVerdict);
                  return (
                    <div
                      key={flip.subjectId}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        background: THEME.bgInput,
                        border: `1px solid ${THEME.border}`,
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ fontWeight: 600, color: token('color.text') }}>
                        {flip.subjectId} — {flip.subjectTitle}
                      </div>
                      <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <Lozenge appearance={before.appearance}>{before.label}</Lozenge>
                        <span>→</span>
                        <Lozenge appearance={after.appearance} isBold>
                          {after.label}
                        </Lozenge>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
