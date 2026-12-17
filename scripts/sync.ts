/**
 * Brings this checkout in step with GitHub:
 *
 *   pnpm run sync
 *
 * Before it touches anything, it stops when HEAD is not the branch `main`, the branch that
 * is pushed, or when `origin` names no GitHub repository.
 *
 * 1. `git fetch origin`
 * 2. Reads CI of origin/main's head commit on github.com (scripts/lib/ci.ts). Red stops the
 *    sync before the checkout is touched; a job still running does not.
 * 3. Rebases the commits of its own onto that commit, finding them as `git pull --rebase`
 *    does, and names the commits it pulled from origin/main. A changed tracked file stops it
 *    with git's own message.
 * 4. `pnpm install --frozen-lockfile` when the rebase changed pnpm-lock.yaml, so this
 *    checkout's node_modules matches it.
 * 5. Without commits of its own on top, it is done: CI proved everything it holds.
 * 6. With commits of its own, it builds and runs the content and visual tests in the
 *    Playwright image, in a temporary worktree of HEAD, the commit that is pushed; it ends
 *    with their exit code.
 *
 * Each step starts with a line that begins with `▸`, also written to .sync.log
 * (scripts/lib/ci.ts), so a reader of the output can follow it. It stops at the first step that fails, names the step and leaves the tool's own output
 * on the terminal. It fixes nothing, and it never pushes, merges, comments or starts a
 * workflow. The last line says where the checkout stands, how many tests of each project
 * passed, and what CI says. A stop signal goes on to the step that runs
 * (scripts/lib/signals.ts).
 */

import { spawn, type StdioOptions } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  capture,
  ciOf,
  ended,
  isRecord,
  output,
  progress,
  repositoryOfOrigin,
  Stop,
  stoppedBy,
  startProgress,
  WORKFLOW,
} from './lib/ci.ts';
import { SIGNALS } from './lib/signals.ts';

/**
 * What the sync runs for commits of its own, the projects the person decided on. The JSON
 * report beside the configured reporters gives the counts per project.
 */
const TEST = [
  'run',
  'test',
  '--project=content',
  '--project=visual',
  '--update-snapshots=none',
  '--add-reporter=json',
];
const REBASE_HALFWAY =
  'A rebase stopped halfway. Resolve it and run `git rebase --continue`, or undo it with `git rebase --abort`.';
/** The outcomes of a test in Playwright's JSON report; flaky passed on a retry. */
const TEST_STATUSES = ['expected', 'flaky', 'unexpected', 'skipped'];

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

type Counts = { passed: number; failed: number; skipped: number };
type ReportTest = { projectName: string; status: string };

try {
  process.exitCode = await sync();
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(red(error.message));
  process.exitCode = error.code;
}

async function sync(): Promise<number> {
  startProgress();
  await onMain();
  const repository = await repositoryOfOrigin('sync');
  await step('git', ['fetch', 'origin']);
  const target = await output('sync', 'git', ['rev-parse', 'origin/main']);
  const short = await output('sync', 'git', ['rev-parse', '--short', target]);

  progress(`CI of origin/main (${short}) in ${repository}`);
  const ci = await ciUnlessRed(repository, target);

  const before = await output('sync', 'git', ['rev-parse', 'HEAD']);
  await rebase(target);
  const after = await output('sync', 'git', ['rev-parse', 'HEAD']);
  const pulled = Number(
    await output('sync', 'git', ['rev-list', '--count', `${before}..${target}`]),
  );
  if (pulled > 0)
    progress(`pulled ${pulled === 1 ? '1 commit' : `${pulled} commits`} from origin/main`);

  if (await changed(before, after, 'pnpm-lock.yaml')) {
    await step('pnpm', ['install', '--frozen-lockfile']);
  }

  const ahead = Number(await output('sync', 'git', ['rev-list', '--count', `${target}..HEAD`]));
  if (ahead === 0) {
    console.log(`in sync with ${short}; CI ${ci}`);
    return 0;
  }

  const { code, counts } = await testedAtHead();
  const commits = ahead === 1 ? '1 commit' : `${ahead} commits`;
  if (code !== 0) {
    console.log(
      `The tests ran in a temporary worktree of HEAD, now removed: run a command that accepts a change in this checkout, ${process.cwd()}, and commit what it writes.`,
    );
  }
  console.log(`${commits} of your own on ${short}: ${testResult(code, counts)}; CI ${ci}`);
  return code;
}

/**
 * The tests' result for the last line: the counts per project when they passed, the exit
 * code and the counts when they failed. Without a report only the exit code speaks.
 */
function testResult(code: number, counts: Map<string, Counts> | undefined): string {
  const text = counts && countsText(counts);
  if (code === 0) return text ?? 'content and visual passed';
  const failed = `content and visual failed with exit code ${code}`;
  return text ? `${failed} (${text})` : failed;
}

/** `content 12 passed, visual 44 passed, 2 failed`: skipped and failed only when there are any. */
function countsText(counts: Map<string, Counts>): string {
  return [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([project, { passed, failed, skipped }]) =>
      [
        `${project} ${passed} passed`,
        ...(failed > 0 ? [`${failed} failed`] : []),
        ...(skipped > 0 ? [`${skipped} skipped`] : []),
      ].join(', '),
    )
    .join(', ');
}

/**
 * CI of origin/main's head, read through scripts/lib/ci.ts. Red stops the sync before the
 * checkout is touched; a job still running does not. A red job the deploy does not need,
 * such as local-tooling or deploy-dry-run, is a warning.
 */
async function ciUnlessRed(repository: string, sha: string): Promise<'green' | 'running'> {
  const ci = await ciOf('sync', repository, sha);
  if (ci === undefined) {
    throw new Stop(
      `GitHub has no run of ${WORKFLOW} for the push of ${sha} to main; nothing proves it.`,
    );
  }
  for (const warning of ci.warnings) {
    console.log(yellow(`  warning: ${warning}; the deploy does not need it, so the sync goes on`));
  }
  if (ci.needs.state === 'red') {
    throw new Stop(
      `CI is red on origin/main:\n${ci.needs.failed.map(f => `  ${f}`).join('\n')}\n  ${ci.url}`,
    );
  }
  console.log(dim(`  ${ci.needs.state}: ${ci.url}`));
  return ci.needs.state;
}

/**
 * Builds and tests HEAD, the commit that is pushed, in a worktree of its own: a fresh
 * checkout of exactly that commit with its own install from the lockfile. Nothing of this
 * checkout but its commits reaches it: no untracked file, no file a local exclude hides, no
 * change an index flag hides, no .env. The worktree is removed afterwards, whatever ends the
 * run, and with it the JSON report, read before. The tests get no terminal, so they offer no
 * update there; they print the command.
 */
async function testedAtHead(): Promise<{ code: number; counts?: Map<string, Counts> }> {
  const dir = mkdtempSync(join(tmpdir(), 'honey-glass-sync-head-'));
  const report = join(dir, 'test-results', 'report.json');
  /*
   * A stop signal between two steps is held until the step ends, so the removal below
   * still runs; during a step it also goes on to the tool (ended).
   */
  let received: NodeJS.Signals | undefined;
  const hold = (signal: NodeJS.Signals) => {
    received ??= signal;
  };
  const unlessStopped = () => {
    if (received) throw stoppedBy('sync', received);
  };
  for (const signal of SIGNALS) process.on(signal, hold);
  try {
    await step('git', ['worktree', 'add', '--detach', dir, 'HEAD']);
    unlessStopped();
    // HUSKY=0: the worktree needs no git hooks, and husky would set them for the repository.
    await step('pnpm', ['install', '--frozen-lockfile'], {
      cwd: dir,
      env: { ...process.env, HUSKY: '0' },
    });
    unlessStopped();
    await step('pnpm', ['run', 'build:only'], { cwd: dir });
    unlessStopped();
    announce('pnpm', TEST, dir);
    const code = await run('pnpm', TEST, {
      cwd: dir,
      env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: report },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    unlessStopped();
    return { code, counts: countsOf(report) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await run('git', ['worktree', 'prune'], { stdio: ['ignore', 'ignore', 'inherit'] });
    for (const signal of SIGNALS) process.off(signal, hold);
  }
}

/**
 * The tests of Playwright's JSON report at `path`, counted per project, or undefined when the
 * run wrote none, such as one that ended before its tests. A flaky test counts as passed.
 */
function countsOf(path: string): Map<string, Counts> | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let report: unknown;
  try {
    report = JSON.parse(text);
  } catch {
    throw new Stop(`The test report ${path} is no JSON.`);
  }
  if (!isRecord(report)) throw new Stop(`The test report ${path} is no JSON object.`);
  const counts = new Map<string, Counts>();
  for (const { projectName, status } of testsOf(report.suites)) {
    const count = counts.get(projectName) ?? { passed: 0, failed: 0, skipped: 0 };
    if (status === 'unexpected') count.failed++;
    else if (status === 'skipped') count.skipped++;
    else count.passed++;
    counts.set(projectName, count);
  }
  return counts;
}

/** The tests of a report's suites and of the suites inside them; an unknown shape stops the sync. */
function testsOf(suites: unknown): ReportTest[] {
  if (!Array.isArray(suites)) throw new Stop('The test report has no list of suites.');
  return suites.flatMap(suite => {
    if (!isRecord(suite) || !Array.isArray(suite.specs)) {
      throw new Stop('The test report holds a suite of an unknown shape.');
    }
    const tests = suite.specs.flatMap(spec => {
      if (!isRecord(spec) || !Array.isArray(spec.tests)) {
        throw new Stop('The test report holds a spec of an unknown shape.');
      }
      return spec.tests.map(reportTestOf);
    });
    return suite.suites === undefined ? tests : [...tests, ...testsOf(suite.suites)];
  });
}

function reportTestOf(value: unknown): ReportTest {
  if (
    isRecord(value) &&
    typeof value.projectName === 'string' &&
    typeof value.status === 'string' &&
    TEST_STATUSES.includes(value.status)
  ) {
    return value as ReportTest;
  }
  throw new Stop('The test report holds a test of an unknown shape.');
}

/**
 * HEAD is the branch `main`: that is the branch that is pushed, so the tests see what goes
 * out. Any other branch stops the sync, and so does a detached HEAD, which is on no branch.
 */
async function onMain(): Promise<void> {
  const { code, stdout } = await capture('sync', 'git', [
    'symbolic-ref',
    '--quiet',
    '--short',
    'HEAD',
  ]);
  /* 1 is git's answer for a HEAD that names no branch; anything above is an error. */
  if (code > 1) {
    throw new Stop(`sync stopped: git symbolic-ref failed with exit code ${code}`, code);
  }
  const branch = code === 0 ? stdout.trim() : undefined;
  if (branch === 'main') return;
  if (await rebaseInProgress()) console.error(REBASE_HALFWAY);
  throw new Stop(
    `sync stopped: it runs on main, the branch that is pushed, and HEAD is ${branch ? `on ${branch}` : 'detached'}.`,
  );
}

/**
 * Replays the commits of its own onto the commit whose CI was read. They are found as
 * `git pull --rebase` finds them, from origin/main's fork point, so a commit removed from
 * main is not put back; the target is the checked sha, not a second fetch.
 * `--no-autostash`: a changed tracked file stops it with git's message, whatever git's
 * config says.
 */
async function rebase(target: string): Promise<void> {
  try {
    await step('git', [
      'rebase',
      '--no-autostash',
      '--fork-point',
      '--onto',
      target,
      'origin/main',
    ]);
  } catch (error) {
    if (await rebaseInProgress()) console.error(REBASE_HALFWAY);
    throw error;
  }
}

async function rebaseInProgress(): Promise<boolean> {
  const gitPath = (name: string) => output('sync', 'git', ['rev-parse', '--git-path', name]);
  return existsSync(await gitPath('rebase-merge')) || existsSync(await gitPath('rebase-apply'));
}

/** Whether `path` differs between two commits; a git error stops the sync. */
async function changed(before: string, after: string, path: string): Promise<boolean> {
  if (before === after) return false;
  const code = await run('git', ['diff', '--quiet', before, after, '--', path], {
    stdio: 'ignore',
  });
  if (code > 1) {
    throw new Stop(
      `sync stopped: git diff --quiet ${before} ${after} -- ${path} failed with exit code ${code}`,
      code,
    );
  }
  return code === 1;
}

/** Runs one step of the sync on the terminal; a failure stops the sync with the step's code. */
async function step(command: string, args: string[], options: RunOptions = {}): Promise<void> {
  announce(command, args, options.cwd);
  const code = await run(command, args, options);
  if (code !== 0) {
    throw new Stop(
      `sync stopped: ${[command, ...args].join(' ')} failed with exit code ${code}`,
      code,
    );
  }
}

/** The progress line of a step: `▸` and the command, and where it runs outside the checkout. */
function announce(command: string, args: string[], cwd?: string): void {
  const where = cwd ? `  (in ${cwd})` : '';
  progress(`${[command, ...args].join(' ')}${where}`);
}

type RunOptions = { cwd?: string; env?: NodeJS.ProcessEnv; stdio?: StdioOptions };

/** A tool's exit code; it runs on the terminal unless told otherwise. */
async function run(command: string, args: string[], options: RunOptions = {}): Promise<number> {
  return ended('sync', command, spawn(command, args, { stdio: 'inherit', ...options }));
}
