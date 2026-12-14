import { vi } from 'vitest';
import '@testing-library/jest-dom';

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

// Mock Forge runtime globals & @forge/bridge
export const mockInvoke = vi.fn();
export const mockRovoOpen = vi.fn().mockResolvedValue(undefined);
export const mockRovoIsEnabled = vi.fn().mockResolvedValue(true);
export const mockRequestJira = vi.fn();
export const mockGetContext = vi.fn().mockResolvedValue({
  accountId: 'acc-test-user',
  extension: { type: 'jira:globalPage' },
});

Object.defineProperty(window, '__FORGE_INVOKE__', {
  value: mockInvoke,
  writable: true,
  configurable: true,
});

vi.mock('@forge/bridge', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  rovo: {
    open: (...args: unknown[]) => mockRovoOpen(...args),
    isEnabled: (...args: unknown[]) => mockRovoIsEnabled(...args),
  },
  requestJira: (...args: unknown[]) => mockRequestJira(...args),
  view: {
    getContext: (...args: unknown[]) => mockGetContext(...args),
    theme: { enable: vi.fn().mockResolvedValue(undefined) },
  },
}));

// Mock @forge/api/agentic-ui
vi.mock('@forge/api/agentic-ui', () => ({
  defineTool: <TInput,>(config: {
    run: (input: TInput) => Promise<{ text: string; ui?: unknown; completed: boolean }>;
  }) => ({
    run: config.run,
  }),
  JsonObject: {} as Record<string, unknown>,
}));

// Note: Do NOT mock @forge/resolver globally so real Resolver.getDefinitions() context/principal mapping can be tested.

// Mock @forge/events
vi.mock('@forge/events', () => ({
  on: vi.fn(),
  emit: vi.fn(),
}));

// Mock @xyflow/react for testing
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="react-flow">{children}</div>
  ),
  Background: () => <div data-testid="background" />,
  Controls: () => <div data-testid="controls" />,
  MiniMap: () => <div data-testid="minimap" />,
  addEdge: vi.fn((connection: unknown, edges: unknown[]) => [...edges, connection]),
  Connection: {},
  NodeTypes: {},
  EdgeTypes: {},
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
  XYPosition: {},
}));

// Mock react-dom/client
vi.mock('react-dom/client', () => ({
  createRoot: vi.fn(() => ({
    render: vi.fn(),
    unmount: vi.fn(),
  })),
}));

// Suppress noisy React warnings in tests
const originalError = console.error;
beforeAll(() => {
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : '';
    if (first.includes('Warning: ReactDOM.render is no longer supported')) return;
    if (first.includes('act(...)')) return;
    originalError.apply(console, args as never[]);
  };
});

afterAll(() => {
  console.error = originalError;
});
