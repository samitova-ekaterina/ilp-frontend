import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // In development the browser talks to one address, as on the hosting platform: /api goes to the local server.
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/shared/testing/setup.ts'],
    // Some tests wait for the real repeats of a failed request, three seconds: on a busy computer the usual limit of
    // five is too close. A test that hangs still fails, only later.
    testTimeout: 10_000,
    reporters: ['default', 'junit'],
    outputFile: { junit: 'reports/tests/junit.xml' },
    coverage: {
      provider: 'v8',
      // Every file of the application is counted, also a file that no test opens.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/**/*.test.{ts,tsx}', 'src/shared/testing/**'],
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: 'reports/coverage',
      thresholds: { lines: 80 },
    },
  },
});
