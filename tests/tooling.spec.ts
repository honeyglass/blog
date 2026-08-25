import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { newRoutes, routesFromSitemap } from '../scripts/lib/routes.mjs';

/**
 * Guards our own test tooling, not the site. No browser, no server.
 *
 * 1. scripts/lib/routes.mjs - how `pnpm run test:watch` notices that a draft
 *    was published: it diffs the sitemap routes across a build and offers to
 *    write the missing baselines. If the diff went blind, publishing would
 *    silently leave both suites without a baseline for the new pages.
 *
 * 2. playwright.config.ts - the `BASE_URL` override the watcher uses to point
 *    Playwright at a preview on another port while it writes screenshot
 *    baselines. If the config stopped honouring it, those baselines would be
 *    taken from the dev server (toolbar, unminified markup) and fail the very
 *    next ordinary run.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function sitemap(...locs: string[]): string {
    return `<?xml version="1.0" encoding="UTF-8"?><urlset>${locs
        .map((loc) => `<url><loc>${loc}</loc></url>`)
        .join('')}</urlset>`;
}

test.describe('scripts/lib/routes.mjs', () => {
    let dist: string;

    test.beforeEach(() => {
        dist = mkdtempSync(join(tmpdir(), 'honey-glass-dist-'));
    });

    test.afterEach(() => {
        rmSync(dist, { recursive: true, force: true });
    });

    test('reads the pathnames out of every sitemap-N.xml', () => {
        writeFileSync(
            join(dist, 'sitemap-0.xml'),
            sitemap('https://honey.glass/', 'https://honey.glass/blog/')
        );
        writeFileSync(join(dist, 'sitemap-1.xml'), sitemap('https://honey.glass/tags/never/'));
        // Neither the index nor stray XML counts as a sitemap page list.
        writeFileSync(
            join(dist, 'sitemap-index.xml'),
            sitemap('https://honey.glass/sitemap-0.xml')
        );
        writeFileSync(join(dist, 'other.xml'), sitemap('https://honey.glass/nope/'));

        expect([...routesFromSitemap(dist)].sort()).toEqual(['/', '/blog/', '/tags/never/']);
    });

    test('returns an empty set when dist/ does not exist', () => {
        expect(routesFromSitemap(join(dist, 'missing'))).toEqual(new Set());
    });

    test('returns an empty set when there is no sitemap', () => {
        mkdirSync(join(dist, 'blog'));
        expect(routesFromSitemap(dist)).toEqual(new Set());
    });

    test('newRoutes reports what a published draft adds, and only that', () => {
        const before = new Set(['/', '/blog/', '/tags/never/']);
        const after = new Set([
            '/',
            '/blog/',
            '/tags/never/',
            '/blog/code-is-cheap-engineering-is-not/',
            '/tags/ai/'
        ]);
        expect(newRoutes(before, after)).toEqual([
            '/blog/code-is-cheap-engineering-is-not/',
            '/tags/ai/'
        ]);
        // A removed route is not "new", and an unchanged sitemap yields nothing.
        expect(newRoutes(after, before)).toEqual([]);
        expect(newRoutes(after, after)).toEqual([]);
    });
});

test.describe('playwright.config.ts', () => {
    /**
     * The config is evaluated in a fresh Node process: this worker has already
     * loaded it once with the default URL, and ESM modules are not re-evaluated.
     * Node 24 strips the TypeScript types itself.
     */
    function configWith(env: NodeJS.ProcessEnv): { baseURL: string; webServerUrl: string } {
        const script =
            "import config from './playwright.config.ts';" +
            'console.log(JSON.stringify({ baseURL: config.use?.baseURL, webServerUrl: config.webServer?.url }));';
        const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            cwd: repoRoot,
            env: { ...process.env, BASE_URL: undefined, ...env },
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        });
        return JSON.parse(stdout.trim().split('\n').pop()!);
    }

    test('defaults to the preview port', () => {
        expect(configWith({})).toEqual({
            baseURL: 'http://localhost:4321/',
            webServerUrl: 'http://localhost:4321/'
        });
    });

    test('follows BASE_URL for both the tests and the server check', () => {
        expect(configWith({ BASE_URL: 'http://localhost:4322/' })).toEqual({
            baseURL: 'http://localhost:4322/',
            webServerUrl: 'http://localhost:4322/'
        });
    });
});
