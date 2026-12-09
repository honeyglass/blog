import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { publicRoutes, routeName } from './routes';

/**
 * Guards the baselines against the routes: every route has its two
 * screenshots, and no screenshot or aria baseline outlives its route.
 *
 * The screenshots are made in the Playwright image (scripts/browser-server.ts),
 * so there is one set, named `-linux` by playwright.config.ts.
 */

const snapshotDir = fileURLToPath(new URL('./visual.spec.ts-snapshots/', import.meta.url));

function baselineNames(): string[] {
  return publicRoutes().flatMap(path => {
    const name = routeName(path);
    return [`${name}-visual-linux.png`, `${name}-dark-visual-linux.png`];
  });
}

test('every route has a screenshot baseline', () => {
  const missing = baselineNames().filter(file => !existsSync(snapshotDir + file));

  expect(
    missing,
    [
      `${missing.length} baseline(s) are missing - the visual tests are blind on these routes:`,
      ...missing.map(f => `  ${f}`),
      '',
      'Accept the current rendering: pnpm run test:visual:update',
    ].join('\n'),
  ).toEqual([]);
});

/**
 * The reverse direction: a baseline whose route no longer exists. That is what
 * an article leaves behind when it moves back from src/content/blog/ to
 * src/drafts/, or when a page or tag is removed. Nothing reads such a file
 * again, so nothing else would ever notice it - it would just sit in the repo
 * as a stale expectation.
 */
test('no baseline without a route', () => {
  const ariaDir = fileURLToPath(new URL('./expect-contents/', import.meta.url));
  const expectedAria = new Set(publicRoutes().map(path => `${routeName(path)}.aria.yml`));
  const expectedShots = new Set(baselineNames());

  const orphans = [
    ...readdirSync(ariaDir)
      .filter(f => f.endsWith('.aria.yml') && !expectedAria.has(f))
      .map(f => `tests/expect-contents/${f}`),
    ...readdirSync(snapshotDir)
      .filter(f => f.endsWith('.png') && !expectedShots.has(f))
      .map(f => `tests/visual.spec.ts-snapshots/${f}`),
  ];

  expect(
    orphans,
    [
      `${orphans.length} baseline(s) belong to no route in dist/sitemap-*.xml:`,
      ...orphans.map(f => `  ${f}`),
      '',
      'An article moved back to src/drafts/, or a page or tag was removed.',
      'If that was intended, delete the files above; if not, run `pnpm run build`',
      'and check why the route is gone.',
    ].join('\n'),
  ).toEqual([]);
});
