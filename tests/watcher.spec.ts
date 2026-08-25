import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

/**
 * The publish flow of `pnpm run test:watch`, end to end.
 *
 * Publishing an article is moving its file from src/drafts/ to
 * src/content/blog/. While the watcher runs, that must lead to:
 *   1. a rebuild, and the article plus its tag pages showing up as new routes
 *   2. the prompt "Update content and visual baselines for them now?"
 *   3. on `y`: a preview of dist/ on its own port and both suites writing the
 *      missing baselines for exactly those routes
 *
 * All of that happens in a throwaway copy of the project under test-results/.
 * The watcher builds, serves and writes baselines there, so the real dist/,
 * the real baselines and the other suites that run at the same time against
 * port 4321 are untouched. The copy is removed at the end of the test.
 *
 * The article and its image come from tests/fixtures/watcher/. Nothing in
 * src/ is used as a fixture, so the test does not depend on what is currently
 * being written.
 *
 * The watcher is driven through two environment variables it exposes for this
 * purpose: WATCH_TESTS_PREVIEW_PORT moves its preview away from 4322 (where a
 * watcher you have open would put it) and WATCH_TESTS_ASSUME_TTY lets it ask
 * the question although stdin is a pipe.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const fixtures = `${repoRoot}tests/fixtures/watcher`;

const ARTICLE = 'e2e-published-draft';
const TAG = 'e2e-watcher';
const PREVIEW_PORT = 4324;

/** What the copy needs to build, test and serve like the real project. */
const COPIED = [
    'astro.config.mjs',
    'package.json',
    'playwright.config.ts',
    'tsconfig.json',
    'public',
    'scripts',
    'src',
    'tests'
];
/** Generated output and the real drafts - neither belongs in the copy. */
const SKIPPED =
    /[\\/](test-results|playwright-report|\.DS_Store)$|[\\/]src[\\/]drafts[\\/][^\\/]+$/;

/**
 * The copy lives inside the repository, under the gitignored test-results/,
 * so `node_modules` is found by walking up the tree. A symlinked node_modules
 * in a temp directory does not work: Vite resolves through the link to the
 * real path while Astro's compiler keys its cache by the path under the copy,
 * and the build fails on the first virtual module.
 */
function makeProjectCopy(): string {
    mkdirSync(join(repoRoot, 'test-results'), { recursive: true });
    const copy = mkdtempSync(join(repoRoot, 'test-results', 'watcher-copy-'));
    for (const entry of COPIED) {
        cpSync(join(repoRoot, entry), join(copy, entry), {
            recursive: true,
            filter: (src) => !SKIPPED.test(src)
        });
    }
    mkdirSync(join(copy, 'src/drafts'), { recursive: true });
    // The article starts as a draft; its image is a public asset.
    cpSync(join(fixtures, `${ARTICLE}.md`), join(copy, 'src/drafts', `${ARTICLE}.md`));
    cpSync(join(fixtures, 'e2e-image.png'), join(copy, 'public/e2e-image.png'));
    return copy;
}

function publish(copy: string) {
    renameSync(
        join(copy, 'src/drafts', `${ARTICLE}.md`),
        join(copy, 'src/content/blog', `${ARTICLE}.md`)
    );
}

type Watcher = {
    child: ChildProcess;
    output: () => string;
    waitFor: (re: RegExp, ms: number) => Promise<void>;
};

function startWatcher(copy: string, { assumeTty }: { assumeTty: boolean }): Watcher {
    const child = spawn(process.execPath, ['scripts/watch-tests.mjs'], {
        cwd: copy,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
            ...process.env,
            WATCH_TESTS_PREVIEW_PORT: String(PREVIEW_PORT),
            WATCH_TESTS_ASSUME_TTY: assumeTty ? '1' : undefined,
            // The watcher's children (astro, playwright) must not see CI, or
            // Playwright would refuse to write baselines and the watcher would
            // print a hint instead of asking.
            CI: undefined,
            FORCE_COLOR: '0'
        }
    });
    let text = '';
    child.stdout?.on('data', (d) => (text += d));
    child.stderr?.on('data', (d) => (text += d));
    return {
        child,
        output: () => text,
        waitFor: (re, ms) =>
            new Promise((resolve, reject) => {
                const started = Date.now();
                const tick = () => {
                    if (re.test(text)) return resolve();
                    if (child.exitCode !== null) {
                        return reject(new Error(`watcher exited with ${child.exitCode}:\n${text}`));
                    }
                    if (Date.now() - started > ms) {
                        return reject(new Error(`timed out waiting for ${re}:\n${text}`));
                    }
                    setTimeout(tick, 250);
                };
                tick();
            })
    };
}

function cleanUp(copy: string, watcher?: Watcher) {
    watcher?.child.kill();
    try {
        // The watcher stops its own preview after accepting; this catches an
        // aborted run. The lock file is per project root, so this can only
        // ever stop the copy's preview.
        execFileSync('npx', ['astro', 'preview', 'stop'], { cwd: copy, stdio: 'ignore' });
    } catch {
        /* nothing was running */
    }
    rmSync(copy, { recursive: true, force: true });
}

const IDLE = /watching src\/ and tests\//;
const PROMPT = /Update content and visual baselines for them now\? \[y\/N\]/;

test('publishing a draft: new routes are noticed, prompted for, and baselined on y', async () => {
    // Build (~2s) and content run (~20s), the same again after the move, then
    // the accept run: content + visual against a preview (~50s).
    test.setTimeout(300_000);

    const copy = makeProjectCopy();
    let watcher: Watcher | undefined;
    try {
        watcher = startWatcher(copy, { assumeTty: true });

        // 1. The first cycle only records the route list; wait for it to settle.
        await watcher.waitFor(IDLE, 120_000);
        expect(watcher.output()).not.toMatch(/new route/);

        // 2. Publish.
        publish(copy);

        // 3. The watcher rebuilds, diffs the sitemap and asks.
        await watcher.waitFor(PROMPT, 120_000);
        const noticed = watcher.output();
        expect(noticed).toMatch(/2 new routes in the sitemap/);
        expect(noticed).toContain(`/blog/${ARTICLE}/`);
        expect(noticed).toContain(`/tags/${TAG}/`);

        // 4. Say yes; both suites run against the watcher's own preview.
        watcher.child.stdin?.write('y\n');
        await watcher.waitFor(/baselines updated|update run reported failures/, 150_000);
        const accepted = watcher.output();
        expect(accepted).toContain(`updating baselines against http://localhost:${PREVIEW_PORT}`);
        expect(accepted).toMatch(/✓ baselines updated/);

        // 5. The new routes got baselines - in the copy, never here.
        const aria = join(copy, 'tests/expect-contents');
        const shots = join(copy, 'tests/visual.spec.ts-snapshots');
        for (const name of [`blog-${ARTICLE}`, `tags-${TAG}`]) {
            expect(existsSync(join(aria, `${name}.aria.yml`)), `${name}.aria.yml`).toBe(true);
            for (const variant of ['', '-dark']) {
                const png = `${name}${variant}-visual-${process.platform}.png`;
                expect(existsSync(join(shots, png)), png).toBe(true);
            }
        }
        expect(
            existsSync(join(repoRoot, 'tests/expect-contents', `blog-${ARTICLE}.aria.yml`))
        ).toBe(false);
    } finally {
        cleanUp(copy, watcher);
    }
});

test('without a terminal the watcher prints the commands instead of asking', async () => {
    test.setTimeout(200_000);

    const copy = makeProjectCopy();
    let watcher: Watcher | undefined;
    try {
        watcher = startWatcher(copy, { assumeTty: false });
        await watcher.waitFor(IDLE, 120_000);
        publish(copy);
        await watcher.waitFor(
            /Accept with: pnpm run test:content:update && pnpm run test:visual:update/,
            120_000
        );
        expect(watcher.output()).toMatch(/2 new routes in the sitemap/);
        expect(watcher.output()).not.toContain('[y/N]');
    } finally {
        cleanUp(copy, watcher);
    }
});
