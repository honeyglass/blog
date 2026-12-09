import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { test as base, expect } from '@playwright/test';
import { binOf } from '../scripts/lib/bin.ts';

/**
 * Drafts are visible under `astro dev` - and only there.
 *
 * The build half of the contract lives in drafts.build.spec.ts. This half needs
 * a real dev server, because `astro build` never reads `src/drafts/` and the
 * preview of dist/ therefore cannot show what the folder does. The suite starts
 * its own `astro dev` on the project's baseURL (playwright.config.ts, which
 * picks a free port for each run and lets the browser reach it) with
 * `--ignore-lock`: that runs in the foreground, writes no lock file and neither
 * sees nor disturbs a dev server you have running yourself. It is stopped when
 * the worker ends.
 *
 * Two fixture articles are written into `src/drafts/` for the duration of the
 * run and removed afterwards. Their names are gitignored (`src/drafts/e2e-*`),
 * so a crashed run cannot commit them by accident.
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

async function startDevServer(url: string): Promise<ChildProcess> {
  const port = new URL(url).port;
  const child = spawn(
    process.execPath,
    [binOf('astro', 'astro'), 'dev', '--ignore-lock', '--port', port],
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
    // The server counts only once its own "Local" line names the port:
    // Vite moves to the next free port when the port is taken, and the tests
    // would then hit whatever answers on the port instead. Fail loudly. Astro
    // also echoes the URL of any other dev server it finds running, but never
    // on a "Local" line. Astro colours the URL, so the colours go first.
    const local = stripVTControlCharacters(output).match(/Local\s+https?:\/\/localhost:(\d+)/);
    if (local && local[1] !== port) {
      child.kill();
      throw new Error(`Port ${port} is taken; astro dev moved to ${local[1]}.`);
    }
    if (local) {
      try {
        const response = await fetch(new URL('blog/', url));
        if (response.ok) return child;
      } catch {
        /* not up yet */
      }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  child.kill();
  throw new Error(`astro dev did not answer on ${url} within 60s:\n${output}`);
}

const test = base.extend<object, { devServer: ChildProcess }>({
  devServer: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      writeFixtures();
      let child: ChildProcess | undefined;
      try {
        child = await startDevServer(workerInfo.project.use.baseURL!);
        await use(child);
      } finally {
        child?.kill();
        removeFixtures();
      }
    },
    // `auto`: the server is up before any test in this file runs, without
    // every test having to name the fixture.
    { scope: 'worker', auto: true, timeout: 90_000 },
  ],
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
