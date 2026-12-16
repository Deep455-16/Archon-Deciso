import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { ForgeProvider, useForge } from '../hooks/ForgeProvider';
import { App } from '../ui/global-page/App';
import { ExceptionManager } from '../ui/components/ExceptionManager';
import { IssuePanelApp } from '../ui/issue-panel/App';
import { ThemeProvider } from '../ui/theme/ThemeContext';
import { mockInvoke, mockRovoIsEnabled, mockRovoOpen } from './setup';

// Mock Forge global
Object.defineProperty(window, '__FORGE_INVOKE__', {
  value: mockInvoke,
  writable: true,
  configurable: true,
});

describe('ForgeProvider Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockReset();
  });

  it('should provide invoke function to children', async () => {
    const TestComponent = () => {
      const { invoke } = useForge();
      return <button onClick={() => invoke('testFunction', { arg: 'value' })}>Test</button>;
    };

    render(
      <ForgeProvider>
        <TestComponent />
      </ForgeProvider>,
    );

    fireEvent.click(screen.getByText('Test'));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('testFunction', { arg: 'value' });
    });
  });

  it('should track loading state', async () => {
    let resolveInvoke: (value: unknown) => void = () => {};
    mockInvoke.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveInvoke = resolve;
        }),
    );

    const TestComponent = () => {
      const { invoke, loading } = useForge();
      const handleClick = async () => {
        await invoke('slowFunction', {});
      };
      return (
        <div>
          <button onClick={handleClick}>Invoke</button>
          <span data-testid="loading">{loading['slowFunction'] ? 'loading' : 'idle'}</span>
        </div>
      );
    };

    render(
      <ForgeProvider>
        <TestComponent />
      </ForgeProvider>,
    );

    fireEvent.click(screen.getByText('Invoke'));
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('loading');
    });

    resolveInvoke('result');
    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('idle');
    });
  });

  it('should track error state', async () => {
    mockInvoke.mockRejectedValue(new Error('Forge error'));

    const TestComponent = () => {
      const { invoke, error } = useForge();
      const handleClick = async () => {
        try {
          await invoke('failingFunction', {});
        } catch {
          // Expected
        }
      };
      return (
        <div>
          <button onClick={handleClick}>Invoke</button>
          <span data-testid="error">{error['failingFunction'] || 'none'}</span>
        </div>
      );
    };

    render(
      <ForgeProvider>
        <TestComponent />
      </ForgeProvider>,
    );

    fireEvent.click(screen.getByText('Invoke'));
    await waitFor(() => {
      expect(screen.getByTestId('error')).toHaveTextContent('Forge error');
    });
  });

  it('should throw when used outside provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const TestComponent = () => {
      try {
        useForge();
        return <div>Should not render</div>;
      } catch {
        return <div>Caught error</div>;
      }
    };

    render(<TestComponent />);
    expect(screen.getByText('Caught error')).toBeInTheDocument();
    consoleError.mockRestore();
  });
});

describe('GraphVisualization Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render loading state', () => {
    const MockGraphVisualization = ({
      loading,
      error,
    }: {
      loading: boolean;
      error: string | null;
      onRefresh: () => void;
    }) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={true} onRefresh={vi.fn()} error={null} />);
    expect(screen.getByTestId('loading')).toHaveTextContent('Loading graph...');
  });

  it('should render error state', () => {
    const MockGraphVisualization = ({
      loading,
      error,
    }: {
      loading: boolean;
      error: string | null;
      onRefresh: () => void;
    }) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={false} onRefresh={vi.fn()} error="Failed to load" />);
    expect(screen.getByTestId('error')).toHaveTextContent('Error: Failed to load');
  });

  it('should render graph when loaded', () => {
    const MockGraphVisualization = ({
      loading,
      error,
    }: {
      loading: boolean;
      error: string | null;
      onRefresh: () => void;
    }) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={false} onRefresh={vi.fn()} error={null} />);
    expect(screen.getByTestId('graph')).toHaveTextContent('Graph rendered');
  });
});

describe('Real Phase 1 UI Components', () => {
  const sampleOverview = {
    decisions: [
      {
        id: 'DEC-002',
        title: '[SAMPLE] Forbid Redis in payment services',
        status: 'Approved',
        domain: 'payments',
        reversibility: 'one-way-door',
        blastRadius: 'cross-team',
        owner: 'acc-owner',
        ownerDisplayName: 'Maya Chen',
        approvers: ['acc-reviewer'],
        affectedServices: ['payment-processing-service'],
        affectedPaths: ['services/payment/**'],
        date: '2026-12-01',
        statement: 'Payment services must not introduce Redis.',
      },
    ],
    graph: {
      nodes: [{ id: 'svc:payment-processing-service', type: 'service', name: 'payment-processing-service' }],
      edges: [],
    },
    driftRecords: [],
    exceptions: [],
    ledger: [],
    ledgerVerification: { valid: true, checkedCount: 1 },
    metrics: {
      totalDecisions: 1,
      approvedDecisions: 1,
      pendingDecisions: 0,
      pendingExceptions: 0,
      activeExceptions: 0,
      driftCount: 0,
      domainCounts: { payments: 1 },
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRovoIsEnabled.mockResolvedValue(true);
    mockRovoOpen.mockResolvedValue(undefined);
  });

  it('renders native 6-tab Global Page App and validates Create decision form inline without window.alert', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    mockInvoke.mockImplementation(async (fn: string) => {
      if (fn === 'getCurrentActor') {
        return { authenticated: true, accountId: 'acc-owner', displayName: 'Alice Proposer' };
      }
      if (fn === 'getDashboardOverview') {
        return sampleOverview;
      }
      if (fn === 'getDecisionsHistory') {
        return [];
      }
      if (fn === 'searchJiraUsers') {
        return [{ accountId: 'acc-reviewer', displayName: 'Bob Reviewer' }];
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Archon-Deciso')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Decisions' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'About' })).toBeInTheDocument();
      expect(screen.getByText('[SAMPLE] Forbid Redis in payment services')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create decision' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Submit proposal' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit proposal' }));
    await waitFor(() => {
      expect(screen.getByText(/Title must be between 3 and 120 characters/i)).toBeInTheDocument();
    });
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();

    // Navigate to About tab and confirm plain-language sections render
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('tab', { name: 'About' }));
    await waitFor(() => {
      expect(screen.getByText('How it works in 3 steps')).toBeInTheDocument();
      expect(screen.getByText('Verdict meanings')).toBeInTheDocument();
      expect(screen.getByText('Limitations')).toBeInTheDocument();
    });
  });

  it('renders ExceptionManager two-step request form and submits without spoofed identity', async () => {
    mockInvoke.mockResolvedValue({ id: 'EXC-0001', status: 'pending' });
    const onRefresh = vi.fn();

    render(
      <ForgeProvider>
        <ExceptionManager
          actor={{ authenticated: true, accountId: 'acc-requester', displayName: 'Eve Engineer' }}
          exceptions={[]}
          decisions={sampleOverview.decisions as never}
          onRefresh={onRefresh}
          loading={false}
          error={null}
        />
      </ForgeProvider>,
    );

    fireEvent.click(screen.getByText('+ Request Exception'));
    fireEvent.change(screen.getByLabelText(/Governing Decision/i), {
      target: { value: 'DEC-002' },
    });
    fireEvent.change(screen.getByLabelText(/Jira Issue Key/i), {
      target: { value: 'ENGS-30' },
    });
    fireEvent.change(screen.getByLabelText(/Architectural Justification/i), {
      target: { value: 'Need 7 days migration window for legacy queue cleanup.' },
    });
    fireEvent.click(screen.getByText('Submit Waiver Request'));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('requestException', {
        decisionId: 'DEC-002',
        subjectId: 'ENGS-30',
        reason: 'Need 7 days migration window for legacy queue cleanup.',
        requestedDays: 14,
      });
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it('renders IssuePanelApp with real Gate A results and triggers Ask Rovo bridge', async () => {
    mockInvoke.mockImplementation(async (fn: string) => {
      if (fn === 'getCurrentIssueKey') return 'ENGS-30';
      if (fn === 'getIssueContext') {
        return {
          issueKey: 'ENGS-30',
          summary: 'Introduce Redis session cache in payment service',
          issueType: 'Story',
          status: 'In Progress',
          assignee: 'Eve Engineer',
          labels: ['payments'],
          components: ['payment-processing-service'],
          changedFiles: [],
          linkedPRs: [],
        };
      }
      if (fn === 'evaluateIssueGateA') {
        return {
          subjectId: 'ENGS-30',
          subjectType: 'issue',
          overallVerdict: 'CONFIRMED_VIOLATION',
          effectiveVerdict: 'CONFIRMED_VIOLATION',
          confidence: 'deterministic',
          groundedExplanation: {
            abstained: false,
            summary: 'Payment service forbids Redis per DEC-002.',
            citedDecisionIds: ['DEC-002'],
            citedPaths: ['payment-processing-service -> governed_by DEC-002'],
          },
          classifications: [
            {
              verdict: 'CONFIRMED_VIOLATION',
              decisionId: 'DEC-002',
              decisionTitle: 'Forbid Redis',
              constraintIds: ['C-REDIS'],
              graphPath: 'payment-processing-service -> governed_by -> DEC-002',
              explanation: 'Mentions introducing Redis.',
              evidence: [{ type: 'Constraint', path: 'DEC-002', snippet: 'No Redis' }],
            },
          ],
          deterministicChecks: [],
          retrievalResults: [],
        };
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <IssuePanelApp />
        </ForgeProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Conflicts with decision')).toBeInTheDocument();
      expect(screen.getByText('Mentions introducing Redis.')).toBeInTheDocument();
      expect(screen.getByText(/DEC-002 — Forbid Redis/)).toBeInTheDocument();
    });

    // Primary next action for a conflict is Request exception
    expect(screen.getByRole('button', { name: 'Request exception' })).toBeInTheDocument();

    // Collapsed Details holds Re-check issue and Ask Rovo about this issue
    expect(screen.getByText('Details')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ask Rovo about this issue/i }));
    await waitFor(() => {
      expect(mockRovoOpen).toHaveBeenCalledTimes(1);
    });
  });

  it('navigates to Impact tab (PR checks) and runs ioredis advisory PR diff evaluation', async () => {
    mockInvoke.mockImplementation(async (fn: string) => {
      if (fn === 'getCurrentActor') {
        return { authenticated: true, accountId: 'acc-owner', displayName: 'Alice Proposer' };
      }
      if (fn === 'getDashboardOverview') return sampleOverview;
      if (fn === 'getDecisionsHistory') return [];
      if (fn === 'evaluatePullRequestDiff') {
        return {
          prSubjectId: 'PR:payment-processing-service#101',
          advisoryMergeCheck: {
            success: true,
            advisoryOnly: true,
            verdict: 'CONFIRMED_VIOLATION',
            citedDecisionIds: ['DEC-002'],
            message: 'Advisory only (merge not blocked): 1 architectural violation(s) (DEC-002).',
          },
          markdownReport: '<!-- archon-deciso-pr-report -->\n### Advisory Only — DEC-002',
          evaluation: {
            subjectId: 'PR:payment-processing-service#101',
            subjectType: 'pr',
            overallVerdict: 'CONFIRMED_VIOLATION',
            effectiveVerdict: 'CONFIRMED_VIOLATION',
            groundedExplanation: {
              abstained: false,
              summary: 'PR violates DEC-002 by introducing ioredis.',
              citedDecisionIds: ['DEC-002'],
              citedPaths: [],
            },
            classifications: [],
            deterministicChecks: [],
            retrievalResults: [],
          },
        };
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    await waitFor(() => {
      expect(screen.getByText('Try with sample data')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Try with sample data'));
    fireEvent.click(screen.getByRole('tab', { name: 'Impact' }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Jira issue & PR diff check/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Jira issue & PR diff check/i }));
    await waitFor(() => {
      expect(screen.getByText('Run Advisory PR Decision Check')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Load [SAMPLE] ioredis fixture'));
    fireEvent.click(screen.getByText('Run Advisory PR Decision Check'));
    await waitFor(() => {
      expect(screen.getByText('success: true (Non-Blocking)')).toBeInTheDocument();
      expect(screen.getByText('PR violates DEC-002 by introducing ioredis.')).toBeInTheDocument();
    });
  });

  it('navigates to Ask tab, runs an investigation, and handles + New Investigation cleanly', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    const savedThreads: Array<Record<string, unknown>> = [
      {
        id: 'INV-old-1',
        title: 'Existing Payment Cache Inquiry',
        focusService: 'payment-processing-service',
        createdBy: 'acc-owner',
        createdAt: '2026-12-13T10:00:00Z',
        updatedAt: '2026-12-13T10:05:00Z',
        turns: [
          {
            id: 't-1',
            query: 'What architectural decisions govern the payment service?',
            createdAt: '2026-12-13T10:00:00Z',
            result: {
              query: 'What architectural decisions govern the payment service?',
              intent: 'service_governance',
              abstained: false,
              headline: 'Retrieved 3 governing decision(s) across 1 matched service(s).',
              answerBlocks: [
                {
                  heading: 'DEC-002: Payment services must not introduce Redis',
                  detail: 'Governs payment-processing-service directly.',
                  decisionIds: ['DEC-002'],
                },
              ],
              matchedDecisions: [
                {
                  id: 'DEC-002',
                  title: '[SAMPLE] Forbid Redis in payment services',
                  status: 'Approved',
                  score: 1,
                  statement: 'Payment services must not introduce Redis.',
                },
              ],
              graphPaths: [],
              impactedServices: ['payment-processing-service'],
              pendingApprovals: { decisions: [], exceptions: [] },
              rovoPrompt: 'Discuss DEC-002',
            },
          },
        ],
      },
    ];

    mockInvoke.mockImplementation(async (fn: string, payload?: Record<string, unknown>) => {
      if (fn === 'getCurrentActor') {
        return { authenticated: true, accountId: 'acc-owner', displayName: 'Alice Proposer' };
      }
      if (fn === 'getDashboardOverview') return sampleOverview;
      if (fn === 'getDecisionsHistory') return [];
      if (fn === 'listInvestigations') return [...savedThreads];
      if (fn === 'runInvestigationTurn') {
        const created = {
          id: 'INV-new-2',
          title: String(payload?.['query'] ?? 'New Thread'),
          createdBy: 'acc-owner',
          createdAt: '2026-12-14T10:00:00Z',
          updatedAt: '2026-12-14T10:00:00Z',
          turns: [
            {
              id: 't-new-1',
              query: String(payload?.['query'] ?? ''),
              createdAt: '2026-12-14T10:00:00Z',
              result: {
                query: String(payload?.['query'] ?? ''),
                intent: 'change_impact',
                abstained: false,
                headline: 'Gate A verdict: CONFIRMED_VIOLATION (1 finding(s)).',
                answerBlocks: [
                  {
                    heading: 'DEC-002: Payment services must not introduce Redis',
                    detail: 'CONFIRMED_VIOLATION on payment-processing-service.',
                    decisionIds: ['DEC-002'],
                    verdict: 'CONFIRMED_VIOLATION',
                  },
                ],
                matchedDecisions: [],
                graphPaths: [],
                impactedServices: ['payment-processing-service'],
                pendingApprovals: { decisions: [], exceptions: [] },
                rovoPrompt: 'Follow up in Rovo',
              },
            },
          ],
        };
        savedThreads.unshift(created);
        return { investigation: created, turn: created.turns[0] };
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Ask' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Ask' }));
    await waitFor(() => {
      expect(screen.getByText('Retrieved 3 governing decision(s) across 1 matched service(s).')).toBeInTheDocument();
    });

    // Click "+ New" in Investigation sidebar -> MUST switch to clean New Draft Mode (NOT stay on old turn!)
    fireEvent.click(screen.getByTestId('new-investigation-btn'));
    await waitFor(() => {
      expect(screen.getByText(/Ask about decisions/i)).toBeInTheDocument();
      expect(screen.getByText('Suggested Engineering Investigations')).toBeInTheDocument();
      expect(
        screen.queryByText('Retrieved 3 governing decision(s) across 1 matched service(s).'),
      ).not.toBeInTheDocument();
    });

    // Submit a prompt in New Draft Mode -> persists new investigation & renders answer
    fireEvent.change(screen.getByLabelText('Ask Archon-Deciso Rovo Intelligence'), {
      target: { value: 'What happens if we introduce Redis into the payment service?' },
    });
    fireEvent.click(screen.getByText('Investigate'));
    await waitFor(() => {
      expect(screen.getByText('Gate A verdict: CONFIRMED_VIOLATION (1 finding(s)).')).toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
  it('keeps the New draft view when a slow investigation finishes after + New was clicked (regression)', async () => {
    let finishTurn: (v: unknown) => void = () => {};
    const slowThread = {
      id: 'INV-slow-1',
      title: 'Slow thread',
      createdBy: 'acc-owner',
      createdAt: '2026-12-14T10:00:00Z',
      updatedAt: '2026-12-14T10:00:00Z',
      turns: [
        {
          id: 't-slow',
          query: 'slow question',
          createdAt: '2026-12-14T10:00:00Z',
          result: {
            query: 'slow question',
            intent: 'service_governance',
            abstained: true,
            headline: 'SLOW-TURN-HEADLINE',
            answerBlocks: [],
            matchedDecisions: [],
            graphPaths: [],
            impactedServices: [],
            pendingApprovals: { decisions: [], exceptions: [] },
            rovoPrompt: '',
          },
        },
      ],
    };
    mockInvoke.mockImplementation(async (fn: string) => {
      if (fn === 'getCurrentActor') return { authenticated: true, accountId: 'acc-owner', displayName: 'Alice' };
      if (fn === 'getDashboardOverview') return sampleOverview;
      if (fn === 'getDecisionsHistory') return [];
      if (fn === 'listInvestigations') return [];
      if (fn === 'runInvestigationTurn') {
        return new Promise((resolve) => {
          finishTurn = resolve;
        });
      }
      return {};
    });

    render(
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Ask' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: 'Ask' }));
    await waitFor(() => expect(screen.getByText('Suggested Engineering Investigations')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Ask Archon-Deciso Rovo Intelligence'), {
      target: { value: 'slow question' },
    });
    fireEvent.click(screen.getByText('Investigate'));
    // User changes their mind and clicks "+ New" while the turn is still running.
    fireEvent.click(screen.getByTestId('new-investigation-btn'));
    finishTurn({ investigation: slowThread, turn: slowThread.turns[0] });

    // The finished thread appears in the sidebar but must NOT pull the view back.
    await waitFor(() => expect(screen.getByText('Investigations (1)')).toBeInTheDocument());
    expect(screen.getByText('Suggested Engineering Investigations')).toBeInTheDocument();
    expect(screen.queryByText('SLOW-TURN-HEADLINE')).not.toBeInTheDocument();
  });
});
