import { test, expect } from '@playwright/test';
import { publicRoutes, routeName } from './routes';

/**
 * Visual regression tests: every public route is compared against a
 * committed baseline screenshot (see visual.spec.ts-snapshots/).
 *
 * The routes are read from the sitemap that @astrojs/sitemap emits into
 * dist/ on every build, so new pages are covered automatically.
 *
 * The screenshots are made by the browser in the Playwright image, locally
 * and on CI alike (scripts/browser-server.ts), so there is one set of
 * baselines:
 *   pnpm run test:visual           compare
 *   pnpm run test:visual:update    accept an intentional change
 *
 * Every HTTP(S) request the page or its workers make goes through the route
 * below: the preview's origin passes, every other origin is aborted (Google
 * Tag Manager, the cookie banner from cdn.jsdelivr.net), so a third party can
 * neither slow a run down nor change a screenshot. The route does not see
 * WebSockets or the later hops of a redirect (SECURITY.md). The webfonts are
 * served by the site itself.
 */

/*
 * The baselines are named -linux (playwright.config.ts) and must come from the
 * browser in the image. A browser on a Mac reports MacIntel whatever endpoint
 * carries it, and Playwright does not override navigator.platform. A Linux
 * browser outside the image is not told apart (SECURITY.md).
 */
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  const platform = await page.evaluate(() => navigator.platform);
  await page.close();
  if (!platform.startsWith('Linux')) {
    throw new Error(
      `The screenshots are made in the Playwright image only, and this browser runs on ${platform}: run \`pnpm run test:visual\`.`,
    );
  }
});

test.beforeEach(async ({ context, baseURL }) => {
  const preview = new URL(baseURL!).origin;
  await context.route('**', route =>
    new URL(route.request().url()).origin === preview ? route.continue() : route.abort(),
  );
});

/*
 * The browser's container has no network (scripts/browser-server.ts): the
 * preview answers through Playwright's exposeNetwork tunnel, and nothing else
 * does, neither the internet nor the Docker host. A context of its own, so the
 * request filter above does not decide.
 */
test('the browser reaches the preview and no network', async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseURL!);
  const { port } = new URL(baseURL!);
  const outside = [
    'https://example.com/',
    // colima's name for the Mac, whose loopback holds the preview
    `http://host.lima.internal:${port}/`,
    // Docker's bridge gateway, the colima VM or the CI runner
    `http://172.17.0.1:${port}/`,
  ];
  const reached = await page.evaluate(
    urls =>
      Promise.all(
        urls.map(url =>
          fetch(url, { mode: 'no-cors' }).then(
            () => url,
            () => null,
          ),
        ),
      ),
    outside,
  );
  await context.close();
  expect(reached.filter(Boolean)).toEqual([]);
});

for (const path of publicRoutes()) {
  const name = routeName(path);
  for (const theme of ['light', 'dark'] as const) {
    test(`visual ${theme}: ${path}`, async ({ page }) => {
      if (theme === 'dark') {
        // The site's inline head script adds `html.dark` when
        // localStorage.theme === 'dark'; seed it before navigation.
        await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
      }
      await page.goto(path);
      // `document.fonts.ready` alone is not enough: Chromium starts
      // webfont downloads lazily, so under load a screenshot can be
      // taken while the fallback font is still rendered. Request the
      // families explicitly and wait for them.
      await page.evaluate(async () => {
        const probes = [
          '1em "Inter Variable"',
          '1em "Newsreader Variable"',
          'italic 1em "Newsreader Variable"',
          '500 1em "Newsreader Variable"',
        ];
        await Promise.all(probes.map(font => document.fonts.load(font)));
        await document.fonts.ready;
      });
      await expect(page).toHaveScreenshot(theme === 'dark' ? `${name}-dark.png` : `${name}.png`, {
        fullPage: true,
        // Long article pages need multiple capture+compare rounds to
        // stabilize, which does not fit the default 5s expect timeout.
        // 60s, not 30s: the longest article is ~23_000px tall and its
        // height still settles across rounds. 30s held when the visual
        // project ran alone but timed out whenever content ran next to
        // it. The ceiling costs nothing on a page that settles fast.
        timeout: 60_000,
      });
    });
  }
}
