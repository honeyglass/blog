import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { test, expect } from '@playwright/test';
import { repositoryOf } from '../scripts/lib/github.ts';

/**
 * `pnpm run sync` (scripts/sync.ts), every branch of it, in scratch repositories.
 *
 * `origin` is a bare repository that stands in for GitHub, `seed` pushes to it what GitHub
 * would get from elsewhere, and `checkout` is the person's checkout the sync runs in. The
 * checkout names origin as the person's does, `git@<ssh host alias>:honeyglass/blog`; a fake
 * ssh (GIT_SSH_COMMAND) carries git's fetch to the bare repository. Real git does the fetch
 * and the rebase. `gh` and `pnpm` are fakes on PATH: gh answers the two API calls from the
 * case's data and refuses any other call, pnpm writes down what it was asked to run.
 * Nothing reaches GitHub, and nothing is pushed.
 */

const syncScript = fileURLToPath(new URL('../scripts/sync.ts', import.meta.url));

/* The deploy needs format and test, and test needs build: build is needed through test. */
const CI_YML = `jobs:
  format: {}
  build: {}
  test:
    needs: build
    strategy:
      matrix:
        project: [visual, content]
  local-tooling:
    needs: build
  deploy-dry-run: {}
  deploy:
    name: Deploy honey.glass
    needs: [format, test]
`;

const GREEN = {
  format: 'success',
  build: 'success',
  'test (visual)': 'success',
  'test (content)': 'success',
  'local-tooling': 'success',
  'deploy-dry-run': 'success',
  'Deploy honey.glass': 'success',
};

type Jobs = Record<string, string | null>;

/** Git without the machine's config, so no signing, hook path or autostash of this machine applies. */
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Sync Test',
  GIT_AUTHOR_EMAIL: 'sync@example.invalid',
  GIT_COMMITTER_NAME: 'Sync Test',
  GIT_COMMITTER_EMAIL: 'sync@example.invalid',
  GIT_SSH_VARIANT: 'simple',
};

/** origin as the person's checkout names it: an ssh host alias, not github.com. */
const ORIGIN_URL = 'git@id_rsa_example:honeyglass/blog';
const REPOS = 'repos/honeyglass/blog';

/*
 * Answers `gh api --hostname github.com <path>` alone. Like gh, it keeps colours in a pipe
 * when CLICOLOR_FORCE is anything but 0 or GH_FORCE_TTY is set.
 */
const FAKE_GH = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, 'gh ' + args.join(' ') + '\\n');
const fake = JSON.parse(fs.readFileSync(process.env.FAKE_GH, 'utf8'));
if (fake.error) { console.error(fake.error); process.exit(4); }
const named = args.length === 4 && args[0] === 'api' && args[1] === '--hostname' && args[2] === 'github.com';
const answer = named ? fake.answers[args[3]] : undefined;
if (!answer) { console.error('fake gh: unexpected call: ' + args.join(' ')); process.exit(1); }
const colours = (process.env.CLICOLOR_FORCE && process.env.CLICOLOR_FORCE !== '0') || process.env.GH_FORCE_TTY;
const text = JSON.stringify(answer);
process.stdout.write(colours ? '\\x1b[1;38m' + text + '\\x1b[m' : text);
`;

/* FAKE_PNPM_WAIT names a call that runs until a signal comes, and writes the signal down. */
/*
 * Writes down each call, with " (worktree)" when it runs outside the checkout. The test
 * call also writes FAKE_TREE: where it ran, its files and README.md, as the tests see them.
 */
const FAKE_PNPM = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const call = process.argv.slice(2).join(' ');
const here = fs.realpathSync(process.cwd());
const where = here === fs.realpathSync(process.env.FAKE_CHECKOUT) ? '' : ' (worktree)';
fs.appendFileSync(process.env.FAKE_LOG, 'pnpm ' + call + where + '\\n');
if (call.startsWith('run test ')) {
  const files = fs.readdirSync(here, { recursive: true }).filter(f => !f.startsWith('.git' + path.sep) && f !== '.git');
  const readme = fs.readFileSync(path.join(here, 'README.md'), 'utf8');
  fs.writeFileSync(process.env.FAKE_TREE, JSON.stringify({ dir: here, files: files.sort(), readme }));
}
if (call === process.env.FAKE_PNPM_WAIT) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) {
    process.on(signal, () => {
      fs.appendFileSync(process.env.FAKE_LOG, 'signal ' + signal + '\\n');
      process.exit(1);
    });
  }
  setTimeout(() => process.exit(0), 30000);
} else {
  const code = JSON.parse(process.env.FAKE_PNPM_EXIT || '{}')[call] ?? 0;
  console.log('fake pnpm ' + call + ': exit ' + code);
  process.exit(code);
}
`;

/** Carries git's fetch of honeyglass/blog to the bare repository; any other repository is not found. */
function fakeSsh(origin: string): string {
  return `#!/bin/sh
case "$*" in
  *"'honeyglass/blog'"*) exec git upload-pack '${origin}' ;;
esac
echo 'ERROR: Repository not found.' >&2
exit 128
`;
}

/** Runs the real git, except that `git diff --quiet` ends with FAKE_GIT_DIFF_EXIT. */
const REAL_GIT = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const FAKE_GIT = `#!/bin/sh
if [ "$1" = diff ] && [ "$2" = --quiet ]; then exit "$FAKE_GIT_DIFF_EXIT"; fi
exec '${REAL_GIT}' "$@"
`;

class Scratch {
  readonly dir = mkdtempSync(join(tmpdir(), 'honey-glass-sync-test-'));
  readonly origin = join(this.dir, 'origin.git');
  readonly seed = join(this.dir, 'seed');
  readonly checkout = join(this.dir, 'checkout');
  readonly bin = join(this.dir, 'bin');
  readonly log = join(this.dir, 'calls.log');
  readonly ghData = join(this.dir, 'gh.json');
  /** The environment of git here and of the sync: no machine config, the fake ssh. */
  readonly env = { ...process.env, ...GIT_ENV, GIT_SSH_COMMAND: join(this.bin, 'ssh') };

  constructor() {
    mkdirSync(this.bin);
    for (const [name, text] of [
      ['gh', FAKE_GH],
      ['pnpm', FAKE_PNPM],
      ['ssh', fakeSsh(this.origin)],
    ]) {
      writeFileSync(join(this.bin, name), text);
      chmodSync(join(this.bin, name), 0o755);
    }
    writeFileSync(this.log, '');

    this.git(this.dir, 'init', '--quiet', '--bare', '--initial-branch=main', this.origin);
    this.git(this.dir, 'clone', '--quiet', this.origin, this.seed);
    this.commit(this.seed, {
      '.github/workflows/ci.yml': CI_YML,
      'pnpm-lock.yaml': 'lockfileVersion: 1\n',
      'README.md': 'first line\n',
    });
    this.git(this.seed, 'push', '--quiet', 'origin', 'HEAD:main');
    this.git(this.dir, 'clone', '--quiet', this.origin, this.checkout);
    this.git(this.checkout, 'remote', 'set-url', 'origin', ORIGIN_URL);
  }

  git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {
      cwd,
      env: this.env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // A blocking child stops the worker's event loop, so the test's timeout cannot end it.
      timeout: 20_000,
    }).trim();
  }

  commit(cwd: string, files: Record<string, string>): string {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(cwd, path, '..'), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }
    this.git(cwd, 'add', '--all');
    this.git(cwd, 'commit', '--quiet', '--message', `change ${Object.keys(files).join(', ')}`);
    return this.git(cwd, 'rev-parse', 'HEAD');
  }

  /** A commit that GitHub got from elsewhere. */
  push(files: Record<string, string>): string {
    const sha = this.commit(this.seed, files);
    this.git(this.seed, 'push', '--quiet', 'origin', 'HEAD:main');
    return sha;
  }

  head(cwd = this.checkout): string {
    return this.git(cwd, 'rev-parse', 'HEAD');
  }

  /**
   * What GitHub answers for origin/main's head: one run of ci.yml for its push (none when
   * `runs` is empty) whose jobs end as given; `null` is a job still running.
   */
  github(jobs: Jobs, { status = 'completed', runs = [WORKFLOW_RUN] } = {}) {
    const sha = this.git(this.origin, 'rev-parse', 'main');
    const checkRuns = Object.entries(jobs).map(([name, conclusion]) => ({
      name,
      status: conclusion === null ? 'in_progress' : 'completed',
      conclusion,
      app: { slug: 'github-actions' },
    }));
    const workflowRuns = runs.map(run => ({ ...run, head_sha: sha, status }));
    writeFileSync(
      this.ghData,
      JSON.stringify({
        answers: {
          [`${REPOS}/actions/runs?head_sha=${sha}&event=push&branch=main&per_page=100`]: {
            total_count: workflowRuns.length,
            workflow_runs: workflowRuns,
          },
          [`${REPOS}/check-suites/${WORKFLOW_RUN.check_suite_id}/check-runs?filter=latest&per_page=100`]:
            { total_count: checkRuns.length, check_runs: checkRuns },
        },
      }),
    );
  }

  readonly treeFile = join(this.dir, 'tree.json');

  /** The environment of a sync run: fakes first on PATH. */
  syncEnv(env: Record<string, string>): NodeJS.ProcessEnv {
    return {
      ...this.env,
      PATH: `${this.bin}:${process.env.PATH}`,
      FAKE_GH: this.ghData,
      FAKE_LOG: this.log,
      FAKE_CHECKOUT: this.checkout,
      FAKE_TREE: this.treeFile,
      ...env,
    };
  }

  /** What the test step saw: where it ran, its files and README.md. */
  testedTree(): { dir: string; files: string[]; readme: string } {
    return JSON.parse(readFileSync(this.treeFile, 'utf8'));
  }

  /** The worktrees git knows of in the checkout's repository. */
  worktrees(): string[] {
    return this.git(this.checkout, 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter(line => line.startsWith('worktree '));
  }

  calls(): string[] {
    return readFileSync(this.log, 'utf8').trim().split('\n').filter(Boolean);
  }

  /** Runs the sync; its output and error output land in one file, in the order a terminal shows them. */
  sync(env: Record<string, string> = {}) {
    const outputFile = join(this.dir, 'output.txt');
    const fd = openSync(outputFile, 'w');
    const result = spawnSync(process.execPath, [syncScript], {
      cwd: this.checkout,
      env: this.syncEnv(env),
      stdio: ['ignore', fd, fd],
      // A blocking child stops the worker's event loop, so the test's timeout cannot end it.
      timeout: 20_000,
    });
    closeSync(fd);
    if (result.error) throw result.error;
    const output = stripVTControlCharacters(readFileSync(outputFile, 'utf8'));
    const calls = this.calls();
    return { code: result.status, output, lastLine: output.trim().split('\n').pop(), calls };
  }

  /** Runs the sync until `call` shows in the fakes' log, then sends it `signal`. */
  async syncStoppedAt(call: string, signal: NodeJS.Signals) {
    const sync = spawn(process.execPath, [syncScript], {
      cwd: this.checkout,
      env: this.syncEnv({ FAKE_PNPM_WAIT: call.slice('pnpm '.length).replace(IN_WORKTREE, '') }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    sync.stdout.on('data', chunk => (output += chunk));
    sync.stderr.on('data', chunk => (output += chunk));
    const ended = new Promise<number | null>(resolve => sync.on('close', resolve));
    while (!this.calls().includes(call)) await new Promise(r => setTimeout(r, 50));
    sync.kill(signal);
    const code = await ended;
    return { code, output: stripVTControlCharacters(output), calls: this.calls() };
  }

  remove() {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

const WORKFLOW_RUN = {
  id: 2,
  path: '.github/workflows/ci.yml',
  head_branch: 'main',
  html_url: 'https://github.com/honeyglass/blog/actions/runs/2',
  check_suite_id: 22,
};

const TEST = 'pnpm run test --project=content --project=visual --update-snapshots=none';
const IN_WORKTREE = ' (worktree)';
/** What the sync runs for commits of its own, each in the temporary worktree. */
const AT_HEAD = ['pnpm install --frozen-lockfile', 'pnpm run build:only', TEST].map(
  call => call + IN_WORKTREE,
);

let scratch: Scratch;
test.beforeEach(() => {
  scratch = new Scratch();
});
test.afterEach(() => {
  scratch.remove();
});

test.describe('CI of origin/main', () => {
  test('green and nothing of your own: in sync, no install, no test', () => {
    const sha = scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    const { code, lastLine, calls } = scratch.sync();
    expect(code).toBe(0);
    expect(scratch.head()).toBe(sha);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([]);
  });

  test('red: names the failed jobs and the run, and leaves the checkout as it was', () => {
    const before = scratch.head();
    scratch.push({ 'README.md': 'first line\nred\n' });
    scratch.github({ ...GREEN, 'test (visual)': 'failure', format: 'cancelled' });
    const { code, output, calls } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('CI is red on origin/main');
    expect(output).toContain('test (visual) (failure)');
    expect(output).toContain('format (cancelled)');
    expect(output).toContain(WORKFLOW_RUN.html_url);
    expect(scratch.head()).toBe(before);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([]);
  });

  test('red in a job the deploy needs through another one', () => {
    scratch.push({ 'README.md': 'first line\nbuild broke\n' });
    scratch.github({ ...GREEN, build: 'failure', 'test (visual)': 'skipped' });
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('build (failure)');
    expect(output).toContain('test (visual) (skipped)');
  });

  // A ci.yml GitHub cannot read ends the run before any job starts.
  test('a finished run without the jobs the deploy needs is red', () => {
    scratch.push({ 'README.md': 'first line\nbroken workflow\n' });
    scratch.github({});
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('format (did not run)');
    expect(output).toContain('build (did not run)');
    expect(output).toContain('test (did not run)');
  });

  test('still running: the sync goes on and says so in the last line', () => {
    const sha = scratch.push({ 'README.md': 'first line\nrunning\n' });
    scratch.github(
      { format: 'success', build: 'success', 'test (visual)': null },
      { status: 'in_progress' },
    );
    const { code, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(scratch.head()).toBe(sha);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI running`);
  });

  test('still running, but a job the deploy needs already failed: red', () => {
    const before = scratch.head();
    scratch.push({ 'README.md': 'first line\nfailing early\n' });
    scratch.github({ format: 'failure', build: null }, { status: 'in_progress' });
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('format (failure)');
    expect(scratch.head()).toBe(before);
  });

  test('a red job the deploy does not need is a warning only', () => {
    const sha = scratch.push({ 'README.md': 'first line\ntooling red\n' });
    scratch.github({
      ...GREEN,
      'local-tooling': 'failure',
      'deploy-dry-run': 'timed_out',
      comment: 'skipped',
    });
    const { code, output, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(output).toContain('warning: local-tooling (failure)');
    expect(output).toContain('warning: deploy-dry-run (timed_out)');
    expect(output).not.toContain('comment (skipped)');
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
  });

  test('no run of ci.yml for the push, only one of another workflow: stops', () => {
    const before = scratch.head();
    scratch.push({ 'README.md': 'first line\nno CI\n' });
    scratch.github(GREEN, {
      runs: [{ ...WORKFLOW_RUN, path: '.github/workflows/dependabot-auto-merge.yml' }],
    });
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('GitHub has no run of .github/workflows/ci.yml');
    expect(scratch.head()).toBe(before);
  });

  test('gh fails: stops with its message and its exit code', () => {
    writeFileSync(
      scratch.ghData,
      JSON.stringify({ error: 'gh: To get started, run gh auth login' }),
    );
    const { code, output } = scratch.sync();
    expect(code).toBe(4);
    expect(output).toContain('gh auth login');
  });

  test('an answer of GitHub that is not complete stops the sync', () => {
    scratch.github(GREEN);
    const data = JSON.parse(readFileSync(scratch.ghData, 'utf8'));
    for (const answer of Object.values(data.answers) as { total_count: number }[]) {
      answer.total_count += 100;
    }
    writeFileSync(scratch.ghData, JSON.stringify(data));
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('the answer is not complete');
  });

  test('a ci.yml without the job deploy stops the sync', () => {
    scratch.push({ '.github/workflows/ci.yml': 'jobs:\n  build: {}\n' });
    scratch.github(GREEN);
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('has no job deploy');
  });
});

test.describe('before it touches anything', () => {
  /** Stops with nothing fetched, nothing asked of GitHub, nothing run. */
  function expectUntouched(sync: ReturnType<Scratch['sync']>, fetched: string) {
    expect(sync.code).toBe(1);
    expect(scratch.git(scratch.checkout, 'rev-parse', 'origin/main')).toBe(fetched);
    expect(sync.calls).toEqual([]);
  }

  test('on a branch other than main: stops and names it', () => {
    const fetched = scratch.head();
    scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    scratch.git(scratch.checkout, 'switch', '--quiet', '--create', 'draft');
    const sync = scratch.sync();
    expect(sync.output).toContain(
      'sync stopped: it runs on main, the branch that is pushed, and HEAD is on draft.',
    );
    expectUntouched(sync, fetched);
  });

  test('on a detached HEAD: stops', () => {
    const fetched = scratch.head();
    scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    scratch.git(scratch.checkout, 'switch', '--quiet', '--detach', 'HEAD');
    const sync = scratch.sync();
    expect(sync.output).toContain('HEAD is detached.');
    expectUntouched(sync, fetched);
  });
});

test.describe('the tested tree is HEAD', () => {
  test('untracked, locally excluded and ignored files of the checkout do not reach it', () => {
    scratch.push({ '.gitignore': '.env\n' });
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    mkdirSync(join(scratch.checkout, 'src/drafts/new'), { recursive: true });
    writeFileSync(join(scratch.checkout, 'src/drafts/new/article.md'), 'left out\n');
    writeFileSync(join(scratch.checkout, '.git/info/exclude'), 'excluded.md\n');
    writeFileSync(join(scratch.checkout, 'excluded.md'), 'left out\n');
    writeFileSync(join(scratch.checkout, '.env'), 'PUBLIC_X=1\n');
    const { code, calls } = scratch.sync();
    expect(code).toBe(0);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual(AT_HEAD);
    const tested = scratch.testedTree();
    expect(tested.files).toContain('article.md');
    for (const file of ['src', 'excluded.md', '.env']) expect(tested.files).not.toContain(file);
  });

  test('a change an index flag hides from git does not reach it', () => {
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n', 'notes.md': 'committed\n' });
    scratch.git(scratch.checkout, 'update-index', '--assume-unchanged', 'README.md');
    writeFileSync(join(scratch.checkout, 'README.md'), 'first line\nhidden change\n');
    scratch.git(scratch.checkout, 'update-index', '--skip-worktree', 'notes.md');
    writeFileSync(join(scratch.checkout, 'notes.md'), 'hidden change\n');
    const { code } = scratch.sync();
    expect(code).toBe(0);
    expect(scratch.testedTree().readme).toBe('first line\n');
  });

  test('the temporary worktree is gone after a pass, a red test and a failed build', () => {
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const cases: Record<string, string>[] = [
      {},
      { FAKE_PNPM_EXIT: JSON.stringify({ [TEST.slice('pnpm '.length)]: 1 }) },
      { FAKE_PNPM_EXIT: JSON.stringify({ 'run build:only': 2 }) },
    ];
    for (const env of cases) {
      rmSync(scratch.treeFile, { force: true });
      const { output } = scratch.sync(env);
      const worktree = output.match(/\(in (\S+)\)/)?.[1];
      expect(worktree, JSON.stringify(env)).toBeTruthy();
      expect(existsSync(worktree!)).toBe(false);
      expect(scratch.worktrees()).toHaveLength(1);
    }
  });

  test('a red test names the checkout as the place to accept a change', () => {
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const { code, output } = scratch.sync({
      FAKE_PNPM_EXIT: JSON.stringify({ [TEST.slice('pnpm '.length)]: 1 }),
    });
    expect(code).toBe(1);
    expect(output).toContain(
      `The tests ran in a temporary worktree of HEAD, now removed: run a command that accepts a change in this checkout, ${realpathSync(scratch.checkout)}`,
    );
  });
});

test.describe('the checkout', () => {
  test('git fetch fails: stops at the fetch', () => {
    scratch.git(
      scratch.checkout,
      'remote',
      'set-url',
      'origin',
      'git@id_rsa_example:honeyglass/missing',
    );
    const { code, output, calls } = scratch.sync();
    expect(code).not.toBe(0);
    expect(output).toContain('sync stopped: git fetch origin failed');
    expect(calls).toEqual([]);
  });

  test("a changed tracked file stops the rebase with git's message", () => {
    const before = scratch.head();
    scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    scratch.git(scratch.checkout, 'config', 'rebase.autoStash', 'true');
    writeFileSync(join(scratch.checkout, 'README.md'), 'first line\nnot committed\n');
    const { code, output, calls } = scratch.sync();
    expect(code).not.toBe(0);
    expect(output).toMatch(/cannot rebase: You have unstaged changes/);
    expect(scratch.head()).toBe(before);
    expect(readFileSync(join(scratch.checkout, 'README.md'), 'utf8')).toBe(
      'first line\nnot committed\n',
    );
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([]);
  });

  test('a conflict stops the rebase and names git rebase --abort', () => {
    scratch.push({ 'README.md': 'changed on GitHub\n' });
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'README.md': 'changed here\n' });
    const { code, output, calls } = scratch.sync();
    expect(code).not.toBe(0);
    expect(output).toMatch(/CONFLICT/);
    expect(output).toContain('git rebase --abort');
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([]);

    // Run again while the rebase stands halfway: HEAD is on no branch.
    const again = scratch.sync();
    expect(again.code).toBe(1);
    expect(again.output).toContain('HEAD is detached');
    expect(again.output).toContain('git rebase --abort');
  });

  test('pnpm-lock.yaml changed: installs from the lockfile', () => {
    scratch.push({ 'pnpm-lock.yaml': 'lockfileVersion: 2\n' });
    scratch.github(GREEN);
    const { code, calls } = scratch.sync();
    expect(code).toBe(0);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([
      'pnpm install --frozen-lockfile',
    ]);
  });

  test('the install fails: stops with its exit code', () => {
    scratch.push({ 'pnpm-lock.yaml': 'lockfileVersion: 2\n' });
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const { code, output, calls } = scratch.sync({
      FAKE_PNPM_EXIT: JSON.stringify({ 'install --frozen-lockfile': 3 }),
    });
    expect(code).toBe(3);
    expect(output).toContain(
      'sync stopped: pnpm install --frozen-lockfile failed with exit code 3',
    );
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([
      'pnpm install --frozen-lockfile',
    ]);
  });
});

test.describe('commits of your own', () => {
  test('are rebased, built and tested with content and visual', () => {
    const upstream = scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const { code, lastLine, calls } = scratch.sync();
    expect(code).toBe(0);
    expect(scratch.git(scratch.checkout, 'rev-parse', 'HEAD~1')).toBe(upstream);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual(AT_HEAD);
    expect(lastLine).toBe(
      `1 commit of your own on ${upstream.slice(0, 7)}: content and visual passed; CI green`,
    );
  });

  test('a red test ends the sync with the test exit code', () => {
    const upstream = scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github({ ...GREEN, 'test (content)': null }, { status: 'in_progress' });
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    scratch.commit(scratch.checkout, { 'article.md': 'mine, longer\n' });
    const { code, lastLine } = scratch.sync({
      FAKE_PNPM_EXIT: JSON.stringify({ [TEST.slice('pnpm '.length)]: 1 }),
    });
    expect(code).toBe(1);
    expect(lastLine).toBe(
      `2 commits of your own on ${upstream.slice(0, 7)}: content and visual failed with exit code 1; CI running`,
    );
  });

  test('a failed build stops before the tests', () => {
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const { code, calls } = scratch.sync({
      FAKE_PNPM_EXIT: JSON.stringify({ 'run build:only': 2 }),
    });
    expect(code).toBe(2);
    expect(calls.filter(call => call.startsWith('pnpm'))).toEqual(AT_HEAD.slice(0, 2));
  });

  test('nothing is pushed, and gh is only asked to read', () => {
    const remote = scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const { code, calls } = scratch.sync();
    expect(code).toBe(0);
    expect(scratch.git(scratch.origin, 'rev-parse', 'main')).toBe(remote);
    expect(calls.filter(call => call.startsWith('gh'))).toEqual([
      expect.stringMatching(
        /^gh api --hostname github\.com repos\/honeyglass\/blog\/actions\/runs\?/,
      ),
      expect.stringMatching(
        /^gh api --hostname github\.com repos\/honeyglass\/blog\/check-suites\/22\/check-runs\?/,
      ),
    ]);
  });
});

test.describe('the repository CI is read in', () => {
  test('is the one origin names on github.com, whatever gh would pick itself', () => {
    const sha = scratch.push({ 'README.md': 'first line\nfrom GitHub\n' });
    scratch.github(GREEN);
    // gh would take upstream before origin, and GH_REPO and GH_HOST before both.
    scratch.git(scratch.checkout, 'remote', 'add', 'upstream', 'git@github.com:other/fork');
    const { code, lastLine, calls } = scratch.sync({
      GH_REPO: 'other/fork',
      GH_HOST: 'ghe.example.com',
    });
    expect(code).toBe(0);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
    for (const call of calls.filter(c => c.startsWith('gh'))) {
      expect(call).toMatch(/^gh api --hostname github\.com repos\/honeyglass\/blog\//);
    }
  });

  test('an origin that names no GitHub repository stops it before the fetch', () => {
    for (const url of [scratch.origin, `file://${scratch.origin}`]) {
      scratch.git(scratch.checkout, 'remote', 'set-url', 'origin', url);
      const { code, output, calls } = scratch.sync();
      expect(code, url).toBe(1);
      expect(output).toContain(`origin is ${url}, which names no GitHub repository`);
      expect(calls).toEqual([]);
    }
  });

  test('repositoryOf reads owner and name from the URL forms git uses', () => {
    const allowed = {
      'git@id_rsa_home:honeyglass/blog': 'honeyglass/blog',
      'git@github.com:honeyglass/blog.git': 'honeyglass/blog',
      'ssh://git@github.com/honeyglass/blog.git': 'honeyglass/blog',
      'ssh://git@github.com:22/honeyglass/blog': 'honeyglass/blog',
      'https://github.com/honeyglass/blog': 'honeyglass/blog',
      'https://github.com/honey-glass/my.blog_2.git': 'honey-glass/my.blog_2',
    };
    for (const [url, repository] of Object.entries(allowed)) {
      expect(repositoryOf(url), url).toBe(repository);
    }
    for (const url of [
      '/tmp/origin.git',
      'file:///tmp/origin.git',
      'git://github.com/honeyglass/blog',
      'https://github.com/honeyglass/blog/tree',
      'https://github.com/honeyglass/blog?x=1',
      'git@github.com:honeyglass/..',
      'git@github.com:-honeyglass/blog',
      'git@github.com:honey glass/blog',
      'C:/work/blog',
    ]) {
      expect(repositoryOf(url), url).toBeUndefined();
    }
  });
});

test.describe('what CI says, read exactly', () => {
  test('a job the deploy needs still running in a finished run is running, not green', () => {
    const sha = scratch.push({ 'README.md': 'first line\nre-run\n' });
    scratch.github({ ...GREEN, 'test (visual)': null });
    const { code, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI running`);
  });

  test('every job the deploy needs passed while the run goes on: green', () => {
    const sha = scratch.push({ 'README.md': 'first line\ntooling slow\n' });
    scratch.github({ ...GREEN, 'local-tooling': null }, { status: 'in_progress' });
    const { code, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
  });

  test('only a run of the push to main counts', () => {
    const before = scratch.head();
    scratch.push({ 'README.md': 'first line\nother branch\n' });
    scratch.github(GREEN, { runs: [{ ...WORKFLOW_RUN, head_branch: 'feature' }] });
    const { code, output } = scratch.sync();
    expect(code).toBe(1);
    expect(output).toContain('GitHub has no run of .github/workflows/ci.yml');
    expect(scratch.head()).toBe(before);
  });

  test("a newer run of another branch does not replace main's run", () => {
    const sha = scratch.push({ 'README.md': 'first line\ntwo runs\n' });
    scratch.github(GREEN, {
      runs: [WORKFLOW_RUN, { ...WORKFLOW_RUN, id: 3, head_branch: 'feature', check_suite_id: 33 }],
    });
    const { code, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
  });

  test('a ci.yml that is no YAML stops it, naming the file and the commit', () => {
    for (const text of ['jobs:\n  build: {}\n  build: {}\n', 'jobs: [\n']) {
      const sha = scratch.push({ '.github/workflows/ci.yml': text });
      scratch.github(GREEN);
      const { code, output } = scratch.sync();
      expect(code).toBe(1);
      expect(output).toContain(`.github/workflows/ci.yml at ${sha} is no YAML the sync can read`);
      expect(output).not.toMatch(/^\s+at /m);
    }
  });

  test('colours gh is told to keep do not reach the JSON', () => {
    const forced: Record<string, string>[] = [{ CLICOLOR_FORCE: '1' }, { GH_FORCE_TTY: '1' }];
    for (const env of forced) {
      const sha = scratch.push({ 'README.md': `first line\n${JSON.stringify(env)}\n` });
      scratch.github(GREEN);
      const { code, lastLine } = scratch.sync(env);
      expect(code, JSON.stringify(env)).toBe(0);
      expect(lastLine).toBe(`in sync with ${sha.slice(0, 7)}; CI green`);
    }
  });
});

test.describe('the rebase', () => {
  test('a commit removed from main is not put back', () => {
    const removed = scratch.push({ 'README.md': 'first line\nremoved later\n' });
    scratch.github(GREEN);
    expect(scratch.sync().code).toBe(0);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });

    // main is rewritten without that commit, as only an admin can.
    scratch.git(scratch.seed, 'reset', '--quiet', '--hard', 'HEAD~1');
    const rewritten = scratch.commit(scratch.seed, { 'other.md': 'instead\n' });
    scratch.git(scratch.seed, 'push', '--quiet', '--force', 'origin', 'HEAD:main');
    scratch.github(GREEN);

    const { code, lastLine } = scratch.sync();
    expect(code).toBe(0);
    expect(lastLine).toBe(
      `1 commit of your own on ${rewritten.slice(0, 7)}: content and visual passed; CI green`,
    );
    expect(scratch.git(scratch.checkout, 'rev-parse', 'HEAD~1')).toBe(rewritten);
    expect(scratch.git(scratch.checkout, 'log', '--format=%H')).not.toContain(removed);
  });

  test('a git diff that fails stops it with git exit code', () => {
    const bin = join(scratch.dir, 'git-bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'git'), FAKE_GIT);
    chmodSync(join(bin, 'git'), 0o755);
    for (const exit of ['128', '129']) {
      scratch.push({ 'pnpm-lock.yaml': `lockfileVersion: ${exit}\n` });
      scratch.github(GREEN);
      const { code, output, calls } = scratch.sync({
        PATH: `${scratch.bin}:${bin}:${process.env.PATH}`,
        FAKE_GIT_DIFF_EXIT: exit,
      });
      expect(code).toBe(Number(exit));
      expect(output).toMatch(new RegExp(`git diff --quiet .* failed with exit code ${exit}`));
      expect(calls.filter(call => call.startsWith('pnpm'))).toEqual([]);
      scratch.git(scratch.checkout, 'reset', '--quiet', '--hard', 'origin/main');
    }
  });
});

test.describe('a stop signal', () => {
  test('goes on to the step that runs, and ends the sync with it', async () => {
    scratch.github(GREEN);
    scratch.commit(scratch.checkout, { 'article.md': 'mine\n' });
    const codes = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGQUIT: 131 };
    for (const [signal, exit] of Object.entries(codes) as [NodeJS.Signals, number][]) {
      writeFileSync(scratch.log, '');
      const { code, output, calls } = await scratch.syncStoppedAt(AT_HEAD[2], signal);
      expect(
        calls.filter(call => !call.startsWith('gh')),
        signal,
      ).toEqual([...AT_HEAD, `signal ${signal}`]);
      expect(output).toContain(`sync stopped by ${signal}`);
      expect(code).toBe(exit);
      // The temporary worktree is gone with it.
      const worktree = output.match(/\(in (\S+)\)/)?.[1];
      expect(existsSync(worktree!)).toBe(false);
      expect(scratch.worktrees()).toHaveLength(1);
    }
  });
});
