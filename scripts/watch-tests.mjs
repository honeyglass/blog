#!/usr/bin/env node
/**
 * Watches src/ and tests/ and re-runs the content snapshot tests on every
 * change, so a broken accessibility tree shows up while you are still editing.
 *
 * Run it next to the dev server, in a second terminal:
 *   Terminal 1:  pnpm run dev
 *   Terminal 2:  pnpm run test:watch
 *
 * Playwright reuses a server that already listens on 4321
 * (`reuseExistingServer` in playwright.config.ts), so the tests hit the dev
 * server directly - no preview build needed to see a change. It falls back to
 * starting `astro preview` itself when no dev server is running.
 *
 * A change under src/ always triggers `astro build` first: the test list is
 * derived from dist/ (sitemap + the links in the rendered index pages), so
 * without it a brand new post or route would never get a test. The build costs
 * ~1.5s, which is cheap enough to not bother distinguishing cases.
 *
 * Missing baselines are written (--update-snapshots=missing), exactly like
 * `pnpm run build` does. That run still reports red, so a generated
 * expectation never slips in unnoticed - re-save to see it green.
 *
 * PUBLISHING A DRAFT is the one case that needs more than the content tests.
 * Moving a file from src/drafts/ to src/content/blog/ adds the article and its
 * tag pages to the sitemap in one go, which leaves both suites without a
 * baseline for them. The watcher notices that by diffing the route list across
 * the build (scripts/lib/routes.mjs) and offers to accept content *and*
 * screenshot baselines at once - see acceptBaselines() for why that runs
 * against a preview instead of the dev server.
 */

import { watch } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { newRoutes as diffRoutes, routesFromSitemap } from './lib/routes.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const distDir = `${root}dist`;

const WATCHED = ['src', 'tests'];
/** Generated output - watching it would make the watcher retrigger itself. */
const IGNORED =
    /(^|[\\/])(expect-contents|visual\.spec\.ts-snapshots|fixtures|node_modules)([\\/]|$)/;
const RELEVANT = /\.(astro|ts|tsx|mjs|js|mdx|md|css|json)$/;
const DEBOUNCE_MS = 300;
/**
 * Away from 4321 so the dev server and the preview can run side by side.
 * tests/watcher.spec.ts moves it once more so its own run cannot collide with
 * a watcher you have open.
 */
const PREVIEW_PORT = Number(process.env.WATCH_TESTS_PREVIEW_PORT) || 4322;
/**
 * The publish prompt only makes sense on a terminal; in a pipe or on CI the
 * watcher prints the commands instead. tests/watcher.spec.ts has no terminal
 * but does answer over stdin, so it lifts the check with this variable.
 */
const ASSUME_TTY = process.env.WATCH_TESTS_ASSUME_TTY === '1';

const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;

function run(command, args, env) {
    return new Promise((resolve) => {
        const child = spawn(command, args, {
            cwd: root,
            stdio: 'inherit',
            shell: false,
            env: { ...process.env, ...env }
        });
        child.on('close', (code) => resolve(code ?? 1));
        child.on('error', () => resolve(1));
    });
}

/**
 * Starts `astro preview` and returns its URL plus how to shut it down.
 *
 * The preview runs as a daemon, asked for explicitly with `--background`:
 * the spawned process prints the URL and exits while the server keeps
 * running, and only `astro preview stop` ends it. Without the flag Astro 7
 * daemonizes only when it detects an AI agent environment and otherwise
 * stays in the foreground, which left this function waiting for an exit
 * that never came. Astro allows a single background preview per project,
 * so when one is already up we attach to it and leave it alone instead of
 * taking someone else's server away.
 */
async function startPreview() {
    const output = await new Promise((resolve) => {
        const child = spawn(
            'npx',
            ['astro', 'preview', '--background', '--port', String(PREVIEW_PORT)],
            {
                cwd: root,
                stdio: ['ignore', 'pipe', 'pipe']
            }
        );
        let text = '';
        child.stdout.on('data', (d) => (text += d));
        child.stderr.on('data', (d) => (text += d));
        child.on('close', () => resolve(text));
        child.on('error', () => resolve(''));
    });

    const url = output.match(/http:\/\/localhost:\d+/)?.[0];
    if (!url) return null;

    /* "already running" means it is not ours to stop. */
    const ours = !/already running/i.test(output);
    for (let i = 0; i < 40; i++) {
        const reachable = await fetch(url).then(
            () => true,
            () => false
        );
        if (reachable)
            return { url, stop: () => (ours ? run('npx', ['astro', 'preview', 'stop']) : 0) };
        await new Promise((r) => setTimeout(r, 250));
    }
    if (ours) await run('npx', ['astro', 'preview', 'stop']);
    return null;
}

/**
 * Writes content and screenshot baselines for the current build.
 *
 * Both run against a preview rather than the dev server, because the dev
 * server renders the Astro dev toolbar and unminified markup. A screenshot
 * taken there and stored as a baseline would fail the very next ordinary run,
 * which compares against `astro preview` - and on CI.
 */
async function acceptBaselines() {
    const preview = await startPreview();
    if (!preview) {
        console.log(red('  could not start a preview server - baselines not updated'));
        return;
    }
    console.log(dim(`  updating baselines against ${preview.url}`));
    const env = { BASE_URL: `${preview.url}/` };
    let code = await run(
        'npx',
        [
            'playwright',
            'test',
            '--project=content',
            '--update-snapshots=changed',
            '--reporter=list'
        ],
        env
    );
    if (code === 0) {
        code = await run(
            'npx',
            [
                'playwright',
                'test',
                '--project=visual',
                '--update-snapshots=changed',
                '--reporter=list'
            ],
            env
        );
    }
    await preview.stop();
    console.log(
        code === 0
            ? green('✓ baselines updated - review the diff before committing')
            : red('✗ the update run reported failures - see above')
    );
}

let running = false;
/** Set when a change arrives mid-run, so we never miss the latest state. */
let queued = false;
let needsBuild = true;
let timer = null;
let knownRoutes = routesFromSitemap(distDir);
/** The first run only records the route list; without dist/ everything would look new. */
let firstCycle = true;

async function cycle() {
    if (running) {
        queued = true;
        return;
    }
    running = true;

    const build = needsBuild;
    needsBuild = false;

    const started = Date.now();
    console.log(`\n${bold('▸ running content tests')} ${dim(new Date().toLocaleTimeString())}`);

    let code = 0;
    let newRoutes = [];
    if (build) {
        console.log(dim('  astro build (refreshes the route list in dist/)'));
        code = await run('npx', ['astro', 'build', '--silent']);
        if (code === 0) {
            const routes = routesFromSitemap(distDir);
            if (!firstCycle) newRoutes = diffRoutes(knownRoutes, routes);
            knownRoutes = routes;
        }
    }
    if (code === 0) {
        code = await run('npx', [
            'playwright',
            'test',
            '--project=content',
            '--update-snapshots=missing',
            '--reporter=list'
        ]);
    }

    const secs = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
        code === 0
            ? green(`✓ content OK (${secs}s)`)
            : red(`✗ content FAILED (${secs}s) - see the diff above`)
    );

    /*
     * A route that was not in the sitemap before is a published draft or a new
     * page: it has no baseline in either suite. Everything else stays on the
     * fast content-only loop - a full visual run costs ~30s and would make the
     * watcher useless while editing.
     */
    if (newRoutes.length > 0) {
        console.log(
            `\n${yellow('▸')} ${bold(`${newRoutes.length} new route${newRoutes.length === 1 ? '' : 's'} in the sitemap:`)}`
        );
        for (const route of newRoutes.slice(0, 8)) console.log(dim(`    ${route}`));
        if (newRoutes.length > 8) console.log(dim(`    … and ${newRoutes.length - 8} more`));

        const interactive =
            ASSUME_TTY || (process.stdin.isTTY && process.stdout.isTTY && !process.env.CI);
        if (!interactive) {
            console.log(
                dim('  Accept with: pnpm run test:content:update && pnpm run test:visual:update')
            );
        } else {
            const rl = createInterface({ input: process.stdin, output: process.stdout });
            let answer = '';
            try {
                answer = await rl.question(
                    '\n  Update content and visual baselines for them now? [y/N] '
                );
            } catch {
                /* Ctrl+C, Ctrl+D or a closed stdin - treat silence as "no". */
                console.log();
            } finally {
                rl.close();
            }
            if (['y', 'yes'].includes(answer.trim().toLowerCase())) await acceptBaselines();
        }
    }

    console.log(dim('  watching src/ and tests/ … (Ctrl+C to stop)'));

    firstCycle = false;
    running = false;
    if (queued) {
        queued = false;
        void cycle();
    }
}

function schedule(dir, filename) {
    if (!filename) return;
    const rel = `${dir}/${filename}`;
    if (IGNORED.test(rel) || !RELEVANT.test(filename)) return;
    if (dir === 'src') needsBuild = true;

    clearTimeout(timer);
    timer = setTimeout(() => {
        console.log(dim(`\n  changed: ${rel}`));
        void cycle();
    }, DEBOUNCE_MS);
}

for (const dir of WATCHED) {
    watch(new URL(`${dir}/`, new URL('..', import.meta.url)), { recursive: true }, (_event, f) =>
        schedule(dir, f)
    );
}

console.log(bold('watch-tests') + dim('  src/ + tests/  →  playwright --project=content'));
console.log(dim('  start `pnpm run dev` in another terminal to test against the dev server'));
void cycle();
