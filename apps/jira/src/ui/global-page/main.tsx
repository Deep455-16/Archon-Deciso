import React from 'react';
import { createRoot } from 'react-dom/client';
import '@atlaskit/css-reset';
import { App } from './App';
import { ForgeProvider } from '../../hooks/ForgeProvider';
import { ThemeProvider } from '../theme/ThemeContext';
import '../theme/theme.css';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { message: string | null }
> {
  override state: { message: string | null } = { message: null };
  static getDerivedStateFromError(e: Error) {
    return { message: e.message };
  }
  override render() {
    return this.state.message ? (
      <div style={{ padding: 16, color: 'var(--ad-red-text, #FCA5A5)', background: 'var(--ad-bg-canvas, #090B10)' }}>
        Application error: {this.state.message}
      </div>
    ) : (
      this.props.children
    );
  }
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

const root = createRoot(container);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <ForgeProvider>
          <App />
        </ForgeProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
