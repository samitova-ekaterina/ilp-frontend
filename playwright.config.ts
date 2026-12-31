import { defineConfig } from '@playwright/test';

const PORT = 4173;
const SHOWCASE_HOST = '127.0.0.1';
const SHOWCASE_PORT = 4174;
const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1280, height: 800 };

// Every test runs in three browser engines and in two window sizes: a phone 360 px wide and a computer.
// The table of the actions and the events tests the logic, the same in all of them, so it runs in one.
const THE_TABLE = 'matrix.spec.ts';

const projects = (['chromium', 'firefox', 'webkit'] as const).flatMap((browserName) => [
  {
    name: `${browserName}-phone`,
    use: { browserName, viewport: PHONE },
    testIgnore: browserName === 'chromium' ? [] : THE_TABLE,
  },
  {
    name: `${browserName}-computer`,
    use: { browserName, viewport: COMPUTER },
    testIgnore: THE_TABLE,
  },
]);

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'reports/e2e-results',
  fullyParallel: true,
  // Several browsers at once slow one another: the longest test takes 5 seconds in Firefox alone and 31 beside five more.
  // The limit only stops a test that hangs. The one of expect stays short: messages go by themselves after 5 seconds.
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/e2e', open: 'never' }],
    ['junit', { outputFile: 'reports/tests/junit-e2e.xml' }],
  ],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
    // Nothing moves on the page while a test looks at it.
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects,
  webServer: [
    {
      // The tests open the built application; the hosting platform builds it with the same command.
      // Only the pipeline says that the site is saved: the job Build has built it, and the image of the site is compared with the same files.
      command: `${process.env.SITE_IS_SAVED === 'true' ? '' : 'npm run build && '}npm run preview -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      // A server that already runs on the port may be another copy of the project: the run stops instead of testing it.
      reuseExistingServer: false,
    },
    {
      // The showcase of the common components exists for the tests only and is not a part of the build.
      // One exact address: the name localhost has two on Windows, the server answers at one, and a browser under load tries the other.
      command: `npm run showcase -- --host ${SHOWCASE_HOST}`,
      url: `http://${SHOWCASE_HOST}:${SHOWCASE_PORT}`,
      reuseExistingServer: false,
    },
  ],
});
