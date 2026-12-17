/**
 * Watches CI of origin/main's head commit on github.com until it is decided:
 *
 *   pnpm run ci:watch
 *
 * After `git push origin main`, origin/main is the commit just pushed. The script reads its
 * run of .github/workflows/ci.yml the way `pnpm run sync` does (scripts/lib/ci.ts), every
 * POLL_MS until TIMEOUT_MS. It prints a line that begins with `▸`, also to .sync.log
 * (scripts/lib/ci.ts), when the run is found and each time a job completes, then one last
 * line: green and deployed, red with the failed jobs, or still running when the time is up.
 * It ends with 0 only when every job the deploy needs and the deploy itself succeeded.
 *
 * It only reads git and GitHub: no fetch, no push, and every request to GitHub is a GET.
 * The one file it writes is .sync.log.
 * WATCH_CI_POLL_MS and WATCH_CI_TIMEOUT_MS shorten both for tests/sync.spec.ts.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import {
  type CI,
  ciOf,
  output,
  progress,
  repositoryOfOrigin,
  startProgress,
  Stop,
} from './lib/ci.ts';

/** Fifteen seconds: a run takes about five minutes, and each poll asks GitHub twice. */
const POLL_MS = millisecondsOf('WATCH_CI_POLL_MS', 15_000);
/** Twenty minutes, four times a usual run, and within the 30 minutes a Claude Code Monitor lasts. */
const TIMEOUT_MS = millisecondsOf('WATCH_CI_TIMEOUT_MS', 20 * 60_000);

const red = (s: string) => `\x1b[31m${s}\x1b[0m`;

try {
  process.exitCode = await watch();
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(red(error.message));
  process.exitCode = error.code;
}

async function watch(): Promise<number> {
  startProgress();
  const repository = await repositoryOfOrigin('ci:watch');
  const sha = await output('ci:watch', 'git', ['rev-parse', 'origin/main']);
  const short = await output('ci:watch', 'git', ['rev-parse', '--short', sha]);
  const deadline = Date.now() + TIMEOUT_MS;
  const completed = new Set<string>();
  let url: string | undefined;
  for (;;) {
    const ci = await ciOf('ci:watch', repository, sha);
    if (ci !== undefined) {
      if (url === undefined) progress(`CI of origin/main (${short}): ${ci.url}`);
      url = ci.url;
      for (const job of ci.checkRuns) {
        if (job.status !== 'completed' || completed.has(job.name)) continue;
        completed.add(job.name);
        progress(`${job.name}: ${job.conclusion}`);
      }
      const end = endOf(ci);
      if (end) {
        console.log(end.line);
        return end.code;
      }
    }
    if (Date.now() >= deadline) {
      const where = url ?? `GitHub has no run of ${short} yet`;
      console.log(`CI still running after ${TIMEOUT_MS / 60_000} minutes: ${where}`);
      return 1;
    }
    await sleep(POLL_MS);
  }
}

/**
 * The last line once CI is decided, or undefined while it runs. Red as soon as a job the
 * deploy needs or the deploy failed; green once the deploy succeeded, with the red jobs it
 * does not need.
 */
function endOf(ci: CI): { line: string; code: number } | undefined {
  const failed = [...ci.needs.failed, ...ci.deploy.failed];
  if (failed.length > 0) return { line: `CI red: ${failed.join(', ')}: ${ci.url}`, code: 1 };
  if (ci.needs.state !== 'green' || ci.deploy.state !== 'green') return undefined;
  const warnings = ci.warnings.length > 0 ? ` (red, not needed: ${ci.warnings.join(', ')})` : '';
  return { line: `CI green and deployed${warnings}: ${ci.url}`, code: 0 };
}

/** A whole number of milliseconds from `name`, or `fallback` when it is not set. */
function millisecondsOf(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  if (/^\d+$/.test(value)) return Number(value);
  throw new Error(`${name} is ${value}, not a whole number of milliseconds.`);
}
