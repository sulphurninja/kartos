import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * End-to-end tests: real code against a real MongoDB (a throwaway
 * kartos_e2e_* database that each test drops). External APIs are mocked.
 * Run: npx vitest run -c vitest.e2e.config.mjs
 */
export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.e2e.ts'], globals: true, testTimeout: 60_000, hookTimeout: 60_000, fileParallelism: false },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'server-only': path.resolve(__dirname, './src/test/empty.ts'),
    },
  },
});
