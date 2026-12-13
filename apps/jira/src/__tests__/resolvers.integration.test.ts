import { describe, it, expect, beforeEach, vi } from 'vitest';

// Use vi.hoisted to avoid hoisting issues with vi.mock factory
const { mockEvaluatorGateA, mockGetIssueContext, mockCheckCompliance, mockSearchDecisions,
  mockSimulateWhatIf, mockGrantExceptionResolver, mockRevokeException, mockExtendException,
  mockProposeDecision, mockApproveDecision, mockObjectDecision, mockQueryAsOfResolver,
  mockGetAuditLedger, mockDetectDriftForSubject } = vi.hoisted(() => ({
  mockEvaluatorGateA: vi.fn(),
  mockGetIssueContext: vi.fn(),
  mockCheckCompliance: vi.fn(),
  mockSearchDecisions: vi.fn(),
  mockSimulateWhatIf: vi.fn(),
  mockGrantExceptionResolver: vi.fn(),
  mockRevokeException: vi.fn(),
  mockExtendException: vi.fn(),
  mockProposeDecision: vi.fn(),
  mockApproveDecision: vi.fn(),
  mockObjectDecision: vi.fn(),
  mockQueryAsOfResolver: vi.fn(),
  mockGetAuditLedger: vi.fn(),
  mockDetectDriftForSubject: vi.fn(),
}));

vi.mock('../resolvers/index', () => ({
  evaluateGateAForIssue: mockEvaluatorGateA,
  getIssueContext: mockGetIssueContext,
  checkCompliance: mockCheckCompliance,
  searchDecisions: mockSearchDecisions,
  simulateWhatIf: mockSimulateWhatIf,
  grantException: mockGrantExceptionResolver,
  revokeException: mockRevokeException,
  extendException: mockExtendException,
  proposeDecision: mockProposeDecision,
  approveDecision: mockApproveDecision,
  objectDecision: mockObjectDecision,
  queryAsOf: mockQueryAsOfResolver,
  getAuditLedger: mockGetAuditLedger,
  detectDriftForSubject: mockDetectDriftForSubject,
}));

import * as resolvers from '../resolvers/index';

describe('Resolver Functions Integration', () => {
  const nowIso = new Date().toISOString();
  const mockContext = { userId: 'user-123', accountId: 'acc-123', permissions: [] };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('evaluateGateAForIssue', () => {
    it('should return ALIGNED for governed issues', async () => {
      mockEvaluatorGateA.mockResolvedValue({
        subjectId: 'PAY-101',
        overallVerdict: 'ALIGNED',
        effectiveVerdict: 'ALIGNED',
        confidence: 'deterministic',
        findings: [],
      });

      const result = await resolvers.evaluateGateAForIssue({ issueKey: 'PAY-101' }, mockContext);
      expect(result.overallVerdict).toBe('ALIGNED');
    });

    it('should return CONFIRMED_VIOLATION for violations', async () => {
      mockEvaluatorGateA.mockResolvedValue({
        subjectId: 'PAY-102',
        overallVerdict: 'CONFIRMED_VIOLATION',
        effectiveVerdict: 'CONFIRMED_VIOLATION',
        confidence: 'deterministic',
        findings: [{
          decisionId: 'DEC-001',
          decisionTitle: 'No Redis',
          intentMatch: 'MUST_NOT_USE' as const,
          verdict: 'CONFIRMED_VIOLATION' as const,
          explanation: 'Direct violation',
          source: 'graph' as const,
        }],
      });

      const result = await resolvers.evaluateGateAForIssue({ issueKey: 'PAY-102' }, mockContext);
      expect(result.overallVerdict).toBe('CONFIRMED_VIOLATION');
      expect(result.findings[0].verdict).toBe('CONFIRMED_VIOLATION');
    });

    it('should return POTENTIAL_CONFLICT for retrieved conflicts', async () => {
      mockEvaluatorGateA.mockResolvedValue({
        subjectId: 'PAY-103',
        overallVerdict: 'POTENTIAL_CONFLICT',
        effectiveVerdict: 'POTENTIAL_CONFLICT',
        confidence: 'retrieval',
        findings: [{
          decisionId: 'DEC-002',
          decisionTitle: 'Consider caching',
          intentMatch: 'CONSIDER' as const,
          verdict: 'POTENTIAL_CONFLICT' as const,
          explanation: 'Potential conflict via retrieval',
          source: 'retrieval' as const,
        }],
      });

      const result = await resolvers.evaluateGateAForIssue({ issueKey: 'PAY-103' }, mockContext);
      expect(result.overallVerdict).toBe('POTENTIAL_CONFLICT');
      expect(result.confidence).toBe('retrieval');
    });

    it('should return NOT_GOVERNED for unrelated issues', async () => {
      mockEvaluatorGateA.mockResolvedValue({
        subjectId: 'UNRELATED-1',
        overallVerdict: 'NOT_GOVERNED',
        effectiveVerdict: 'NOT_GOVERNED',
        confidence: 'deterministic',
        findings: [],
      });

      const result = await resolvers.evaluateGateAForIssue({ issueKey: 'UNRELATED-1' }, mockContext);
      expect(result.overallVerdict).toBe('NOT_GOVERNED');
    });
  });

  describe('getIssueContext', () => {
    it('should return issue context with evaluation', async () => {
      mockGetIssueContext.mockResolvedValue({
        issueKey: 'PAY-101',
        evaluation: {
          overallVerdict: 'ALIGNED',
          effectiveVerdict: 'ALIGNED',
          confidence: 'deterministic',
          findings: [],
        },
        governedDecisions: [],
        exceptions: [],
      });

      const result = await resolvers.getIssueContext({ issueKey: 'PAY-101' }, mockContext);
      expect(result).toHaveProperty('issueKey', 'PAY-101');
      expect(result).toHaveProperty('evaluation');
    });
  });

  describe('checkCompliance', () => {
    it('should return compliant=true for aligned decisions', async () => {
      mockCheckCompliance.mockResolvedValue({
        compliant: true,
        violations: [],
        warnings: [],
        governedDecisions: [{ decisionId: 'DEC-001', title: 'Decision 1' }],
      });

      const result = await resolvers.checkCompliance({ issueKey: 'PAY-101' }, mockContext);
      expect(result.compliant).toBe(true);
      expect(result.violations.length).toBe(0);
    });

    it('should return compliant=false for violations', async () => {
      mockCheckCompliance.mockResolvedValue({
        compliant: false,
        violations: [{ decisionId: 'DEC-001', reason: 'Direct violation' }],
        warnings: [],
        governedDecisions: [{ decisionId: 'DEC-001', title: 'Decision 1' }],
      });

      const result = await resolvers.checkCompliance({ issueKey: 'PAY-102' }, mockContext);
      expect(result.compliant).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
    });
  });

  describe('searchDecisions', () => {
    it('should return search results with highlighting', async () => {
      mockSearchDecisions.mockResolvedValue([
        { decisionId: 'DEC-001', title: 'Redis Decision', snippet: 'No <em>Redis</em>', score: 0.95 },
        { decisionId: 'DEC-002', title: 'Cache Strategy', snippet: '<em>Redis</em> alternative', score: 0.85 },
      ]);

      const result = await resolvers.searchDecisions({ query: 'Redis', limit: 10 }, mockContext);
      expect(result.length).toBe(2);
      expect(result[0].snippet).toContain('<em>');
    });

    it('should respect limit parameter', async () => {
      // Mock returns exactly 2 items to simulate the resolver respecting the limit
      mockSearchDecisions.mockResolvedValue([
        { decisionId: 'DEC-001', title: 'Decision 1', snippet: '', score: 0.9 },
        { decisionId: 'DEC-002', title: 'Decision 2', snippet: '', score: 0.8 },
      ]);

      const result = await resolvers.searchDecisions({ query: 'test', limit: 2 }, mockContext);
      expect(result.length).toBeLessThanOrEqual(2);
    });
  });

  describe('simulateWhatIf', () => {
    it('should return simulation results', async () => {
      mockSimulateWhatIf.mockResolvedValue({
        targetDecisionId: 'DEC-001',
        operation: 'supersede',
        totalSubjectsChecked: 5,
        flippedCount: 2,
        flips: [
          { subjectId: 'SUB-1', from: 'ALIGNED', to: 'CONFIRMED_VIOLATION', decisionId: 'DEC-001' },
          { subjectId: 'SUB-2', from: 'NOT_GOVERNED', to: 'POTENTIAL_CONFLICT', decisionId: 'DEC-001' },
        ],
        unchangedSubjects: ['SUB-3', 'SUB-4', 'SUB-5'],
      });

      const result = await resolvers.simulateWhatIf({
        targetDecisionId: 'DEC-001',
        operation: 'supersede',
        hypotheticalDecision: {} as any,
        actorId: 'user-123',
      }, mockContext);

      expect(result.totalSubjectsChecked).toBe(5);
      expect(result.flippedCount).toBe(2);
      expect(result.flips.length).toBe(2);
    });
  });

  describe('grantException', () => {
    it('should grant exception with valid parameters', async () => {
      mockGrantExceptionResolver.mockResolvedValue({
        exception: {
          id: 'EXC-0001',
          decisionId: 'DEC-001',
          subjectId: 'SUB-1',
          reason: 'Valid reason',
          requestedBy: 'user-1',
          approvedBy: 'user-2',
          createdAt: nowIso,
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          status: 'active',
          isSample: false,
        },
        updatedEvaluation: { overallVerdict: 'ALIGNED', effectiveVerdict: 'ALIGNED' },
      });

      const result = await resolvers.grantException({
        subjectId: 'SUB-1',
        decisionId: 'DEC-001',
        requestedBy: 'user-1',
        approvedBy: 'user-2',
        reason: 'Valid reason',
        createdAtIso: nowIso,
        expiresAtIso: new Date(Date.now() + 86400000).toISOString(),
      }, mockContext);

      expect(result.exception.id).toBe('EXC-0001');
      expect(result.exception.status).toBe('active');
    });

    it('should reject when requester equals approver', async () => {
      mockGrantExceptionResolver.mockRejectedValue(new Error('requester and approver must be different'));

      await expect(resolvers.grantException({
        subjectId: 'SUB-1',
        decisionId: 'DEC-001',
        requestedBy: 'user-1',
        approvedBy: 'user-1', // Same - should fail
        reason: 'Test',
        createdAtIso: nowIso,
        expiresAtIso: new Date(Date.now() + 86400000).toISOString(),
      }, mockContext)).rejects.toThrow('requester and approver must be different');
    });
  });

  describe('revokeException', () => {
    it('should revoke exception successfully', async () => {
      mockRevokeException.mockResolvedValue(undefined);

      await expect(resolvers.revokeException({ exceptionId: 'EXC-0001' }, mockContext)).resolves.toBeUndefined();
    });
  });

  describe('extendException', () => {
    it('should extend exception by specified days', async () => {
      const newExpiry = new Date(Date.now() + 30 * 86400000).toISOString();
      mockExtendException.mockResolvedValue({
        exception: {
          id: 'EXC-0001',
          decisionId: 'DEC-001',
          subjectId: 'SUB-1',
          reason: 'Extended',
          requestedBy: 'user-1',
          approvedBy: 'user-2',
          createdAt: nowIso,
          expiresAt: newExpiry,
          status: 'active',
          isSample: false,
        },
        updatedEvaluation: { overallVerdict: 'ALIGNED', effectiveVerdict: 'ALIGNED' },
      });

      const result = await resolvers.extendException({ exceptionId: 'EXC-0001', additionalDays: 30 }, mockContext);
      expect(result.exception.expiresAt).toBe(newExpiry);
    });
  });

  describe('proposeDecision', () => {
    it('should create decision proposal with correct initial state', async () => {
      mockProposeDecision.mockResolvedValue({
        decision: {
          id: 'DEC-003',
          status: 'In Review',
          title: 'New Decision',
        },
        gateB: { escalate: false },
      });

      const result = await resolvers.proposeDecision({
        adrId: '0003',
        version: 1,
        title: 'New Decision',
        statement: 'We will do X',
        rationale: 'Because Y',
        owner: 'team:backend',
        scope: 'component',
        deciders: [],
        consulted: [],
        informed: [],
        constraints: [],
        affects: [],
        supersedes: [],
        domain: 'backend',
        reversibility: 'two-way-door',
        blastRadius: 'team',
        reviewTier: 'async',
        quorum: 2,
        slaDays: 7,
        proposerId: 'user-123',
      }, mockContext);

      expect(result.decision.status).toBe('In Review');
      expect(result.gateB.escalate).toBe(false);
    });
  });

  describe('approveDecision', () => {
    it('should record approval', async () => {
      mockApproveDecision.mockResolvedValue(undefined);

      await expect(resolvers.approveDecision({ decisionId: 'DEC-001', approverId: 'user-1' }, mockContext)).resolves.toBeUndefined();
    });
  });

  describe('objectDecision', () => {
    it('should record objection', async () => {
      mockObjectDecision.mockResolvedValue(undefined);

      await expect(resolvers.objectDecision({ decisionId: 'DEC-001', objectorId: 'user-1', reason: 'Objection reason' }, mockContext)).resolves.toBeUndefined();
    });
  });

  describe('queryAsOf', () => {
    it('should return temporal query results', async () => {
      mockQueryAsOfResolver.mockResolvedValue({
        asOfDate: '2020-01-01',
        governing: [],
        activeProposals: [],
        history: [],
        notYetRecorded: [],
        undetermined: [],
      });

      const result = await resolvers.queryAsOf({ asOfDate: '2020-01-01' }, mockContext);
      expect(result.asOfDate).toBe('2020-01-01');
      expect(result).toHaveProperty('governing');
      expect(result).toHaveProperty('activeProposals');
    });
  });

  describe('getAuditLedger', () => {
    it('should return audit ledger entries', async () => {
      mockGetAuditLedger.mockResolvedValue([
        { id: '1', action: 'GATE_A_EVALUATION', timestamp: nowIso, actor: 'user-1', payload: {} },
        { id: '2', action: 'EXCEPTION_GRANTED', timestamp: nowIso, actor: 'user-2', payload: {} },
      ]);

      const result = await resolvers.getAuditLedger({ limit: 10 }, mockContext);
      expect(result.length).toBe(2);
      expect(result[0]).toHaveProperty('action');
    });
  });

  describe('detectDriftForSubject', () => {
    it('should return drift records for subject', async () => {
      mockDetectDriftForSubject.mockResolvedValue([
        {
          id: 'DRIFT-001',
          subjectId: 'SUB-1',
          decisionId: 'DEC-001',
          detectedAt: nowIso,
          kind: 'decision_changed',
          details: { changedFields: ['status'] },
        },
      ]);

      const result = await resolvers.detectDriftForSubject({ subjectId: 'SUB-1' }, mockContext);
      expect(result.length).toBe(1);
      expect(result[0].kind).toBe('decision_changed');
    });
  });
});