import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { binOf } from '../scripts/lib/bin.ts';
import { routesFromSitemap } from '../scripts/lib/routes.ts';
import { projectCopy } from './project-copy.ts';
import { publicRoutes } from './routes';
import { slugify } from '../src/utils/common-utils';

/**
 * Drafts must never reach the production build.
 *
 * `src/drafts/` is part of the blog collection under `astro dev` only (see
 * src/content.config.ts). This suite runs against the preview of dist/ like
 * every other suite and checks, for each file that is currently in
 * `src/drafts/`, that nothing of it made it into the build: no route, no
 * sitemap entry, no card in the archive, no RSS item, and no tag page that
 * only a draft would justify.
 *
 * The files are read at test time, so the suite covers whatever is in the
 * folder right now; with no draft there, those checks have nothing to run.
 * Drafts are never committed, so on CI there is none; the last test builds a
 * copy of the project with a draft of its own, so the exclusion is proven there
 * too.
 *
 * The dev half of the contract - drafts *are* listed under `astro dev` - is
 * drafts.dev.spec.ts.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const draftsDir = `${repoRoot}src/drafts`;
const blogDir = `${repoRoot}src/content/blog`;

type Draft = { file: string; slug: string; tags: string[] };

/** Same file filter as the collection: `**\/[^_]*.{md,mdx}`. */
function collectionFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^[^_].*\.mdx?$/.test(f));
}

/**
 * Minimal frontmatter reader for the one field this suite needs. Handles the
 * two YAML list forms used in this repository:
 *   tags:            tags: [a, b]
 *     - a
 */
function frontmatterTags(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return [];
  const inline = match[1].match(/^tags:\s*\[([^\]]*)\]/m);
  if (inline) {
    return inline[1]
      .split(',')
      .map(t => t.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }
  const block = match[1].match(/^tags:\s*\r?\n((?:[ \t]+-[^\n]*\r?\n?)+)/m);
  if (!block) return [];
  return block[1]
    .split(/\r?\n/)
    .map(line =>
      line
        .replace(/^[ \t]+-\s*/, '')
        .trim()
        .replace(/^['"]|['"]$/g, ''),
    )
    .filter(Boolean);
}

const drafts: Draft[] = collectionFiles(draftsDir).map(file => ({
  file,
  slug: file.replace(/\.mdx?$/, ''),
  tags: frontmatterTags(`${draftsDir}/${file}`),
}));

const publishedTags = new Set(
  collectionFiles(blogDir)
    .flatMap(file => frontmatterTags(`${blogDir}/${file}`))
    .map(slugify),
);

const routes = new Set(publicRoutes());

test.describe('drafts stay out of the build', () => {
  for (const draft of drafts) {
    test.describe(`${draft.file}`, () => {
      const route = `/blog/${draft.slug}/`;

      test('has no route', async ({ request }) => {
        const response = await request.get(route);
        expect(response.status()).toBe(404);
      });

      test('is not in the sitemap', () => {
        expect(routes.has(route)).toBe(false);
      });

      test('is not linked from the archive', async ({ page }) => {
        await page.goto('/blog/');
        await expect(page.locator(`a[href="${route}"]`)).toHaveCount(0);
      });

      test('is not in the RSS feed', async ({ request }) => {
        const rss = await (await request.get('/rss.xml')).text();
        expect(rss).not.toContain(route);
      });

      test('adds no tag page of its own', () => {
        const draftOnly = draft.tags.map(slugify).filter(t => !publishedTags.has(t));
        for (const tag of draftOnly) {
          expect(routes.has(`/tags/${tag}/`), `/tags/${tag}/ exists`).toBe(false);
        }
      });
    });
  }
});

test('dist/ contains no draft directory', () => {
  const built = existsSync(`${repoRoot}dist/blog`) ? readdirSync(`${repoRoot}dist/blog`) : [];
  for (const draft of drafts) {
    expect(built, `dist/blog/${draft.slug}`).not.toContain(draft.slug);
  }
});

/**
 * A draft present at build time, on CI too: a copy of the project under test-results/
 * (tests/project-copy.ts) gets a draft of its own and builds itself, and nothing of the
 * draft may reach that build. The site's dist/ and src/drafts/ are not touched, and Vite's
 * watcher ignores test-results/, so a dev server of drafts-dev running meanwhile sees
 * nothing of it.
 */
test('a draft present at build time reaches nothing of the build', () => {
  test.setTimeout(120_000);
  const slug = 'e2e-build-draft';
  const tag = 'e2e-build-tag';
  const route = `/blog/${slug}/`;
  const copy = projectCopy('drafts-build', [
    'astro.config.mjs',
    'package.json',
    'tsconfig.json',
    'public',
    'src',
  ]);
  try {
    writeFileSync(
      join(copy, 'src/drafts', `${slug}.md`),
      `---\ntitle: 'E2E build draft'\npublishDate: 'January 01 2000'\ntags: [${tag}]\n---\n\nFixture body.\n`,
    );
    const build = spawnSync(process.execPath, [binOf('astro', 'astro'), 'build', '--silent'], {
      cwd: copy,
      encoding: 'utf8',
      // A blocking child stops the worker's event loop, so the test's timeout cannot end it:
      // the build gets its own bound, below the test's.
      timeout: 100_000,
    });
    expect(build.status, `${build.error?.message ?? ''}${build.stdout}${build.stderr}`).toBe(0);

    const dist = join(copy, 'dist');
    const routes = routesFromSitemap(dist);
    expect(routes.size, 'the copy built the published pages').toBeGreaterThan(0);
    expect(routes.has(route), 'sitemap').toBe(false);
    expect(existsSync(join(dist, 'blog', slug)), `dist/blog/${slug}`).toBe(false);
    expect(readFileSync(join(dist, 'blog/index.html'), 'utf8'), 'archive').not.toContain(
      `href="${route}"`,
    );
    expect(readFileSync(join(dist, 'rss.xml'), 'utf8'), 'RSS').not.toContain(route);
    expect(existsSync(join(dist, 'tags', tag)), `dist/tags/${tag}`).toBe(false);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
