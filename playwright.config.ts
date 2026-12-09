import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/*
 * Where the tests point. The default is the port both `astro dev` and
 * `astro preview` use, so nothing changes for an ordinary run or for CI.
 * scripts/watch-tests.mjs overrides it when it has to write screenshot
 * baselines: those must come from a preview of dist/, never from the dev
 * server next to it, which renders the dev toolbar and unminified markup.
 * The server has to be up already - `reuseExistingServer` then keeps
 * Playwright from starting a second one on the default port.
 */
const baseURL = process.env.BASE_URL ?? 'http://localhost:4321/';

/* tests/drafts.dev.spec.ts starts its own `astro dev` here. */
const devURL = 'http://localhost:4323/';

/*
 * Playwright's own connect variables, PW_TEST_CONNECT_* (read by
 * connectOptionsFromEnv in playwright/lib/index.js), take precedence over the
 * connect options below and would replace their exposeNetwork allow-list.
 * scripts/browser-server.ts passes WS_ENDPOINT instead and removes them from
 * the command's environment; any other run that carries one is refused.
 */
const connectVariables = Object.keys(process.env).filter(name =>
  name.startsWith('PW_TEST_CONNECT_'),
);
if (connectVariables.length > 0) {
  throw new Error(
    `${connectVariables.join(', ')} would replace the connect options of playwright.config.ts. Unset it, or run through scripts/browser-server.ts.`,
  );
}

/*
 * scripts/browser-server.ts runs the browsers in the Playwright image and
 * passes the server's endpoint in WS_ENDPOINT; without it they run on this
 * machine. The container has no network, so `exposeNetwork` is the one way out:
 * it decides which host:port of this machine's loopback a browser reaches
 * through the server's tunnel, the one server its project tests, named by that
 * server's URL. Any other connection fails (SECURITY.md).
 */
function connectOptions(url: string) {
  const wsEndpoint = process.env.WS_ENDPOINT;
  if (!wsEndpoint) return undefined;
  const { hostname, port, protocol } = new URL(url);
  /*
   * exposeNetwork reads `*`, `,` and a leading dot as patterns, and a host
   * without a port as every port: a plain host name and an exact port only.
   */
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(hostname)) {
    throw new Error(`${url}: the browsers in the image reach a plain host name only.`);
  }
  return { wsEndpoint, exposeNetwork: `${hostname}:${port || (protocol === 'https:' ? 443 : 80)}` };
}

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /*
   * Playwright defaults to 'missing', which silently writes a baseline for
   * any snapshot that has none - on CI that would hide a page nobody ever
   * reviewed behind a workspace that is thrown away afterwards. CI must only
   * ever compare. The update scripts (test:visual:update, test:content:update)
   * pass --update-snapshots explicitly, and the CLI flag wins over this.
   */
  updateSnapshots: process.env.CI ? 'none' : 'missing',
  /* One worker locally to keep the machine responsive, all cores in CI. */
  workers: process.env.CI ? '100%' : 1,
  /*
   * Reporter to use. See https://playwright.dev/docs/test-reporters
   * On CI also a JSON report, from which .github/workflows/ci.yml lists the
   * failed tests for the comment on the pull request.
   */
  reporter: process.env.CI
    ? [['html'], ['json', { outputFile: 'test-results/report.json' }]]
    : 'html',
  expect: {
    toHaveScreenshot: {
      /* Tolerate sub-percent rendering noise; alert on real layout changes. */
      maxDiffPixelRatio: 0.02,
      /*
       * Playwright's default names a baseline after the platform the test
       * runner runs on. The screenshots are always made by the browser in the
       * Playwright image (scripts/browser-server.ts), a linux, also when the
       * runner is this Mac; so the name says linux, whatever the runner is.
       */
      pathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}{-projectName}-linux{ext}',
    },
    toMatchAriaSnapshot: {
      /*
       * Keep the aria baselines in one readable folder instead of the
       * default `<spec>-snapshots/`. No {projectName} on purpose: the
       * accessibility tree is engine independent, so the content project
       * and the browser flow tests share the same expectation files.
       */
      pathTemplate: '{testDir}/expect-contents/{arg}{ext}',
    },
  },
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL,
    connectOptions: connectOptions(baseURL),

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [
        '**/visual.spec.ts',
        '**/content.spec.ts',
        '**/baseline-parity.spec.ts',
        '**/drafts.*.spec.ts',
        '**/tooling.spec.ts',
        '**/watcher.spec.ts',
      ],
    },

    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testIgnore: [
        '**/visual.spec.ts',
        '**/content.spec.ts',
        '**/baseline-parity.spec.ts',
        '**/drafts.*.spec.ts',
        '**/tooling.spec.ts',
        '**/watcher.spec.ts',
      ],
    },

    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testIgnore: [
        '**/visual.spec.ts',
        '**/content.spec.ts',
        '**/baseline-parity.spec.ts',
        '**/drafts.*.spec.ts',
        '**/tooling.spec.ts',
        '**/watcher.spec.ts',
      ],
    },

    /*
     * The route sweep runs on a single engine so that a missing baseline is
     * written exactly once - three parallel projects would race on the same
     * file. The browser-specific flow tests still read those baselines.
     */
    {
      name: 'content',
      use: { ...devices['Desktop Chrome'] },
      testMatch: '**/content.spec.ts',
    },

    /* Visual regression runs on a single engine to keep baselines stable */
    {
      name: 'visual',
      use: { ...devices['Desktop Chrome'] },
      testMatch: '**/visual.spec.ts',
      /*
       * Above Playwright's 30s default, which the screenshot assertion in
       * visual.spec.ts has to fit inside: the longest article is ~23_000px
       * tall and needs several capture+compare rounds before its height
       * settles. 30s held when this project ran alone and timed out as soon
       * as the content project ran next to it.
       */
      timeout: 90_000,
    },

    /*
     * The parity guard is a plain file check, not a snapshot test. It gets
     * its own project so that --update-snapshots runs never trip over it.
     */
    {
      name: 'baselines',
      testMatch: '**/baseline-parity.spec.ts',
    },

    /*
     * The two halves of the drafts contract (src/drafts/ is dev-only, see
     * README "Writing"). The build half runs against the preview like every
     * other suite. The dev half starts its own `astro dev` on port 4323
     * inside the spec, so it is not tied to `webServer` below and runs its
     * tests serially against that one server.
     */
    {
      name: 'drafts-build',
      use: { ...devices['Desktop Chrome'] },
      testMatch: '**/drafts.build.spec.ts',
    },
    {
      name: 'drafts-dev',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: devURL,
        connectOptions: connectOptions(devURL),
      },
      testMatch: '**/drafts.dev.spec.ts',
      fullyParallel: false,
      /* First request against a cold dev server compiles the page. */
      timeout: 60_000,
    },

    /*
     * Our own tooling - the watcher's route diff and this config's BASE_URL
     * override. Plain Node checks, no browser and no server involved.
     */
    {
      name: 'tooling',
      testMatch: '**/tooling.spec.ts',
    },

    /*
     * The watcher's publish flow, end to end, in a throwaway copy of the
     * project (see the spec). Slow by nature - it builds and runs both
     * suites twice - and serial, because two copies would fight over the
     * preview port.
     */
    {
      name: 'watcher',
      testMatch: '**/watcher.spec.ts',
      fullyParallel: false,
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    /*
     * Astro 7 daemonizes `astro preview`, so the start command exits
     * immediately; keep a foreground process alive via `logs --follow`
     * so Playwright does not treat the server as crashed.
     */
    command: 'npx astro preview && npx astro preview logs --follow',
    url: baseURL,
    timeout: 15 * 1000,
    reuseExistingServer: !process.env.CI,
  },
});
