import { defineConfig } from '@playwright/test';

const PORT = 4173;
const SHOWCASE_PORT = 4174;
const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1280, height: 800 };

// Every test runs in three browser engines and in two window sizes: a phone 360 px wide and a computer.
// The table of the actions and the events tests the logic, the same in all of them, so it runs in one.
const THE_TABLE = 'matrix.spec.ts';

// Firefox ignores a press in the first moments of a page, and a test is faster than a user.
const takesEveryPress = (browserName: string) =>
  browserName === 'firefox'
    ? {
        launchOptions: {
          firefoxUserPrefs: {
            'dom.input_events.security.minNumTicks': 0,
            'dom.input_events.security.minTimeElapsedInMS': 0,
          },
        },
      }
    : {};

const projects = (['chromium', 'firefox', 'webkit'] as const).flatMap((browserName) => [
  {
    name: `${browserName}-phone`,
    use: { browserName, viewport: PHONE, ...takesEveryPress(browserName) },
    testIgnore: browserName === 'chromium' ? [] : THE_TABLE,
  },
  {
    name: `${browserName}-computer`,
    use: { browserName, viewport: COMPUTER, ...takesEveryPress(browserName) },
    testIgnore: THE_TABLE,
  },
]);

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'reports/e2e-results',
  fullyParallel: true,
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
      command: 'npm run showcase',
      url: `http://localhost:${SHOWCASE_PORT}`,
      reuseExistingServer: false,
    },
  ],
});
