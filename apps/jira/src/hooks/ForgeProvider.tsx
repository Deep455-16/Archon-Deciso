import React, { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { invoke as bridgeInvoke } from '@forge/bridge';

// Global invoke function provided by Forge runtime
declare global {
  interface Window {
    __FORGE_INVOKE__?: (functionKey: string, args: unknown) => Promise<unknown>;
  }
}

interface ForgeContextValue {
  invoke: (functionKey: string, args: unknown) => Promise<unknown>;
  loading: Record<string, boolean>;
  setLoading: (key: string, loading: boolean) => void;
  error: Record<string, string | null>;
  setError: (key: string, error: string | null) => void;
}

const ForgeContext = createContext<ForgeContextValue | null>(null);

export function ForgeProvider({ children }: { children: ReactNode }) {
  const [loading, setLoadingState] = useState<Record<string, boolean>>({});
  const [error, setErrorState] = useState<Record<string, string | null>>({});

  const setLoading = useCallback((key: string, value: boolean) => {
    setLoadingState(prev => ({ ...prev, [key]: value }));
  }, []);

  const setError = useCallback((key: string, value: string | null) => {
    setErrorState(prev => ({ ...prev, [key]: value }));
  }, []);

  const invokeWrapper = useCallback(async (functionKey: string, args: unknown): Promise<unknown> => {
    setLoading(functionKey, true);
    setError(functionKey, null);
    try {
      return await bridgeInvoke(functionKey, args as Record<string, unknown>);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(functionKey, message);
      throw err;
    } finally {
      setLoading(functionKey, false);
    }
  }, [setLoading, setError]);

  return (
    <ForgeContext.Provider value={{ invoke: invokeWrapper, loading, setLoading, error, setError }}>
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