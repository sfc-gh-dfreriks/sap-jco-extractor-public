import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  // dedupe: one three.js instance (3d-force-graph ships its own copy; three's type checks fail across copies)
  resolve: { alias: { '@': path.resolve(__dirname, './src') }, dedupe: ['three'] },
  server: {
    port: 5187,
    strictPort: true,
    proxy: { '/api': { target: 'http://localhost:3012', changeOrigin: true } },
  },
});
