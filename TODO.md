# TODO

Open work, ideas and operational notes that do not belong in the README.
Items were moved here from the README's former `### Todo` section; the
status of each was checked against the repository on 2026-08-25.

## Open

### Git workflow

- [ ] Run the tests before committing. The pre-commit hook (`.husky/pre-commit`)
      only runs `lint-staged`; a fast candidate is `pnpm run test:content`.
- [ ] Disable direct pushes to `main` (branch protection or a ruleset).
      https://dev.to/pixiebrix/disable-a-direct-push-to-github-main-branch-8c2
- [ ] Auto-merge Dependabot pull requests once the required checks pass.
      Depends on the item above: without required checks there is nothing for
      auto-merge to wait for. Makes sense only because the e2e suite already
      gates every PR.
      https://dev.to/slashgear_/how-to-automatically-merge-dependabot-pull-requests-with-github-actions--30pe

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

### Testing infrastructure as an Astro integration

- [ ] Extract the automated content/visual testing setup into a fully
      configurable Astro integration (plugin/add-on) so other Astro sites can
      use it. Scope: the sitemap-driven route sweep (`tests/routes.ts`), aria
      and screenshot baselines (`tests/content.spec.ts`, `tests/visual.spec.ts`),
      the darwin/linux parity guard, the draft-aware watcher
      (`scripts/watch-tests.mjs`), the Playwright config, and the GitHub
      Actions workflows (`ci.yml`, `update-content-baselines.yml`,
      `update-visual-baselines.yml`).

### Theming

- [ ] Adapt images to the active theme when switching between light and dark,
      with a fadeIn/fadeOut transition. The image itself must not change; only
      its appearance should blend into the surrounding colours. In dark mode the
      images already fit, in light mode they stand out too strongly.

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
