/**
 * Brings this checkout in step with GitHub:
 *
 *   pnpm run sync
 *
 * Before it touches anything, it stops when HEAD is not the branch `main`, the branch that
 * is pushed, or when `origin` names no GitHub repository.
 *
 * 1. `git fetch origin`
 * 2. Reads CI of origin/main's head commit on github.com: the run of
 *    .github/workflows/ci.yml for its push to main, as GitHub Actions reports its jobs.
 *    Main is green when every job the deploy needs succeeded, the same rule the deploy
 *    follows. Red stops the sync before the checkout is touched; a job still running does
 *    not.
 * 3. Rebases the commits of its own onto that commit, finding them as `git pull --rebase`
 *    does. A changed tracked file stops it with git's own message.
 * 4. `pnpm install --frozen-lockfile` when the rebase changed pnpm-lock.yaml, so this
 *    checkout's node_modules matches it.
 * 5. Without commits of its own on top, it is done: CI proved everything it holds.
 * 6. With commits of its own, it builds and runs the content and visual tests in the
 *    Playwright image, in a temporary worktree of HEAD, the commit that is pushed; it ends
 *    with their exit code.
 *
 * It stops at the first step that fails, names the step and leaves the tool's own output
 * on the terminal. It fixes nothing, and it never pushes, merges, comments or starts a
 * workflow. The last line says where the checkout stands and what CI says. A stop signal
 * goes on to the step that runs (scripts/lib/signals.ts).
 */

import { spawn, type StdioOptions } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { repositoryOf } from './lib/github.ts';
import { exitOf, SIGNALS } from './lib/signals.ts';

/** The workflow whose job `deploy` decides what reaches production. */
const WORKFLOW = '.github/workflows/ci.yml';
const DEPLOY_JOB = 'deploy';
/** What the sync runs for commits of its own, the projects the person decided on. */
const TEST = ['run', 'test', '--project=content', '--project=visual', '--update-snapshots=none'];
const REBASE_HALFWAY =
  'A rebase stopped halfway. Resolve it and run `git rebase --continue`, or undo it with `git rebase --abort`.';

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

type CI = 'green' | 'running';
type WorkflowRun = {
  id: number;
  path: string;
  head_branch: string;
  status: string;
  html_url: string;
  check_suite_id: number;
};
type CheckRun = { name: string; status: string; conclusion: string | null };

/** Ends the sync with a message and an exit code. */
class Stop extends Error {
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

try {
  process.exitCode = await sync();
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(red(error.message));
  process.exitCode = error.code;
}

async function sync(): Promise<number> {
  await onMain();
  const repository = await repositoryOfOrigin();
  await step('git', ['fetch', 'origin']);
  const target = await output('git', ['rev-parse', 'origin/main']);
  const short = await output('git', ['rev-parse', '--short', target]);

  console.log(bold(`▸ CI of origin/main (${short}) in ${repository}`));
  const ci = await ciOf(repository, target);

  const before = await output('git', ['rev-parse', 'HEAD']);
  await rebase(target);
  const after = await output('git', ['rev-parse', 'HEAD']);

  if (await changed(before, after, 'pnpm-lock.yaml')) {
    await step('pnpm', ['install', '--frozen-lockfile']);
  }

  const ahead = Number(await output('git', ['rev-list', '--count', `${target}..HEAD`]));
  if (ahead === 0) {
    console.log(`in sync with ${short}; CI ${ci}`);
    return 0;
  }

  const code = await testedAtHead();
  const commits = ahead === 1 ? '1 commit' : `${ahead} commits`;
  const result = code === 0 ? 'passed' : `failed with exit code ${code}`;
  if (code !== 0) {
    console.log(
      `The tests ran in a temporary worktree of HEAD, now removed: run a command that accepts a change in this checkout, ${process.cwd()}, and commit what it writes.`,
    );
  }
  console.log(`${commits} of your own on ${short}: content and visual ${result}; CI ${ci}`);
  return code;
}

/**
 * Builds and tests HEAD, the commit that is pushed, in a worktree of its own: a fresh
 * checkout of exactly that commit with its own install from the lockfile. Nothing of this
 * checkout but its commits reaches it: no untracked file, no file a local exclude hides, no
 * change an index flag hides, no .env. The worktree is removed afterwards, whatever ends the
 * run. The tests get no terminal, so they offer no update there; they print the command.
 */
async function testedAtHead(): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'honey-glass-sync-head-'));
  /*
   * A stop signal between two steps is held until the step ends, so the removal below
   * still runs; during a step it also goes on to the tool (ended).
   */
  let received: NodeJS.Signals | undefined;
  const hold = (signal: NodeJS.Signals) => {
    received ??= signal;
  };
  const unlessStopped = () => {
    if (received) throw stoppedBy(received);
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
    const code = await run('pnpm', TEST, { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'] });
    unlessStopped();
    return code;
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await run('git', ['worktree', 'prune'], { stdio: ['ignore', 'ignore', 'inherit'] });
    for (const signal of SIGNALS) process.off(signal, hold);
  }
}

/**
 * CI of the push of `sha` to main, as GitHub Actions on github.com reports it: the jobs of
 * the newest run of WORKFLOW for that push. Those come as the check runs of the run's check
 * suite, which belongs to the GitHub Actions app alone, so no other app's check run counts.
 *
 * Green: every job the deploy needs (needsOf) has check runs, all completed with
 * `success`. Running: none of them failed, and one is not completed or, while the run goes
 * on, not there yet. Anything else is red and stops the sync. A red job the deploy does not
 * need, such as local-tooling or deploy-dry-run, is a warning.
 */
async function ciOf(repository: string, sha: string): Promise<CI> {
  const runs = await gh(
    repository,
    `actions/runs?head_sha=${sha}&event=push&branch=main&per_page=100`,
    'workflow_runs',
  );
  const workflowRun = runs
    .map(workflowRunOf)
    .filter(r => r.path === WORKFLOW && r.head_branch === 'main')
    .sort((a, b) => b.id - a.id)[0];
  if (!workflowRun) {
    throw new Stop(
      `GitHub has no run of ${WORKFLOW} for the push of ${sha} to main; nothing proves it.`,
    );
  }
  const checkRuns = (
    await gh(
      repository,
      `check-suites/${workflowRun.check_suite_id}/check-runs?filter=latest&per_page=100`,
      'check_runs',
    )
  ).map(checkRunOf);

  const needed = await needsOf(sha);
  const finished = workflowRun.status === 'completed';
  const failed: string[] = [];
  const warnings: string[] = [];
  let pending = false;
  for (const name of needed) {
    const jobs = checkRuns.filter(c => isJob(c.name, name));
    if (jobs.length === 0) {
      if (finished) failed.push(`${name} (did not run)`);
      else pending = true;
    }
    for (const job of jobs) {
      if (job.status !== 'completed') pending = true;
      else if (job.conclusion !== 'success') failed.push(`${job.name} (${job.conclusion})`);
    }
  }
  for (const job of checkRuns) {
    if (needed.some(name => isJob(job.name, name))) continue;
    if (job.status !== 'completed') continue;
    if (!['success', 'skipped', 'neutral'].includes(job.conclusion ?? '')) {
      warnings.push(`${job.name} (${job.conclusion})`);
    }
  }

  for (const warning of warnings) {
    console.log(yellow(`  warning: ${warning}; the deploy does not need it, so the sync goes on`));
  }
  if (failed.length > 0) {
    throw new Stop(
      `CI is red on origin/main:\n${failed.map(f => `  ${f}`).join('\n')}\n  ${workflowRun.html_url}`,
    );
  }
  const ci: CI = pending ? 'running' : 'green';
  console.log(dim(`  ${ci}: ${workflowRun.html_url}`));
  return ci;
}

/**
 * The jobs the deploy needs, as WORKFLOW at `sha` declares them: its `needs`, and theirs in
 * turn, since GitHub runs a job only once every job it needs has passed.
 */
async function needsOf(sha: string): Promise<string[]> {
  const text = await output('git', ['show', `${sha}:${WORKFLOW}`]);
  let workflow: unknown;
  try {
    workflow = parse(text);
  } catch (error) {
    throw new Stop(
      `${WORKFLOW} at ${sha} is no YAML the sync can read: ${(error as Error).message}`,
    );
  }
  const jobs = isRecord(workflow) && isRecord(workflow.jobs) ? workflow.jobs : undefined;
  if (!jobs?.[DEPLOY_JOB]) throw new Stop(`${WORKFLOW} at ${sha} has no job ${DEPLOY_JOB}.`);

  const needed = new Set<string>();
  const visit = (id: string) => {
    const job = jobs[id];
    if (!isRecord(job)) throw new Stop(`${WORKFLOW} at ${sha} has no job ${id}.`);
    const needs = typeof job.needs === 'string' ? [job.needs] : (job.needs ?? []);
    if (!Array.isArray(needs) || !needs.every(n => typeof n === 'string')) {
      throw new Stop(`${WORKFLOW} at ${sha}: the needs of job ${id} are not a list of job ids.`);
    }
    for (const need of needs) {
      if (needed.has(need)) continue;
      needed.add(need);
      visit(need);
    }
  };
  visit(DEPLOY_JOB);

  /* A check run carries the job's name; a job without one goes by its id. */
  return [...needed].map(id => {
    const job = jobs[id] as Record<string, unknown>;
    if (job.name === undefined) return id;
    if (typeof job.name !== 'string' || job.name.includes('${{')) {
      throw new Stop(`${WORKFLOW} at ${sha}: job ${id} has a name the sync cannot match.`);
    }
    return job.name;
  });
}

/** A check run belongs to a job by its name, or by its name and matrix values: `test (visual)`. */
function isJob(checkRun: string, job: string): boolean {
  return checkRun === job || checkRun.startsWith(`${job} (`);
}

/**
 * HEAD is the branch `main`: that is the branch that is pushed, so the tests see what goes
 * out. Any other branch stops the sync, and so does a detached HEAD, which is on no branch.
 */
async function onMain(): Promise<void> {
  const { code, stdout } = await capture('git', ['symbolic-ref', '--quiet', '--short', 'HEAD']);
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

/** The GitHub repository `origin` names; the fetch goes there, so CI is read there. */
async function repositoryOfOrigin(): Promise<string> {
  const url = await output('git', ['remote', 'get-url', 'origin']);
  const repository = repositoryOf(url);
  if (!repository) {
    throw new Stop(
      `sync stopped: origin is ${url}, which names no GitHub repository as owner/name.`,
    );
  }
  return repository;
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
  const gitPath = (name: string) => output('git', ['rev-parse', '--git-path', name]);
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

/**
 * The array under `key` of a GET of `endpoint` in `repository` on github.com, through
 * `gh api`. The host and the path are named, so neither GH_HOST, GH_REPO, gh's default
 * repository nor another remote decides where it reads. Without colours, which would turn
 * the JSON into something else.
 */
async function gh(repository: string, endpoint: string, key: string): Promise<unknown[]> {
  const env: NodeJS.ProcessEnv = { ...process.env, CLICOLOR_FORCE: '0' };
  delete env.GH_FORCE_TTY;
  const text = await output(
    'gh',
    ['api', '--hostname', 'github.com', `repos/${repository}/${endpoint}`],
    env,
  );
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Stop(`gh api ${endpoint} did not answer with JSON.`);
  }
  if (!isRecord(answer) || !Array.isArray(answer[key])) {
    throw new Stop(`gh api ${endpoint}: the answer has no list ${key}.`);
  }
  const list = answer[key] as unknown[];
  if (answer.total_count !== list.length) {
    throw new Stop(
      `gh api ${endpoint}: the answer is not complete (${list.length} of ${String(answer.total_count)}).`,
    );
  }
  return list;
}

function workflowRunOf(value: unknown): WorkflowRun {
  if (
    isRecord(value) &&
    Number.isSafeInteger(value.id) &&
    typeof value.path === 'string' &&
    typeof value.head_branch === 'string' &&
    typeof value.status === 'string' &&
    typeof value.html_url === 'string' &&
    Number.isSafeInteger(value.check_suite_id)
  ) {
    return value as WorkflowRun;
  }
  throw new Stop('GitHub answered with a workflow run of an unknown shape.');
}

function checkRunOf(value: unknown): CheckRun {
  if (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.status === 'string' &&
    (value.conclusion === null || typeof value.conclusion === 'string')
  ) {
    return value as CheckRun;
  }
  throw new Stop('GitHub answered with a check run of an unknown shape.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Runs one step of the sync on the terminal; a failure stops the sync with the step's code. */
async function step(command: string, args: string[], options: RunOptions = {}): Promise<void> {
  const where = options.cwd ? `  (in ${options.cwd})` : '';
  console.log(bold(`▸ ${[command, ...args].join(' ')}${where}`));
  const code = await run(command, args, options);
  if (code !== 0) {
    throw new Stop(
      `sync stopped: ${[command, ...args].join(' ')} failed with exit code ${code}`,
      code,
    );
  }
}

/** A tool's output without its last line break; a failure stops the sync. */
async function output(command: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { code, stdout } = await capture(command, args, env);
  if (code !== 0) {
    throw new Stop(
      `sync stopped: ${[command, ...args].join(' ')} failed with exit code ${code}`,
      code,
    );
  }
  return stdout.trimEnd();
}

/** A tool's exit code and output; its error output goes to the terminal. */
async function capture(
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string }> {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'], env });
  let stdout = '';
  child.stdout!.setEncoding('utf8').on('data', chunk => (stdout += chunk));
  return { code: await ended(command, child), stdout };
}

type RunOptions = { cwd?: string; env?: NodeJS.ProcessEnv; stdio?: StdioOptions };

/** A tool's exit code; it runs on the terminal unless told otherwise. */
async function run(command: string, args: string[], options: RunOptions = {}): Promise<number> {
  return ended(command, spawn(command, args, { stdio: 'inherit', ...options }));
}

/**
 * The exit code once the tool ended; a stop signal this process receives goes on to it and
 * stops the sync, with the code a shell gives a process the signal ended. A tool that is
 * missing stops the sync.
 */
async function ended(command: string, child: ReturnType<typeof spawn>): Promise<number> {
  let result: Awaited<ReturnType<typeof exitOf>>;
  try {
    result = await exitOf(child);
  } catch (error) {
    throw new Stop(`${command}: ${(error as Error).message}`);
  }
  if (result.signal) throw stoppedBy(result.signal);
  return result.code;
}

/** The stop a signal makes, with the code a shell gives a process the signal ended. */
function stoppedBy(signal: NodeJS.Signals): Stop {
  return new Stop(`sync stopped by ${signal}`, 128 + constants.signals[signal]);
}
