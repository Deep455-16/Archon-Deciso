import React, { useMemo, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
  THEME,
  type UiActor,
  type UiApproverProfile,
  type UiGraphData,
} from '../theme/styles';
import { JiraUserPicker } from './JiraUserPicker';

interface ConstraintDraft {
  readonly id: string;
  readonly polarity: 'forbid' | 'require';
  readonly targetKind: 'package' | 'technology' | 'path' | 'practice';
  readonly termsText: string;
  readonly pattern: string;
  readonly recommendation: string;
}

interface NewDecisionModalProps {
  readonly actor: UiActor;
  readonly graphData: UiGraphData;
  readonly onClose: () => void;
  readonly onCreated: (decisionId: string) => void;
}

export function NewDecisionModal({
  actor,
  graphData,
  onClose,
  onCreated,
}: NewDecisionModalProps) {
  const { invoke } = useForge();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [rationale, setRationale] = useState('');
  const [domain, setDomain] = useState('payments');
  const [ownerProfiles, setOwnerProfiles] = useState<UiApproverProfile[]>(() =>
    actor.accountId
      ? [{ accountId: actor.accountId, displayName: actor.displayName }]
      : [],
  );

  const [serviceInput, setServiceInput] = useState('');
  const [affectedServices, setAffectedServices] = useState<string[]>([]);
  const [pathInput, setPathInput] = useState('');
  const [affectedPaths, setAffectedPaths] = useState<string[]>([]);

  const [constraints, setConstraints] = useState<ConstraintDraft[]>([
    {
      id: 'CONST-1',
      polarity: 'forbid',
      targetKind: 'technology',
      termsText: '',
      pattern: '',
      recommendation: '',
    },
  ]);

  const [reversibility, setReversibility] = useState<'two-way-door' | 'one-way-door' | 'unknown'>('one-way-door');
  const [blastRadius, setBlastRadius] = useState<'component' | 'team' | 'cross-team' | 'org'>('cross-team');
  const [approverProfiles, setApproverProfiles] = useState<UiApproverProfile[]>([]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const knownServices = useMemo(
    () =>
      graphData.nodes
        .filter((n) => n.type === 'service' || n.type === 'component')
        .map((n) => n.name),
    [graphData.nodes],
  );

  const ownerAccountId = ownerProfiles[0]?.accountId ?? actor.accountId ?? '';
  const excludedIds = useMemo(
    () =>
      [...new Set([ownerAccountId, actor.accountId ?? ''].filter(Boolean))],
    [ownerAccountId, actor.accountId],
  );

  const addService = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (affectedServices.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setErrors((prev) => ({ ...prev, services: `Service "${clean}" is already added.` }));
      return;
    }
    setAffectedServices((prev) => [...prev, clean]);
    setServiceInput('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next['services'];
      delete next['scope'];
      return next;
    });
  };

  const addPath = (raw: string) => {
    const clean = raw.trim().replace(/^\.\//, '');
    if (!clean) return;
    if (clean.startsWith('/')) {
      setErrors((prev) => ({
        ...prev,
        paths: 'Paths must be repo-relative (cannot start with "/"), e.g. services/payments/**',
      }));
      return;
    }
    if (affectedPaths.includes(clean)) {
      setErrors((prev) => ({ ...prev, paths: `Path "${clean}" is already added.` }));
      return;
    }
    setAffectedPaths((prev) => [...prev, clean]);
    setPathInput('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next['paths'];
      delete next['scope'];
      return next;
    });
  };

  const addConstraint = () => {
    setConstraints((prev) => [
      ...prev,
      {
        id: `CONST-${prev.length + 1}`,
        polarity: 'forbid',
        targetKind: 'technology',
        termsText: '',
        pattern: '',
        recommendation: '',
      },
    ]);
  };

  const updateConstraint = (
    index: number,
    patch: Partial<ConstraintDraft>,
  ) => {
    setConstraints((prev) =>
      prev.map((c, idx) => (idx === index ? { ...c, ...patch } : c)),
    );
  };

  const removeConstraint = (index: number) => {
    if (constraints.length <= 1) return;
    setConstraints((prev) => prev.filter((_, idx) => idx !== index));
  };

  const validateAll = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (title.trim().length < 3 || title.trim().length > 120) {
      nextErrors['title'] = 'Title must be between 3 and 120 characters.';
    }
    if (statement.trim().length < 10) {
      nextErrors['statement'] = 'Decision statement must be at least 10 characters.';
    }
    if (!domain.trim()) {
      nextErrors['domain'] = 'Domain is required (e.g., payments, auth, platform).';
    }
    if (!ownerAccountId) {
      nextErrors['owner'] = 'Select a Jira user as the decision owner.';
    }
    if (affectedServices.length === 0 && affectedPaths.length === 0) {
      nextErrors['scope'] = 'Add at least one affected service or affected file path.';
    }

    const seenConstraintKeys = new Set<string>();
    constraints.forEach((c, idx) => {
      const terms = c.termsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (terms.length === 0 && !c.pattern.trim()) {
        nextErrors[`constraint_${idx}`] = 'Enter at least one match term (comma-separated).';
      }
      const dupKey = `${c.polarity}:${c.targetKind}:${terms.join('|').toLowerCase()}`;
      if (seenConstraintKeys.has(dupKey)) {
        nextErrors[`constraint_${idx}`] = 'Duplicate constraint detected.';
      }
      seenConstraintKeys.add(dupKey);
    });

    if (approverProfiles.length === 0) {
      nextErrors['approvers'] = 'Select at least one required approver via the Jira user picker.';
    } else if (
      approverProfiles.every((a) => excludedIds.includes(a.accountId))
    ) {
      nextErrors['approvers'] =
        'Self-approval is prohibited: choose at least one approver other than the owner/proposer.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validateAll()) {
      if (errors['title'] || errors['statement'] || errors['domain'] || errors['owner'] || errors['scope']) {
        setStep(1);
      }
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const payloadConstraints = constraints.map((c, idx) => {
        const terms = c.termsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        return {
          id: c.id.trim() || `CONST-${idx + 1}`,
          polarity: c.polarity,
          targetKind: c.targetKind,
          pattern: c.pattern.trim() || terms[0] || '',
          terms,
          quote: statement.trim(),
          recommendation: c.recommendation.trim(),
        };
      });

      const res = (await invoke('proposeDecision', {
        title: title.trim(),
        summary: statement.trim(),
        rationale: rationale.trim(),
        domain: domain.trim(),
        owner: ownerAccountId,
        ownerDisplayName: ownerProfiles[0]?.displayName ?? ownerAccountId,
        affectedServices,
        affectedPaths,
        reversibility,
        blastRadius,
        approvers: approverProfiles.map((a) => a.accountId),
        approverProfiles,
        constraints: payloadConstraints,
      })) as { decision?: { id?: string } };

      onCreated(res?.decision?.id ?? '');
    } catch (err) {
      setErrors({
        submit: err instanceof Error ? err.message : 'Failed to create decision proposal.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New Architectural Decision"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(4, 6, 12, 0.78)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: THEME.bgSurface,
          border: `1px solid ${THEME.borderStrong}`,
          borderRadius: '14px',
          width: '100%',
          maxWidth: '760px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 22px',
            borderBottom: `1px solid ${THEME.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: THEME.textPrimary }}>
              New Architectural Decision Proposal
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: THEME.textSecondary }}>
              Evaluated by Gate B (@adrkit/evaluator Pass 0). Proposals enter In Review and activate only after authorized approval.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              background: 'none',
              border: 'none',
              color: THEME.textSecondary,
              fontSize: '20px',
              cursor: 'pointer',
            }}
          >
            ×
          </button>
        </div>

        {/* Section stepper */}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            padding: '12px 22px',
            background: THEME.bgRail,
            borderBottom: `1px solid ${THEME.border}`,
          }}
        >
          {[
            { num: 1 as const, label: '1. Context & Scope' },
            { num: 2 as const, label: '2. Policy Constraints' },
            { num: 3 as const, label: '3. Governance & Approvers' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num)}
              style={{
                flex: 1,
                padding: '7px 10px',
                borderRadius: '7px',
                border: `1px solid ${step === s.num ? THEME.borderAccent : THEME.border}`,
                background: step === s.num ? THEME.accentSoft : 'transparent',
                color: step === s.num ? '#E0E7FF' : THEME.textSecondary,
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          {errors['submit'] && <div style={SHARED_STYLES['errorBanner']}>{errors['submit']}</div>}
          {Object.keys(errors).some((k) => k !== 'submit') && (
            <div style={SHARED_STYLES['errorBanner']}>
              Please resolve the highlighted validation errors before submitting.
            </div>
          )}

          {step === 1 && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={SHARED_STYLES['label']}>
                  Decision Title <span style={{ color: THEME.red }}>*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Require PostgreSQL for payment ledger persistence"
                  style={{ ...SHARED_STYLES['input'], borderColor: errors['title'] ? THEME.red : THEME.borderStrong }}
                />
                {errors['title'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['title']}</span>}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={SHARED_STYLES['label']}>
                  Decision Statement <span style={{ color: THEME.red }}>*</span>
                </label>
                <textarea
                  rows={3}
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                  placeholder="State the binding engineering rule clearly (minimum 10 characters)..."
                  style={{
                    ...SHARED_STYLES['input'],
                    resize: 'vertical',
                    fontFamily: 'inherit',
                    borderColor: errors['statement'] ? THEME.red : THEME.borderStrong,
                  }}
                />
                {errors['statement'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['statement']}</span>}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={SHARED_STYLES['label']}>
                    Domain <span style={{ color: THEME.red }}>*</span>
                  </label>
                  <input
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="payments, auth, platform"
                    style={{ ...SHARED_STYLES['input'], borderColor: errors['domain'] ? THEME.red : THEME.borderStrong }}
                  />
                  {errors['domain'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['domain']}</span>}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={SHARED_STYLES['label']}>Rationale (Optional)</label>
                  <input
                    type="text"
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    placeholder="Why this decision is needed..."
                    style={SHARED_STYLES['input']}
                  />
                </div>
              </div>

              <JiraUserPicker
                label="Decision Owner"
                description="Accountable Jira principal for this decision (cannot self-approve)."
                mode="single"
                selected={ownerProfiles}
                onChange={setOwnerProfiles}
                error={errors['owner']}
                placeholder="Search Jira user for owner..."
              />

              {/* Affected services */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={SHARED_STYLES['label']}>Affected Services</label>
                <span style={{ fontSize: '11px', color: THEME.textMuted }}>
                  Services linked in the relationship graph (enables direct & transitive Gate A impact).
                </span>
                {knownServices.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {knownServices.map((svc) => {
                      const active = affectedServices.includes(svc);
                      return (
                        <button
                          key={svc}
                          type="button"
                          onClick={() =>
                            active
                              ? setAffectedServices((p) => p.filter((x) => x !== svc))
                              : addService(svc)
                          }
                          style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            border: `1px solid ${active ? THEME.borderAccent : THEME.border}`,
                            background: active ? THEME.accentSoft : THEME.bgInput,
                            color: active ? '#E0E7FF' : THEME.textSecondary,
                            fontSize: '11px',
                            cursor: 'pointer',
                          }}
                        >
                          {active ? '✓ ' : '+ '}
                          {svc}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={serviceInput}
                    onChange={(e) => setServiceInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addService(serviceInput);
                      }
                    }}
                    placeholder="Add custom service name (e.g., billing-api)..."
                    style={SHARED_STYLES['input']}
                  />
                  <button
                    type="button"
                    onClick={() => addService(serviceInput)}
                    style={SHARED_STYLES['btnSecondary']}
                  >
                    Add
                  </button>
                </div>
                {affectedServices.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {affectedServices.map((svc) => (
                      <span key={svc} style={{ ...SHARED_STYLES['badge'], background: THEME.cyanSoft, color: '#67E8F9' }}>
                        {svc}
                        <button
                          type="button"
                          onClick={() => setAffectedServices((p) => p.filter((x) => x !== svc))}
                          style={{ background: 'none', border: 'none', color: '#67E8F9', cursor: 'pointer', padding: 0 }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {errors['services'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['services']}</span>}
              </div>

              {/* Affected file paths */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={SHARED_STYLES['label']}>Affected File Paths (Globs)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addPath(pathInput);
                      }
                    }}
                    placeholder="e.g., services/auth/** or packages/billing/**"
                    style={SHARED_STYLES['input']}
                  />
                  <button
                    type="button"
                    onClick={() => addPath(pathInput)}
                    style={SHARED_STYLES['btnSecondary']}
                  >
                    Add Path
                  </button>
                </div>
                {affectedPaths.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {affectedPaths.map((p) => (
                      <span key={p} style={{ ...SHARED_STYLES['code'], display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {p}
                        <button
                          type="button"
                          onClick={() => setAffectedPaths((prev) => prev.filter((x) => x !== p))}
                          style={{ background: 'none', border: 'none', color: '#C7D2FE', cursor: 'pointer', padding: 0 }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {errors['paths'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['paths']}</span>}
                {errors['scope'] && <span style={{ fontSize: '12px', color: '#FCA5A5' }}>{errors['scope']}</span>}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: THEME.textPrimary }}>
                    Machine-Evaluated Constraints ({constraints.length})
                  </div>
                  <div style={{ fontSize: '12px', color: THEME.textSecondary }}>
                    Gate A evaluates these constraints deterministically against Jira tickets and diffs.
                  </div>
                </div>
                <button type="button" onClick={addConstraint} style={SHARED_STYLES['btnSecondary']}>
                  + Add Constraint
                </button>
              </div>

              {constraints.map((c, idx) => (
                <div
                  key={idx}
                  style={{
                    ...SHARED_STYLES['cardElevated'],
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    borderColor: errors[`constraint_${idx}`] ? THEME.red : THEME.borderStrong,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={SHARED_STYLES['code']}>{c.id}</span>
                    {constraints.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeConstraint(idx)}
                        style={{ ...SHARED_STYLES['btnDanger'], padding: '4px 9px' }}
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={SHARED_STYLES['label']}>Constraint Type</label>
                      <select
                        value={c.polarity}
                        onChange={(e) =>
                          updateConstraint(idx, {
                            polarity: e.target.value as 'forbid' | 'require',
                          })
                        }
                        style={SHARED_STYLES['select']}
                      >
                        <option value="forbid">FORBID (must not introduce)</option>
                        <option value="require">REQUIRE (must use / keep)</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={SHARED_STYLES['label']}>Target Kind</label>
                      <select
                        value={c.targetKind}
                        onChange={(e) =>
                          updateConstraint(idx, {
                            targetKind: e.target.value as ConstraintDraft['targetKind'],
                          })
                        }
                        style={SHARED_STYLES['select']}
                      >
                        <option value="technology">technology</option>
                        <option value="package">package (npm / semver)</option>
                        <option value="path">path (file glob)</option>
                        <option value="practice">practice</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <label style={SHARED_STYLES['label']}>
                      Match Terms (comma-separated) <span style={{ color: THEME.red }}>*</span>
                    </label>
                    <input
                      type="text"
                      value={c.termsText}
                      onChange={(e) => updateConstraint(idx, { termsText: e.target.value })}
                      placeholder="e.g., memcached, pymemcache or jwt, jsonwebtoken"
                      style={SHARED_STYLES['input']}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={SHARED_STYLES['label']}>Pattern (Optional glob or pkg@semver)</label>
                      <input
                        type="text"
                        value={c.pattern}
                        onChange={(e) => updateConstraint(idx, { pattern: e.target.value })}
                        placeholder="Defaults to first match term"
                        style={SHARED_STYLES['input']}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      <label style={SHARED_STYLES['label']}>Recommendation (Optional)</label>
                      <input
                        type="text"
                        value={c.recommendation}
                        onChange={(e) => updateConstraint(idx, { recommendation: e.target.value })}
                        placeholder="Approved alternative guidance..."
                        style={SHARED_STYLES['input']}
                      />
                    </div>
                  </div>

                  {errors[`constraint_${idx}`] && (
                    <span style={{ fontSize: '12px', color: '#FCA5A5' }}>
                      {errors[`constraint_${idx}`]}
                    </span>
                  )}
                </div>
              ))}
            </>
          )}

          {step === 3 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={SHARED_STYLES['label']}>Reversibility</label>
                  <select
                    value={reversibility}
                    onChange={(e) =>
                      setReversibility(
                        e.target.value as 'two-way-door' | 'one-way-door' | 'unknown',
                      )
                    }
                    style={SHARED_STYLES['select']}
                  >
                    <option value="one-way-door">One-way door (high migration cost)</option>
                    <option value="two-way-door">Two-way door (easily reversible)</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={SHARED_STYLES['label']}>Blast Radius</label>
                  <select
                    value={blastRadius}
                    onChange={(e) =>
                      setBlastRadius(
                        e.target.value as 'component' | 'team' | 'cross-team' | 'org',
                      )
                    }
                    style={SHARED_STYLES['select']}
                  >
                    <option value="component">Component</option>
                    <option value="team">Team</option>
                    <option value="cross-team">Cross-Team</option>
                    <option value="org">Organization</option>
                  </select>
                </div>
              </div>

              <JiraUserPicker
                label="Required Approvers"
                description="Select real Jira users authorized to approve this decision. Owner and current proposer are blocked from self-approval."
                mode="multiple"
                selected={approverProfiles}
                onChange={setApproverProfiles}
                excludedAccountIds={excludedIds}
                excludedReason="Owner/proposer cannot approve own decision"
                error={errors['approvers']}
                placeholder="Search Jira users to add as approvers..."
              />

              <div
                style={{
                  ...SHARED_STYLES['cardElevated'],
                  fontSize: '12px',
                  color: THEME.textSecondary,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontWeight: 600, color: THEME.textPrimary }}>Proposal Summary</div>
                <div>
                  <strong>Title:</strong> {title || '—'} · <strong>Domain:</strong> {domain || '—'}
                </div>
                <div>
                  <strong>Scope:</strong>{' '}
                  {[...affectedServices, ...affectedPaths].join(', ') || 'None specified'}
                </div>
                <div>
                  <strong>Constraints:</strong> {constraints.length} rule(s) ·{' '}
                  <strong>Approvers:</strong>{' '}
                  {approverProfiles.map((a) => a.displayName).join(', ') || 'None selected'}
                </div>
              </div>
            </>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '12px',
              borderTop: `1px solid ${THEME.border}`,
            }}
          >
            <div style={{ display: 'flex', gap: '8px' }}>
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  style={SHARED_STYLES['btnSecondary']}
                >
                  Back
                </button>
              )}
              {step < 3 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  style={SHARED_STYLES['btnSecondary']}
                >
                  Next Section →
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={onClose}
                style={SHARED_STYLES['btnSecondary']}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={SHARED_STYLES['btnPrimary']}
                disabled={submitting}
              >
                {submitting ? 'Submitting to Gate B...' : 'Submit Decision Proposal'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
