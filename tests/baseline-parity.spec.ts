import { existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { publicRoutes, routeName } from './routes';

/**
 * Guards the two halves of the screenshot baselines against each other.
 *
 * Playwright stores a separate baseline per platform (`snapshotSuffix` defaults
 * to process.platform), so `-darwin` is only ever read on your machine and
 * `-linux` only ever on CI. That split is invisible in a green local run: you
 * can update the darwin baselines, see all tests pass, push - and CI still goes
 * red because its own baselines were never touched.
 *
 * These two tests make that state visible locally, at the moment it happens.
 */

const snapshotDir = fileURLToPath(new URL('./visual.spec.ts-snapshots/', import.meta.url));
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const PLATFORMS = ['darwin', 'linux'] as const;

function baselineNames(): string[] {
    return publicRoutes().flatMap((path) => {
        const name = routeName(path);
        return PLATFORMS.flatMap((platform) => [
            `${name}-visual-${platform}.png`,
            `${name}-dark-visual-${platform}.png`
        ]);
    });
}

test('every route has a baseline for both platforms', () => {
    const missing = baselineNames().filter((file) => !existsSync(snapshotDir + file));

    expect(
        missing,
        [
            `${missing.length} baseline(s) are missing - the runner that reads them is blind:`,
            ...missing.map((f) => `  ${f}`),
            '',
            'Missing *-linux.png means CI will fail on these routes.',
            'Accept the current rendering:',
            '  1. locally:  pnpm run test:visual:update',
            '  2. for CI:   push the branch, then run the "Update visual baselines"',
            '               workflow (Actions tab) on that branch',
            '  3. merge the pull request it opens'
        ].join('\n')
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
    const expectedAria = new Set(publicRoutes().map((path) => `${routeName(path)}.aria.yml`));
    const expectedShots = new Set(baselineNames());

    const orphans = [
        ...readdirSync(ariaDir)
            .filter((f) => f.endsWith('.aria.yml') && !expectedAria.has(f))
            .map((f) => `tests/expect-contents/${f}`),
        ...readdirSync(snapshotDir)
            .filter((f) => f.endsWith('.png') && !expectedShots.has(f))
            .map((f) => `tests/visual.spec.ts-snapshots/${f}`)
    ];

    expect(
        orphans,
        [
            `${orphans.length} baseline(s) belong to no route in dist/sitemap-*.xml:`,
            ...orphans.map((f) => `  ${f}`),
            '',
            'An article moved back to src/drafts/, or a page or tag was removed.',
            'If that was intended, delete the files above; if not, run `pnpm run build`',
            'and check why the route is gone.'
        ].join('\n')
    ).toEqual([]);
});

test('darwin and linux baselines were updated together', () => {
    let porcelain: string;
    try {
        porcelain = execFileSync(
            'git',
            ['status', '--porcelain', '--', 'tests/visual.spec.ts-snapshots/'],
            { cwd: repoRoot, encoding: 'utf8' }
        );
    } catch {
        test.skip(true, 'not a git working tree');
        return;
    }

    const touched = porcelain
        .split('\n')
        .map((line) => line.slice(3).trim())
        .filter(Boolean);
    const darwin = touched.filter((f) => f.includes('-darwin.png'));
    const linux = touched.filter((f) => f.includes('-linux.png'));

    /* Only the one-sided case is a problem: darwin moved, linux stayed behind. */
    expect(
        linux.length === 0 ? darwin : [],
        [
            `${darwin.length} darwin baseline(s) changed while no linux baseline did.`,
            'Your local run is green, CI will still be red - it reads the linux half:',
            ...darwin
                .slice(0, 10)
                .map((f) => `  ${f.replace('tests/visual.spec.ts-snapshots/', '')}`),
            darwin.length > 10 ? `  … and ${darwin.length - 10} more` : '',
            '',
            'Push the branch, run the "Update visual baselines" workflow (Actions tab)',
            'on it, and merge the pull request it opens. Then both halves agree again.'
        ]
            .filter(Boolean)
            .join('\n')
    ).toEqual([]);
});
