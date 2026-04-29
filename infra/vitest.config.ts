import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['lambda/**/*.test.ts'],
    exclude: ['**/node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['lambda/**/*.ts'],
      exclude: ['**/*.test.ts', '**/node_modules/**'],
    },
  },
});
