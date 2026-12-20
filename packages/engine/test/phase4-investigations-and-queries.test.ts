import { describe, expect, it } from 'vitest';
import { GovernanceEngineStore } from '../src/store/memory-store.js';
import { createSampleDataset } from '../src/sample/sample-dataset.js';

describe('Phase 4: Rovo investigateQuery natural-language & graph intelligence', () => {
  const buildStore = () => {
    const store = new GovernanceEngineStore();
    store.loadSampleData('system:seed', '2026-12-01T00:00:00Z');
    const sample = createSampleDataset();
    for (const subject of Object.values(sample.demoSubjects)) {
      store.evaluateChangeGateA(subject, 'system:seed', '2026-12-01T00:00:00Z');
    }
    return { store, sample };
  };

  it('answers "What architectural decisions govern the payment service?" using payment service aliases & graph paths', () => {
    const { store } = buildStore();
    const res = store.investigateQuery({
      query: 'What architectural decisions govern the payment service?',
      actorId: '@maya-chen',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('service_governance');
    expect(res.impactedServices).toContain('payment-processing-service');
    const decIds = res.matchedDecisions.map((d) => d.id);
    expect(decIds).toEqual(expect.arrayContaining(['DEC-001', 'DEC-002', 'DEC-003']));
    expect(res.graphPaths.length).toBeGreaterThan(0);
  });

  it('flags DEC-002 CONFIRMED VIOLATION for "What happens if we introduce Redis into the payment service?"', () => {
    const { store } = buildStore();
    const res = store.investigateQuery({
      query: 'What happens if we introduce Redis into the payment service?',
      actorId: '@maya-chen',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('change_impact');
    expect(res.preflightEvaluation?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(res.preflightEvaluation?.findings.some((f) => f.decisionId === 'DEC-002')).toBe(true);
  });

  it('supports follow-up context on "Which existing decisions conflict with this proposed change?"', () => {
    const { store } = buildStore();
    const res = store.investigateQuery({
      query: 'Which existing decisions conflict with this proposed change?',
      actorId: '@maya-chen',
      focusService: 'payment-processing-service',
      priorContext: 'What happens if we introduce Redis into the payment service?',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('change_impact');
    expect(res.preflightEvaluation?.findings.some((f) => f.decisionId === 'DEC-002')).toBe(true);
  });

  it('identifies inbound dependents and outbound dependencies when modifying a recorded service, and abstains on unrecorded ones', () => {
    const { store } = buildStore();
    const paymentRes = store.investigateQuery({
      query: 'What services will be affected if we modify payment-processing-service?',
      actorId: '@maya-chen',
    });

    expect(paymentRes.abstained).toBe(false);
    expect(paymentRes.impactedServices).toEqual(
      expect.arrayContaining([
        'payment-processing-service',
        'checkout-payment-orchestrator',
        'ledger-service',
      ]),
    );
    expect(
      paymentRes.answerBlocks.some(
        (b) =>
          b.heading.includes('Service Impact & Dependency Map') &&
          b.detail.includes('checkout-payment-orchestrator') &&
          b.detail.includes('ledger-service'),
      ),
    ).toBe(true);

    const unknownRes = store.investigateQuery({
      query: 'What services will be affected if we modify authentication?',
      actorId: '@maya-chen',
    });
    expect(unknownRes.abstained).toBe(true);
    expect(unknownRes.headline).toContain('Abstaining');
  });

  it('explains Gate A verdict when query references stored ticket key PAY-101', () => {
    const { store } = buildStore();
    const res = store.investigateQuery({
      query: 'Why was PAY-101 flagged by Gate A?',
      actorId: '@maya-chen',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('ticket_analysis');
    expect(res.preflightEvaluation?.effectiveVerdict).toBe('CONFIRMED_VIOLATION');
    expect(res.preflightEvaluation?.findings.some((f) => f.decisionId === 'DEC-002')).toBe(true);
  });

  it('surfaces In Review decisions for "Which architectural decisions require approval?"', async () => {
    const { store } = buildStore();
    const proposal = await store.proposeDecision({
      title: 'Adopt OpenTelemetry tracing across payment services',
      summary: 'All payment services must emit OpenTelemetry traces.',
      rationale: 'Standardizes distributed tracing across payments.',
      domain: 'payments',
      reversibility: 'two-way-door',
      blastRadius: 'component',
      owner: '@maya-chen',
      proposedBy: '@maya-chen',
      approvers: ['@liam-patel', '@alex-dev'],
      affectedServices: ['payment-processing-service'],
      affectedPaths: ['services/payment-processing/**'],
      affects: [],
      constraints: [
        {
          id: 'c-otel',
          polarity: 'require',
          targetKind: 'technology',
          pattern: 'opentelemetry',
          terms: ['opentelemetry'],
          quote: 'All payment services must emit OpenTelemetry traces.',
          recommendation: 'Configure the OpenTelemetry SDK.',
        },
      ],
      quorum: 1,
    });

    const res = store.investigateQuery({
      query: 'Which architectural decisions require approval?',
      actorId: '@liam-patel',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('pending_approvals');
    expect(res.pendingApprovals.decisions.some((d) => d.id === proposal.id && d.userCanApprove)).toBe(true);
  });

  it('runs hypothetical what-if simulation for "Simulate replacing DEC-002"', () => {
    const { store } = buildStore();
    const res = store.investigateQuery({
      query: 'Simulate replacing DEC-002',
      actorId: '@maya-chen',
    });

    expect(res.abstained).toBe(false);
    expect(res.intent).toBe('what_if');
    expect(res.whatIfSimulation?.targetDecisionId).toBe('DEC-002');
    expect(res.whatIfSimulation?.flippedCount).toBeGreaterThanOrEqual(1);
  });
});
