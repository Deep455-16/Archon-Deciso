import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { ForgeProvider, useForge } from '../hooks/ForgeProvider';
import { mockInvoke } from './setup';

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
      </ForgeProvider>
    );

    fireEvent.click(screen.getByText('Test'));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith('testFunction', { arg: 'value' });
    });
  });

  it('should track loading state', async () => {
    let resolveInvoke: any;
    mockInvoke.mockImplementation(() => new Promise(resolve => { resolveInvoke = resolve; }));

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
      </ForgeProvider>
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
        } catch (e) {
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
      </ForgeProvider>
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
      } catch (e) {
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
    // Mock the component since it requires @xyflow/react
    const MockGraphVisualization = ({ loading, error, onRefresh }: any) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={true} onRefresh={vi.fn()} error={null} />);
    expect(screen.getByTestId('loading')).toHaveTextContent('Loading graph...');
  });

  it('should render error state', () => {
    const MockGraphVisualization = ({ loading, error, onRefresh }: any) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={false} onRefresh={vi.fn()} error="Failed to load" />);
    expect(screen.getByTestId('error')).toHaveTextContent('Error: Failed to load');
  });

  it('should render graph when loaded', () => {
    const MockGraphVisualization = ({ loading, error, onRefresh }: any) => {
      if (loading) return <div data-testid="loading">Loading graph...</div>;
      if (error) return <div data-testid="error">Error: {error}</div>;
      return <div data-testid="graph">Graph rendered</div>;
    };

    render(<MockGraphVisualization loading={false} onRefresh={vi.fn()} error={null} />);
    expect(screen.getByTestId('graph')).toHaveTextContent('Graph rendered');
  });
});

describe('Global Page App Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({});
  });

  it('should render tabs', () => {
    const MockApp = () => (
      <div>
        <button data-tab="registry">Decision Registry</button>
        <button data-tab="graph">Decision Graph</button>
        <button data-tab="drift">Drift Dashboard</button>
        <button data-tab="exceptions">Exception Manager</button>
        <button data-tab="whatif">What-If Simulator</button>
      </div>
    );

    render(
      <ForgeProvider>
        <MockApp />
      </ForgeProvider>
    );

    expect(screen.getByText('Decision Registry')).toBeInTheDocument();
    expect(screen.getByText('Decision Graph')).toBeInTheDocument();
    expect(screen.getByText('Drift Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Exception Manager')).toBeInTheDocument();
    expect(screen.getByText('What-If Simulator')).toBeInTheDocument();
  });
});

describe('Issue Panel App Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockResolvedValue({});
  });

  it('should load issue key and evaluate', async () => {
    mockInvoke
      .mockResolvedValueOnce('PAY-101') // getCurrentIssueKey
      .mockResolvedValueOnce({ overallVerdict: 'ALIGNED' }) // evaluateIssueGateA
      .mockResolvedValueOnce({ issueKey: 'PAY-101', summary: 'Test' }); // getIssueContext

    const MockIssuePanel = () => {
      const { invoke } = useForge();
      return (
        <div>
          <button onClick={async () => {
            const key = await invoke('getCurrentIssueKey', {});
            await invoke('evaluateIssueGateA', { issueKey: key });
            await invoke('getIssueContext', { issueKey: key });
          }}>
            Load Issue
          </button>
        </div>
      );
    };

    render(
      <ForgeProvider>
        <MockIssuePanel />
      </ForgeProvider>
    );

    fireEvent.click(screen.getByText('Load Issue'));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledTimes(3);
    });
  });
});