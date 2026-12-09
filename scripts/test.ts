/**
 * Runs Playwright and, when snapshot-backed tests failed, offers to accept the
 * current rendering as the new baseline.
 *
 * The offer is deliberately not a blind "press y to make it green": Playwright
 * has printed the failing tests right above it, and it only appears on an
 * interactive terminal. In a pipe or on CI it degrades to a hint, so nothing
 * can ever silently rewrite a baseline nobody looked at.
 *
 * Only the two snapshot-backed projects are offered. A failing flow test or
 * parity guard is a real assertion; "updating" it would make no sense.
 *
 * Which suite failed is read back from the per-test folders Playwright leaves
 * in test-results/; their name ends in the project name.
 *
 * A stop signal this script receives (scripts/lib/signals.ts) goes on to
 * Playwright, which then stops its run and its preview; the script ends with
 * Playwright's code and offers nothing.
 */

import { existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { binOf } from './lib/bin.ts';
import { exitOf } from './lib/signals.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const resultsDir = `${root}test-results`;

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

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
  },
  {
    project: 'content',
    label: 'aria baseline',
    command: ['run', 'test:content:update'],
  },
];

/** Runs an update; a stop signal goes on to it and ends this script with its code. */
async function run(command: string, args: string[]): Promise<number> {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', shell: false });
  const { code, signal } = await exitOf(child).catch(() => ({ code: 1, signal: undefined }));
  if (signal) process.exit(code);
  return code;
}

function failedFolders(): string[] {
  if (!existsSync(resultsDir)) return [];
  return readdirSync(resultsDir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name);
}

/** Runs Playwright, passing on the stop signals this script receives. */
function playwright(args: string[]): Promise<{ code: number; signal?: NodeJS.Signals }> {
  const child = spawn(process.execPath, [binOf('@playwright/test', 'playwright'), ...args], {
    cwd: root,
    stdio: 'inherit',
  });
  return exitOf(child);
}

const args = process.argv.slice(2);
const { code, signal } = await playwright(['test', ...args]);

if (code === 0 || signal) process.exit(code);

const folders = failedFolders();
const affected = SUITES.map(suite => ({
  ...suite,
  failing: folders.filter(f => f.endsWith(`-${suite.project}`)).length,
})).filter(({ failing }) => failing > 0);

if (affected.length === 0) process.exit(code);

/* A pipe, a CI runner or a hook has no one to answer the question. */
const interactive = process.stdin.isTTY && process.stdout.isTTY && !process.env.CI;

/* Playwright already printed the failing test names right above us. */
for (const suite of affected) {
  const plural = suite.failing === 1 ? '' : 's';
  console.log(
    `\n${yellow('▸')} ${bold(`${suite.failing} ${suite.label}${plural} did not match.`)}`,
  );
}
console.log(dim('\n  Review the diffs above - only accept them if the change is intended.'));

const commands = affected.map(suite => `pnpm ${suite.command.join(' ')}`);
console.log(dim(`  Accept with: ${commands.join(' && ')}`));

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
      `\n${yellow('!')} ${bold('The update run reported failures - check its output above.')}`,
    );
    process.exit(updateCode);
  }
}

console.log(`\n${yellow('▸')} ${bold('Baselines updated. Re-run to confirm they are green.')}`);
process.exit(code);
