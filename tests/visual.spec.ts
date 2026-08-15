import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

/**
 * Visual regression tests: every public route is compared against a
 * committed baseline screenshot (see visual.spec.ts-snapshots/).
 *
 * The routes are read from the sitemap that @astrojs/sitemap emits into
 * dist/ on every build, so new pages are covered automatically.
 *
 * Update baselines after an intentional design/content change:
 *   macOS:  pnpm run build && npx playwright test --project=visual --update-snapshots
 *   linux (CI): run the "Update visual baselines" GitHub workflow and merge
 *   the pull request it opens.
 *
 * Webfonts are replayed from tests/fixtures/google-fonts.har so the tests
 * never depend on the Google Fonts CDN. Refresh the fixture when the font
 * setup changes:
 *   UPDATE_FONTS_HAR=1 npx playwright test --project=visual --workers=1
 */

const distDir = fileURLToPath(new URL('../dist', import.meta.url));

function publicRoutes(): string[] {
    let sitemapFiles: string[];
    try {
        sitemapFiles = readdirSync(distDir).filter((f) => /^sitemap-\d+\.xml$/.test(f));
    } catch {
        throw new Error('dist/ not found - run `pnpm run build` before the visual tests.');
    }
    const routes = sitemapFiles
        .flatMap((file) => [
            ...readFileSync(`${distDir}/${file}`, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)
        ])
        .map(([, loc]) => new URL(loc).pathname);
    if (routes.length === 0) {
        throw new Error(
            'No routes found in dist/sitemap-*.xml - is the sitemap integration enabled?'
        );
    }
    return [...new Set(routes)].sort();
}

for (const path of publicRoutes()) {
    const name = path === '/' ? 'home' : path.replace(/^\/|\/$/g, '').replaceAll('/', '-');
    for (const theme of ['light', 'dark'] as const) {
        test(`visual ${theme}: ${path}`, async ({ page }) => {
            if (theme === 'dark') {
                // The site's inline head script adds `html.dark` when
                // localStorage.theme === 'dark'; seed it before navigation.
                await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
            }
            await page.routeFromHAR(
                new URL('./fixtures/google-fonts.har', import.meta.url).pathname,
                {
                    url: /fonts\.(googleapis|gstatic)\.com/,
                    update: !!process.env.UPDATE_FONTS_HAR
                }
            );
            await page.goto(path);
            // `document.fonts.ready` alone is not enough: Chromium starts
            // webfont downloads lazily, so under load a screenshot can be
            // taken while the fallback font is still rendered. Request the
            // families explicitly and wait for them.
            await page.evaluate(async () => {
                const probes = [
                    '1em Inter',
                    '1em Newsreader',
                    'italic 1em Newsreader',
                    '500 1em Newsreader'
                ];
                await Promise.all(probes.map((font) => document.fonts.load(font)));
                await document.fonts.ready;
            });
            await expect(page).toHaveScreenshot(
                theme === 'dark' ? `${name}-dark.png` : `${name}.png`,
                {
                    fullPage: true,
                    // Long article pages need multiple capture+compare rounds to
                    // stabilize, which does not fit the default 5s expect timeout.
                    timeout: 30_000,
                    // Third-party giscus comments change whenever someone comments;
                    // mask them so only our own layout is compared.
                    mask: [page.locator('.giscus')]
                }
            );
        });
    }
}
