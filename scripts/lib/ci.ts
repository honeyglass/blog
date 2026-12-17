/**
 * CI of a push to main, as GitHub Actions on github.com reports it, for sync and ci:watch.
 *
 * ciOf, CI, Verdict, CheckRun, WORKFLOW: the run of ci.yml for a push, its jobs, and what they say.
 * repositoryOfOrigin: the GitHub repository whose CI is read.
 * Stop, output, capture, ended, stoppedBy, isRecord: how the two scripts run a tool and stop.
 * startProgress, progress, PROGRESS_FILE: the `▸` lines, which /sync follows in .sync.log.
 *
 * Each function that can stop takes the script's name, `sync` or `ci:watch`, which starts
 * the messages that say the script stopped, such as `sync stopped by SIGINT`.
 * It only reads: every request to GitHub is a GET through `gh api`, and git only shows.
 *
 * @example const ci = await ciOf('sync', await repositoryOfOrigin('sync'), sha);
 */

import { spawn } from 'node:child_process';
import { appendFileSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { parse } from 'yaml';
import { repositoryOf } from './github.ts';
import { exitOf } from './signals.ts';

/** The workflow whose job `deploy` decides what reaches production. */
export const WORKFLOW = '.github/workflows/ci.yml';
const DEPLOY_JOB = 'deploy';

/**
 * What a set of jobs says. Green: every job has check runs, all completed with `success`.
 * Running: none of them failed, and one is not completed or, while the run goes on, not
 * there yet. Red: anything else, with the failed jobs.
 */
export type Verdict = { state: 'green' | 'running' | 'red'; failed: string[] };

export type CheckRun = { name: string; status: string; conclusion: string | null };

/**
 * CI of one push to main: its run, the check runs of its jobs, the verdict on the jobs the
 * deploy needs and on the deploy itself, and the red jobs the deploy does not need.
 */
export type CI = {
  url: string;
  checkRuns: CheckRun[];
  needs: Verdict;
  deploy: Verdict;
  warnings: string[];
};

type WorkflowRun = {
  id: number;
  path: string;
  head_branch: string;
  status: string;
  html_url: string;
  check_suite_id: number;
};

/**
 * The progress file in the working directory, the repository root: each `▸` line of a run,
 * without colours. /sync follows it with `tail -n 0 -F` (.claude/skills/sync/SKILL.md).
 */
export const PROGRESS_FILE = '.sync.log';

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

/**
 * Removes the progress file of an earlier run, before the first `▸` line. The run's first line
 * then makes a new file, which `tail -F` reopens and reads from its start: a follower started
 * before the run sees no line of the earlier run and every line of this one.
 */
export function startProgress(): void {
  rmSync(PROGRESS_FILE, { force: true });
}

/** A `▸` line: bold on the terminal, and added to the progress file. */
export function progress(text: string): void {
  console.log(bold(`▸ ${text}`));
  appendFileSync(PROGRESS_FILE, `▸ ${text}\n`);
}

/** Ends the script with a message and an exit code. */
export class Stop extends Error {
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

/**
 * CI of the push of `sha` to main: the jobs of the newest run of WORKFLOW for that push, or
 * undefined while GitHub has no such run. The jobs come as the check runs of the run's check
 * suite, which belongs to the GitHub Actions app alone, so no other app's check run counts.
 * The deploy follows the same rule as `needs`: it runs once every job it needs succeeded.
 */
export async function ciOf(
  script: string,
  repository: string,
  sha: string,
): Promise<CI | undefined> {
  const runs = await gh(
    script,
    repository,
    `actions/runs?head_sha=${sha}&event=push&branch=main&per_page=100`,
    'workflow_runs',
  );
  const workflowRun = runs
    .map(workflowRunOf)
    .filter(r => r.path === WORKFLOW && r.head_branch === 'main')
    .sort((a, b) => b.id - a.id)[0];
  if (workflowRun === undefined) return undefined;
  const checkRuns = (
    await gh(
      script,
      repository,
      `check-suites/${workflowRun.check_suite_id}/check-runs?filter=latest&per_page=100`,
      'check_runs',
    )
  ).map(checkRunOf);

  const jobs = await jobsOf(script, sha);
  const finished = workflowRun.status === 'completed';
  return {
    url: workflowRun.html_url,
    checkRuns,
    needs: verdictOf(jobs.needs, checkRuns, finished),
    deploy: verdictOf([jobs.deploy], checkRuns, finished),
    warnings: warningsOf(jobs.needs, checkRuns),
  };
}

function verdictOf(names: string[], checkRuns: CheckRun[], finished: boolean): Verdict {
  const failed: string[] = [];
  let pending = false;
  for (const name of names) {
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
  if (failed.length > 0) return { state: 'red', failed };
  return { state: pending ? 'running' : 'green', failed };
}

/** The red jobs the deploy does not need, such as local-tooling or deploy-dry-run. */
function warningsOf(needs: string[], checkRuns: CheckRun[]): string[] {
  return checkRuns
    .filter(job => !needs.some(name => isJob(job.name, name)))
    .filter(job => job.status === 'completed')
    .filter(job => !['success', 'skipped', 'neutral'].includes(job.conclusion ?? ''))
    .map(job => `${job.name} (${job.conclusion})`);
}

/**
 * The jobs the deploy needs, as WORKFLOW at `sha` declares them: its `needs`, and theirs in
 * turn, since GitHub runs a job only once every job it needs has passed. Each by the name
 * its check run carries, the deploy job's own as well.
 */
async function jobsOf(script: string, sha: string): Promise<{ needs: string[]; deploy: string }> {
  const text = await output(script, 'git', ['show', `${sha}:${WORKFLOW}`]);
  let workflow: unknown;
  try {
    workflow = parse(text);
  } catch (error) {
    throw new Stop(
      `${WORKFLOW} at ${sha} is no YAML the ${script} can read: ${(error as Error).message}`,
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
  const nameOf = (id: string) => {
    const job = jobs[id] as Record<string, unknown>;
    if (job.name === undefined) return id;
    if (typeof job.name !== 'string' || job.name.includes('${{')) {
      throw new Stop(`${WORKFLOW} at ${sha}: job ${id} has a name the ${script} cannot match.`);
    }
    return job.name;
  };
  return { needs: [...needed].map(nameOf), deploy: nameOf(DEPLOY_JOB) };
}

/** A check run belongs to a job by its name, or by its name and matrix values: `test (visual)`. */
function isJob(checkRun: string, job: string): boolean {
  return checkRun === job || checkRun.startsWith(`${job} (`);
}

/** The GitHub repository `origin` names; the fetch goes there, so CI is read there. */
export async function repositoryOfOrigin(script: string): Promise<string> {
  const url = await output(script, 'git', ['remote', 'get-url', 'origin']);
  const repository = repositoryOf(url);
  if (!repository) {
    throw new Stop(
      `${script} stopped: origin is ${url}, which names no GitHub repository as owner/name.`,
    );
  }
  return repository;
}

/**
 * The array under `key` of a GET of `endpoint` in `repository` on github.com, through
 * `gh api`. The host and the path are named, so neither GH_HOST, GH_REPO, gh's default
 * repository nor another remote decides where it reads. Without colours, which would turn
 * the JSON into something else.
 */
async function gh(
  script: string,
  repository: string,
  endpoint: string,
  key: string,
): Promise<unknown[]> {
  const env: NodeJS.ProcessEnv = { ...process.env, CLICOLOR_FORCE: '0' };
  delete env.GH_FORCE_TTY;
  const text = await output(
    script,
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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A tool's output without its last line break; a failure stops the script. */
export async function output(
  script: string,
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<string> {
  const { code, stdout } = await capture(script, command, args, env);
  if (code !== 0) {
    throw new Stop(
      `${script} stopped: ${[command, ...args].join(' ')} failed with exit code ${code}`,
      code,
    );
  }
  return stdout.trimEnd();
}

/** A tool's exit code and output; its error output goes to the terminal. */
export async function capture(
  script: string,
  command: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string }> {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'], env });
  let stdout = '';
  child.stdout!.setEncoding('utf8').on('data', chunk => (stdout += chunk));
  return { code: await ended(script, command, child), stdout };
}

/**
 * The exit code once the tool ended; a stop signal this process receives goes on to it and
 * stops the script, with the code a shell gives a process the signal ended. A tool that is
 * missing stops the script.
 */
export async function ended(
  script: string,
  command: string,
  child: ReturnType<typeof spawn>,
): Promise<number> {
  let result: Awaited<ReturnType<typeof exitOf>>;
  try {
    result = await exitOf(child);
  } catch (error) {
    throw new Stop(`${command}: ${(error as Error).message}`);
  }
  if (result.signal) throw stoppedBy(script, result.signal);
  return result.code;
}

/** The stop a signal makes, with the code a shell gives a process the signal ended. */
export function stoppedBy(script: string, signal: NodeJS.Signals): Stop {
  return new Stop(`${script} stopped by ${signal}`, 128 + constants.signals[signal]);
}
