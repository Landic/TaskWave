/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// API address for the dev proxy: the docker compose port locally, http://api:8000 inside a container
const apiTarget = process.env.VITE_API_PROXY ?? 'http://localhost:8010';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    host: true,
    port: 5173,
    // On Docker Desktop (Windows/macOS) file events from mounted volumes don't arrive — polling is needed
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/health': { target: apiTarget, changeOrigin: true },
      '/ws': { target: apiTarget, ws: true, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
    // Whole-app tests render routes with lazy chunks: slow machines and coverage need headroom
    testTimeout: 15_000,
    exclude: ['e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/shared/api/schema.d.ts',
        'src/main.tsx',
      ],
      reporter: ['text-summary', 'html'],
      thresholds: { statements: 77, branches: 72, functions: 74, lines: 79 },
    },
  },
});
