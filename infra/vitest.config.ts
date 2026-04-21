import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['**/*.test.ts'],
    exclude: ['tests/puppeteer/**', '**/node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['lambda/**/*.ts'],
      exclude: ['**/*.test.ts', '**/node_modules/**'],
    },
  },
});
