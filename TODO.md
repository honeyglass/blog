# TODO

Open work, ideas and operational notes of honey.glass that do not belong in the README.
<!-- last item number: 31 -->

Items were moved here from the README's former `### Todo` section; the status of each was
checked against the repository on 2026-08-25.

## Next

<!-- empty: say "do this next" and the item lands here -->

## Screenshot tests

- [ ] #30 Make and compare the screenshots in CI only, so the Mac runs no screenshot test, no Docker and no colima, while the content tests stay local on the Mac's browsers: the person decides D1 to D8 and the new names of the plan, then its packages 1 to 5 are built (the person, 2026-12-10: "Wieso auf meiner Mac-Maschine unnötig Ressourcen verschwenden, wenn der Linux-Part von der CI übernommen werden kann") (added 2026-12-10)
      Plan: 'plannings/screenshots-in-ci/plan.md'

## Comments

- [x] #28 Remove the giscus comment section: the giscus app is uninstalled and articles showed "giscus is not installed on this repository"; comments are not needed for now (added 2026-12-09, done 2026-12-09)

## Deployment skill `/astro:deploy` (highest priority)

The README describes a fixed order of steps to get a change from the working
tree onto honey.glass; today every step is typed by hand and the order is easy
to get wrong (a push before the darwin baselines are committed, a forgotten
linux update, a pull that never happens). Goal: one skill that runs the whole
cycle. Built 2026-08-30 (`~/.claude/plugins/astro`); its runs stand in
`~/.claude/plugins/astro/skills/deploy/references/runs.md`.

- [ ] #4 Evaluate every `/astro:deploy` run the way `/nx:migrate:optimize` evaluates a `/nx:migrate` run (added 2026-08-30)
      The skill spec is the reference, the transcript is
      the evidence, every deviation is a finding, and the findings are recorded
      so the skill can be improved over time. `/nx:migrate:optimize` is going to
      become a skill of its own, independent of nx (tracked in `~/TODO.md`,
      "Git plugin"); `/astro:deploy` should plug into that generic evaluator
      (something like `/astro:deploy:optimize --session=<id>`) instead of
      growing its own. Collecting runs: every deploy run adds a row to
      `~/.claude/plugins/astro/skills/deploy/references/runs.md`. Record
      findings under `~/.claude/plugins/astro/skills/deploy/references/` so the
      deployment process is optimised from real runs, not from guesses.
- [ ] #6 Once the skill exists, shorten the manual walkthrough in the README to "run `/astro:deploy`" and keep the step-by-step text as the explanation of what the skill does (added 2026-08-30)

## Git workflow

- [ ] #7 Run the tests before committing: the pre-commit hook (`.husky/pre-commit`) only runs `lint-staged`; a fast candidate is `pnpm run test:content` (added 2026-08-25)
- [ ] #8 Disable direct pushes to `main` (branch protection or a ruleset) (added 2026-08-25)
      https://dev.to/pixiebrix/disable-a-direct-push-to-github-main-branch-8c2
- [ ] #9 Auto-merge Dependabot pull requests: tracked as a rule for all repos in `~/TODO.md`; depends on the item above (added 2026-08-25)
- [ ] #31 Make lean-code's `commit_auto` a requirement of `/sync` once lean-code is open source; until then `/sync` without lean-code commits with `git add --all` and `git commit`, without the secret check of `commit_auto` (added 2026-12-16)
      '.claude/skills/sync/SKILL.md'

## GitHub Actions

- [ ] #10 Split `ci.yml` into separate test and deploy workflow files; today the `format`, `build`, `test`, `local-tooling`, `deploy-dry-run`, `comment` and `deploy` jobs live in one file (added 2026-08-25)

## Test runtime as the blog grows

Every article adds one route plus its new tags, and each route costs one
aria test, two screenshots and one flow test per browser (roughly 5 to
10 seconds locally, more on CI). Long articles weigh more than many
short ones. Not needed today; pick up when the CI `test` job gets slow:

- [ ] #16 Shard Playwright across CI jobs (`--shard=1/2`, a matrix in `ci.yml`), so the wall clock drops without touching the tests (added 2026-08-25)
- [ ] #17 Run the visual project on pull requests only for routes whose content changed, and the full set only on pushes to `main` (added 2026-08-25)
      That mean only check the visual and content for that article(s).
      But if the package.json are the html structure around the article,
      then the visual and content tests for all routes must run. Once this
      feature is implemented, please also update the README.md

## Testing infrastructure as an Astro integration

- [ ] #18 Extract the automated content/visual testing setup into a fully configurable Astro integration (plugin/add-on) so other Astro sites can use it (added 2026-08-25)
      Scope: the sitemap-driven route sweep (`tests/routes.ts`), aria
      and screenshot baselines (`tests/content.spec.ts`, `tests/visual.spec.ts`),
      the baseline parity guard, the draft-aware watcher
      (`scripts/watch-tests.ts`), the Playwright config, and the GitHub
      Actions workflow (`ci.yml`).
- [ ] #19 When the integration is done, add it as the first project under `src/content/projects/` (added 2026-08-25)
      Projects is the theme's portfolio section: one
      card per project with title, description and image, listed at
      `/projects/`. It is unused today (only the empty `project-1.md` from the
      theme) and is kept for exactly this. Then enable the `Projects` link in
      `site-config.ts` and update the baselines.

## Theming

- [ ] #20 Adapt images to the active theme when switching between light and dark, with a fadeIn/fadeOut transition (added 2026-08-25)
      The image itself must not change; only
      its appearance should blend into the surrounding colours. In dark mode the
      images already fit, in light mode they stand out too strongly.

## Term explanations in articles

Articles use terms that not every reader knows (for example "State-Machines"
in `src/content/blog/code-is-cheap-engineering-is-not.mdx`). Two steps:

- [ ] #21 Short term: link such terms to Wikipedia inline (added 2026-08-25)
      (e.g. `[state machines](https://en.wikipedia.org/wiki/Finite-state_machine)`).
- [ ] #22 Long term: an Astro component (e.g. `<Term>` for MDX) that opens a native overlay with a short, plain-language explanation plus the Wikipedia link (added 2026-08-25)
      Use the new platform primitives instead of JS modal
      libraries: `<dialog>` / Popover API (`popover`, `popovertarget`),
      anchor positioning (`anchor-name`, `position-anchor`) and
      `@starting-style` for the fade-in. Progressive enhancement: without the
      overlay the term still renders as a plain link.

## Explainer videos

- [ ] #23 Add a custom explainer video to an article, made by an LLM in the style of 3Blue1Brown (such as an animation scene plus narration through the ElevenLabs API, or a free text-to-speech that runs locally); try it first on the article about the agent loop (added 2026-10-02)
      Origin: a post by Andrej Karpathy, seen on 2026-10-02: explainer videos as the output format he relies on most, ahead of HTML pages, diagrams and text

## Blog posts

- [ ] #24 How to deploy to Cloudflare Pages with GitHub Actions (see the notes below) (added 2026-08-25)
- [ ] #25 How to test a blog autonomously with Playwright aria snapshots (added 2026-08-25)
      `tests/content.spec.ts`, `tests/routes.ts`

## Documentation

Agent Factory, concept, technical paper and interactive slides:
[/Users/ssipahi/docs/agent-factory/README.md](/Users/ssipahi/docs/agent-factory/README.md)

- [ ] #29 Update and shorten the README to the current state: deployment runs through `/sync` and CI, Dependabot minor and patch updates merge on their own, and many other parts changed; this replaces #6 (added 2026-12-09)
      `README.md`

## Notes: Cloudflare Pages deployment via GitHub Actions

Research and setup notes for the deployment blog post.

### Why limit workflow triggers

Cloudflare Pages Free allows 500 builds per month. The workflow therefore only
runs on a pull request being opened, synchronized or reopened, and on pushes to
`main`:

- https://frontside.com/blog/2020-05-26-github-actions-pull_request/
- https://github.com/orgs/community/discussions/24567#discussioncomment-8068482
- https://docs.github.com/en/webhooks/webhook-events-and-payloads?actionType=assigned#pull_request

The deploy job runs only on a push to `main`
(`github.event_name == 'push' && github.ref == 'refs/heads/main'`), so no pull
request deploys, Dependabot's included; a Dependabot update deploys once it is merged.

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
