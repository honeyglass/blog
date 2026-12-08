# honey.glass

Personal blog and project site, live at <https://honey.glass>.

Built with [Astro](https://astro.build) 7, MDX content collections and Tailwind CSS 4.
Every public page is covered by two committed baselines — its accessibility tree and a
screenshot — so a dependency bump that changes the site cannot be merged unnoticed.
Deployed to Cloudflare Pages from GitHub Actions.

## Requirements

- **Node 24** — pinned in `.nvmrc`; CI reads the same file via `node-version-file`.
- **pnpm 11** — pinned in `package.json` (`"packageManager": "pnpm@11.21.0"`). Any pnpm
  11 works; `corepack enable` is only the most convenient way to get exactly the pinned
  version, since a package manager installed separately can drift away from it.

## Quickstart

```sh
nvm use                              # Node 24, from .nvmrc
corepack enable                      # or install pnpm 11 some other way
pnpm install --frozen-lockfile       # same install CI does
pnpm exec playwright install --with-deps
pnpm run prepare                     # install the husky git hooks
pnpm run dev                         # http://localhost:4321
```

Two of those steps are not the usual boilerplate:

- `.npmrc` sets `ignore-scripts=true`, so no install script runs — neither from a
  dependency nor from this package. Playwright therefore does **not** download its
  browsers on install, and husky does **not** install its hooks; both are the two
  explicit commands above. Packages that legitimately need a build step are opted
  in one by one under `allowBuilds` in `pnpm-workspace.yaml`.
- `pnpm-workspace.yaml` also sets `minimumReleaseAge: 4320` (3 days) as supply-chain
  protection: a version published minutes ago is not installed. Its
  `publicHoistPattern` entry hoists `cookie` into the project root, because Astro's
  prerender worker resolves bare imports from the cwd and must not escape to a
  parent `node_modules`.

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

| Command                        | Action                                                            |
| :----------------------------- | :---------------------------------------------------------------- |
| `pnpm run test:all`            | Build, then the whole suite through `scripts/test.mjs`            |
| `pnpm run test:e2e`            | Build, then flows + visual + parity guard (what CI's `test` runs) |
| `pnpm run test:content`        | Aria baselines only, read-only — never writes a baseline          |
| `pnpm run test:watch`          | Re-run the content tests on every change in `src/` or `tests/`    |
| `pnpm run test:content:update` | Accept changed aria baselines                                     |
| `pnpm run test:visual:update`  | Accept changed screenshot baselines (macOS half only)             |

**Maintenance**

| Command                | Action                                                                 |
| :--------------------- | :--------------------------------------------------------------------- |
| `pnpm run ncu`         | Interactive dependency update (`npm-check-updates`)                    |
| `pnpm run sort`        | Sort `package.json`                                                    |
| `pnpm run lint-staged` | eslint + prettier over staged files — what the pre-commit hook runs    |
| `pnpm run prepare`     | Install the husky hooks (not automatic, see [Quickstart](#quickstart)) |

There is no `lint` script; lint the whole tree with `pnpm exec eslint .`.

## Project structure

```text
├── .github/
│   ├── scripts/                       # comment-failed-tests.cjs — posts failing tests on a PR
│   └── workflows/                     # ci.yml + the two update-*-baselines workflows
├── public/                            # static assets, copied into dist/ unchanged
├── scripts/
│   ├── lib/routes.mjs                 # sitemap route diff used by the watcher, unit-tested
│   ├── test.mjs                       # test runner: offers to accept changed baselines
│   └── watch-tests.mjs                # re-runs the content tests on file changes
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
│   ├── fixtures/                      # google-fonts.har (webfonts replayed offline), watcher/ (article + image)
│   ├── visual.spec.ts-snapshots/      # committed screenshots, per platform
│   ├── routes.ts                      # route discovery from dist/sitemap-*.xml
│   └── *.spec.ts                      # content, visual, baseline-parity, drafts.build, drafts.dev, tooling, watcher, honey.glass (flows)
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

`hidden: true` parks a draft you do not want to see for a while. Drafts are committed
like any other file — nothing here is gitignored, so a draft's source is public in
the repository, just not on the site.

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
be touched. That also means **a build has to exist and be current** — `test:all` and
`test:e2e` build for you, a bare `pnpm exec playwright test` does not.

`pnpm run test:all` is the entry point. It builds and then runs every project through
`scripts/test.mjs`, which offers to accept changed baselines after a failed run — on an
interactive terminal only; in a pipe or on CI it degrades to a hint naming the workflow
that can do it.

| Playwright project              | What it checks                                           | Baselines                         |
| :------------------------------ | :------------------------------------------------------- | :-------------------------------- |
| `content`                       | accessibility tree of every route                        | `tests/expect-contents/`          |
| `visual`                        | screenshot of every route, light and dark                | `tests/visual.spec.ts-snapshots/` |
| `chromium`, `firefox`, `webkit` | navigation flows, reusing the aria baselines             | `tests/expect-contents/`          |
| `baselines`                     | baselines complete, darwin/linux in step, none orphaned  | —                                 |
| `drafts-build`                  | nothing from `src/drafts/` reached `dist/`               | —                                 |
| `drafts-dev`                    | drafts are listed under `astro dev`, `hidden` works      | —                                 |
| `tooling`                       | the watcher's route diff and the `BASE_URL` override     | —                                 |
| `watcher`                       | `test:watch` publish flow, end to end, in a project copy | —                                 |

The two `drafts-*` projects guard the [Writing](#writing) contract from both sides.
`drafts-build` runs against the preview like everything else and checks, for every
file currently in `src/drafts/`, that it has no route, no sitemap entry, no card, no
RSS item and no tag page of its own; with an empty folder it reports itself as
skipped instead of passing on nothing. `drafts-dev` needs a real dev server, because
the build never reads the folder: the spec starts its own `astro dev --ignore-lock`
on port 4323 (foreground, no lock file, so a dev server you have running is neither
seen nor disturbed), writes two fixture articles into `src/drafts/` — one plain, one
`hidden: true` — and removes them afterwards. The fixture names are gitignored
(`src/drafts/e2e-*`), so an interrupted run cannot commit them. Both projects run
locally in `test:all` and on CI in `test:e2e`, so a dependency update that breaks the
draft handling fails the pull request.

`tooling` covers the tooling itself rather than the site: the sitemap route diff in
`scripts/lib/routes.mjs` that lets `test:watch` notice a published draft, and the
`BASE_URL` override in `playwright.config.ts` that the watcher relies on to write
screenshot baselines from a preview on another port. No browser, no server.

`watcher` is the slow one (~1.5 min) and the only suite that exercises `test:watch`
itself: it copies the project into `test-results/`, starts the watcher there, moves a
fixture article (`tests/fixtures/watcher/`, with its own image) from `src/drafts/` to
`src/content/blog/` and checks the whole publish flow — the two new routes are
reported, the prompt appears, `y` starts a preview on port 4324 and both suites write
baselines for exactly those routes into the copy. A second test withdraws the terminal
and expects the commands to be printed instead. The copy is removed afterwards; the
real `dist/`, baselines and your own watcher (port 4322) are never touched.

Ad-hoc Playwright runs, once `dist/` is current:

```sh
pnpm exec playwright test --project=visual          # a single project
pnpm exec playwright test tests/visual.spec.ts      # a single file
pnpm exec playwright test --ui                      # interactive UI mode
pnpm exec playwright test --debug                   # step through a run
pnpm exec playwright show-report                    # the last HTML report
pnpm exec playwright codegen http://localhost:4321  # record a new test
```

Locally `updateSnapshots` defaults to `'missing'`, so an ad-hoc `--project=content`
run writes baselines that do not exist yet. Use `pnpm run test:content` for a check
that can only ever compare.

### What is ours, and what guards it

Everything below was built for this repository rather than taken from the theme. Each
line names the test that fails when a dependency update or a careless edit breaks it —
locally in `test:all`, on CI in the `test` job of every pull request.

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
| darwin and linux screenshot halves are updated together                          | `baseline-parity.spec.ts`                           |
| A baseline whose route is gone (article moved back to `src/drafts/`) is reported | `baseline-parity.spec.ts`                           |
| `test:watch` notices new routes after a build (a published draft)                | `tooling.spec.ts` → `scripts/lib/routes.mjs`        |
| `BASE_URL` points the tests at another port (the watcher's preview)              | `tooling.spec.ts` → `playwright.config.ts`          |
| `test:watch` asks on publish and writes both baselines on `y`                    | `watcher.spec.ts`                                   |
| `test:watch` prints the commands instead when there is no terminal               | `watcher.spec.ts`                                   |
| giscus and Google Fonts never make a run red                                     | `stub-third-party.ts`, `fixtures/google-fonts.har`  |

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
  afterwards. The `update-*-baselines` workflows pass the flag explicitly and
  still work. The content check runs as its own `content` job in `ci.yml`.
- The same baselines back the navigation flows in `tests/honey.glass.spec.ts`
  (Chromium, Firefox, WebKit), so a content change is reviewed in one place.

- giscus is blocked during these tests (`tests/stub-third-party.ts`). Its
  comment `<iframe>` is injected from `giscus.app`, so without the block a slow
  or unreachable third party would turn the suite red.

**Watch mode while writing** — re-runs the content tests on every change to
`src/` or `tests/`, in a second terminal next to the dev server:

```sh
# Terminal 1
pnpm run dev
# Terminal 2
pnpm run test:watch
```

Playwright reuses the running dev server (`reuseExistingServer`), so there is
no preview build in the loop; a change under `src/` triggers `astro build`
first because the test list comes from `dist/`. Without a dev server it starts
`astro preview` on its own.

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

Answering `y` starts `astro preview` on port 4322 and points Playwright at it via
`BASE_URL`. Screenshots must not be taken against the dev server: it renders the Astro
dev toolbar and unminified markup, and such a baseline would fail the very next
ordinary run. Everything else stays on the fast content-only loop — a full visual run
costs ~30s and would make the watcher useless while editing.

**Accept an intentional content change:**

```sh
pnpm run test:content:update
```

`pnpm run test:all` and `pnpm run test:e2e` go through `scripts/test.mjs`, which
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
degrades to a hint naming the matching **"Update … baselines"** workflow, so a
script can never rewrite a baseline nobody reviewed. Failing flow tests or a
failing parity guard are never offered - those are real assertions.

### Visual regression tests

Besides the aria content tests, every public page is compared against a
committed baseline screenshot (`tests/visual.spec.ts`):

- The routes are read from the sitemap in `dist/`, so new pages are covered
  automatically. Both light and dark mode are tested (Chromium only).
- Baselines live in `tests/visual.spec.ts-snapshots/`, separated per platform
  (`-darwin` for local runs, `-linux` for CI).
- A page fails when more than 2% of its pixels differ, or when no baseline
  exists yet. A failing dependabot PR therefore means: the update changed how
  the blog looks — check the `playwright-report` artifact for the diff images.
- Webfonts are replayed offline from `tests/fixtures/google-fonts.har`, so the
  tests never depend on the Google Fonts CDN.

Baselines are stored **per platform** (`snapshotSuffix` defaults to
`process.platform`): `-darwin` is only ever read on macOS, `-linux` only ever on
CI. Updating one half therefore does not fix the other, and a green local run
says nothing about CI. `tests/baseline-parity.spec.ts` guards exactly that and
fails locally when the two halves drift apart - once because a route has no
linux baseline at all, once because darwin baselines changed while no linux
baseline did.

#### Updating the baselines, step by step

**When:** after any change that alters how a page looks or what it contains —
a new or edited article, a design tweak, a footer link, a dependency update
that shifts the rendering. You notice it when the visual project fails locally
with a diff that shows exactly the change you made. A failure you did **not**
expect is a regression; fix the code instead of the baseline.

**Why two steps:** the screenshots are stored per platform. Your machine
writes and reads only `*-darwin.png`, CI only `*-linux.png`. Fonts, anti-aliasing
and scrollbars differ between the two, so one half cannot stand in for the
other. Nothing on your Mac can produce the linux half; only a linux runner
can, which is what the workflow below is for.

**Step 1 — the macOS half, on your machine:**

```sh
pnpm run build:only
pnpm run test:visual:update   # or answer y to the prompt after a failed run
```

Review the changed PNGs (`git diff --stat tests/visual.spec.ts-snapshots/`),
commit them together with the change that caused them, and push. Before the
commit the parity guard is red ("darwin baselines changed while no linux
baseline did"); it reads `git status`, so it turns green with the commit. The
linux files are still the old ones at this point — the guard only makes the
gap visible while it is uncommitted, it cannot close it.

**Step 2 — the linux half, on CI.** The `test` job of your push goes red on the
same routes; that is expected and is the cue for this step. Run the
**"Update visual baselines"** workflow on `main`:

```sh
gh workflow run update-visual-baselines.yml --ref main
```

or in the browser: repository → **Actions** → left sidebar → **Update visual
baselines** → **Run workflow** → keep `main` → **Run workflow**. The workflow
builds the site on a linux runner, runs the visual project with
`--update-snapshots`, and opens a pull request `chore/update-visual-baselines`
that contains only the changed `*-linux.png`. It never touches darwin files and
never writes into `main` directly, so the new screenshots are reviewed like any
other change. The GitHub App `honeyglass-baseline-update` opens the pull request,
so CI starts on it as on any other pull request.

**Step 3 — review and merge.** Open the pull request, look at the changed
screenshots (GitHub renders a before/after slider for PNGs), and merge when they
show the change you intended and nothing else. Then locally:

```sh
git pull
```

Now both halves describe the same site, the `test` job on `main` is green, and
`pnpm run test:all` passes locally too.

**What can go wrong:**

- The workflow opens no pull request: nothing changed on linux, so the darwin
  update was cosmetic noise below the 2% threshold. Nothing to do.
- The pull request shows more routes than you changed: something shifted
  globally (fonts, a shared component, an updated browser). Check whether that
  was intended before merging.
- You forget step 2: the parity guard stays green locally, but every push to
  `main` fails the `test` job until the linux half catches up.

**Refresh the font fixture after changing the font setup** (new family or
weights in `BaseHead.astro`):

```sh
UPDATE_FONTS_HAR=1 pnpm exec playwright test --project=visual --workers=1
```

Then update the baselines as described above, since new fonts change how the
pages render.

## Continuous integration

`.github/workflows/ci.yml` runs on pull requests (`opened`, `synchronize`, `reopened`)
and on pushes to `main`:

- **content** — builds and verifies the aria baselines read-only, in its own job so a
  pure content regression is visible without digging through the browser matrix.
- **test** — builds and runs `pnpm run test:e2e`; uploads `playwright-report/` and
  `dist/` and comments the failing tests on the pull request.
- **deploy** — needs both jobs and is skipped for dependabot runs.

CI never writes a baseline (`updateSnapshots` is forced to `'none'` when `CI` is set).
Two manual workflows exist for that, both `workflow_dispatch` on a branch:
**Update content baselines** and **Update visual baselines** (Actions tab). They
regenerate the linux half and open a pull request with the result.

Dependabot groups all minor and patch npm updates into one weekly pull request
(`.github/dependabot.yml`, Sundays). It goes through the same suite, so an update that
changes how the blog renders shows up as a red visual test instead of on production.

## Deployment

The site is deployed to Cloudflare Pages (project `honey-glass`) by the `deploy` job in
`.github/workflows/ci.yml`. It downloads the `dist/` artifact the `test` job built and
pushes it with `cloudflare/wrangler-action`:

```yaml
command: pages deploy dist --project-name=honey-glass
```

GitHub Actions is the only thing that deploys. Cloudflare's own git integration is
switched off on purpose: the free plan allows 500 builds per month and every push to a
connected branch would spend one. With the workflow in charge, a build only happens
when a pull request is opened, updated or reopened, or when `main` is pushed.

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

**Account ID** — dash.cloudflare.com > honey.glass, scroll down to `Account ID`.

**GitHub** — repository Settings > Secrets and variables > Actions > New repository
secret:

| Secret                  | Value                          |
| :---------------------- | :----------------------------- |
| `CLOUDFLARE_API_TOKEN`  | the custom token created above |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID copied above    |

The two baseline update workflows read two organization secrets, shared with this
repository only. Their `pull-request` job creates the token of the GitHub App
`honeyglass-baseline-update` from them. Set each with
`gh secret set <name> --org honeyglass --visibility selected --repos blog`:

| Secret                        | Value                      |
| :---------------------------- | :------------------------- |
| `BASELINE_UPDATE_CLIENT_ID`   | the client ID of the app   |
| `BASELINE_UPDATE_PRIVATE_KEY` | the private key of the app |

### Build budget

The free plan includes 500 builds per month. With the setup above, only a pull request
or a push to `main` triggers one. To check what has been consumed, see
[How to track consumed builds on Cloudflare Pages](https://community.cloudflare.com/t/how-to-track-of-consumed-builds-on-cloudflare-pages/381331).

The walkthrough this setup follows: <https://www.youtube.com/watch?v=t068JaUiuj4>.

## License

Licensed under the [GPL-3.0](LICENSE) license. This site started out as a fork of the
[dante-astro-theme](https://github.com/JustGoodUI/dante-astro-theme) by JustGoodUI,
which is GPL-3.0 as well.
