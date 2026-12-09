/**
 * Watches src/ and tests/ and re-runs the content snapshot tests on every
 * change, so a broken accessibility tree shows up while you are still editing.
 *
 *   pnpm run test:watch
 *
 * The script runs it inside scripts/browser-server.ts, so every Playwright run
 * of the watcher takes its browser from the Playwright image, through the one
 * container that lives as long as the watcher. Each run starts its own preview
 * of dist/ and stops it again (playwright.config.ts), so the tests see the last
 * build, as on CI.
 *
 * A change under src/ always triggers `astro build` first: the test list is
 * derived from dist/ (sitemap + the links in the rendered index pages), so
 * without it a brand new post or route would never get a test. The build costs
 * ~1.5s, which is cheap enough to not bother distinguishing cases.
 *
 * Missing baselines are written (--update-snapshots=missing), exactly like
 * `pnpm run build` does. That run still reports red, so a generated
 * expectation never slips in unnoticed - re-save to see it green.
 *
 * PUBLISHING A DRAFT is the one case that needs more than the content tests.
 * Moving a file from src/drafts/ to src/content/blog/ adds the article and its
 * tag pages to the sitemap in one go, which leaves both suites without a
 * baseline for them. The watcher notices that by diffing the route list across
 * the build (scripts/lib/routes.ts) and offers to accept content *and*
 * screenshot baselines at once.
 */

import { watch } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { binOf } from './lib/bin.ts';
import { exitOf } from './lib/signals.ts';
import { newRoutes as diffRoutes, routesFromSitemap } from './lib/routes.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const distDir = `${root}dist`;

const WATCHED = ['src', 'tests'];
/** Generated output - watching it would make the watcher retrigger itself. */
const IGNORED =
  /(^|[\\/])(expect-contents|visual\.spec\.ts-snapshots|fixtures|node_modules)([\\/]|$)/;
const RELEVANT = /\.(astro|ts|tsx|mjs|js|mdx|md|css|json)$/;
const DEBOUNCE_MS = 300;
/**
 * The publish prompt only makes sense on a terminal; in a pipe or on CI the
 * watcher prints the commands instead. tests/watcher.spec.ts has no terminal
 * but does answer over stdin, so it lifts the check with this variable.
 */
const ASSUME_TTY = process.env.WATCH_TESTS_ASSUME_TTY === '1';

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

/**
 * Runs a package's command with this Node, see scripts/lib/bin.ts. A stop signal goes on to
 * it, and the watcher ends with its code once it ended; between runs, Node ends the watcher
 * by itself.
 */
async function run(packageName: string, command: string, args: string[]): Promise<number> {
  const child = spawn(process.execPath, [binOf(packageName, command), ...args], {
    cwd: root,
    stdio: 'inherit',
    shell: false,
  });
  const { code, signal } = await exitOf(child).catch(() => ({ code: 1, signal: undefined }));
  if (signal) process.exit(code);
  return code;
}

function playwright(args: string[]): Promise<number> {
  return run('@playwright/test', 'playwright', ['test', ...args, '--reporter=list']);
}

/**
 * Writes content and screenshot baselines for the current build, each against
 * a preview of dist/: the dev server renders the Astro dev toolbar and
 * unminified markup, and a baseline taken there would fail the very next
 * ordinary run.
 */
async function acceptBaselines(): Promise<void> {
  console.log(dim('  updating content and visual baselines'));
  let code = await playwright(['--project=content', '--update-snapshots=changed']);
  if (code === 0) code = await playwright(['--project=visual', '--update-snapshots=changed']);
  console.log(
    code === 0
      ? green('✓ baselines updated - review the diff before committing')
      : red('✗ the update run reported failures - see above'),
  );
}

let running = false;
/** Set when a change arrives mid-run, so we never miss the latest state. */
let queued = false;
let needsBuild = true;
let timer: NodeJS.Timeout | undefined;
let knownRoutes = routesFromSitemap(distDir);
/** The first run only records the route list; without dist/ everything would look new. */
let firstCycle = true;

async function cycle(): Promise<void> {
  if (running) {
    queued = true;
    return;
  }
  running = true;

  const build = needsBuild;
  needsBuild = false;

  const started = Date.now();
  console.log(`\n${bold('▸ running content tests')} ${dim(new Date().toLocaleTimeString())}`);

  let code = 0;
  let newRoutes: string[] = [];
  if (build) {
    console.log(dim('  astro build (refreshes the route list in dist/)'));
    code = await run('astro', 'astro', ['build', '--silent']);
    if (code === 0) {
      const routes = routesFromSitemap(distDir);
      if (!firstCycle) newRoutes = diffRoutes(knownRoutes, routes);
      knownRoutes = routes;
    }
  }
  if (code === 0) {
    code = await playwright(['--project=content', '--update-snapshots=missing']);
  }

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    code === 0
      ? green(`✓ content OK (${secs}s)`)
      : red(`✗ content FAILED (${secs}s) - see the diff above`),
  );

  /*
   * A route that was not in the sitemap before is a published draft or a new
   * page: it has no baseline in either suite. Everything else stays on the
   * fast content-only loop - a full visual run costs ~30s and would make the
   * watcher useless while editing.
   */
  if (newRoutes.length > 0) {
    console.log(
      `\n${yellow('▸')} ${bold(`${newRoutes.length} new route${newRoutes.length === 1 ? '' : 's'} in the sitemap:`)}`,
    );
    for (const route of newRoutes.slice(0, 8)) console.log(dim(`    ${route}`));
    if (newRoutes.length > 8) console.log(dim(`    … and ${newRoutes.length - 8} more`));

    const interactive =
      ASSUME_TTY || (process.stdin.isTTY && process.stdout.isTTY && !process.env.CI);
    if (!interactive) {
      console.log(
        dim('  Accept with: pnpm run test:content:update && pnpm run test:visual:update'),
      );
    } else {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      let answer = '';
      try {
        answer = await rl.question('\n  Update content and visual baselines for them now? [y/N] ');
      } catch {
        /* Ctrl+C, Ctrl+D or a closed stdin - treat silence as "no". */
        console.log();
      } finally {
        rl.close();
      }
      if (['y', 'yes'].includes(answer.trim().toLowerCase())) await acceptBaselines();
    }
  }

  console.log(dim('  watching src/ and tests/ … (Ctrl+C to stop)'));

  firstCycle = false;
  running = false;
  if (queued) {
    queued = false;
    void cycle();
  }
}

function schedule(dir: string, filename: string | null): void {
  if (!filename) return;
  const rel = `${dir}/${filename}`;
  if (IGNORED.test(rel) || !RELEVANT.test(filename)) return;
  if (dir === 'src') needsBuild = true;

  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(dim(`\n  changed: ${rel}`));
    void cycle();
  }, DEBOUNCE_MS);
}

for (const dir of WATCHED) {
  watch(new URL(`${dir}/`, new URL('..', import.meta.url)), { recursive: true }, (_event, f) =>
    schedule(dir, f),
  );
}

console.log(bold('watch-tests') + dim('  src/ + tests/  →  playwright --project=content'));
void cycle();
