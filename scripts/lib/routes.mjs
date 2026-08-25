import { readdirSync, readFileSync } from 'node:fs';

/**
 * Route discovery for scripts/watch-tests.mjs, kept free of side effects so
 * tests/tooling.spec.ts can exercise it against a temporary dist/.
 *
 * Reads the same files the test suites read (tests/routes.ts), so what the
 * watcher diffs is exactly what the suites would test.
 */

/**
 * Pathnames of every <loc> in dist/sitemap-*.xml, as a Set.
 * An unreadable dist/ yields an empty Set - the first build fills it in.
 */
export function routesFromSitemap(distDir) {
    try {
        return new Set(
            readdirSync(distDir)
                .filter((f) => /^sitemap-\d+\.xml$/.test(f))
                .flatMap((file) => [
                    ...readFileSync(`${distDir}/${file}`, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)
                ])
                .map(([, loc]) => new URL(loc).pathname)
        );
    } catch {
        return new Set();
    }
}

/**
 * Routes in `current` that were not in `known`, sorted. This is what a
 * published draft or a brand new page looks like to the watcher: a route
 * with no baseline in either suite yet.
 */
export function newRoutes(known, current) {
    return [...current].filter((route) => !known.has(route)).sort();
}
