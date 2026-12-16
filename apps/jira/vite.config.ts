import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig(({ mode }) => {
  const ui = mode === 'global-page' ? 'global-page' : 'issue-panel';

  return {
    root: resolve(__dirname, `src/ui/${ui}`),
    base: './',
    plugins: [react()],
    build: {
      outDir: resolve(__dirname, `static/${ui}/build`),
      emptyOutDir: true,
      target: 'es2022',
    },
    resolve: {
      alias: {
        '@decision-intelligence/engine': resolve(__dirname, '../../packages/engine/src/index.ts'),
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
  };
});
