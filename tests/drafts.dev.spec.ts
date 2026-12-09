import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { test as base, expect } from '@playwright/test';
import { binOf } from '../scripts/lib/bin.ts';
import { connectOptions } from './connect-options.ts';

/**
 * Drafts are visible under `astro dev` - and only there.
 *
 * The build half of the contract lives in drafts.build.spec.ts. This half needs
 * a real dev server, because `astro build` never reads `src/drafts/` and the
 * preview of dist/ therefore cannot show what the folder does. The suite starts
 * its own `astro dev` on a port the system picks, and points the project's
 * baseURL and connect options at it (tests/connect-options.ts), with
 * `--ignore-lock`: that runs in the foreground, writes no lock file and neither
 * sees nor disturbs a dev server you have running yourself. It is stopped when
 * the worker ends.
 *
 * Two fixture articles are written into `src/drafts/` for the duration of the
 * run and removed afterwards; the folder is created when a fresh clone has
 * none. `src/drafts/` is gitignored, so a crashed run cannot commit them by
 * accident.
 *
 * What is checked, per src/content.config.ts and src/utils/data-utils.ts:
 *   - a draft is listed like a published post (archive, tag page, RSS, route)
 *   - its card carries the magenta outline and nothing else changes its box
 *   - `hidden: true` removes it everywhere, dev included
 *   - the id is the bare file name, so the URL is the one it will have once
 *     the file moves to src/content/blog/
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const draftsDir = `${repoRoot}src/drafts`;
/*
 * Astro's dev content store: getDataStoreFile() in astro/dist/content/paths.js:7-8 puts
 * it at `.astro/data-store.json` under `astro dev`. Each write of it sends every browser
 * connected to the dev server a full-reload (attachDataStoreInvalidation and
 * invalidateDataStore, astro/dist/content/vite-plugin-content-virtual-mod.js:101-107 and
 * 66-70); a store that matches the content is not written again. Without the file, as in
 * a fresh clone and on CI, the first start writes it right after start, and the reload
 * hits a page a test has open. See warmUp().
 */
const devStore = `${repoRoot}.astro/data-store.json`;

const VISIBLE = { slug: 'e2e-visible-draft', tag: 'e2e-visible-tag' };
const HIDDEN = { slug: 'e2e-hidden-draft', tag: 'e2e-hidden-tag' };

/** A published article whose card must stay untouched by the draft styling. */
const PUBLISHED_ROUTE = '/blog/the-never-type-in-typescript/';

function fixture(title: string, tag: string, hidden: boolean): string {
  return [
    '---',
    `title: '${title}'`,
    `excerpt: 'Written by tests/drafts.dev.spec.ts. Safe to delete.'`,
    `publishDate: 'January 01 2000'`,
    `tags: [${tag}]`,
    ...(hidden ? ['hidden: true'] : []),
    '---',
    '',
    'Fixture body.',
    '',
  ].join('\n');
}

function writeFixtures() {
  mkdirSync(draftsDir, { recursive: true });
  writeFileSync(
    `${draftsDir}/${VISIBLE.slug}.md`,
    fixture('E2E visible draft', VISIBLE.tag, false),
  );
  writeFileSync(`${draftsDir}/${HIDDEN.slug}.md`, fixture('E2E hidden draft', HIDDEN.tag, true));
}

function removeFixtures() {
  rmSync(`${draftsDir}/${VISIBLE.slug}.md`, { force: true });
  rmSync(`${draftsDir}/${HIDDEN.slug}.md`, { force: true });
}

/** The dev server of this worker: its process, and the port the system gave it. */
type DevServer = { child: ChildProcess; port: string };

/**
 * Starts `astro dev` on a port the system picks (`--port 0`) and returns once the page the
 * tests start from answers. The port comes from the server's own "Local" line; Astro also
 * echoes the URL of another dev server it finds running, but never on a "Local" line.
 * With port 0 the Astro config is the same on every run, so the content store Astro keeps
 * in .astro/ is not cleared at start; a cleared store is written again after start and
 * reloads every open page.
 */
async function startDevServer(): Promise<DevServer> {
  const child = spawn(
    process.execPath,
    [binOf('astro', 'astro'), 'dev', '--ignore-lock', '--port', '0'],
    {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Astro 7 daemonizes `astro dev` on its own when it detects an AI agent
      // environment, and refuses `--ignore-lock` in that mode. Any value in
      // this variable turns the detection off; it is otherwise only read by
      // the daemon's child, which this foreground server never is.
      env: { ...process.env, ASTRO_DEV_BACKGROUND: '0' },
    },
  );
  let output = '';
  child.stdout?.on('data', chunk => (output += chunk));
  child.stderr?.on('data', chunk => (output += chunk));

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`astro dev exited with ${child.exitCode}:\n${output}`);
    }
    // Astro colours the URL, so the colours go first.
    const port = stripVTControlCharacters(output).match(/Local\s+https?:\/\/localhost:(\d+)/)?.[1];
    if (port) {
      try {
        const response = await fetch(`http://localhost:${port}/blog/`);
        if (response.ok) return { child, port };
      } catch {
        /* not up yet */
      }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  child.kill();
  throw new Error(`astro dev did not answer within 60s:\n${output}`);
}

/**
 * When the dev content store (devStore) does not exist yet, starts the dev server once,
 * waits until the store file appears and stops the server again. The server the tests use
 * then finds a store that matches the content, writes nothing and reloads no page. The
 * wait is bounded by the fixture's timeout.
 */
async function warmUp(): Promise<void> {
  if (existsSync(devStore)) return;
  const { child } = await startDevServer();
  const ended = new Promise(resolve => child.once('close', resolve));
  try {
    while (!existsSync(devStore)) await new Promise(r => setTimeout(r, 100));
  } finally {
    child.kill();
    await ended;
  }
}

const test = base.extend<object, { devServer: DevServer }>({
  devServer: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      writeFixtures();
      let server: DevServer | undefined;
      try {
        await warmUp();
        server = await startDevServer();
        await use(server);
      } finally {
        server?.child.kill();
        removeFixtures();
      }
    },
    // `auto`: the server is up before any test in this file runs, without
    // every test having to name the fixture.
    { scope: 'worker', auto: true, timeout: 90_000 },
  ],
  // The browser in the Playwright image reaches this server's port and nothing else.
  connectOptions: [
    async ({ devServer }, use) => use(connectOptions(devServer.port)),
    { scope: 'worker' },
  ],
  baseURL: async ({ devServer }, use) => use(`http://localhost:${devServer.port}/`),
});

test.describe('a draft in src/drafts/ under astro dev', () => {
  test('is routed under its final URL', async ({ request }) => {
    const response = await request.get(`/blog/${VISIBLE.slug}/`);
    expect(response.status()).toBe(200);
  });

  test('is listed in the archive with the magenta outline', async ({ page }) => {
    await page.goto('/blog/');
    const card = page.locator(`a[href="/blog/${VISIBLE.slug}/"]`);
    await expect(card).toHaveCount(1);
    await expect(card).toHaveClass(/outline-fuchsia-500/);
    const style = await card.evaluate(el => {
      const s = getComputedStyle(el);
      return { width: s.outlineWidth, style: s.outlineStyle };
    });
    expect(style).toEqual({ width: '1px', style: 'solid' });
  });

  test('has a tag page for its own tag', async ({ request }) => {
    const response = await request.get(`/tags/${VISIBLE.tag}/`);
    expect(response.status()).toBe(200);
  });

  test('is in the RSS feed', async ({ request }) => {
    const rss = await (await request.get('/rss.xml')).text();
    expect(rss).toContain(`/blog/${VISIBLE.slug}/`);
  });

  test('does not change the box of any card', async ({ page }) => {
    await page.goto('/blog/');
    const draft = page.locator(`a[href="/blog/${VISIBLE.slug}/"]`);
    const published = page.locator(`a[href="${PUBLISHED_ROUTE}"]`);
    await expect(published).toHaveCount(1);
    await expect(published).not.toHaveClass(/outline-fuchsia-500/);
    // An outline is painted outside the box; both cards span the same
    // width and the draft adds no margin of its own.
    const [d, p] = await Promise.all([draft.boundingBox(), published.boundingBox()]);
    expect(d?.width).toBe(p?.width);
    expect(d?.x).toBe(p?.x);
  });
});

test.describe('a draft with hidden: true under astro dev', () => {
  test('has no route', async ({ request }) => {
    const response = await request.get(`/blog/${HIDDEN.slug}/`);
    expect(response.status()).toBe(404);
  });

  test('is not listed in the archive', async ({ page }) => {
    await page.goto('/blog/');
    await expect(page.locator(`a[href="/blog/${HIDDEN.slug}/"]`)).toHaveCount(0);
  });

  test('has no tag page', async ({ request }) => {
    const response = await request.get(`/tags/${HIDDEN.tag}/`);
    expect(response.status()).toBe(404);
  });

  test('is not in the RSS feed', async ({ request }) => {
    const rss = await (await request.get('/rss.xml')).text();
    expect(rss).not.toContain(`/blog/${HIDDEN.slug}/`);
  });
});
