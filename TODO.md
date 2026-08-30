# TODO

Open work, ideas and operational notes that do not belong in the README.
Items were moved here from the README's former `### Todo` section; the
status of each was checked against the repository on 2026-08-25.

## Documentation

- [Agent Factory — concept, technical paper and interactive slides](/Users/ssipahi/docs/agent-factory/README.md)

## Open

### Deployment skill `/astro:deploy` (highest priority)

The README describes a fixed order of steps to get a change from the working
tree onto honey.glass; today every step is typed by hand and the order is easy
to get wrong (a push before the darwin baselines are committed, a forgotten
linux update, a pull that never happens). Goal: one skill that runs the whole
cycle. Built 2026-08-30 (`~/.claude/plugins/astro`), first live run pending.

- [x] Build `/astro:deploy` as a plugin under `~/.claude/plugins/astro`
      (`skills/deploy/SKILL.md`). It reuses `/git:commit` for the commit part
      exactly the way `/nx:migrate` does (messages generated, shown in a dialog,
      accepted, then committed autonomously) and adds only what is Astro- and
      honey.glass-specific. `/git:commit` exists since 2026-08-30 (four live
      runs, see `~/.claude/plugins/git/skills/commit/references/sessions.md`);
      the `/nx:migrate` switch to it is tracked in `~/TODO.md` ("Git plugin")
      and is not a prerequisite. First version of `/astro:deploy` written
      2026-08-30 (`~/.claude/plugins/astro/skills/deploy/`), not yet run.
- [x] Order of the cycle, taken from the README (Testing, "Updating the
      baselines, step by step", Continuous integration, Deployment) — spec'd in
      `skills/deploy/references/cycle.md` (done 2026-08-30):
      1. `pnpm run test:all` — build, then all Playwright projects. Red tests
         that show a change the user made: accept the darwin baselines
         (`test:content:update`, `test:visual:update`, or `y` in the prompt of
         `scripts/test.mjs`). Red tests the user did not expect: STOP, it is
         a regression.
      2. Commit via `/git:commit`; changed baselines go into the same commit as
         the change that caused them, so the parity guard turns green.
         Never commit `.claude/`, `nvim.log` or `src/drafts/e2e-*`.
      3. Push, then watch the `ci.yml` run (`gh run list`, `gh run view
         <id> --json status,conclusion,jobs`). A red `content`/`test` job on
         exactly the routes whose darwin baselines were updated is expected
         and is the cue for step 4; any other red job: fix, commit, push
         again, and wait for the current run before the next push.
      4. `gh workflow run update-visual-baselines.yml --ref main` (and
         `update-content-baselines.yml` when aria baselines changed). Wait
         for the run, open the `chore/update-*-baselines` pull request, check
         that it only shows the routes that were meant to change, merge it
         (`gh pr merge <n> --merge --delete-branch`). No pull request means
         the linux half did not change; nothing to do.
      5. `git pull --ff-only`, then `pnpm run test:all` once more: both halves
         describe the same site and `main` is green. The `deploy` job of that
         push has already put the site on Cloudflare Pages.
- [x] Sessions to analyse for the exact commands, the dialogs and the mistakes
      that were made along the way (transcripts in
      `~/.claude/projects/-Users-ssipahi-Projects-Private-honey-glass/`) —
      both recorded in `skills/deploy/references/runs.md` (done 2026-08-30):
      - `a416b28f-1902-4174-8c40-7dee51fcacc3` (2026-08-25): the complete
        cycle end to end — commit split into 10–12 commits following the
        `/nx:migrate` style, `test:all`, push, CI watched and reacted to,
        "Update visual baselines" triggered, PR #132 merged, pulled back, and
        the README section "Updating the baselines, step by step" written
        from it.
      - `82345861-fdb7-4a30-8c54-59630391c50b` (2026-08-20): Astro v7
        upgrade; the `update-*-baselines` workflows and the "no PR when
        nothing changed" behaviour were designed here.
- [ ] Evaluate every `/astro:deploy` run the way `/nx:migrate:optimize` evaluates
      a `/nx:migrate` run: the skill spec is the reference, the transcript is
      the evidence, every deviation is a finding, and the findings are recorded
      so the skill can be improved over time. `/nx:migrate:optimize` is going to
      become a skill of its own, independent of nx (tracked in `~/TODO.md`,
      "Git plugin"); `/astro:deploy` should plug into that generic evaluator
      (something like `/astro:deploy:optimize --session=<id>`) instead of
      growing its own. Start collecting now: the two sessions above are the
      first data points, and every deploy run from here on adds one. Record
      findings under `~/.claude/plugins/astro/skills/deploy/references/` so the
      deployment process is optimised from real runs, not from guesses.
- [x] Decision (2026-08-30): `/git:commit` stays a soft dependency of
      `/astro:deploy` — installed: called as before; missing: STOP before the
      push with "commit yourself (baselines belong to the causing commit),
      then re-run". Conversational orchestration ("commit …" → `/git:commit`,
      "deploy" → `/astro:deploy`) lives in `CLAUDE.md` (Releases section); the
      plugin README names `/git:commit` as the recommended companion.
- [ ] Once the skill exists, shorten the manual walkthrough in the README to
      "run `/astro:deploy`" and keep the step-by-step text as the explanation
      of what the skill does.

### Git workflow

- [ ] Run the tests before committing. The pre-commit hook (`.husky/pre-commit`)
      only runs `lint-staged`; a fast candidate is `pnpm run test:content`.
- [ ] Disable direct pushes to `main` (branch protection or a ruleset).
      https://dev.to/pixiebrix/disable-a-direct-push-to-github-main-branch-8c2
- [ ] Auto-merge Dependabot pull requests: tracked as a rule for all repos in
      `~/TODO.md`. Depends on the item above.

### GitHub Actions

- [ ] Split `ci.yml` into separate test and deploy workflow files. Today the
      `content`, `test` and `deploy` jobs live in one file.

### Test runtime as the blog grows

Every article adds one route plus its new tags, and each route costs one
aria test, two screenshots and one flow test per browser (roughly 5 to
10 seconds locally, more on CI). Long articles weigh more than many
short ones. Not needed today; pick up when the CI `test` job gets slow:

- [ ] Shard Playwright across CI jobs (`--shard=1/2`, a matrix in
      `ci.yml`), so the wall clock drops without touching the tests.
- [ ] Run the visual project on pull requests only for routes whose
      content changed, and the full set only on pushes to `main`.
      That mean only check the visual and content for that article(s).
      But if the package.json are the html structure around the article,
      then the visual and content tests for all routes must run. Once this
      feature is implemented, please also update the README.md

### Testing infrastructure as an Astro integration

- [ ] Extract the automated content/visual testing setup into a fully
      configurable Astro integration (plugin/add-on) so other Astro sites can
      use it. Scope: the sitemap-driven route sweep (`tests/routes.ts`), aria
      and screenshot baselines (`tests/content.spec.ts`, `tests/visual.spec.ts`),
      the darwin/linux parity guard, the draft-aware watcher
      (`scripts/watch-tests.mjs`), the Playwright config, and the GitHub
      Actions workflows (`ci.yml`, `update-content-baselines.yml`,
      `update-visual-baselines.yml`).
- [ ] When the integration is done, add it as the first project under
      `src/content/projects/`. Projects is the theme's portfolio section: one
      card per project with title, description and image, listed at
      `/projects/`. It is unused today (only the empty `project-1.md` from the
      theme) and is kept for exactly this. Then enable the `Projects` link in
      `site-config.ts` and update the baselines.

### Theming

- [ ] Adapt images to the active theme when switching between light and dark,
      with a fadeIn/fadeOut transition. The image itself must not change; only
      its appearance should blend into the surrounding colours. In dark mode the
      images already fit, in light mode they stand out too strongly.

### Term explanations in articles

Articles use terms that not every reader knows (for example "State-Machines"
in `src/drafts/code-is-cheap-engineering-is-not.mdx`). Two steps:

- [ ] Short term: link such terms to Wikipedia inline
      (e.g. `[state machines](https://en.wikipedia.org/wiki/Finite-state_machine)`).
- [ ] Long term: an Astro component (e.g. `<Term>` for MDX) that opens a
      native overlay with a short, plain-language explanation plus the
      Wikipedia link. Use the new platform primitives instead of JS modal
      libraries: `<dialog>` / Popover API (`popover`, `popovertarget`),
      anchor positioning (`anchor-name`, `position-anchor`) and
      `@starting-style` for the fade-in. Progressive enhancement: without the
      overlay the term still renders as a plain link.

### Blog posts

- [ ] How to deploy to Cloudflare Pages with GitHub Actions (see the notes below).
- [ ] How to test a blog autonomously with Playwright aria snapshots
      (`tests/content.spec.ts`, `tests/routes.ts`).

## Done

- [x] Add eslint and eslint-plugin-astro.
- [x] Run the e2e tests on Dependabot updates so they cannot break the site.
- [x] Crawler that snapshots every page with `toMatchAriaSnapshot()` and
      compares them before deploying (`tests/content.spec.ts`, routes from the
      sitemap in `tests/routes.ts`).
- [x] Trigger the PR workflow only on `opened`, `synchronize` and `reopened`
      (`ci.yml`) to save Cloudflare Pages builds.
- [x] Skip the deploy job for Dependabot (`if: github.actor != 'dependabot[bot]'`
      in `ci.yml`).

## Notes: Cloudflare Pages deployment via GitHub Actions

Research and setup notes for the deployment blog post.

### Why limit workflow triggers

Cloudflare Pages Free allows 500 builds per month. The workflow therefore only
runs on a pull request being opened, synchronized or reopened, and on pushes to
`main`:

- https://frontside.com/blog/2020-05-26-github-actions-pull_request/
- https://github.com/orgs/community/discussions/24567#discussioncomment-8068482
- https://docs.github.com/en/webhooks/webhook-events-and-payloads?actionType=assigned#pull_request

`github.actor` is the user who triggered the run; comparing it against
`dependabot[bot]` keeps Dependabot out of the deploy job.

### Cloudflare dashboard

dash.cloudflare.com > Workers & Pages > honey-glass > View Details > Build > Settings

- Branch Control: disable "Enable automatic production branch deployments".
  The resulting notice ("Automatic production branch deployments are disabled
  for your git integration…") is expected.
- Preview branch: "None (Disable automatic branch deployments)".
- Build Configurations: clear "Build command" and "Output directory".
- Git Repository: suspend the Cloudflare Pages GitHub app under
  https://github.com/settings/installations so pushes no longer trigger
  Cloudflare's own builds.
- API token (dash.cloudflare.com/profile/api-tokens > Create Custom Token):
  - Account | Cloudflare Pages | Edit
  - User | User Details | Read
- Account ID: dash.cloudflare.com > honey.glass, bottom of the overview page.
- Build quota: only PR creation and pushes to `main` count. Tracking consumed
  builds: https://community.cloudflare.com/t/how-to-track-of-consumed-builds-on-cloudflare-pages/381331

### GitHub repository

Settings > Secrets and variables > Actions > New repository secret:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

### References

- Tutorial: https://www.youtube.com/watch?v=t068JaUiuj4
- Run workflows locally: https://github.com/nektos/act
