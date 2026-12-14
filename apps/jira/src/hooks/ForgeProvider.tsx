import React, { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { invoke as bridgeInvoke } from '@forge/bridge';
import type { WorkspaceDataMode } from '../ui/theme/styles';

declare global {
  interface Window {
    __FORGE_INVOKE__?: (functionKey: string, args: unknown) => Promise<unknown>;
  }
}

const CONNECTED_ONLY_FUNCTIONS = new Set([
  'getCurrentActor',
  'searchJiraUsers',
  'getDecisionsHistory',
  'getJiraIntegrationStatus',
  'syncJiraWorkspaceContext',
  'getCurrentIssueKey',
  'getIssueContext',
]);

interface ForgeContextValue {
  invoke: (functionKey: string, args: unknown) => Promise<unknown>;
  mode: WorkspaceDataMode;
  setMode: (next: WorkspaceDataMode) => void;
  loading: Record<string, boolean>;
  setLoading: (key: string, loading: boolean) => void;
  error: Record<string, string | null>;
  setError: (key: string, error: string | null) => void;
}

const ForgeContext = createContext<ForgeContextValue | null>(null);

export function ForgeProvider({
  children,
  initialMode = 'connected',
}: {
  children: ReactNode;
  initialMode?: WorkspaceDataMode;
}) {
  const [mode, setMode] = useState<WorkspaceDataMode>(initialMode);
  const [loading, setLoadingState] = useState<Record<string, boolean>>({});
  const [error, setErrorState] = useState<Record<string, string | null>>({});

  const setLoading = useCallback((key: string, value: boolean) => {
    setLoadingState((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setError = useCallback((key: string, value: string | null) => {
    setErrorState((prev) => ({ ...prev, [key]: value }));
  }, []);

  const invokeWrapper = useCallback(
    async (functionKey: string, args: unknown): Promise<unknown> => {
      setLoading(functionKey, true);
      setError(functionKey, null);
      try {
        const baseArgs =
          args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
        const payload =
          mode === 'demo' && !CONNECTED_ONLY_FUNCTIONS.has(functionKey)
            ? { ...baseArgs, mode: 'demo' }
            : baseArgs;
        return await bridgeInvoke(functionKey, payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        setError(functionKey, message);
        throw err;
      } finally {
        setLoading(functionKey, false);
      }
    },
    [mode, setLoading, setError],
  );

  return (
    <ForgeContext.Provider
      value={{ invoke: invokeWrapper, mode, setMode, loading, setLoading, error, setError }}
    >
      {children}
    </ForgeContext.Provider>
  );
}

export function useForge() {
  const context = useContext(ForgeContext);
  if (!context) {
    throw new Error('useForge must be used within a ForgeProvider');
  }
  return context;
}
