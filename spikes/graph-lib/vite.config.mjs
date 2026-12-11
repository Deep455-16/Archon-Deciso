import react from '@vitejs/plugin-react';
export default { plugins: [react()], base: './', build: { outDir: process.env.OUT, rollupOptions: { input: process.env.ENTRY }, assetsInlineLimit: 0, cssCodeSplit: false, sourcemap: false }, define: { 'process.env.NODE_ENV': '"production"' } };
