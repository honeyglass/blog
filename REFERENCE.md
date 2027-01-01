# honey.glass: reference

Read [README.md](README.md) first; this file holds every detail it leaves out.

- [Requirements](#requirements)
- [Writing a post](#writing-a-post)
- [Commands](#commands)
- [Publishing](#publishing)
- [Testing](#testing)
- [What the tests guard](#what-the-tests-guard)
- [Continuous integration](#continuous-integration)
- [Dependabot](#dependabot)
- [Deployment](#deployment)
- [Project structure](#project-structure)

## Requirements

Each tool the repository needs, and why.

| Tool | Version | Why |
| :--- | :--- | :--- |
| Node | 24, from `.nvmrc` | runs Astro and the scripts; every CI job that builds or tests reads the same file |
| pnpm | 12.31.0, pinned with its sha512 in `package.json` | `corepack enable` installs exactly this one and checks its hash |
| Docker | any | every test run takes its browsers from the Playwright image; on a Mac through colima, which the scripts start when no Docker answers and stop again when they end and no other container runs, but do not install |
| GitHub CLI | logged in with `gh auth login` | `pnpm run sync` and `pnpm run ci:watch` read CI of `main` with it |
| git | with `origin` on GitHub | `pnpm run sync` and `pnpm run ci:watch` read the repository from `origin` |
| Google Chrome | in `/Applications` | renders the diagrams, see [`diagrams/README.md`](diagrams/README.md) |

The install runs no install script of a dependency but those of `esbuild` and `sharp`, and
Playwright downloads no browsers. It does run this repository's own `prepare` script, which
installs the git hook of husky: before each commit it runs ESLint and Prettier on the staged files
of the types `ts`, `mjs`, `js`, `cjs`, `astro`, `html`, `css`, `scss`, `json`, `yml` and `yaml`.
The pnpm settings and their exceptions stand in the shared rules and the supply check's reference,
which [SECURITY.md](SECURITY.md) links.

## Writing a post

A post is a `.md` or `.mdx` file in `src/content/blog/`. Its file name, without the extension,
is its URL: `the-never-type-in-typescript.mdx` is `/blog/the-never-type-in-typescript/`. A file
whose name starts with `_` is ignored.

### Frontmatter

```yaml
title: 'The never type in TypeScript'
excerpt: 'The greatly underestimated never type…'
publishDate: 'February 18 2024'
updatedDate: 'March 31 2024'
tags:
  - typescript
isFeatured: true
seo:
  image:
    src: '/typescript-hierarchy.png'
```

| Field | Required | What it does |
| :--- | :--- | :--- |
| `title` | yes | the title of the post |
| `publishDate` | yes | a calendar day; the site shows the same day on every machine |
| `excerpt` | no | the text under the title in a listing |
| `updatedDate` | no | a calendar day, shown beside the publish date |
| `tags` | no | each tag gets a page under `/tags/` |
| `isFeatured` | no, `false` | `true` puts the post on the home page; every post that is not `hidden` is in the archive |
| `hidden` | no, `false` | `true` keeps the post out of every listing and route, `pnpm run dev` included |
| `seo.title` | no | 5 to 120 characters, for search engines |
| `seo.description` | no | 15 to 160 characters, for search engines |
| `seo.image` | no | `src` and `alt` of the image a link preview shows |
| `seo.pageType` | no, `website` | `website` or `article` |

Images go to `public/` and a post names them as `/<name>`. Every image in the text of a post opens
in a lightbox on click, except the one that is also its `seo.image`.

### Drafts

An unfinished post lies in `src/drafts/`. `pnpm run dev` treats it like a published post, and
`astro build` never reads the folder.

| Where | Frontmatter | `pnpm run dev` | Build and website |
| :--- | :--- | :--- | :--- |
| `src/content/blog/` | none needed | listed | published |
| `src/drafts/` | none needed | listed, with a magenta outline | absent |
| `src/drafts/` | `hidden: true` | absent | absent |

A listed draft appears wherever a published post would: in the archive, on its tag pages, in RSS,
in the "Read Next" links, under its final URL, and on the home page when `isFeatured` is `true`.
The magenta outline takes no space, so the pages keep the layout of the website.

- `.gitignore` names `src/drafts/`, so a draft is never committed. A fresh clone has no such
  folder: create it for your first draft.
- Publishing is moving the file to `src/content/blog/`. The URL stays the same.
- A drawn image of a draft lies beside it as `src/drafts/<name>.png`, with its source
  `src/drafts/<name>.html`, and the draft names it as `./<name>.png`. Publishing moves the PNG to
  `public/` and the source to `diagrams/`, and the draft names it as `/<name>.png`.
  [`diagrams/README.md`](diagrams/README.md) has the render command.

> [!WARNING]
> One file name must not stand in both `src/drafts/` and `src/content/blog/`: both would get the
> same URL.

Publishing adds the post and its tag pages to the sitemap, and the tests then miss baselines for
them. `pnpm run test:watch` notices that and offers to write them, see
[Watch mode](#watch-mode).

## Commands

All commands run from the root of the repository.

### Writing

| Command | What it does |
| :--- | :--- |
| `pnpm run dev` | the site with your drafts on `localhost:4321`; `pnpm start` does the same |
| `pnpm run build:only` | builds the site into `dist/` |
| `pnpm run build` | builds, then writes missing accessibility baselines in the Playwright image |
| `pnpm run preview` | serves `dist/` on `localhost:4321` |
| `pnpm run astro …` | the Astro CLI, such as `pnpm run astro check` |

### Tests

| Command | What it does |
| :--- | :--- |
| `pnpm run test` | every test project against `dist/`; after a failure it offers to accept changed baselines |
| `pnpm run test --project=<name>` | one project, as each CI job runs it |
| `pnpm run test tests/content.spec.ts` | one test file |
| `pnpm exec playwright show-report` | opens the HTML report of the last run |
| `pnpm run test:content`, `pnpm run test:visual` | the accessibility trees or the screenshots, compare only |
| `pnpm run test:content:update`, `pnpm run test:visual:update` | accept changed accessibility trees or screenshots |
| `pnpm run test:watch` | the content tests on every change in `src/` or `tests/` |

Each of them, `pnpm run build` and `pnpm run test:watch` included, runs its browsers in the
Playwright image.

### Before a commit

| Command | What it does |
| :--- | :--- |
| `pnpm run lint` | ESLint over the whole repository |
| `pnpm run typecheck` | `astro sync`, then TypeScript; Node runs the scripts without checking their types |
| `pnpm run format`, `pnpm run format:check` | Prettier writes or checks every file but `.md`, `.mdx` and `pnpm-lock.yaml` |
| `pnpm run sort` | sorts `package.json` |
| `pnpm run sync` | brings your checkout in step with GitHub, see [Publishing](#publishing) |
| `pnpm run ci:watch` | follows CI of the commit you pushed, see [Publishing](#publishing) |

## Publishing

A post or a change reaches the website when you push it to `main`, and CI deploys a green `main`.
Only an admin of the organization honeyglass may push to `main`.

In Claude Code, `/sync` runs the four steps below in order and shows each line of
`pnpm run sync` and `pnpm run ci:watch` that starts with `▸` as it comes. It stops at the first
step that fails and shows the end of its output. Where lean-code's `commit_auto` is missing, it commits every changed
file with `git add --all`, without its secret check: look at `git status` first
([SECURITY.md](SECURITY.md#what-you-check-yourself)). By hand:

1. Commit on `main`.
2. `pnpm run sync`.
3. `git push origin main`.
4. `pnpm run ci:watch`, to see the deploy.

`pnpm run sync` brings your checkout in step with GitHub before the push:

- It stops before it changes anything when you are not on `main`, or when `origin` names no
  GitHub repository.
- It reads CI of the newest commit of `main` on GitHub. When a job the deploy needs failed, it
  prints the jobs and the link to the run, and stops. A job still running does not stop it. A red
  job the deploy does not need, such as `local-tooling`, is a warning.
- It puts your own commits on top of that commit. A changed tracked file or a conflict stops it
  with git's message; `git rebase --abort` undoes a rebase that stopped halfway.
- It runs `pnpm install --frozen-lockfile` when the lockfile changed.
- Without commits of your own it ends with `in sync with <commit>; CI green` (or `running`).
- With commits of your own it builds and tests them in a temporary copy of the repository: the
  content and visual tests. Untracked files and a `.env` of your checkout do not reach that copy.
  A failed baseline names the command that accepts it: run it in your checkout and commit.
  The last line counts the tests of each project, such as
  `1 commit of your own on 86be8c8: content 12 passed, visual 46 passed; CI green`.

It stops at the first step that fails and fixes nothing. It never pushes, merges, comments or
starts a workflow.
It builds only inside its temporary copy: your own `dist/` stays as it was.
Each step starts with a line that begins with `▸`, and so does the line that names how many
commits it pulled from `origin/main`. Both scripts also write these lines to `.sync.log` in the
repository root, which git ignores and each run starts anew; `/sync` follows that file.

`pnpm run ci:watch` follows CI of the newest commit of `origin/main`, the one you just pushed. It
prints a line when it finds the run and one each time a job ends, then one of these:

| Last line | Exit code |
| :--- | :--- |
| `CI green and deployed: <run>` | 0 |
| `CI red: <failed jobs>: <run>` | 1 |
| `CI still running after 20 minutes: <run>` | 1 |

It asks GitHub every 15 seconds and only reads: it fetches nothing, pushes nothing and starts no
workflow.

> [!WARNING]
> The job `deploy` also succeeds when a newer push to `main` came first: then that push deploys,
> and `ci:watch` still says `deployed`.

## Testing

The tests read the pages from the sitemap in `dist/`, so a new page is tested without a change to
any test file. A build must exist and be current: run `pnpm run build:only` first.

Each run starts its own preview of `dist/` on a free port and stops it when the run ends. A run
never uses a server that is already running.

| Project | What it checks | Baselines |
| :--- | :--- | :--- |
| `content` | the accessibility tree of every page | `tests/expect-contents/` |
| `visual` | a screenshot of every page, light and dark, in Chromium | `tests/visual.spec.ts-snapshots/` |
| `chromium`, `firefox`, `webkit` | navigation through the site, the lightbox of every post, and Google Analytics waiting for consent | `tests/expect-contents/` |
| `baselines` | every page has its screenshots; no baseline is left of a page that is gone | none |
| `drafts-build` | nothing of `src/drafts/` reaches `dist/` | none |
| `drafts-dev` | `pnpm run dev` lists drafts, and `hidden` works | none |
| `tooling` | the scripts: the watcher's page list, the servers of a run, `pnpm run sync`, `pnpm run ci:watch` | none |
| `watcher` | `pnpm run test:watch` from publish to new baselines, in a copy of the repository; the slowest | none |

`drafts-dev` writes two fixture drafts into your `src/drafts/` while it runs and deletes them at
the end. A running `pnpm run dev` shows them meanwhile; after an aborted run, delete them yourself.

### Baselines

A baseline is the saved accessibility tree or screenshot of a page. A test fails when the page
differs from it.

- The accessibility tree must match exactly. Dates, reading times and counts are matched by a
  pattern, so they do not age.
- A screenshot fails when more than 2% of its pixels differ.
- A page without a baseline fails as well. Locally the run writes the missing baseline and fails
  on purpose, so you see it before you commit it. CI never writes a baseline.
- Screenshots come from the browser in the Playwright image, locally as on CI, so there is one
  set: `*-linux.png`. The image follows the version of `@playwright/test` in the lockfile, and
  its first run after an update downloads a few GB.

After a failed `pnpm run test` on a terminal, one question offers to accept all changed baselines:

```text
▸ 18 screenshot baselines did not match.
▸ 3 aria baselines did not match.

  Review the diffs above - only accept them if the change is intended.
  Accept with: pnpm run test:visual:update && pnpm run test:content:update

  Do you want to run all 2 updates now? [y/N]
```

Without a terminal, such as in CI, the question is left out and the `Accept with:` line stays. A failed navigation test
or a failed `baselines` check is never offered.

To accept a change by hand:

```sh
pnpm run build:only
pnpm run test:visual:update      # or test:content:update
git diff --stat tests/           # check what changed, then commit it with the change
```

> [!WARNING]
> A run started with `pnpm exec playwright test` uses the browsers of your machine, which this
> repository does not install. Run every test through a `pnpm run` script, or put
> `node scripts/browser-server.ts` in front of the command.

A variable `PW_TEST_CONNECT_*` in your environment stops every run: `playwright.config.ts` refuses
to load. Unset it.

When more pages changed than you touched, something changed for all of them, such as a font, a
shared component or a new browser. Check that before you commit.

### Watch mode

`pnpm run test:watch` runs in a terminal of its own. A change in `src/` builds the site, then runs
the content tests; a change in `tests/` runs the tests. The slower screenshot tests run only when
the watcher finds new pages after a build, such as a published post:

```text
▸ 6 new routes in the sitemap:
    /blog/code-is-cheap-engineering-is-not/
    /tags/ai/
    …

  Update content and visual baselines for them now? [y/N]
```

On `y` it writes the missing baselines of the new pages and overwrites every baseline that
changed, such as those of the archive and of `/tags/`, each against a build, never against the dev
server. Without a terminal it prints `Accept with: …` instead of asking.

## What the tests guard

Everything below was built for this site rather than taken from the theme. Each row names the test
that fails when an update or an edit breaks it.

| Behaviour | Test |
| :--- | :--- |
| `src/drafts/` is part of the blog only under `pnpm run dev`, and nothing of it reaches the build | `drafts.dev.spec.ts`, `drafts.build.spec.ts` |
| A draft has the magenta outline, which changes no layout; `hidden: true` removes it everywhere | `drafts.dev.spec.ts` |
| A post keeps its URL when it moves from `src/drafts/` | `drafts.dev.spec.ts` |
| Every page in the sitemap has both baselines, and no baseline is left of a page that is gone | `content.spec.ts`, `visual.spec.ts`, `baseline-parity.spec.ts` |
| The footer, the hero and the contact page link Twitter and GitHub only; the imprint names the source and GPL-3.0 | `content.spec.ts`, `visual.spec.ts` |
| Every image in a post but its `seo.image` opens in the lightbox | `lightbox.spec.ts` |
| Google Analytics loads only after the visitor accepts "analytics" in the cookie banner, on every page | `consent.spec.ts` |
| "Cookie settings" in the footer opens the choice again, and a withdrawal stops Google Analytics at once | `consent.spec.ts` |
| `pnpm run test:watch` finds new pages, asks, and writes both baselines on `y` | `tooling.spec.ts`, `watcher.spec.ts` |
| `pnpm run sync` stops off `main`, on red CI or a conflict, tests your commits and never pushes | `sync.spec.ts` |
| `pnpm run ci:watch` ends with 0 only once every job the deploy needs and the deploy succeeded | `sync.spec.ts` |
| The browsers of the screenshot tests reach only the preview, and no network | `visual.spec.ts`, `tooling.spec.ts` |

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`.

| Job | What it does |
| :--- | :--- |
| `format`, `lint`, `typecheck` | the checks of [Before a commit](#before-a-commit) |
| `build` | builds `dist/` once; the jobs below take that build |
| `test` | one job per test project of the site, such as `test (visual)` |
| `local-tooling` | the projects `tooling` and `watcher`, which guard the scripts, not the site |
| `deploy-dry-run` | the install of the deploy and wrangler, without a secret |
| `comment` | on a pull request of this repository with failed tests, one comment that lists them |
| `deploy` | on a push to `main`, after `format`, `lint`, `typecheck`, `build` and `test` |

- A pull request merges only when `format`, `lint`, `typecheck`, `build`, `deploy-dry-run`,
  `local-tooling` and every `test` job passed, unless an organization admin bypasses the rule.
- Every job that installs runs the supply check of honeyglass/actions before and after the
  install; it refuses, among others, pnpm settings outside the shared template.
- A failed test job uploads `playwright-report-<job>` with the images that differ.
- CI never writes a baseline: accept a change locally and commit it.

## Dependabot

Dependabot is GitHub's bot that proposes updates as pull requests: on Sundays one for the npm
packages of the site and one for `deploy/`, and once a month one for GitHub Actions. Which ones
merge automatically, how long each waits, and that a merge deploys stand in
[SECURITY.md](SECURITY.md) and in
[dependabot-auto-merge](https://github.com/honeyglass/actions/blob/main/dependabot-auto-merge/README.md).

## Deployment

The job `deploy` uploads the build to Cloudflare Pages, project `honey-glass`, with wrangler from
`deploy/`, a folder with a lockfile of its own:

```sh
pnpm exec wrangler pages deploy ../dist --project-name=honey-glass --branch=main   # in deploy/
```

Only one deploy runs at a time, and only `main`'s newest commit deploys. GitHub Actions is the
only thing that deploys: Cloudflare's own git integration is switched off.

### One-time setup

**Cloudflare**: dash.cloudflare.com > Workers & Pages > honey-glass > View details > Build >
Settings:

- `Branch control`: disable `Enable automatic production branch deployments`. The notice
  Cloudflare shows afterwards is expected.
- `Preview branch`: select `None (Disable automatic branch deployments)`.
- `Build configurations`: leave `Build command` and `Output directory` empty; CI builds the site.
- `Git repository`: suspend the Cloudflare Pages GitHub app under
  [github.com/settings/installations](https://github.com/settings/installations).

**API token**: dash.cloudflare.com/profile/api-tokens > Create token > Create custom token, with
the permissions `Account | Cloudflare Pages | Edit` and `User | User Details | Read`, and under
Account Resources the one account that holds honey-glass, not all accounts.

**Account ID**: dash.cloudflare.com > honey.glass, at the bottom under `Account ID`.

**GitHub**: repository Settings > Secrets and variables > Actions > New repository secret:

| Secret | Value |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | the token created above |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID copied above |

## Project structure

```text
├── .github/
│   ├── dependabot.yml                 # the updates of Dependabot
│   ├── scripts/                       # comment-failed-tests.cjs, for the job comment
│   └── workflows/                     # ci.yml and the three Dependabot workflows
├── .husky/pre-commit                  # ESLint and Prettier on the staged files
├── deploy/                            # wrangler, with a lockfile of its own
├── diagrams/                          # the HTML sources of the drawn images in public/
├── public/                            # images and files, copied into dist/ unchanged
├── scripts/
│   ├── browser-server.ts              # runs a command with the browsers of the Playwright image
│   ├── list-failed-tests.ts           # CI: the failed tests of a job, for the comment
│   ├── sync.ts                        # pnpm run sync
│   ├── test.ts                        # pnpm run test, with the question after a failure
│   ├── watch-ci.ts                    # pnpm run ci:watch
│   ├── watch-tests.ts                 # pnpm run test:watch
│   └── lib/                           # helpers of the scripts
├── src/
│   ├── components/, icons/, layouts/, styles/
│   ├── content/                       # blog/, pages/ (such as the imprint), projects/
│   ├── content.config.ts              # the frontmatter of each collection
│   ├── data/site-config.ts            # title, menus, social links and the hero
│   ├── drafts/                        # your drafts, not in the repository
│   ├── pages/                         # the routes: home, blog/, projects/, tags/, rss.xml
│   ├── plugins/                       # the reading time of a post
│   └── utils/                         # getPublishedPosts() and other helpers
├── tests/
│   ├── expect-contents/               # the accessibility baselines, <route>.aria.yml
│   ├── visual.spec.ts-snapshots/      # the screenshot baselines
│   └── *.spec.ts                      # the tests of the projects above
├── astro.config.mjs, playwright.config.ts, eslint.config.js, tsconfig.json
└── package.json, pnpm-workspace.yaml, .nvmrc
```

A listing of posts reads them through `getPublishedPosts()` in `src/utils/data-utils.ts`, which
leaves out `hidden` posts and, outside `pnpm run dev`, drafts.
