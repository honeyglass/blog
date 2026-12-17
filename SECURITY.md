# Security

blog follows the shared rules of the organization honeyglass against supply chain attacks; they
stand in [honeyglass/actions' SECURITY.md](https://github.com/honeyglass/actions/blob/main/SECURITY.md).
This file names only what blog adds or does differently, and what is left to you.

## Report a vulnerability

Do not open an issue for a vulnerability. Report it in private, through
[the form of this repository](https://github.com/honeyglass/blog/security/advisories/new).
Only you and the people who maintain the repository see the report until the fix is published.

## Rules of blog

blog is the website honey.glass. CI builds and tests it, and the job `deploy` of `ci.yml`
publishes it on Cloudflare Pages. Unlike the shared rule, that job gets secrets: the Cloudflare
token and the id of the Cloudflare account.

### The deploy

| Rule | Protects against | Set in |
| :--- | :--- | :--- |
| Only a push to `main` deploys, after the jobs format, lint, typecheck, build and test passed | a pull request, or a commit whose website checks failed, that reaches the website | `ci.yml`, job `deploy` |
| Only `main`'s newest commit deploys, one deploy at a time | an older run that puts an older version back on the website | `ci.yml`, job `deploy` |
| The Cloudflare token reaches only the step that runs wrangler, in a job that installs `deploy/` and the supply check, no package of the website, and runs no install script | a package of the website that reads the token | `ci.yml`, `deploy/` |
| Dependabot proposes a version update for `deploy/` once it is 14 days old, not three | no attack: wrangler's packages are often a day or two old, and the check of dependabot-auto-merge holds a new package for 14 days, so the update merges by itself | `.github/dependabot.yml` |

### CI and your machine

| Rule | Protects against | Set in |
| :--- | :--- | :--- |
| Every job that runs npm code can only read; the job `comment`, which can write a pull request comment, runs no npm code, takes its script from the pull request's base commit and checks the shape of every value it posts | code of a pull request from a fork or from Dependabot that writes with the token, and a test report that turns into a link or a mention | `ci.yml`, `.github/scripts/comment-failed-tests.cjs` |
| No job restores a cache | a package store or image another run saved | `ci.yml` |
| The tests and the deploy take the build by its id, not by its name | a build that a later job replaced | `ci.yml` |
| `pnpm run sync` goes on only when every job the deploy needs succeeded on `main` or is still running, tests your own commits in a fresh checkout, and never pushes | a push onto a red `main`, and a test that passes only with a file of your checkout | `scripts/sync.ts`, `scripts/lib/ci.ts` |
| `pnpm run ci:watch` only reads: it fetches nothing, pushes nothing, and asks GitHub only with GET | a watch after the push that changes the repository or GitHub, since `/sync` runs it without asking | `scripts/watch-ci.ts`, `scripts/lib/ci.ts` |
| Only you start `/sync`, which commits, runs `pnpm run sync`, pushes `main` and runs `pnpm run ci:watch` without asking, and follows their output with the Monitor tool; `tail` is allowed only on `.sync.log`, the progress file of `/sync`, so the session reads no other file without asking | a session that a README or a web page tricked into pushing in your name; the ruleset of `main` cannot tell who started a push with your credentials | `.claude/skills/sync/SKILL.md` |

### Screenshot tests

The screenshot tests compare the pages with saved images and page trees, the baselines.

| Rule | Protects against | Set in |
| :--- | :--- | :--- |
| A baseline is written only on your machine; CI only compares | a workflow that changes a baseline | `playwright.config.ts` |
| A test run by a `pnpm run` script runs the browsers in the Playwright image without a network, environment variables or mounts; they reach only the one port of your machine their test needs | a script of the website that reaches the internet, a secret or another program on your machine | `scripts/browser-server.ts`, `tests/connect-options.ts` |
| In `tests/visual.spec.ts`, every request the page's route sees goes only to the preview of the website; a WebSocket and the later hops of a redirect find no network | a request to any other address | `tests/visual.spec.ts` |
| In `tests/visual.spec.ts`, only a browser that runs on Linux makes a screenshot | a screenshot baseline from your Mac's browser | `tests/visual.spec.ts` |

The install scripts blog may run and the package it hoists stand in the
[supply check's reference](https://github.com/honeyglass/actions/blob/main/supply-check/REFERENCE.md).

## An example

The example shows how the Cloudflare token stays away from the packages of the website.

1. A push to `main` starts `ci.yml`. The job `deploy` waits for the jobs format, lint,
   typecheck, build and test.
2. It installs `deploy/`, whose lockfile holds wrangler and its packages, without install
   scripts. No package of the website is in this job.
3. A step without secrets asks GitHub for `main`'s newest commit. An older commit stops here.
4. Only the step `Deploy` gets the token, and it runs `wrangler pages deploy`.

The opposite case is a pull request, one of Dependabot included. The job `deploy-dry-run`, which
runs on every push too, does the same install and runs wrangler without any secret, and nothing
deploys. Once the merge app merges a Dependabot pull request, that merge is a push to `main`, and
it deploys without you.

## What you check yourself

| What you do | Why |
| :--- | :--- |
| Without lean-code, look at `git status` before `/sync` | `/sync` then commits every changed file that `.gitignore` does not exclude, without the secret check of lean-code's `commit_auto`; GitHub refuses only a push with a secret of a known pattern, such as a token or a private key |
| Install with `pnpm install --frozen-lockfile`, as CI does | unlike the shared rule, `package.json` names version ranges such as `"astro": "^7.4.14"`, not exact versions; only the lockfile fixes each version |
| Give write access to blog only to people you trust | a pull request from a branch of blog runs its own `comment` job, with the right to write pull request comments, before you merge it |
| Run the tests through the `pnpm run` scripts of blog, such as `test:visual:update`, never with `pnpm exec playwright test` | only these scripts start the Playwright image; without it the browsers run on your machine, with its network, and a Linux browser outside the image also passes the Linux check |
| Run the tests on a machine whose programs you trust | while the tests run, their server on `127.0.0.1` asks for no password, so a program on your machine can drive its browsers; the server ends with the tests |
| Give a new Cloudflare token the same scope: one account, the permissions Cloudflare Pages Edit (account) and User Details Read (user) | the scope is set in Cloudflare's dashboard, and no check holds it |

Two limits need nothing from you. The Playwright image is named by its tag, not by its digest, so
Microsoft can point the tag at another image, and a minor or patch update of `@playwright/test`
merges by itself and brings the image of its version. The container shares the IPC namespace, the
shared memory, of its host (`--ipc=host`), as Chromium needs it; with no network, the browsers
load no script from outside.

What you check for the shared rules stands in
[honeyglass/actions](https://github.com/honeyglass/actions/blob/main/SECURITY.md#what-you-check-yourself).

## When you add something

1. **A job that runs npm code**: give it `contents: read` only. A job that writes runs no npm
   code, as `comment` does.
2. **A secret**: each one is an exception to the shared rule that you decide. Hand it to the
   one step that needs it, in a job that installs nothing of the website, as `deploy` does.
3. **A screenshot test**: write it in `tests/visual.spec.ts`, or give its file the route and the
   Linux check of that file.
4. **A package or a workflow**: follow the shared rules in
   [honeyglass/actions](https://github.com/honeyglass/actions/blob/main/SECURITY.md#when-you-write-a-workflow).
