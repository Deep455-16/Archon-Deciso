import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
  statusBadgeStyle,
  THEME,
  type UiDecision,
  type UiGraphData,
} from '../theme/styles';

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

  if (loading && decisions.length === 0) {
    return (
      <div style={{ ...SHARED_STYLES['card'], padding: '48px', textAlign: 'center', color: THEME.textSecondary }}>
        Loading What-If Simulation Studio...
      </div>
    );
  }

  if (error) {
    return (
      <div style={SHARED_STYLES['errorBanner']}>
        <p style={{ margin: '0 0 8px' }}>Error: {error}</p>
        <button type="button" onClick={onRefresh} style={SHARED_STYLES['btnSecondary']}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Explicit Hypothetical Disclaimer */}
      <div
        style={{
          padding: '10px 14px',
          borderRadius: '8px',
          background: THEME.amberSoft,
          border: '1px solid rgba(245, 158, 11, 0.35)',
          color: THEME.amberText,
          fontSize: '12px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span>
          <strong>HYPOTHETICAL SIMULATION SANDBOX:</strong> Results below never activate or mutate real architectural decisions in the register.
        </span>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            onClick={() => setMode('change')}
            style={{
              ...SHARED_STYLES['btnSecondary'],
              padding: '5px 10px',
              fontSize: '12px',
              background: mode === 'change' ? THEME.accentSoft : THEME.bgSurface,
              borderColor: mode === 'change' ? THEME.borderAccent : THEME.border,
            }}
          >
            Simulate Proposed Change
          </button>
          <button
            type="button"
            onClick={() => setMode('decision')}
            style={{
              ...SHARED_STYLES['btnSecondary'],
              padding: '5px 10px',
              fontSize: '12px',
              background: mode === 'decision' ? THEME.accentSoft : THEME.bgSurface,
              borderColor: mode === 'decision' ? THEME.borderAccent : THEME.border,
            }}
          >
            Simulate Decision Change
          </button>
        </div>
      </div>

      {simError && <div style={SHARED_STYLES['errorBanner']}>{simError}</div>}

      <div className="ad-responsive-2col">
        {/* Left: Scenario Controls */}
        <div style={SHARED_STYLES['card']}>
          {mode === 'change' ? (
            <form onSubmit={handleSimulateChange} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
                  Simulate Hypothetical Engineering Change
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setChangeTitle('Introduce Redis caching in payment-processing-service');
                    setChangeService('payment-processing-service');
                    setChangePaths('services/payment-processing/cache.ts');
                  }}
                  style={{ ...SHARED_STYLES['btnSecondary'], padding: '4px 10px', fontSize: '11px' }}
                >
                  Load Redis Preset
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Proposed Change Description *</label>
                <textarea
                  rows={3}
                  value={changeTitle}
                  onChange={(e) => setChangeTitle(e.target.value)}
                  placeholder="e.g., Introduce Redis caching in checkout-payment-orchestrator"
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Target Service / Component</label>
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
                <label style={SHARED_STYLES['label']}>Changed File Paths (comma-separated, optional)</label>
                <input
                  type="text"
                  value={changePaths}
                  onChange={(e) => setChangePaths(e.target.value)}
                  placeholder="e.g., services/payment-processing/cache.ts"
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="submit" disabled={running || !changeTitle.trim()} style={SHARED_STYLES['btnPrimary']}>
                  {running ? 'Simulating...' : 'Run Gate A Simulation'}
                </button>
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
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
                Simulate Decision Modification / Removal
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
                <label style={SHARED_STYLES['label']}>Simulation Operation</label>
                <select
                  value={action}
                  onChange={(e) => setAction(e.target.value as 'remove' | 'modify')}
                  style={SHARED_STYLES['select']}
                >
                  <option value="remove">Remove / Archive decision</option>
                  <option value="modify">Modify / Relax constraints</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <label style={SHARED_STYLES['label']}>Scenario Rationale *</label>
                <textarea
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Describe the hypothetical policy change..."
                  style={SHARED_STYLES['input']}
                />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="submit" disabled={running || !decisionId || !summary.trim()} style={SHARED_STYLES['btnPrimary']}>
                  {running ? 'Simulating...' : 'Simulate Blast Radius'}
                </button>
                <button
                  type="button"
                  disabled={!decisionId}
                  onClick={() =>
                    void rovo.open({
                      type: 'forge',
                      agentKey: 'archon-deciso-rovo',
                      agentName: 'Archon-Deciso Agent',
                      prompt: `Run a what-if simulation for ${action} on decision ${decisionId}. Explain which Jira issues flip verdict and downstream risks. Context: ${summary}`,
                    })
                  }
                  style={SHARED_STYLES['btnSecondary']}
                >
                  Ask Rovo ↗
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Simulation Output */}
        <div style={SHARED_STYLES['card']}>
          <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 700, color: THEME.textPrimary }}>
            Hypothetical Outcome & Downstream Consequences
          </h3>

          {mode === 'change' ? (
            !changeResult ? (
              <div style={{ padding: '32px', textAlign: 'center', fontSize: '13px', color: THEME.textMuted }}>
                Enter a proposed engineering change on the left to preview applicable decisions, transitive graph paths, and recommendations.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '13px', color: THEME.textSecondary }}>Simulated Verdict:</span>
                  <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(changeResult.evaluation.effectiveVerdict) }}>
                    {changeResult.evaluation.effectiveVerdict}
                  </span>
                  <span style={{ fontSize: '12px', color: THEME.textMuted }}>
                    ({changeResult.evaluation.confidence} confidence)
                  </span>
                </div>

                {changeResult.downstreamDependents.length > 0 && (
                  <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
                    <strong style={{ color: THEME.textPrimary }}>Affected Services:</strong>{' '}
                    {changeResult.downstreamDependents
                      .map((d) => `${d.serviceName} (${d.dependentCount} inbound dependent(s))`)
                      .join(', ')}
                  </div>
                )}

                {changeResult.evaluation.classifications.length === 0 ? (
                  <div style={{ fontSize: '12px', color: THEME.textMuted }}>
                    No active decision rules conflict with or govern this hypothetical change.
                  </div>
                ) : (
                  changeResult.evaluation.classifications.map((c, idx) => (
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
                        <span style={{ ...SHARED_STYLES['badge'], ...statusBadgeStyle(c.verdict) }}>{c.verdict}</span>
                      </div>
                      <div style={{ color: THEME.textPrimary, marginBottom: '4px' }}>{c.explanation}</div>
                      {c.recommendation && (
                        <div style={{ color: THEME.accentText }}>Recommendation: {c.recommendation}</div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )
          ) : !decisionSimResult ? (
            <div style={{ padding: '32px', textAlign: 'center', fontSize: '13px', color: THEME.textMuted }}>
              Select a decision and operation to compute which open Jira issues and changes flip verdict.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '13px', color: THEME.textPrimary }}>
                <strong>{decisionSimResult.flippedCount}</strong> of{' '}
                <strong>{decisionSimResult.totalSubjectsChecked}</strong> evaluated change(s) flip verdict under hypothetical{' '}
                <code>{decisionSimResult.operation}</code> of <code>{decisionSimResult.targetDecisionId}</code>.
              </div>
              {decisionSimResult.flips.length === 0 ? (
                <div style={{ fontSize: '12px', color: THEME.textMuted }}>
                  No previously evaluated open subjects flip verdict yet (evaluate Jira tickets in the Issue Panel to populate open subjects).
                </div>
              ) : (
                decisionSimResult.flips.map((flip) => (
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
                    <div style={{ fontWeight: 600, color: THEME.textPrimary }}>
                      {flip.subjectId} — {flip.subjectTitle}
                    </div>
                    <div style={{ marginTop: '4px', color: THEME.textSecondary }}>
                      {flip.beforeVerdict} → <strong style={{ color: THEME.cyan }}>{flip.afterVerdict}</strong>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
