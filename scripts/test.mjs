#!/usr/bin/env node
/**
 * Runs Playwright and, when snapshot-backed tests failed, offers to accept the
 * current rendering as the new baseline.
 *
 * The offer is deliberately not a blind "press y to make it green": Playwright
 * has printed the failing tests right above it, and it only appears on an
 * interactive terminal. In a pipe or on CI it degrades to a hint, so nothing
 * can ever silently rewrite a baseline nobody looked at - on CI it names the
 * workflow instead, since the -linux half cannot be regenerated locally.
 *
 * Only the two snapshot-backed projects are offered. A failing flow test or
 * parity guard is a real assertion; "updating" it would make no sense.
 *
 * Which suite failed is read back from the per-test folders Playwright leaves
 * in test-results/; their name ends in the project name.
 */

import { existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const resultsDir = `${root}test-results`;

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;

/**
 * Suites whose failures can legitimately be resolved by accepting the new
 * output. Everything else (the flow tests, the parity guard) is a real
 * assertion - offering to "update" those would be nonsense.
 */
const SUITES = [
    {
        project: 'visual',
        label: 'screenshot baseline',
        command: ['run', 'test:visual:update'],
        /* CI reads the -linux half, which only the workflow can regenerate. */
        ciHint: 'Run the "Update visual baselines" workflow (Actions tab) on this branch.'
    },
    {
        project: 'content',
        label: 'aria baseline',
        command: ['run', 'test:content:update'],
        ciHint: 'Run the "Update content baselines" workflow (Actions tab) on this branch.'
    }
];

function run(command, args) {
    return new Promise((resolve) => {
        const child = spawn(command, args, { cwd: root, stdio: 'inherit', shell: false });
        child.on('close', (code) => resolve(code ?? 1));
        child.on('error', () => resolve(1));
    });
}

function failedFolders() {
    if (!existsSync(resultsDir)) return [];
    return readdirSync(resultsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
}

const args = process.argv.slice(2);
const code = await run('npx', ['playwright', 'test', ...args]);

if (code === 0) process.exit(0);

const folders = failedFolders();
const affected = SUITES.map((suite) => ({
    ...suite,
    failing: folders.filter((f) => f.endsWith(`-${suite.project}`)).length
})).filter(({ failing }) => failing > 0);

if (affected.length === 0) process.exit(code);

/* A pipe, a CI runner or a hook has no one to answer the question. */
const interactive = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI;

/* Playwright already printed the failing test names right above us. */
for (const suite of affected) {
    const plural = suite.failing === 1 ? '' : 's';
    console.log(
        `\n${yellow('▸')} ${bold(`${suite.failing} ${suite.label}${plural} did not match.`)}`
    );
    if (process.env.CI) console.log(dim(`  ${suite.ciHint}`));
}
console.log(dim('\n  Review the diffs above - only accept them if the change is intended.'));

const commands = affected.map((suite) => `pnpm ${suite.command.join(' ')}`);
if (!process.env.CI) {
    console.log(dim(`  Accept with: ${commands.join(' && ')}`));
}

if (!interactive) process.exit(code);

/* One question for everything, so a single y settles a run where both broke. */
const question =
    affected.length === 1
        ? `\n  Do you want to run '${commands[0]}' now? [y/N] `
        : `\n  Do you want to run all ${affected.length} updates now? [y/N] `;

const rl = createInterface({ input: process.stdin, output: process.stdout });
let answer = '';
try {
    answer = await rl.question(question);
} catch {
    /* Ctrl+C, Ctrl+D or a closed stdin - treat silence as "no". */
    console.log();
} finally {
    rl.close();
}

if (!['y', 'yes'].includes(answer.trim().toLowerCase())) process.exit(code);

for (const suite of affected) {
    const updateCode = await run('pnpm', suite.command);
    if (updateCode !== 0) {
        console.log(
            `\n${yellow('!')} ${bold('The update run reported failures - check its output above.')}`
        );
        process.exit(updateCode);
    }
}

console.log(`\n${yellow('▸')} ${bold('Baselines updated. Re-run to confirm they are green.')}`);
process.exit(code);
