import { vi } from 'vitest';
import '@testing-library/jest-dom';

// Mock Forge runtime globals
export const mockInvoke = vi.fn();
Object.defineProperty(window, '__FORGE_INVOKE__', {
  value: mockInvoke,
  writable: true,
  configurable: true,
});

// Mock @forge/api/agentic-ui
vi.mock('@forge/api/agentic-ui', () => ({
  defineTool: <TInput, TOutput, TConfig>(config: {
    run: (input: TInput) => Promise<{ text: string; ui?: any; completed: boolean }>;
  }) => ({
    run: config.run,
  }),
  JsonObject: {} as any,
}));

// Mock @forge/resolver
vi.mock('@forge/resolver', () => {
  return {
    default: class MockResolver {
      private definitions: Record<string, Function> = {};

      define(key: string, fn: Function) {
        this.definitions[key] = fn;
        return this;
      }

      getDefinitions() {
        return this.definitions;
      }
    },
    Request: class MockRequest<T> {
      constructor(public payload: T) {}
    },
  };
});

// Mock @forge/events
vi.mock('@forge/events', () => ({
  on: vi.fn(),
  emit: vi.fn(),
}));

// Mock @xyflow/react for testing
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ children }: any) => <div data-testid="react-flow">{children}</div>,
  Background: () => <div data-testid="background" />,
  Controls: () => <div data-testid="controls" />,
  MiniMap: () => <div data-testid="minimap" />,
  addEdge: vi.fn((connection: any, edges: any[]) => [...edges, connection]),
  Connection: {} as any,
  NodeTypes: {} as any,
  EdgeTypes: {} as any,
  MarkerType: {} as any,
  Position: {} as any,
  XYPosition: {} as any,
}));

// Mock react-dom/client
vi.mock('react-dom/client', () => ({
  createRoot: vi.fn(() => ({
    render: vi.fn(),
    unmount: vi.fn(),
  })),
}));

// Suppress console errors in tests
const originalError = console.error;
beforeAll(() => {
  console.error = (...args) => {
    if (args[0]?.includes?.('Warning: ReactDOM.render is no longer supported')) return;
    if (args[0]?.includes?.('act(...)')) return;
    originalError.apply(console, args);
  };
});

afterAll(() => {
  console.error = originalError;
});