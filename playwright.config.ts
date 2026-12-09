import { createServer, type AddressInfo } from 'node:net';
import { defineConfig, devices } from '@playwright/test';
import { binOf } from './scripts/lib/bin.ts';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/*
 * Every server a run tests is started by that run, on a port of its own, and ends with it.
 * So no run meets a server an earlier run left behind, and two runs side by side, such as
 * two worktrees, never share one.
 *
 * The preview of dist/: `webServer` below starts it on a port the system picks and reads the
 * port from the server's own output into PREVIEW_PORT, before the workers start. The workers
 * load this file again and inherit the variable; the runner itself loads it before the
 * preview is up and needs no URL.
 */
const previewPort = process.env.PREVIEW_PORT === undefined ? undefined : portOf('PREVIEW_PORT');
const baseURL = previewPort && `http://localhost:${previewPort}/`;

/*
 * tests/drafts.dev.spec.ts starts its own `astro dev` on DEV_PORT. The runner picks a free
 * port when it loads this file, and its workers inherit it.
 */
process.env.DEV_PORT ??= String(await freePort());
const devPort = portOf('DEV_PORT');
const devURL = `http://localhost:${devPort}/`;

/*
 * A port from the environment, as digits from 1 to 65535, or the config refuses to load. The
 * port names what a browser in the image may reach (connectOptions), and the URLs are built
 * from it, so nothing else in the variable, such as `@` or `*`, reaches a host or a pattern.
 */
function portOf(name: 'PREVIEW_PORT' | 'DEV_PORT'): string {
  const port = process.env[name] ?? '';
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65_535) {
    throw new Error(`${name}=${port} is not a port: digits only, 1 to 65535.`);
  }
  return port;
}

/*
 * The command `webServer` runs: `astro preview` in the foreground (`--ignore-lock`: no daemon
 * and no lock file, also where Astro detects an agent) on a port the system picks
 * (`--port 0`). The runner holds the other end of this command's stdin; when the runner
 * ends, however it ends, the pipe closes and the script stops the server. A job in the
 * background reads /dev/null instead of stdin, so the pipe is handed to it as fd 3.
 */
const PREVIEW_SCRIPT = `
exec 3<&0
${shellWord(process.execPath)} ${shellWord(binOf('astro', 'astro'))} preview --ignore-lock --port 0 &
server=$!
(cat <&3 >/dev/null; kill $server) &
wait $server
`;

/** A value as one word for sh: in single quotes, so the shell reads nothing in it. */
function shellWord(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** A port no server listens on right now, as the system hands it out for `listen(0)`. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise(resolve => server.close(resolve));
  return port;
}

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
 * through the server's tunnel, the one server its project tests: `localhost`
 * and that server's checked port (portOf). Any other connection fails
 * (SECURITY.md).
 */
function connectOptions(port: string | undefined) {
  const wsEndpoint = process.env.WS_ENDPOINT;
  if (!wsEndpoint || !port) return undefined;
  return { wsEndpoint, exposeNetwork: `localhost:${port}` };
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
    connectOptions: connectOptions(previewPort),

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
        '**/sync.spec.ts',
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
        '**/sync.spec.ts',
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
        '**/sync.spec.ts',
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
     * other suite. The dev half starts its own `astro dev` on DEV_PORT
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
        connectOptions: connectOptions(devPort),
      },
      testMatch: '**/drafts.dev.spec.ts',
      fullyParallel: false,
      /* First request against a cold dev server compiles the page. */
      timeout: 60_000,
    },

    /*
     * Our own tooling - the watcher's route diff, this config's servers and
     * connect options, and `pnpm run sync`. Plain Node checks, no browser.
     */
    {
      name: 'tooling',
      testMatch: ['**/tooling.spec.ts', '**/sync.spec.ts'],
    },

    /*
     * The watcher's publish flow, end to end, in a throwaway copy of the
     * project (see the spec). Slow by nature - it builds and runs both
     * suites twice - and serial, so two copies never build and test side by
     * side.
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

  /*
   * The preview of dist/ for this run, see PREVIEW_SCRIPT. It counts as up once its own
   * "Local" line names its port; a run never takes a server that is already there.
   * Playwright stops it after the run.
   */
  webServer: {
    command: PREVIEW_SCRIPT,
    wait: { stdout: /Local\s+http:\/\/localhost:(?<preview_port>\d+)\// },
    timeout: 15 * 1000,
  },
});
