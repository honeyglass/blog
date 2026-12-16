# honey.glass

Personal blog and project site, live at <https://honey.glass>.

Built with [Astro](https://astro.build) 7, MDX content collections and Tailwind CSS 4.
Every public page is covered by two committed baselines — its accessibility tree and a
screenshot — so a dependency bump that changes the site cannot be merged unnoticed.
Deployed to Cloudflare Pages from GitHub Actions.

## Requirements

- **Node 24** — pinned in `.nvmrc`; CI reads the same file via `node-version-file`.
- **pnpm 12** — pinned in `package.json` (`"packageManager": "pnpm@12.9.0+sha512…"`),
  the version and the sha512 of its tarball. If you have no pnpm, `corepack enable` gives
  you the one `package.json` names, hash included. A pnpm you already have switches to
  that version by itself.
- **Docker** — every Playwright run takes its browsers from the official Playwright image,
  see [Visual regression tests](#visual-regression-tests). On a Mac through
  [colima](https://github.com/abiosoft/colima); the test scripts start it when no Docker
  daemon answers.
- **GitHub CLI** — `pnpm run sync` reads the CI state of `main` with `gh`, logged in
  (`gh auth login`).

## Quickstart

```sh
nvm use                              # Node 24, from .nvmrc
corepack enable                      # or any pnpm, which switches to the pinned one
pnpm install --frozen-lockfile       # same install CI does
pnpm run dev                         # http://localhost:4321
```

Two of those steps are not the usual boilerplate:

- No dependency runs an install script but `esbuild` and `sharp`, see the exceptions
  below. Playwright downloads no browsers, and needs none on this machine: every test run
  takes them from the Playwright image.
  The install does run this package's own `prepare` script, which installs the husky
  hooks.
- `pnpm-workspace.yaml` holds the settings of the organization's template, each explained
  in [honeyglass/actions' SECURITY.md](https://github.com/honeyglass/actions/blob/main/SECURITY.md#the-install): `minimumReleaseAge: 4320` (3 days), so a version published
  minutes ago is not installed, `strictDepBuilds`, `blockExoticSubdeps`,
  `trustPolicy: no-downgrade` and `ignorePnpmfile`. The supply check refuses a setting
  outside the template.

The exceptions of this repository to the rules in [honeyglass/actions' SECURITY.md](https://github.com/honeyglass/actions/blob/main/SECURITY.md), each
approved by the person:

- `allowBuilds` in `pnpm-workspace.yaml` lets `esbuild` and `sharp` run their install
  scripts; `strictDepBuilds` fails the install for any other package that has one.
- `publicHoistPattern` hoists `cookie` into the project root, because Astro's prerender
  worker resolves bare imports from the cwd and must not escape to a parent
  `node_modules`.
- The secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` reach the one step that
  deploys, see [Deployment](#deployment).
- The Playwright image is named by its tag, not by a commit id or digest, see
  [Visual regression tests](#visual-regression-tests) and SECURITY.md.

The supply check of
[honeyglass/actions](https://github.com/honeyglass/actions/tree/main/supply-check) lists
the first two for `honeyglass/blog` (`core/template.ts`) and refuses any other.

Before running the test suite, see [Testing](#testing) — it needs a build in `dist/`.

## Commands

All commands run from the root of the project.

**Development**

| Command               | Action                                                    |
| :-------------------- | :-------------------------------------------------------- |
| `pnpm install`        | Install dependencies (`--frozen-lockfile` on CI)          |
| `pnpm run dev`        | Dev server on `localhost:4321` (alias: `pnpm start`)      |
| `pnpm run build`      | Build to `./dist/`, then write **missing** aria baselines |
| `pnpm run build:only` | Build to `./dist/`, nothing else                          |
| `pnpm run preview`    | Serve the build in `./dist/` on `localhost:4321`          |
| `pnpm run astro ...`  | Astro CLI, e.g. `pnpm run astro check`                    |

**Tests** — see [Testing](#testing)

| Command                        | Action                                                                   |
| :----------------------------- | :----------------------------------------------------------------------- |
| `pnpm run test`                | Every project of the config against `./dist/`, through `scripts/test.ts` |
| `pnpm run test --project=<p>`  | One project, as each CI job runs it                                      |
| `pnpm run test:content`        | Aria baselines only, compare only                                        |
| `pnpm run test:visual`         | Screenshot baselines only, compare only                                  |
| `pnpm run test:watch`          | Re-run the content tests on every change in `src/` or `tests/`           |
| `pnpm run test:content:update` | Accept changed aria baselines                                            |
| `pnpm run test:visual:update`  | Accept changed screenshot baselines                                      |

Every one of them runs its browsers in the Playwright image.

**Maintenance**

| Command                 | Action                                                                 |
| :---------------------- | :--------------------------------------------------------------------- |
| `pnpm run sync`         | Bring the checkout in step with GitHub, see below                      |
| `pnpm run lint`         | ESLint over the whole tree                                             |
| `pnpm run typecheck`    | `astro sync`, then the TypeScript compiler over the whole tree         |
| `pnpm run sort`         | Sort `package.json`                                                    |
| `pnpm run lint-staged`  | eslint + prettier over staged files — what the pre-commit hook runs    |
| `pnpm run prepare`      | Install the husky hooks (`pnpm install` runs it too)                   |

Dependency updates come through Dependabot, see [Continuous integration](#continuous-integration).

**`pnpm run sync`** (`scripts/sync.ts`) brings this checkout in step with GitHub. Before it
touches anything it stops when HEAD is not the branch `main`, the branch that is pushed, or
when `origin` names no GitHub repository. Then, in this order:

1. `git fetch origin`.
2. Reads CI of `origin/main`'s head with `gh`, from github.com and the repository `origin`
   names: the jobs of the `ci.yml` run for its push to `main`, as GitHub Actions reports
   them. When a job the deploy needs (`needs:` of the job `deploy`, and theirs) failed, it
   prints the jobs and the run's URL and stops before it touches the checkout. A red job
   the deploy does not need, such as `local-tooling`, is a warning. A needed job still
   running does not stop it.
3. `git rebase --no-autostash --fork-point --onto <that commit> origin/main`: your own
   commits, found as `git pull --rebase` finds them, go on top of exactly the commit whose
   CI it read. A changed tracked file or a conflict stops it with git's own message;
   after a conflict, `git rebase --abort` undoes it.
4. `pnpm install --frozen-lockfile` when the rebase changed `pnpm-lock.yaml`, so this
   checkout's `node_modules` matches it.
5. Without commits of your own on top it is done: `in sync with <sha>; CI green` (or
   `running`).
6. With commits of your own it tests exactly HEAD, the commit that is pushed: it adds a
   temporary worktree of HEAD, installs there from the lockfile, runs `pnpm run build:only`
   and the `content` and `visual` projects, removes the worktree on every path and ends
   with the tests' exit code. Untracked files, files a local exclude hides, changes an
   index flag hides and a `.env` of this checkout do not reach those tests. A red snapshot
   test names the command that accepts it; run that command in this checkout and commit
   what it writes.

It stops at the first step that fails and fixes nothing. It never pushes, merges, comments
or starts a workflow. Ctrl+C or another stop signal goes on to the step that runs.

## Project structure

```text
├── .github/
│   ├── scripts/                       # comment-failed-tests.cjs — posts failing tests on a PR
│   └── workflows/                     # ci.yml, dependabot-auto-merge.yml, dependabot-rerun.yml, dependabot-rerun-active.yml
├── deploy/                            # wrangler with a lockfile of its own, for the deploy job
├── public/                            # static assets, copied into dist/ unchanged
├── scripts/
│   ├── browser-server.ts              # runs a command with the browsers of the Playwright image
│   ├── lib/bin.ts                     # the file a package's command runs, for the scripts
│   ├── lib/routes.ts                  # sitemap route diff used by the watcher, unit-tested
│   ├── list-failed-tests.ts           # CI: lists a run's failed tests for the PR comment
│   ├── sync.ts                        # pnpm run sync: fetch, CI of main, rebase, install, tests
│   ├── test.ts                        # test runner: offers to accept changed baselines
│   └── watch-tests.ts                 # re-runs the content tests on file changes
├── src/
│   ├── components/                    # .astro components
│   ├── content/                       # collections: blog/, pages/, projects/
│   ├── content.config.ts              # collection schemas
│   ├── data/                          # site-config.ts
│   ├── drafts/                        # unpublished articles, dev-only part of blog/, see Writing
│   ├── icons/
│   ├── layouts/
│   ├── pages/                         # routes: index, [...slug], blog/, projects/, tags/, rss.xml.js
│   ├── plugins/                       # remark-reading-time.mjs
│   ├── styles/
│   └── utils/
├── tests/
│   ├── expect-contents/               # committed aria baselines, <route>.aria.yml
│   ├── fixtures/                      # watcher/ (article + image)
│   ├── visual.spec.ts-snapshots/      # committed screenshots, made in the Playwright image
│   ├── connect-options.ts             # what a browser in the Playwright image may reach
│   ├── project-copy.ts                # a copy of the project under test-results/, for a spec
│   ├── routes.ts                      # route discovery from dist/sitemap-*.xml
│   └── *.spec.ts                      # content, visual, baseline-parity, drafts.build, drafts.dev, tooling, sync, watcher, honey.glass (flows)
├── astro.config.mjs
├── eslint.config.js
├── playwright.config.ts
├── pnpm-workspace.yaml
├── tsconfig.json
└── package.json
```

Astro looks for `.astro` or `.md` files in `src/pages/`. Each page is exposed as a
route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any
Astro (`.astro`) components.

`src/content/` contains "collections" of related Markdown and MDX documents. Use
`getCollection()` to retrieve posts from `src/content/blog/`, and type-check your
frontmatter using the schemas in `src/content.config.ts`. See
[Astro's Content Collections docs](https://docs.astro.build/en/guides/content-collections/)
to learn more.

Any static assets, like images, can be placed in the `public/` directory.

## Writing

An article that is not ready yet is written in `src/drafts/`. The folder is part of
the blog collection — same frontmatter schema, same URL scheme — but only under
`astro dev`. Publishing is moving the file to `src/content/blog/`; the id is the bare
file name, so the URL does not change.

| Location            | Frontmatter    | `astro dev`             | Build / live site |
| :------------------ | :------------- | :---------------------- | :---------------- |
| `src/drafts/`       | —              | listed, magenta outline | absent            |
| `src/drafts/`       | `hidden: true` | absent                  | absent            |
| `src/content/blog/` | —              | listed                  | published         |

What "listed" means for a draft in `astro dev`:

- **It behaves like a published post** — on the home page, in the archive, on its
  tag pages, in RSS, in the "Read Next" navigation, and routed under its final URL.
  Its preview card carries a 1px magenta outline so it cannot be mistaken for a
  published article. The outline is drawn outside the card and takes no layout
  space, so the dev listings keep the geometry of the live site.
- **The production build never sees it** — not `dist/`, not the sitemap, not the
  test suites, not the deployed site. A draft can never change how a public page
  renders, so the aria and screenshot baselines stay stable while it is written.

`hidden: true` parks a draft you do not want to see for a while. Drafts are never
committed: `.gitignore` names the whole `src/drafts/` folder, so a draft stays on your
machine, out of the repository and off the site. A fresh clone has no `src/drafts/`;
create it for your first draft.

A drawn image of a draft and its HTML source sit next to the draft in `src/drafts/`, and
the draft references the image as `./<name>.png`, so neither is committed or deployed
before the article. Publishing the article moves them to `public/<name>.png` and
`diagrams/<name>.html`, and the reference becomes `/<name>.png`; `diagrams/README.md`
has the render command for both places.

How it works: `src/content.config.ts` gives the collection two glob sources when
`import.meta.env.DEV` is true and one otherwise; `getPublishedPosts()` in
`src/utils/data-utils.ts`, which every listing and route reads from, then drops
`hidden` posts and — outside `astro dev` — anything `isDraft()`. `import.meta.env.DEV`
is true under `astro dev` and false during `astro build`. `astro preview` runs no
Astro code at all; it serves what the build produced, so a draft is simply not there
— and neither are the tests affected, since they always run against a preview of
`dist/`.

Two consequences worth knowing:

- One file name must not exist in both directories at once — the ids would collide.
- Publishing adds the article **and** its tag pages to the sitemap in one move. Both
  suites are then missing baselines for them — `pnpm run test:watch` notices this and
  offers to write them, see [Testing](#testing).

## Testing

The suite is driven from `dist/`: `tests/routes.ts` reads the routes out of
`dist/sitemap-*.xml`, so a new page is covered automatically and no test file has to
be touched. That also means **a build has to exist and be current** — run
`pnpm run build:only` first; `pnpm run sync` builds for you.

`pnpm run test` is the entry point. It runs every project of `playwright.config.ts`
through `scripts/test.ts`, which offers to accept changed baselines after a failed run — on
an interactive terminal only; in a pipe or on CI it degrades to a hint naming the command
that does it. Each CI job runs the same script with `--project=<name>`. It runs through
`scripts/browser-server.ts`, so every browser comes from the Playwright image, as on CI.

Each run starts its own `astro preview` of `dist/` on a port the system picks, and stops it
again when the run ends, also when the run is killed. A run never uses a server that is
already there, such as one an earlier run left behind or one of another worktree.

| Playwright project              | What it checks                                           | Baselines                         |
| :------------------------------ | :------------------------------------------------------- | :-------------------------------- |
| `content`                       | accessibility tree of every route                        | `tests/expect-contents/`          |
| `visual`                        | screenshot of every route, light and dark                | `tests/visual.spec.ts-snapshots/` |
| `chromium`, `firefox`, `webkit` | navigation flows, reusing the aria baselines             | `tests/expect-contents/`          |
| `baselines`                     | baselines complete, none orphaned                        | —                                 |
| `drafts-build`                  | nothing from `src/drafts/` reached `dist/`               | —                                 |
| `drafts-dev`                    | drafts are listed under `astro dev`, `hidden` works      | —                                 |
| `tooling`                       | the watcher's route diff, a run's servers, `sync`        | —                                 |
| `watcher`                       | `test:watch` publish flow, end to end, in a project copy | —                                 |

The two `drafts-*` projects guard the [Writing](#writing) contract from both sides.
`drafts-build` runs against the preview like everything else and checks, for every
file currently in `src/drafts/`, that it has no route, no sitemap entry, no card, no
RSS item and no tag page of its own; with no draft in the folder these checks have
nothing to run. Since no draft is committed, it also
builds a copy of the project under `test-results/` with a draft of its own and checks
that nothing of that draft reaches the copy's build, so the exclusion is proven on CI
too, where `src/drafts/` does not exist. `drafts-dev` needs a real dev server, because
the build never reads the folder: the spec starts its own `astro dev --ignore-lock` on
a port the system picks (`--port 0`, foreground, no lock file, so a dev server you have
running is neither seen nor disturbed), writes two fixture articles into `src/drafts/` —
one plain, one `hidden: true` — and removes them afterwards; it creates the folder when
a fresh clone has none. The folder is gitignored, so an interrupted run cannot commit
them. `drafts-dev` runs on CI too, so a dependency update that breaks the draft handling
under `astro dev` fails the pull request.

`tooling` covers the tooling itself rather than the site: the sitemap route diff in
`scripts/lib/routes.ts` that lets `test:watch` notice a published draft, the servers a
run starts in `playwright.config.ts` (own ports, the preview ending with the run), which
port of this machine's loopback the browsers in the Playwright image reach, and every
branch of `pnpm run sync` in scratch repositories, with fakes of `gh`, `pnpm` and `ssh`. No
browser.

`watcher` is the slow one (~1.5 min) and the only suite that exercises `test:watch`
itself: it copies the project into `test-results/`, starts the watcher there, moves a
fixture article (`tests/fixtures/watcher/`, with its own image) from `src/drafts/` to
`src/content/blog/` and checks the whole publish flow — the two new routes are
reported, the prompt appears, and on `y` both suites write baselines for exactly those
routes into the copy. A second test withdraws the terminal and expects the commands to be
printed instead. The copy is removed afterwards; the real `dist/`, baselines and your own
watcher are never touched.

Ad-hoc Playwright runs, once `dist/` is current:

```sh
pnpm run test --project=content                     # a single project
pnpm run test tests/content.spec.ts                 # a single file
pnpm exec playwright show-report                    # the last HTML report
```

A plain `pnpm exec playwright test` uses the browsers of this machine, which this setup
does not install; put `node scripts/browser-server.ts` in front of it to use the image.
The visual project refuses a browser that does not run on Linux, such as the one on a
Mac. Any `PW_TEST_CONNECT_*` variable makes `playwright.config.ts` refuse to load, since
Playwright would take it over the config's connect options.

Locally `updateSnapshots` defaults to `'missing'`, so an ad-hoc `--project=content`
run writes baselines that do not exist yet. Use `pnpm run test:content` for a check
that can only ever compare.

### What is ours, and what guards it

Everything below was built for this repository rather than taken from the theme. Each
line names the test that fails when a dependency update or a careless edit breaks it —
locally in `pnpm run test`, on CI in the `test` and `local-tooling` jobs of every pull request.

| Custom behaviour                                                                 | Guarded by                                          |
| :------------------------------------------------------------------------------- | :-------------------------------------------------- |
| `src/drafts/` is part of the blog collection under `astro dev` only              | `drafts.dev.spec.ts`, `drafts.build.spec.ts`        |
| A draft card carries the magenta outline; published cards do not                 | `drafts.dev.spec.ts`                                |
| The outline is drawn outside the card and changes no card's box                  | `drafts.dev.spec.ts`                                |
| `hidden: true` removes a draft everywhere, `astro dev` included                  | `drafts.dev.spec.ts`                                |
| The id is the bare file name, so a move keeps the URL                            | `drafts.dev.spec.ts`                                |
| Nothing from `src/drafts/` reaches `dist/`, the sitemap, RSS or a tag page       | `drafts.build.spec.ts`                              |
| Footer, hero and contact link Twitter and GitHub only                            | `content.spec.ts` (aria), `visual.spec.ts`          |
| The imprint carries the source and GPL-3.0 notice                                | `content.spec.ts` (aria), `visual.spec.ts`          |
| Every route in the sitemap has an aria and a screenshot baseline                 | `content.spec.ts`, `visual.spec.ts` via `routes.ts` |
| A baseline whose route is gone (article moved back to `src/drafts/`) is reported | `baseline-parity.spec.ts`                           |
| `test:watch` notices new routes after a build (a published draft)                | `tooling.spec.ts` → `scripts/lib/routes.ts`         |
| A run starts its servers on ports of its own; the preview ends with the run      | `tooling.spec.ts` → `playwright.config.ts`          |
| `pnpm run sync` stops off `main`, on red CI or a conflict; tests HEAD; no push   | `sync.spec.ts` → `scripts/sync.ts`                  |
| The browsers in the image reach this machine's loopback on the tested port only  | `tooling.spec.ts` → `tests/connect-options.ts`      |
| `test:watch` asks on publish and writes both baselines on `y`                    | `watcher.spec.ts`                                   |
| `test:watch` prints the commands instead when there is no terminal               | `watcher.spec.ts`                                   |
| A screenshot page's HTTP(S) requests to other origins are aborted                | `visual.spec.ts`                                    |
| The browsers in the image have no network: no internet, no Docker host           | `visual.spec.ts`                                    |

### Content (aria) regression tests

Every public page is compared against a committed accessibility-tree baseline
(`tests/content.spec.ts`):

- The routes are read from the sitemap in `dist/`, so a new page is covered
  automatically — no test file has to be touched.
- Baselines live in `tests/expect-contents/<route>.aria.yml` and are generated
  by Playwright itself. It normalises volatile text into regexes (dates,
  reading times, counts), so the baselines do not drift over time.
- `pnpm run build` regenerates **missing** baselines. That run fails on purpose
  (`A snapshot doesn't exist ..., writing actual`) so a generated expectation
  can never slip in unreviewed — check the diff, then re-run.
- A change on an existing page always fails, locally and on CI. The baseline is
  read from the working tree, so it is only what CI sees once it is committed.
- CI never writes a baseline: `updateSnapshots` is forced to `'none'` there
  (playwright.config.ts), because Playwright's default `'missing'` would
  silently accept an unreviewed page in a workspace that is thrown away
  afterwards. The update scripts pass the flag explicitly and still work. The
  content check runs as its own job in `ci.yml`, `test (content)`.
- The same baselines back the navigation flows in `tests/honey.glass.spec.ts`
  (Chromium, Firefox, WebKit), so a content change is reviewed in one place.

**Watch mode while writing** — re-runs the content tests on every change to
`src/` or `tests/`, in a terminal of its own:

```sh
pnpm run test:watch
```

A change under `src/` triggers `astro build` first, because the test list comes from
`dist/`; each content run then starts its own preview of that build. The watcher runs
inside `scripts/browser-server.ts`, so its runs share one container of the Playwright
image while it watches.

The watcher also diffs the route list across each build. A route that was not in the
sitemap before — a published draft, a new page — has no baseline in either suite, so
that is the one case where it offers to write both:

```
▸ 6 new routes in the sitemap:
    /blog/code-is-cheap-engineering-is-not/
    /tags/ai/
    …

  Update content and visual baselines for them now? [y/N]
```

Answering `y` writes the aria and then the screenshot baselines, each run against its own
preview of `dist/`. Screenshots must not be taken against the dev server: it renders the
Astro dev toolbar and unminified markup, and such a baseline would fail the very next
ordinary run. Everything else stays on the fast content-only loop — a full visual run
costs ~30s and would make the watcher useless while editing.

**Accept an intentional content change:**

```sh
pnpm run test:content:update
```

`pnpm run test` and the scripts built on it go through `scripts/test.ts`, which
asks after a failed run whether to do that for you. One question covers both
snapshot suites, so a single `y` settles a run where screenshots _and_ aria
trees drifted:

```
▸ 18 screenshot baselines did not match.
▸ 3 aria baselines did not match.

  Review the diffs above - only accept them if the change is intended.
  Accept with: pnpm run test:visual:update && pnpm run test:content:update

  Do you want to run all 2 updates now? [y/N]
```

The question only appears on an interactive terminal. In a pipe or on CI it
degrades to the `Accept with:` hint, so a script can never rewrite a baseline
nobody reviewed. Failing flow tests or a
failing parity guard are never offered - those are real assertions.

### Visual regression tests

Besides the aria content tests, every public page is compared against a
committed baseline screenshot (`tests/visual.spec.ts`):

- The routes are read from the sitemap in `dist/`, so new pages are covered
  automatically. Both light and dark mode are tested (Chromium only).
- The screenshots are made by the browser in the official Playwright image
  (`mcr.microsoft.com/playwright:v<version>-resolute`), locally and on CI alike, so
  there is one set of baselines: `tests/visual.spec.ts-snapshots/*-linux.png`. The tag
  follows `@playwright/test` in `pnpm-lock.yaml`, so a Playwright update moves the image
  with it.
- A page fails when more than 2% of its pixels differ, or when no baseline
  exists yet. A failing dependabot PR therefore means: the update changed how
  the blog looks — check the `playwright-report-visual` artifact for the diff images.
- Every HTTP(S) request a screenshot page or its workers make to another origin is
  aborted (Google Tag Manager, the cookie banner from cdn.jsdelivr.net). WebSockets and
  the later hops of a redirect are not seen by that filter; they find no network either,
  since the browser's container has none.
  The webfonts Inter and Newsreader come from the Fontsource packages and are served by
  the site itself.
- The visual project refuses a browser that does not report Linux in
  `navigator.platform`, so a browser on a Mac never writes a baseline. A Linux browser
  outside the image is not told apart; see `SECURITY.md`.

How the image is used: `scripts/browser-server.ts` starts a container of it that runs
`playwright run-server` (the playwright-core from `node_modules`, copied in, so nothing
is fetched from npm) and runs the given command with the server's endpoint in
`WS_ENDPOINT`. The container has no network (`--network=none`): no interface but
loopback, so no way to the internet, to the Docker host or to its gateway. The server
listens on the container's loopback; the script listens on a free port of this
machine's loopback and carries each connection in through `docker exec`. The container
lives as long as the script: it ends, and is removed, when the script ends, also when
the script is killed. The tests, the build and the preview stay on this machine.
`playwright.config.ts` connects the browsers to the server; `exposeNetwork`, built in
`tests/connect-options.ts`, decides which host:port of this machine's loopback they reach
through the server's tunnel, the server a project tests, and it is the browsers' only way
out. When no Docker daemon answers, the script runs `colima start` first.

#### Updating the baselines

**When:** after any change that alters how a page looks or what it contains —
a new or edited article, a design tweak, a footer link, a dependency update
that shifts the rendering. You notice it when the visual project fails
with a diff that shows exactly the change you made. A failure you did **not**
expect is a regression; fix the code instead of the baseline.

```sh
pnpm run build:only
pnpm run test:visual:update   # or answer y to the prompt after a failed run
```

Review the changed PNGs (`git diff --stat tests/visual.spec.ts-snapshots/`) and commit
them together with the change that caused them. CI compares against the same files.

**What can go wrong:**

- More routes changed than you touched: something shifted globally (fonts, a shared
  component, an updated browser). Check whether that was intended before committing.
- The first run after a Playwright update pulls the new image, a few GB once per
  version.
- No Docker daemon and `colima start` fails: the script stops with colima's message.

## Continuous integration

`.github/workflows/ci.yml` runs on pull requests (`opened`, `synchronize`, `reopened`)
and on pushes to `main`. Every job that installs runs the supply check of
[honeyglass/actions](https://github.com/honeyglass/actions/tree/main/supply-check) before
the install and again after it, see [honeyglass/actions' SECURITY.md](https://github.com/honeyglass/actions/blob/main/SECURITY.md).

- **format** — `pnpm run format:check`.
- **lint** — `pnpm run lint`.
- **typecheck** — `pnpm run typecheck`. Node runs the TypeScript in `scripts/` without
  checking its types, so this job is where a type error shows.
- **build** — builds `dist/` once and uploads it as the artifact `build-artifact`; the
  jobs below download it by its id.
- **test** — one job per Playwright project of the site, in parallel, each against that
  `dist/` with `pnpm run test --project=<name>`: `test (visual)`, `test (content)` and so
  on. A red job names the project.
- **local-tooling** — the projects `tooling` and `watcher` in one job; they guard this
  repository's local tooling rather than the site.
- **deploy-dry-run** — what `deploy` does up to the Cloudflare token: installs `deploy/`
  and runs wrangler once, on every run. A pull request that breaks the deploy's install,
  such as a Dependabot update of `deploy/`, fails here before its merge.
- **comment** — on a pull request from this repository with failed tests, comments them,
  see below.
- **deploy** — on a push to `main` only, once `format`, `lint`, `typecheck`, `build` and
  every `test` job passed; it does not wait for `local-tooling`. One deploy runs at a
  time, and only the commit that is still `main`'s head deploys; an older run skips the
  step.

The Playwright jobs take their browsers from the Playwright image
(`scripts/browser-server.ts`), the same as a local run; no browser is installed on the
runner. CI never writes a baseline (`updateSnapshots` is forced to `'none'` when `CI` is
set). A changed baseline is accepted locally (`test:content:update`,
`test:visual:update`) and committed with the change that caused it. A failed job uploads
its `playwright-report-<job>` artifact with the diff images, where `<job>` is the project
for a `test` job and `local-tooling` for the other.

The comment on a pull request comes in two steps, as the Playwright jobs run the pull
request's code and may only read. Each failed job lists its failed tests
(`scripts/list-failed-tests.ts`) and uploads them as the artifact `failed-tests-<job>`.
The job `comment` then checks each list's shape and posts one comment with the tests, the
report links and the commands that accept a change
(`.github/scripts/comment-failed-tests.cjs`, taken from the pull request's base commit). A
test with a value outside its form shows as "a test whose title the check refused" (or
its project, file or line).

Dependabot groups all minor and patch npm updates into one weekly pull request
(`.github/dependabot.yml`, Sundays), one for the site and one for `deploy/`. It goes
through the same suite, so an update that changes how the blog renders shows up as a red
visual test instead of on production. Once every required check passed,
`.github/workflows/dependabot-auto-merge.yml` merges it, and the push to `main` deploys;
see [dependabot-auto-merge](https://github.com/honeyglass/actions/blob/main/dependabot-auto-merge/README.md) for what it merges and what waits for the person.

## Deployment

The site is deployed to Cloudflare Pages (project `honey-glass`) by the `deploy` job in
`.github/workflows/ci.yml`, on a push to `main` only. It downloads the `dist/` artifact
the `build` job built and the `test` jobs checked, and pushes it with wrangler:

```sh
pnpm exec wrangler pages deploy ../dist --project-name=honey-glass --branch=main   # in deploy/
```

wrangler comes from `deploy/`, a workspace of its own with its own `pnpm-lock.yaml`, so
the job installs wrangler's tree and nothing of the site. The two secrets reach only that
step.

GitHub Actions is the only thing that deploys. Cloudflare's own git integration is
switched off on purpose: the free plan allows 500 builds per month and every push to a
connected branch would spend one. With the workflow in charge, a build only happens
when `main` is pushed.

### One-time setup

**Cloudflare** — dash.cloudflare.com > Workers & Pages > honey-glass > View details >
Build > Settings:

- `Branch control`: disable `Enable automatic production branch deployments`. The
  banner that appears afterwards is expected: _"Automatic production branch deployments
  are disabled for your git integration. Re-enable automatic deployments to resume
  builds triggered by git pushes."_
- `Preview branch`: select `None (Disable automatic branch deployments)`.
- `Build configurations`: leave `Build command` and `Output directory` empty — the
  artifact is built in CI, Cloudflare only receives it.
- `Git repository`: this redirects to GitHub. Suspend the Cloudflare Pages GitHub app
  under [github.com/settings/installations](https://github.com/settings/installations).

**API token** — dash.cloudflare.com/profile/api-tokens > Create token > Create custom
token:

- `Account | Cloudflare Pages | Edit`
- `User | User Details | Read`
- Account Resources: `Include` → the one account that holds honey-glass, not
  `All accounts` (shown as "Account policy" in the new dashboard). A leaked token then
  reaches no other account.

**Account ID** — dash.cloudflare.com > honey.glass, scroll down to `Account ID`.

**GitHub** — repository Settings > Secrets and variables > Actions > New repository
secret:

| Secret                  | Value                          |
| :---------------------- | :----------------------------- |
| `CLOUDFLARE_API_TOKEN`  | the custom token created above |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID copied above    |

### Build budget

The free plan includes 500 builds per month. With the setup above, only a push to `main`
triggers one. To check what has been consumed, see
[How to track consumed builds on Cloudflare Pages](https://community.cloudflare.com/t/how-to-track-of-consumed-builds-on-cloudflare-pages/381331).

The walkthrough this setup follows: <https://www.youtube.com/watch?v=t068JaUiuj4>.

## License

Licensed under the [GPL-3.0](LICENSE) license. This site started out as a fork of the
[dante-astro-theme](https://github.com/JustGoodUI/dante-astro-theme) by JustGoodUI,
which is GPL-3.0 as well.
