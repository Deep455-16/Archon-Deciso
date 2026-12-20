import React, { useMemo, useState } from 'react';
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
import TextArea from '@atlaskit/textarea';
import Textfield from '@atlaskit/textfield';
import { token } from '@atlaskit/tokens';
import { useForge } from '../../hooks/ForgeProvider';
import {
  SHARED_STYLES,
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

const DEMO_DECISION_TEMPLATES: ReadonlyArray<{
  readonly label: string;
  readonly title: string;
  readonly statement: string;
  readonly rationale: string;
  readonly domain: string;
  readonly services: readonly string[];
  readonly paths: readonly string[];
  readonly constraint: ConstraintDraft;
}> = [
  {
    label: '[DEMO] Forbid Redis in payments',
    title: '[DEMO] Forbid Redis in payment services',
    statement:
      'Payment services must not introduce Redis or ioredis as an external cache or session dependency.',
    rationale: 'Keep transactional payment state inside PostgreSQL without cache split-brain.',
    domain: 'payments',
    services: ['payment-processing-service', 'ledger-service'],
    paths: ['services/payment-processing/**', 'services/ledger/**'],
    constraint: {
      id: 'CONST-1',
      polarity: 'forbid',
      targetKind: 'package',
      termsText: 'redis, ioredis',
      pattern: 'ioredis',
      recommendation: 'Use PostgreSQL advisory locks or unlogged tables instead.',
    },
  },
  {
    label: '[DEMO] Require PostgreSQL ledger',
    title: '[DEMO] Require PostgreSQL for ledger storage',
    statement:
      'Core ledger services must persist transactions in PostgreSQL and must not introduce MongoDB or MySQL.',
    rationale: 'Preserves strict ACID isolation and serializable ledger guarantees.',
    domain: 'data',
    services: ['ledger-service'],
    paths: ['services/ledger/**'],
    constraint: {
      id: 'CONST-1',
      polarity: 'forbid',
      targetKind: 'technology',
      termsText: 'mongodb, mongoose, mysql',
      pattern: 'mongodb',
      recommendation: 'Keep primary ledger storage on PostgreSQL.',
    },
  },
  {
    label: '[DEMO] Require mTLS on gateway',
    title: '[DEMO] Require OAuth2 and mTLS on service APIs',
    statement:
      'API gateway routes must enforce OAuth2 and mTLS and must not allow plaintext or unauthenticated calls.',
    rationale: 'Prevents unauthenticated lateral traffic across service boundaries.',
    domain: 'security',
    services: ['api-gateway'],
    paths: ['services/gateway/**'],
    constraint: {
      id: 'CONST-1',
      polarity: 'forbid',
      targetKind: 'practice',
      termsText: 'plaintext, unauthenticated',
      pattern: 'unauthenticated',
      recommendation: 'Require OAuth2 bearer validation and mTLS client certificates.',
    },
  },
];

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
  const [restrictVisibility, setRestrictVisibility] = useState(false);
  const [audienceProfiles, setAudienceProfiles] = useState<UiApproverProfile[]>([]);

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
    () => [...new Set([ownerAccountId, actor.accountId ?? ''].filter(Boolean))],
    [ownerAccountId, actor.accountId],
  );
  const minApproversRequired =
    reversibility === 'one-way-door' || blastRadius === 'cross-team' || blastRadius === 'org'
      ? 2
      : 1;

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

  const updateConstraint = (index: number, patch: Partial<ConstraintDraft>) => {
    setConstraints((prev) => prev.map((c, idx) => (idx === index ? { ...c, ...patch } : c)));
  };

  const removeConstraint = (index: number) => {
    if (constraints.length <= 1) return;
    setConstraints((prev) => prev.filter((_, idx) => idx !== index));
  };

  const applyDemoTemplate = (templateIndex: number) => {
    const tpl = DEMO_DECISION_TEMPLATES[templateIndex];
    if (!tpl) return;
    setTitle(tpl.title);
    setStatement(tpl.statement);
    setRationale(tpl.rationale);
    setDomain(tpl.domain);
    setAffectedServices([...tpl.services]);
    setAffectedPaths([...tpl.paths]);
    setConstraints([tpl.constraint]);
    setErrors({});
  };

  const validateAll = (): Record<string, string> => {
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

    const eligibleApprovers = approverProfiles.filter((a) => !excludedIds.includes(a.accountId));
    if (approverProfiles.length === 0) {
      nextErrors['approvers'] = 'Select at least one required approver via the Jira user picker.';
    } else if (eligibleApprovers.length === 0) {
      nextErrors['approvers'] =
        'Self-approval is prohibited: choose at least one approver other than the owner/proposer.';
    } else if (eligibleApprovers.length < minApproversRequired) {
      nextErrors['approvers'] =
        `This decision requires at least ${minApproversRequired} distinct approvers other than the owner and proposer (because it is hard to undo or affects across teams / the whole organisation).`;
    }

    setErrors(nextErrors);
    return nextErrors;
  };

  const submitProposal = async () => {
    if (submitting) return;
    const nextErrors = validateAll();
    if (Object.keys(nextErrors).length > 0) {
      if (
        nextErrors['title'] ||
        nextErrors['statement'] ||
        nextErrors['domain'] ||
        nextErrors['owner'] ||
        nextErrors['scope']
      ) {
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
        // Owner, proposer and approvers always keep access; the backend adds them to the list.
        visibleTo: restrictVisibility ? audienceProfiles.map((a) => a.accountId) : [],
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

  const fieldLabelStyle: React.CSSProperties = {
    fontSize: '12px',
    fontWeight: 600,
    color: token('color.text.subtle'),
  };

  const errorTextStyle: React.CSSProperties = {
    fontSize: '12px',
    color: token('color.text.danger'),
  };

  return (
    <ModalTransition>
      <ModalDialog width="large" onClose={onClose} label="Create decision">
        <ModalHeader hasCloseButton closeButtonLabel="Close create decision dialog">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <ModalTitle>Create decision</ModalTitle>
            <span style={{ fontSize: '12px', color: token('color.text.subtle') }}>
              Proposals enter Waiting for approval and take effect only after required approvers sign off.
            </span>
          </div>
        </ModalHeader>

        <ModalBody>
          <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}>
            {/* Section stepper */}
            <div style={{ display: 'flex', gap: token('space.100', '8px'), flexWrap: 'wrap' }}>
              {[
                { num: 1 as const, label: '1. Rule and scope' },
                { num: 2 as const, label: '2. Checks' },
                { num: 3 as const, label: '3. Approvals' },
              ].map((s) => (
                <Button
                  key={s.num}
                  appearance={step === s.num ? 'primary' : 'subtle'}
                  onClick={() => setStep(s.num)}
                >
                  {s.label}
                </Button>
              ))}
            </div>

            {errors['submit'] && (
              <SectionMessage appearance="error">
                <p>{errors['submit']}</p>
              </SectionMessage>
            )}
            {Object.keys(errors).some((k) => k !== 'submit') && (
              <SectionMessage appearance="error">
                <p>Fix the highlighted fields below before submitting.</p>
              </SectionMessage>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitProposal();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: token('space.200', '16px') }}
            >
              {step === 1 && (
                <>
                  <div
                    style={{
                      padding: token('space.150', '12px'),
                      borderRadius: token('radius.small', '4px'),
                      background: token('elevation.surface.sunken'),
                      border: `1px solid ${token('color.border')}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: token('space.100', '8px'),
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <Lozenge appearance="moved">DEMO</Lozenge>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: token('color.text') }}>
                        Prefill with a demo decision template
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {DEMO_DECISION_TEMPLATES.map((tpl, idx) => (
                        <Button
                          key={tpl.label}
                          appearance="subtle"
                          spacing="compact"
                          onClick={() => applyDemoTemplate(idx)}
                        >
                          {tpl.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="nd-title" style={fieldLabelStyle}>
                      Decision title *
                    </label>
                    <Textfield
                      id="nd-title"
                      value={title}
                      onChange={(e) => setTitle((e.target as HTMLInputElement).value)}
                      placeholder="e.g., Require PostgreSQL for payment ledger persistence"
                      isInvalid={Boolean(errors['title'])}
                    />
                    {errors['title'] && <span style={errorTextStyle}>{errors['title']}</span>}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="nd-statement" style={fieldLabelStyle}>
                      Rule statement *
                    </label>
                    <TextArea
                      id="nd-statement"
                      minimumRows={3}
                      value={statement}
                      onChange={(e) => setStatement((e.target as HTMLTextAreaElement).value)}
                      placeholder="State the rule clearly (minimum 10 characters)..."
                      isInvalid={Boolean(errors['statement'])}
                    />
                    {errors['statement'] && <span style={errorTextStyle}>{errors['statement']}</span>}
                  </div>

                  <div className="ad-responsive-equal-2col">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label htmlFor="nd-domain" style={fieldLabelStyle}>
                        Domain *
                      </label>
                      <Textfield
                        id="nd-domain"
                        value={domain}
                        onChange={(e) => setDomain((e.target as HTMLInputElement).value)}
                        placeholder="payments, auth, platform"
                        isInvalid={Boolean(errors['domain'])}
                      />
                      {errors['domain'] && <span style={errorTextStyle}>{errors['domain']}</span>}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label htmlFor="nd-rationale" style={fieldLabelStyle}>
                        Why this decision is needed (optional)
                      </label>
                      <Textfield
                        id="nd-rationale"
                        value={rationale}
                        onChange={(e) => setRationale((e.target as HTMLInputElement).value)}
                        placeholder="Short reason for this rule..."
                      />
                    </div>
                  </div>

                  <JiraUserPicker
                    label="Decision owner"
                    description="Accountable Jira user for this rule (cannot approve their own decision)."
                    mode="single"
                    selected={ownerProfiles}
                    onChange={setOwnerProfiles}
                    error={errors['owner']}
                    placeholder="Search Jira user for owner..."
                  />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="nd-service" style={fieldLabelStyle}>
                      Applies to services
                    </label>
                    <span style={{ fontSize: '12px', color: token('color.text.subtlest') }}>
                      Changes to these services, or services that depend on them, will be checked against this rule.
                    </span>
                    {knownServices.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {knownServices.map((svc) => {
                          const active = affectedServices.includes(svc);
                          return (
                            <Button
                              key={svc}
                              appearance={active ? 'primary' : 'subtle'}
                              spacing="compact"
                              onClick={() =>
                                active
                                  ? setAffectedServices((p) => p.filter((x) => x !== svc))
                                  : addService(svc)
                              }
                            >
                              {active ? `Selected: ${svc}` : `+ ${svc}`}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <div style={{ flex: 1 }}>
                        <Textfield
                          id="nd-service"
                          value={serviceInput}
                          onChange={(e) => setServiceInput((e.target as HTMLInputElement).value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addService(serviceInput);
                            }
                          }}
                          placeholder="Add service name (e.g., billing-api)..."
                        />
                      </div>
                      <Button appearance="default" onClick={() => addService(serviceInput)}>
                        Add service
                      </Button>
                    </div>
                    {affectedServices.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {affectedServices.map((svc) => (
                          <span key={svc} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Lozenge appearance="inprogress">{svc}</Lozenge>
                            <Button
                              appearance="subtle"
                              spacing="compact"
                              aria-label={`Remove service ${svc}`}
                              onClick={() => setAffectedServices((p) => p.filter((x) => x !== svc))}
                            >
                              ×
                            </Button>
                          </span>
                        ))}
                      </div>
                    )}
                    {errors['services'] && <span style={errorTextStyle}>{errors['services']}</span>}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="nd-path" style={fieldLabelStyle}>
                      Applies to file paths
                    </label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <div style={{ flex: 1 }}>
                        <Textfield
                          id="nd-path"
                          value={pathInput}
                          onChange={(e) => setPathInput((e.target as HTMLInputElement).value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addPath(pathInput);
                            }
                          }}
                          placeholder="e.g., services/payments/** or packages/billing/**"
                        />
                      </div>
                      <Button appearance="default" onClick={() => addPath(pathInput)}>
                        Add path
                      </Button>
                    </div>
                    {affectedPaths.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {affectedPaths.map((p) => (
                          <span key={p} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <code style={SHARED_STYLES['code']}>{p}</code>
                            <Button
                              appearance="subtle"
                              spacing="compact"
                              aria-label={`Remove path ${p}`}
                              onClick={() => setAffectedPaths((prev) => prev.filter((x) => x !== p))}
                            >
                              ×
                            </Button>
                          </span>
                        ))}
                      </div>
                    )}
                    {errors['paths'] && <span style={errorTextStyle}>{errors['paths']}</span>}
                    {errors['scope'] && <span style={errorTextStyle}>{errors['scope']}</span>}
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: token('color.text') }}>
                        Checks ({constraints.length})
                      </div>
                      <div style={{ fontSize: '12px', color: token('color.text.subtle') }}>
                        What Archon-Deciso looks for in Jira issues and pull request diffs.
                      </div>
                    </div>
                    <Button appearance="default" onClick={addConstraint}>
                      Add check
                    </Button>
                  </div>

                  {constraints.map((c, idx) => (
                    <div
                      key={c.id}
                      style={{
                        border: `1px solid ${errors[`constraint_${idx}`] ? token('color.border.danger') : token('color.border')}`,
                        borderRadius: token('radius.small', '4px'),
                        padding: token('space.150', '12px'),
                        background: token('elevation.surface.sunken'),
                        display: 'flex',
                        flexDirection: 'column',
                        gap: token('space.150', '12px'),
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <code style={SHARED_STYLES['code']}>{c.id}</code>
                        {constraints.length > 1 && (
                          <Button appearance="danger" spacing="compact" onClick={() => removeConstraint(idx)}>
                            Remove
                          </Button>
                        )}
                      </div>

                      <div className="ad-responsive-equal-2col">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <label htmlFor={`nd-polarity-${idx}`} style={fieldLabelStyle}>
                            Rule type
                          </label>
                          <select
                            id={`nd-polarity-${idx}`}
                            value={c.polarity}
                            onChange={(e) =>
                              updateConstraint(idx, {
                                polarity: e.target.value as 'forbid' | 'require',
                              })
                            }
                            style={SHARED_STYLES['select']}
                          >
                            <option value="forbid">Must not use (Forbid)</option>
                            <option value="require">Must use (Require)</option>
                          </select>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <label htmlFor={`nd-target-${idx}`} style={fieldLabelStyle}>
                            What to check
                          </label>
                          <select
                            id={`nd-target-${idx}`}
                            value={c.targetKind}
                            onChange={(e) =>
                              updateConstraint(idx, {
                                targetKind: e.target.value as ConstraintDraft['targetKind'],
                              })
                            }
                            style={SHARED_STYLES['select']}
                          >
                            <option value="technology">Technology</option>
                            <option value="package">Package (npm / semver)</option>
                            <option value="path">File path</option>
                            <option value="practice">Engineering practice</option>
                          </select>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        <label htmlFor={`nd-terms-${idx}`} style={fieldLabelStyle}>
                          Terms to match (comma-separated) *
                        </label>
                        <Textfield
                          id={`nd-terms-${idx}`}
                          value={c.termsText}
                          onChange={(e) =>
                            updateConstraint(idx, { termsText: (e.target as HTMLInputElement).value })
                          }
                          placeholder="e.g., redis, ioredis or jwt, jsonwebtoken"
                        />
                      </div>

                      <div className="ad-responsive-equal-2col">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <label htmlFor={`nd-pattern-${idx}`} style={fieldLabelStyle}>
                            Pattern (optional glob or package version)
                          </label>
                          <Textfield
                            id={`nd-pattern-${idx}`}
                            value={c.pattern}
                            onChange={(e) =>
                              updateConstraint(idx, { pattern: (e.target as HTMLInputElement).value })
                            }
                            placeholder="Defaults to first match term"
                          />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <label htmlFor={`nd-rec-${idx}`} style={fieldLabelStyle}>
                            Suggested alternative (optional)
                          </label>
                          <Textfield
                            id={`nd-rec-${idx}`}
                            value={c.recommendation}
                            onChange={(e) =>
                              updateConstraint(idx, {
                                recommendation: (e.target as HTMLInputElement).value,
                              })
                            }
                            placeholder="e.g., Use PostgreSQL instead"
                          />
                        </div>
                      </div>

                      {errors[`constraint_${idx}`] && (
                        <span style={errorTextStyle}>{errors[`constraint_${idx}`]}</span>
                      )}
                    </div>
                  ))}
                </>
              )}

              {step === 3 && (
                <>
                  <div className="ad-responsive-equal-2col">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label htmlFor="nd-reversibility" style={fieldLabelStyle}>
                        How easy to undo
                      </label>
                      <select
                        id="nd-reversibility"
                        value={reversibility}
                        onChange={(e) =>
                          setReversibility(
                            e.target.value as 'two-way-door' | 'one-way-door' | 'unknown',
                          )
                        }
                        style={SHARED_STYLES['select']}
                      >
                        <option value="one-way-door">Hard to undo</option>
                        <option value="two-way-door">Easy to undo</option>
                        <option value="unknown">Not sure yet</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label htmlFor="nd-scope" style={fieldLabelStyle}>
                        Impact scope
                      </label>
                      <select
                        id="nd-scope"
                        value={blastRadius}
                        onChange={(e) =>
                          setBlastRadius(
                            e.target.value as 'component' | 'team' | 'cross-team' | 'org',
                          )
                        }
                        style={SHARED_STYLES['select']}
                      >
                        <option value="component">One service</option>
                        <option value="team">One team</option>
                        <option value="cross-team">Across teams</option>
                        <option value="org">Whole organisation</option>
                      </select>
                    </div>
                  </div>

                  <JiraUserPicker
                    label="Required approvers"
                    description={
                      minApproversRequired > 1
                        ? `Pick at least ${minApproversRequired} distinct Jira users who must approve this decision (required for hard-to-undo, cross-team, or org-wide rules). The owner and proposer cannot approve their own proposal.`
                        : 'Pick at least 1 Jira user who must approve this decision. The owner and proposer cannot approve their own proposal.'
                    }
                    mode="multiple"
                    selected={approverProfiles}
                    onChange={setApproverProfiles}
                    excludedAccountIds={excludedIds}
                    excludedReason="Owner or proposer cannot approve their own decision"
                    error={errors['approvers']}
                    placeholder="Search Jira users to add as approvers..."
                  />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: token('space.100', '8px') }}>
                    <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}>
                      <input
                        type="checkbox"
                        checked={restrictVisibility}
                        onChange={(e) => setRestrictVisibility(e.target.checked)}
                      />
                      Restrict who can see this decision
                    </label>
                    <span style={{ fontSize: '12px', color: token('color.text.subtle') }}>
                      {restrictVisibility
                        ? 'Only the people you add below, the owner, the proposer, the approvers and Jira site admins can see it. Change checks still run against it; others only see that "a restricted decision applies".'
                        : 'Off: everyone who can open this app on your Jira site can read the decision.'}
                    </span>
                    {restrictVisibility && (
                      <JiraUserPicker
                        label="People who can see this decision"
                        description="Optional extra viewers. Owner, proposer, approvers and site admins always can."
                        mode="multiple"
                        selected={audienceProfiles}
                        onChange={setAudienceProfiles}
                        excludedReason=""
                        placeholder="Search Jira users to give access..."
                      />
                    )}
                  </div>

                  <div
                    style={{
                      border: `1px solid ${token('color.border')}`,
                      borderRadius: token('radius.small', '4px'),
                      padding: token('space.150', '12px'),
                      background: token('elevation.surface.sunken'),
                      fontSize: '12px',
                      color: token('color.text.subtle'),
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ fontWeight: 600, color: token('color.text') }}>Summary</div>
                    <div>
                      <strong>Title:</strong> {title || '—'} · <strong>Domain:</strong> {domain || '—'}
                    </div>
                    <div>
                      <strong>Applies to:</strong>{' '}
                      {[...affectedServices, ...affectedPaths].join(', ') || 'None specified'}
                    </div>
                    <div>
                      <strong>Checks:</strong> {constraints.length} · <strong>Approvers:</strong>{' '}
                      {approverProfiles.map((a) => a.displayName).join(', ') || 'None selected'}
                    </div>
                  </div>
                </>
              )}
            </form>
          </div>
        </ModalBody>

        <ModalFooter>
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              {step > 1 && (
                <Button appearance="subtle" onClick={() => setStep((s) => (s === 3 ? 2 : 1))}>
                  Back
                </Button>
              )}
              {step < 3 && (
                <Button appearance="subtle" onClick={() => setStep((s) => (s === 1 ? 2 : 3))}>
                  Next step
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button appearance="subtle" onClick={onClose} isDisabled={submitting}>
                Cancel
              </Button>
              <Button
                appearance="primary"
                onClick={() => void submitProposal()}
                isDisabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Submit proposal'}
              </Button>
            </div>
          </div>
        </ModalFooter>
      </ModalDialog>
    </ModalTransition>
  );
}
