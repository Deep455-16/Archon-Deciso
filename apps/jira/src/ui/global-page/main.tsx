import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ForgeProvider } from '../../hooks/ForgeProvider';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

const root = createRoot(container);
root.render(
  <React.StrictMode>
    <ForgeProvider>
      <App />
    </ForgeProvider>
  </React.StrictMode>
);