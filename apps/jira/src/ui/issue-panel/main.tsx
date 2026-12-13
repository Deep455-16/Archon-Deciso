import React from 'react';
import { createRoot } from 'react-dom/client';
import { IssuePanelApp } from './App';
import { ForgeProvider } from '../../hooks/ForgeProvider';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { message: string | null }> {
  state: { message: string | null } = { message: null };
  static override getDerivedStateFromError(e: Error) { return { message: e.message }; }
  override render() {
    return this.state.message
      ? <div style={{ padding: 16, color: '#de350b' }}>Panel crashed: {this.state.message}</div>
      : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ForgeProvider>
      <IssuePanelApp />
    </ForgeProvider>
  </ErrorBoundary>
);
