# Screenshots in CI only

A plan. Nothing is built yet. Base: `main` at 54f3645, read on 2026-12-10.

## Goal

The person's machine makes and compares no screenshot. CI does both.

- Locally: no screenshot test, no Docker, no colima, no Linux VM. The other Playwright
  projects run with the browsers of the machine.
- CI: compares the screenshots, makes new and changed `-linux.png` baselines, and brings
  them into the repository.
- Accepted price: a visual difference shows only after the push, in CI. The content tests
  still catch a change of text and structure locally.

## Decided, not up for change

- One set of screenshot baselines, `*-linux.png`. No `-darwin.png` set.
- CI keeps one job per Playwright project, `local-tooling` off the deploy's path,
  `deploy-dry-run` beside `build`, and the browsers of the Playwright image
  (`scripts/browser-server.ts`).
- Fontsource fonts stay. giscus stays removed.
- Only a push to `main` deploys, after every check job. The person pushes straight to
  `main` with `/astro:sync`. Dependabot opens pull requests; the merge app merges minor and
  patch updates after green checks.
- Only the person changes `main` (ruleset `main: only the person`).
- No pnpm or image cache in CI. No skip of screenshot tests per route.

## The design in short

1. `playwright.config.ts` offers the project `visual` only when the browsers come from the
   Playwright image (`WS_ENDPOINT` is set). Locally the project does not exist, and no
   package script starts the image.
2. CI runs every project in the image, as today. The workflow puts
   `node scripts/browser-server.ts` in front of the command; the package scripts no longer do.
3. `test (visual)` compares first, as today. When the compare fails on a push to `main` or
   on a run started by hand, a second step writes the new and changed baselines and uploads
   them as an artifact. The job stays red.
4. A new job in `ci.yml` holds the key of the GitHub App honeyglass-baseline-update and runs
   no npm code. It checks the artifact's shape and brings the files in: on `main` as a pull
   request, on any other branch as a commit on that branch.
5. The person accepts a look by merging that pull request. The merge is a push to `main`,
   so CI runs again and deploys.

This is the two-job shape of the deleted `update-visual-baselines.yml`
(`git show c0433d9^:.github/workflows/update-visual-baselines.yml`), now inside `ci.yml` and
started by the failed compare instead of by hand.

Measured on 2026-12-09: a CI run takes 4 to 5.5 minutes. The deploy's own path takes about
3 minutes (`build` 28 s, `test (visual)` 104 s, `deploy` 43 s).

## 1. The flows

### (a) The person pushes a change that alters the look

| Step | Where | What happens |
| :-- | :-- | :-- |
| 1 | Mac | Edit. `pnpm run test:watch` or `pnpm run test:content` checks the aria trees with the Mac's Chromium. |
| 2 | Mac | `/astro:sync`: `commit_auto`, `pnpm run sync` (fetch, CI of `main`, rebase, install, the content tests of HEAD in a temporary worktree), `git push origin main`. No container starts. |
| 3 | CI, run 1 on `main` | Every job runs. `test (visual)` compares and fails. Its next step writes the changed baselines and uploads the artifact `visual-baselines`. `deploy` is skipped, since it needs `test` (`ci.yml:312`). |
| 4 | CI, run 1 | The job `update-visual-baselines` checks that this commit is still `main`'s head, checks the artifact's shape, pushes the files to the branch `chore/update-visual-baselines` and opens a pull request into `main`, or updates the open one. |
| 5 | CI, run 2 on the pull request | `ci.yml` runs on the pull request, as the app's push starts workflows. The compare is green when the new baselines hold. |
| 6 | Person | Opens the pull request, looks at the image diffs, merges. This is the accept. |
| 7 | CI, run 3 on `main` | The merge is a push to `main`. Everything is green, `deploy` runs. |

By hand: step 6. From push to production: three CI runs and one review, about 15 minutes
plus the review, where today one run takes about 3.

An unwanted difference: the person does not merge. They push a fix. See decision D2 for how
that push passes `pnpm run sync` while `main` is red.

### (b) The person adds a new article

New routes have no screenshot baseline, and the listing pages change.

| Step | Where | What happens |
| :-- | :-- | :-- |
| 1 | Mac | `pnpm run build` writes the missing aria baselines with the Mac's Chromium, as it did before #21. `test:watch` offers the same on publish, for the aria baselines only. |
| 2 | Mac | The project `baselines` no longer asks for a screenshot per route locally (section 3). `/astro:sync` commits the article and its `.aria.yml` files and pushes. |
| 3 | CI, run 1 | `test (visual)` fails: "A snapshot doesn't exist" for each new route, a difference for the home page, the archive and the tag pages. The second step writes the missing and the changed files. |
| 4 to 7 | | As steps 4 to 7 of flow (a). The pull request holds the new and the changed files. |

By hand: the review and the merge. The article is live after run 3.

### (c) A Dependabot pull request changes the rendering

| Step | Where | What happens |
| :-- | :-- | :-- |
| 1 | CI, run on the pull request | `test (visual)` fails. The step that writes baselines does not run on a `pull_request` event, and neither does the job with the key: a run Dependabot starts cannot read an Actions secret. The job `comment` posts the failed tests and the command of step 3. |
| 2 | CI | `dependabot-auto-merge` waits for the required checks, sees the red one and does not merge. |
| 3 | Person | Looks at the diff images in the artifact `playwright-report-visual`. If the look is wanted: `gh workflow run ci.yml --ref <the Dependabot branch>`. |
| 4 | CI, run started by hand | The whole of `ci.yml` runs on the branch. `test (visual)` fails, writes the baselines and uploads them. `update-visual-baselines` commits them onto the Dependabot branch with the app's token. |
| 5 | CI, run on the pull request | The app's push starts the run. It is green. `dependabot-auto-merge` does not run: its job `check` asks for `github.actor == 'dependabot[bot]'`, and the actor is the app. |
| 6 | Person | Reviews the lockfile and the image diffs in the pull request, merges. The push to `main` deploys. |

By hand: steps 3 and 6. A dependency that changes the look never merges without the person.

The branch must be up to date with `main` before step 3. The run started by hand tests the
branch's head; the pull request's run tests the merge with `main`. Dependabot rebases its
branch by itself until someone else pushes to it.

### (d) Nothing visual changed

- Own push: the compare is green. The second step does not run, no artifact exists, the job
  `update-visual-baselines` is skipped. One CI run, then the deploy, as today.
- Dependabot minor or patch update: all checks green, the merge app merges, the push to
  `main` deploys. Unchanged.

Locally in every flow: no Docker, no colima, no screenshot.

## 2. How CI brings baselines into the repository

The ruleset refuses every update of `main` but the person's and, through a pull request,
the merge app's. The organization lets no workflow token open a pull request
(`SECURITY.md:182`). So CI cannot push to `main`, and its own token cannot open a pull
request.

### The options

| | A: the app opens a pull request | B: artifact, accepted locally | C: a commit on the branch |
| :-- | :-- | :-- | :-- |
| How | A job with the app's key pushes a branch and opens a pull request into `main`. | `test (visual)` uploads the files. A local command downloads them with `gh`; the person commits and pushes. | A job with the app's key commits onto the branch the run tested. |
| Works for | `main` | `main`; a Dependabot branch only with a push by hand | any branch but `main` |
| Token | App honeyglass-baseline-update: Contents and Pull requests, read and write, this repository only, revoked when the job ends. Secrets `BASELINE_UPDATE_CLIENT_ID`, `BASELINE_UPDATE_PRIVATE_KEY`. | None in CI. The person's own `gh` login on the Mac. | As A. |
| Reaches `main` by | the person's merge | the person's push | the person's merge of that branch's pull request |
| "No workflow holds a key for it" (`SECURITY.md:200`) | weakened: the key comes back | kept | weakened |
| "No secrets" (`SECURITY.md:50`) | one more exception | kept | one more exception |
| Guideline 4, no job reads from outside, holds a secret and acts | One job does all three, within the limits below. | No job holds a secret. On the Mac the person's own login does all three. | As A. |
| `pnpm run sync` on a red `main` | The accept needs no sync. | The accept is a push, so sync must let a red `test (visual)` pass. | does not apply |
| Goal "CI brings them into the repository" | met | half: CI makes them, the person brings them | met for a branch |
| Mac | nothing | a download of the changed files, at most 28 MB, and a new script | nothing |

The plan details A for `main` and C for a Dependabot branch. The goal's own words ask that
CI bring the baselines in, and B has no clean way for a Dependabot branch. B is the variant
that keeps the rule about the key; decision D1 asks the person.

Not considered further: a push to `main` by the app (the ruleset refuses it, and a bypass
would end "only the person changes `main`"), and `pull_request_target` (`SECURITY.md:44`).

### The job with the key, weighed against the security rules

The job `update-visual-baselines` does the three things guideline 4 keeps apart:

- It reads from outside: the artifact of `test (visual)`, a job that ran the repository's
  npm code. On a Dependabot branch that is the code of the update.
- It holds a secret: the app's key.
- It acts: it pushes a branch and opens a pull request.

What limits it:

1. It runs no npm code and nothing from the artifact. Its one script comes from
   `.github/scripts/` of the commit the run tests, as the job `comment` takes its script.
2. The file names are checked where they become paths: only a regular file directly in the
   artifact whose name ends in `-visual-linux.png` passes, up to a fixed count and size.
   A folder, a symlink or another name refuses the whole artifact. The target folder and
   everything in it must be no symlink. This is the check of the deleted workflow, with the
   suffix and the limits added.
3. The bytes of a file are never read, only committed. No check searches them.
4. The token cannot change `main` (ruleset), cannot merge, and cannot change a workflow
   file: the app has no Workflows permission.
5. The key is in reach of two events only, an allow-list in the job's `if`: a push to
   `main` and `workflow_dispatch`. GitHub gives a run Dependabot starts, and a fork's run,
   no Actions secret.
6. Only `main`'s head brings baselines: the head check of the job `deploy`
   (`ci.yml:339-350`), reused. One run at a time, as `concurrency: deploy` does it.
7. No third-party action holds the token. `actions/create-github-app-token` makes it, as
   in `dependabot-auto-merge/merge`; `gh` does the commit and the pull request.

What remains: a compromised dependency in `test (visual)` can put any image under an
allowed name into the pull request. The person's look at the image diff is the check. The
same holds today for a baseline made on the person's machine.

This is the construction of the job `comment` (`SECURITY.md:100-117`): a job with a write
token that reads an artifact of the npm jobs, checks its shape and runs no npm code.

### Compare first, then write

`test (visual)` keeps its compare step unchanged: `--update-snapshots=none`, two retries.
Only when it fails, a second step runs the project again with `--update-snapshots=changed`.

- `changed` rewrites a file only when its compare fails, and writes a missing one. The run
  passes. `scripts/watch-tests.ts:88-93` relies on this today.
- A single run with `changed` would be faster. But a flaky screenshot would then become a
  baseline at once; the compare's retries filter it first.
- The second step runs on `push` and `workflow_dispatch`, not on `pull_request`: nothing
  could take its artifact there.
- The step copies the new and changed files out of the checkout, as the deleted workflow
  did (`git ls-files --modified --others`), and fails on a deleted baseline.

## 3. The local side

### `package.json` scripts

| Script | Today | Planned |
| :-- | :-- | :-- |
| `build` | `astro build && node scripts/browser-server.ts playwright test --project=content --update-snapshots=missing` | `astro build && playwright test --project=content --update-snapshots=missing` |
| `test` | `node scripts/browser-server.ts node scripts/test.ts` | `node scripts/test.ts` |
| `test:content` | `pnpm run test --project=content --update-snapshots=none` | unchanged |
| `test:content:update` | through `scripts/browser-server.ts` | `playwright test --project=content --update-snapshots=changed` |
| `test:watch` | through `scripts/browser-server.ts` | `node scripts/watch-tests.ts` |
| `test:visual` | compare in the image | removed |
| `test:visual:update` | write in the image | removed |

`build`, `test:content:update` and `test:watch` are the scripts of the state before #21,
with the names of today.

CI runs the same scripts with the image in front:
`node scripts/browser-server.ts pnpm run test --project="$PROJECT" --update-snapshots=none`
(`ci.yml:174`, `ci.yml:227`).

### The Mac's browsers

The local projects need Playwright's Chromium, Firefox and WebKit on the machine:
`pnpm exec playwright install chromium firefox webkit`, once per Playwright version. The
quickstart had this line before #21. No dependency's install script does it.

### Someone runs the visual project locally

- `pnpm run test`: runs every project the config offers. Without the image that is every
  project but `visual`. Nothing is refused, nothing is skipped silently: the project is not
  there.
- `pnpm run test --project=visual`: `scripts/test.ts` refuses before Playwright starts and
  exits with 1. Proposed message: "The screenshots are made and compared in CI only, by the
  browser in the Playwright image. Push to main: CI compares them, and a difference opens a
  pull request with the new baselines."
- `pnpm exec playwright test --project=visual`: Playwright's own error, "Project(s)
  "visual" not found", and exit code 1.
- The guard in `tests/visual.spec.ts:31-40` stays as the second check: a browser that does
  not report Linux is refused, whatever endpoint carries it. Its message loses
  "run `pnpm run test:visual`".

The config decides by a fact, `WS_ENDPOINT`, the same fact `tests/connect-options.ts:28`
uses for the connect options. This also narrows the limit `SECURITY.md:250` names: a Linux
browser outside the image gets no visual project unless someone sets the variable.

### `pnpm run sync`, step 6

- `TEST` in `scripts/sync.ts:42` loses `--project=visual`. Step 6 builds HEAD in the
  temporary worktree and runs the content tests with the Mac's browser.
- The last line says `content passed` or `content failed with exit code <n>`
  (`scripts/sync.ts:104-111`).
- Step 2 still reads CI of `main`. Decision D2 covers a red `test (visual)`.

### `pnpm run build`

It keeps writing missing aria baselines, now with the Mac's Chromium. CI keeps
`build:only` (`ci.yml:121`).

### `test:watch`

- It runs without the image.
- On a new route it offers the content baselines only. Prompt: "Update content baselines
  for them now?". A second line says that CI makes the screenshots after the push.
- Without a terminal it prints `pnpm run test:content:update` alone
  (`scripts/watch-tests.ts:158`).
- `acceptBaselines` (`scripts/watch-tests.ts:86-95`) loses its visual run.

### The accept offer of `scripts/test.ts`

- `SUITES` (`scripts/test.ts:40-51`) keeps the entry `content` and loses `visual`.
- With one suite left, the question for several updates (`scripts/test.ts:108-111`) goes.
- On CI a failed compare prints no command; the next step of the job writes the baselines.

### `tests/baseline-parity.spec.ts`

- "every route has a screenshot baseline" (`:23-35`) goes. A new route has no screenshot
  until CI made it, so the test would be red locally for every new article. The visual
  project itself fails on a missing baseline under `--update-snapshots=none`.
- "no baseline without a route" (`:44-69`) stays. It reads file names only. The person
  deletes an orphaned file locally; the job in CI carries new and changed files, never a
  deletion.

### Are the aria baselines the same on a Mac and on Linux?

Yes, by the code and by the history. No browser was run for this plan.

- The path has no platform and no project: `{testDir}/expect-contents/{arg}{ext}`
  (`playwright.config.ts:115`). The file holds roles, names and text, no pixels.
- From 2026-08-25 (a71030a) to 2026-12-09 (c0433d9) the baselines were written on the Mac
  by `pnpm run build` and compared on CI by Chromium, Firefox and WebKit installed on a
  Linux runner (`git show c0433d9^:.github/workflows/ci.yml`, `playwright install`).
- #21 moved every browser into the Linux image and changed no file in
  `tests/expect-contents/`. CI has been green on them since.
- The one known difference between the machines was the time zone, fixed in 14cefc3.
- `src/` reads neither `navigator.platform` nor the user agent.
- The Mac's browser has a network and the image has none. The baselines written on the Mac
  with a network hold no cookie banner and nothing of Google Tag Manager.

The proof on the machine is the first step of package 5: `pnpm run test:content` with the
Mac's browsers must match all 19 files without writing one.

## 4. What goes, what comes back, every file

### Removed

- Every local start of the image: the scripts above, and the start of colima in
  `scripts/browser-server.ts:118-124`.
- `test:visual` and `test:visual:update`, and every text that names them.
- The visual half of the watcher's offer, of the accept offer and of sync's step 6.
- The parity test "every route has a screenshot baseline".
- Docker and colima as a requirement of the README.

### Back from history

From `c0433d9^:.github/workflows/update-visual-baselines.yml`:

- The split into a job that runs npm code without a secret and a job that holds the key and
  runs no npm code.
- The step that picks the new and changed files and fails on a deleted one.
- The shape check before a file is copied.
- The app token step: `actions/create-github-app-token`, this repository only, Contents and
  Pull requests.
- The branch `chore/update-visual-baselines` and the title
  `test(visual): update linux screenshot baselines` (as in ee2a486).

From the README before #21: the `playwright install` line of the quickstart.

Not back: `update-content-baselines.yml` (the aria baselines are made locally), the darwin
set and its two parity tests, `peter-evans/create-pull-request` (decision D4),
`pnpm/action-setup` and the pnpm cache, a Chromium installed on the runner, the font HAR
fixture, `tests/stub-third-party.ts`.

### Files that change

| File | Change |
| :-- | :-- |
| `.github/workflows/ci.yml` | `workflow_dispatch` as a third trigger. The image in front of the two Playwright commands. In `test`: the step that writes baselines after a failed compare, the upload, the artifact id as a job output. The new job `update-visual-baselines`. The comments at `:129-134`. |
| `.github/scripts/update-visual-baselines.cjs` | New. Checks the artifact's shape and copies the files into `tests/visual.spec.ts-snapshots/`. No dependency, as `comment-failed-tests.cjs`. |
| `.github/scripts/comment-failed-tests.cjs` | The text `ACCEPT` (`:43-44`): screenshots are accepted through CI, with the command of flow (c); aria trees with `pnpm run test:content:update`. |
| `package.json` | The scripts of section 3. |
| `playwright.config.ts` | The project `visual` only with `WS_ENDPOINT`. The comments at `:77-83` (CI writes in one step, by the flag) and `:99-104` (no local runner). |
| `scripts/browser-server.ts` | No start of colima; a missing Docker stops the script with Docker's own message. The header comment: CI only. The reason for the copy at `:15-16` no longer names colima. |
| `scripts/test.ts` | Refuses `--project=visual` without the image. `SUITES` without `visual`. The header comment. |
| `scripts/watch-tests.ts` | Content baselines only, the new prompt and hint, the header comment. |
| `scripts/sync.ts` | `TEST` without `visual`, the last line, the header comment at `:20-22`. With D2: the red `test (visual)`. |
| `tests/visual.spec.ts` | The header comment and the guard's message. The probe of `host.lima.internal` (`:62-63`) goes with colima. |
| `tests/baseline-parity.spec.ts` | The first test goes; the header comment. |
| `tests/watcher.spec.ts` | The prompt (`:126`), no screenshot expected in the copy (`:159-168`), the hint (`:186-189`), the header comment. |
| `tests/sync.spec.ts` | `TEST` (`:321`), the three last lines (`:639`, `:653`, `:816`), the test's title (`:630`). With D2: the cases of a red `test (visual)`. |
| `tests/tooling.spec.ts` | New cases: the config's projects with and without `WS_ENDPOINT`, the refusal of `scripts/test.ts`, the shape check of the new script. |
| `tests/connect-options.ts` | The header comment: the image is CI's. |
| `README.md` | Requirements (`:17-20`): Docker goes, the browsers come. Quickstart (`:35-37`). The exceptions list (`:46-57`): the app's key. Commands (`:75-92`). `sync` step 6 (`:126-132`). Writing (`:242-244`). Testing (`:253-322`). The guard table (`:340-349`). Content tests (`:361-429`). Visual tests and "Updating the baselines" (`:431-492`): the flows of section 1. Continuous integration (`:494-544`). |
| `SECURITY.md` | See below. |
| `CLAUDE.md` | `:9-12`: sync runs the content tests; CI compares the screenshots and opens the pull request with new baselines. |

Unchanged: `tests/content.spec.ts`, `tests/honey.glass.spec.ts`, `tests/lightbox.spec.ts`,
the two drafts specs, `tests/routes.ts`, `scripts/list-failed-tests.ts`,
`.github/workflows/dependabot-auto-merge.yml`, `.github/dependabot.yml`, the 38 screenshots
and the 19 aria files.

### `SECURITY.md`, in the commit that changes the measure

| Lines | Today | Planned |
| :-- | :-- | :-- |
| `:41-43` | One job asks for more than `contents: read`. | Names the new job: its own token stays `contents: read`; it writes with the app's token. |
| `:50-53` | No job gets a secret but the merge app's key. | Adds the key of honeyglass-baseline-update and the one job that gets it. |
| `:100-117` | The npm jobs can only read; `comment` reads their artifact. | Adds the second artifact and the job that reads it, with the limits of section 2. |
| `:131-147` | sync builds and tests HEAD. | Names the content tests. With D2: the red `test (visual)`. |
| `:200-205` | No workflow writes a baseline, none holds a key; the person deletes the app and the secrets. | CI writes a baseline in one step of one job. One job holds the key and brings the files in as a pull request or a branch commit. The app and the secrets stay. No baseline is made on the person's machine. |
| `:206-246` | The image, the container, the loopback. | "This machine" is the CI runner. `:229`: the host of `--ipc=host` is the runner. |
| `:229-231` | With no network, no third-party script loads in any project. | Holds on CI. Locally the Mac's browsers reach the third parties of the site again (decision D5). |
| `:247-250` | Only a browser on Linux writes a baseline. | Stays. Adds: the visual project exists only with the image's endpoint. |
| new | | The browsers on the person's machine come from Playwright's own download, named by the Playwright version in the lockfile, not by a hash. |

## 5. Risks and edge cases

| Case | What happens | Handling |
| :-- | :-- | :-- |
| A red `test (visual)` blocks the deploy | An article with a new look is live only after the baseline pull request is merged. | The price the goal accepts. Decision D3 names the other variant. |
| A second push while run 1 is still going | sync lets a running CI pass. Both runs make baselines. | The head check: only the run of `main`'s head brings them in. The older run skips. |
| A second push after the pull request opened | sync stops on the red `main`, unless D2 says otherwise. With D2: the newer run replaces the branch, and the open pull request shows the newer files. | One fixed branch, pushed with force by the app. |
| The pull request is merged after `main` moved | The files may not match the newer `main`. Run 3 is red and opens the next pull request. | Self-correcting, one more round. |
| A fix made the compare green while a baseline pull request is open | The pull request is stale and still green. | The person closes it. The job does not: it would need the key on green runs. |
| A flaky screenshot | It survives two retries, the second step writes it, a pull request opens. | The pull request's own run compares again and is red, or the diff is visibly noise. Close it and run the failed job again. |
| arm64 and amd64 | The 38 files of today were made on a Mac, in the image's arm64 build. `ubuntu-latest` runs the amd64 build and has compared them green, within the 2 % of `playwright.config.ts:98`. | From now on the architecture that compares also writes. The gap closes file by file. No bulk run is needed. A change of the runner's architecture would open it again. |
| The Dependabot branch is behind `main` | Baselines made on the branch's head do not match the merge the pull request tests. | Rebase first (`@dependabot rebase`), then start the run. |
| The app's commit stops Dependabot's rebases | Dependabot no longer rebases a branch someone else pushed to. | Merge soon. `@dependabot recreate` drops the commit; then start the run again. |
| A run started by hand on a branch | The branch's own `ci.yml` runs with the key in reach of its job. A Dependabot update of an action changes that file. | Start it only on an npm update's branch. An action update does not change the rendering. Decision D7 can make GitHub enforce this. |
| Another job fails beside `test (visual)` | The baselines are still brought in. The deploy waits for both. | None needed. |
| `test (visual)` fails for another reason | The second step writes nothing or fails. No artifact, the job with the key is skipped. | Read the job's log. |
| The time of `test (visual)` | A red compare repeats each failed test twice, then the project runs once more. The job has 30 minutes (`ci.yml:137`); a green run takes 104 s. | Measure on the first red run. |
| The Mac's browsers after a Playwright update | The lockfile moves to a new Playwright, the browsers of that version are missing, the content tests stop with Playwright's message. | Decision D6. |
| Third parties in local runs | The Mac's browser has a network. Google Tag Manager and the cookie banner's CDN are requested in every local test run, as before #21. | Decision D5. |
| The first-party statement on the image | `SECURITY.md:39` keeps the image named by tag. | Unchanged. |

## 6. Open decisions

Each is one question. The first variant is the recommended one, with its cost.

### D1. May a job hold the app's key again?

The rule: "No workflow writes a baseline, and none holds a key for it" (`SECURITY.md:200`).
The goal replaces the first half. Giving up the second half puts a key that can write
branches and open pull requests into a job that reads an artifact of the npm jobs.

1. Keeps the rule: no key. CI uploads the baselines; a local command downloads them; the
   person commits and pushes (option B). Cost: CI does not bring them in. A new local
   script. The accept is a push, so sync must let a red `test (visual)` pass. A Dependabot
   branch needs a push by hand, which `CLAUDE.md` rules out. The app and both secrets can
   be deleted.
2. The key comes back for one job, within the limits of section 2 (options A and C). Cost:
   the rule is weakened as named. The app and both secrets stay.

The plan is written for variant 2, since the goal says CI brings the baselines in. Only the
person's word ranks it first.

### D2. What does `pnpm run sync` do while `test (visual)` is red on `main`?

The rule: a red job the deploy needs stops the sync (`scripts/sync.ts:217-221`). After
every push that changes the look, `main` is red until the baseline pull request is merged.

1. Keeps the rule: sync stops. The accept needs no sync. Cost: no further commit reaches
   `main` through `/astro:sync` while `main` is red. A fix for an unwanted look cannot be
   pushed; the person merges the baselines of the unwanted look first, it goes live, and
   the fix opens the next pull request.
2. sync goes on with a warning when every failed job the deploy needs is `test (visual)`:
   an allow-list of one job name. The last line says `CI red: test (visual)`. Cost: the
   rule is weakened; own commits go on top of a `main` whose screenshots are unproven.

### D3. Does the deploy keep waiting for `test (visual)`?

The rule: only a push to `main` deploys, after every check of the site (`SECURITY.md:118`).

1. Keeps the rule: `deploy` needs every `test` job. Cost: a change of the look is live
   after three CI runs and one review, about 15 minutes, instead of 3.
2. `deploy` does not need `test (visual)`. Cost: an unseen look reaches production with
   the person's own push; the rule is weakened. A Dependabot update stays guarded, since
   the pull request's check is required.

### D4. Who makes the commit and the pull request in the job?

1. `gh` alone, as `dependabot-auto-merge/merge` does. No third-party action holds the
   token. Cost: a few more lines in the workflow.
2. `peter-evans/create-pull-request`, pinned, as the deleted workflow had it. Cost: a
   third-party action runs with the app's token.

### D5. Do the local test runs reach third parties again?

The measure today: the image has no network, so no project loads Google Tag Manager or the
cookie banner from its CDN (`SECURITY.md:229-231`). The Mac's browsers have a network.

1. Closed by default: every project gets the request filter of `tests/visual.spec.ts:42-47`,
   which lets only the tested server's origin through. Cost: a shared fixture and a change
   in every browser spec.
2. As before #21: the local runs request both. Cost: test runs reach two third parties,
   and a slow CDN can slow a local run.

### D6. Who installs the Mac's browsers after a Playwright update?

The rule: sync fixes nothing (`scripts/sync.ts:25`).

1. The person, with `pnpm exec playwright install chromium firefox webkit`, when
   Playwright's message asks for it. Cost: one command after an update of Playwright.
2. sync runs it when the rebase changed the Playwright version, next to its install step.
   Cost: sync downloads browsers by itself.

### D7. Which workflow files may reach the app's key?

1. A GitHub environment holds the two secrets and lets only `main` and
   `dependabot/npm_and_yarn/**` use them; GitHub refuses every other ref. Cost: the person
   creates the environment in the browser and moves the secrets; a new name.
2. The organization's secrets as today; the job's `if` is the only list. Cost: on a run
   started by hand, the branch's own workflow file decides; the person starts it only on an
   npm update's branch.

### D8. How do baselines reach a Dependabot branch?

1. The person starts `ci.yml` on the branch; the app commits onto it (flow (c)). Cost: one
   command and a second full CI run on the branch.
2. A pull request into the Dependabot branch instead of a commit. Cost: one more merge and
   one more CI run.
3. Automatic: the key also as a Dependabot secret, the job also on `pull_request`. Cost:
   weakens `SECURITY.md:50`; a run Dependabot starts, with the workflow file of its pull
   request, reaches the key before the person looked.

### New names

Each waits for the person. The project today says "screenshot baseline" in prose and
`visual` for the project and the files; history's names say `visual-baselines`.

| Name | What | Searched for | What it meets |
| :-- | :-- | :-- | :-- |
| `update-visual-baselines` | job in `ci.yml` | baseline, visual, screenshot, update, accept | History: the workflow file `update-visual-baselines.yml`, "Update visual baselines". Today: the project `baselines`, the check `test (baselines)`, the script `test:visual:update`, which this plan removes. |
| `visual-baselines` | artifact of `test (visual)` | artifact, baselines | `build-artifact`, `playwright-report-<job>`, `failed-tests-<job>`. History's artifact was `baselines`. |
| `baselines-artifact-id` | output of the job `test` | artifact-id | `artifact-id`, the output of `build` (`ci.yml:107`). |
| `.github/scripts/update-visual-baselines.cjs` | the job's script | `.github/scripts` | `comment-failed-tests.cjs`, named after its job's work. |
| `chore/update-visual-baselines` | branch of the pull request | | History, pull request #8. |
| `test(visual): update linux screenshot baselines` | commit and pull request title | | History, ee2a486. The pull request's description is the commit message. |
| `baseline-update` | environment, only with D7 variant 1 | environment, baseline-update | The app honeyglass-baseline-update and its secrets `BASELINE_UPDATE_*`. |

No new package script, no new workflow file, no new Playwright project.

### The checks this plan builds

| Where | Kind | How it decides |
| :-- | :-- | :-- |
| `ci.yml`, `if` of `update-visual-baselines` | allow-list | A push to `main` and `workflow_dispatch` pass. Only the person adds an event. |
| `ci.yml`, head check in that job | property | The run's commit is the branch's head. A list of commits never ends. |
| `.github/scripts/update-visual-baselines.cjs` | allow-list | A regular file directly in the artifact, named `*-visual-linux.png`, within the count and size limits. Only the person widens the form. |
| the same script, the target | property | The snapshot folder and its entries are no symlink, so no write leaves the folder. |
| `playwright.config.ts`, the project `visual` | property | The browsers come from a server (`WS_ENDPOINT`). No list of machines. |
| `scripts/test.ts`, the refusal | property | `visual` is asked for and no server is named. |
| `scripts/sync.ts`, only with D2 variant 2 | allow-list | The failed jobs are all `test (visual)`. Only the person adds a job. |

## 7. Test plan and order of work

### To verify while building

No browser and no container ran for this plan. The worker proves:

1. `--update-snapshots=changed` leaves a matching file untouched, rewrites a failing one,
   writes a missing one, and exits with 0.
2. An output set by one leg of the matrix job `test` reaches the job that needs `test`.
   If not: the job finds the artifact by its name in the run.
3. A push with the app's token starts the `pull_request` run (the README before #21 says
   so).
4. `pnpm run test:content` with the Mac's browsers matches the 19 aria files.

### Tests

| What | Where | Case |
| :-- | :-- | :-- |
| The project list | `tests/tooling.spec.ts` | Without `WS_ENDPOINT` the config has no `visual`; with it, it has. |
| The refusal | `tests/tooling.spec.ts` | `scripts/test.ts --project=visual` without the image exits with 1 and prints the message; Playwright does not start. |
| The shape check | `tests/tooling.spec.ts` | Passes: baselines alone. Refuses: a folder, a symlink, another name, too many files, too large a file, a symlink as target. A second case nobody showed: a file named `x-visual-linux.png/` as a folder. |
| sync, step 6 | `tests/sync.spec.ts` | The call is the content project alone; the last lines say `content`. With D2: red `test (visual)` alone, and red with a second job. |
| The watcher | `tests/watcher.spec.ts` | On `y` the aria files exist in the copy and no screenshot is asked for; without a terminal one command is printed. |
| Orphans | `tests/baseline-parity.spec.ts` | Unchanged test, still green. |
| Local run | by hand, on the Mac | `pnpm run test` is green with no Docker daemon running. `pnpm run sync` with one own commit runs the content project and starts no container. |
| Checks | CI and local | `pnpm run format:check`, `pnpm run lint`, `pnpm run typecheck`, every Playwright job. |

### Trials on GitHub

1. A throwaway branch with a visible change. Start `ci.yml` on it by hand. Expected: red
   `test (visual)`, the artifact, one commit of the app on the branch with only
   `*-visual-linux.png`. Delete the branch.
2. A pull request from a branch without the run by hand. Expected: red `test (visual)`, no
   second step, the job with the key skipped.
3. The first real change of the look on `main`. Expected: flow (a), the pull request, a
   green run on it, the deploy after the merge.
4. A push without a visual change. Expected: flow (d), no artifact, the job skipped.

### Order of work

Each package leaves `main` green and can be built by one worker.

| # | Package | Files | Depends on |
| :-- | :-- | :-- | :-- |
| 0 | The person decides D1 to D8 and the names. The app stays installed, the secrets stay. | none | |
| 1 | CI makes baselines and brings them in. Local scripts unchanged. Trial 1 and 2. | `ci.yml`, `.github/scripts/update-visual-baselines.cjs`, `tests/tooling.spec.ts`, `SECURITY.md`, `README.md` (CI, exceptions) | 0 |
| 2 | The parity guard asks for no screenshot. | `tests/baseline-parity.spec.ts`, `README.md` (guard table) | 0 |
| 3 | sync runs the content tests only; D2. | `scripts/sync.ts`, `tests/sync.spec.ts`, `README.md` (sync), `SECURITY.md` (sync), `CLAUDE.md` | 0 |
| 4 | The watcher offers content baselines only. | `scripts/watch-tests.ts`, `tests/watcher.spec.ts`, `README.md` (watch mode, Writing) | 0 |
| 5 | No image locally: the scripts, the config, the refusal, the image in front of CI's commands, no colima. D5 and D6. Trial 3 and 4. | `package.json`, `playwright.config.ts`, `scripts/test.ts`, `scripts/browser-server.ts`, `tests/visual.spec.ts`, `tests/connect-options.ts`, `tests/tooling.spec.ts`, `.github/scripts/comment-failed-tests.cjs`, `ci.yml`, `README.md` (the rest), `SECURITY.md` (Screenshot baselines) | 1 to 4 |

Package 1 comes first: after package 5 no machine but CI can make a baseline. Packages 2
to 4 are independent of each other. Package 5 is one commit: the package scripts and the
two commands in `ci.yml` change together, or CI loses the image.

## Not part of this plan, noticed while reading

- `SECURITY.md:116-117` says Dependabot changes no workflow file without the person. A
  Dependabot update of an action changes `ci.yml` in its pull request, and that run already
  uses the new pins, in the job `comment` with `pull-requests: write` too.
- `pnpm run sync` gives no way to push a fix while any job the deploy needs is red on
  `main`, also today. D2 answers it for `test (visual)` only.
- `TODO.md:19-23` still describes the darwin baselines and the linux update by hand.
- The README of `organization` in honeyglass/actions lists the baseline app and its secrets
  as existing. It fits variant 2 of D1 and would change with variant 1.
