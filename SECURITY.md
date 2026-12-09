# Security

Six documented supply chain attacks on GitHub Actions between 2024 and 2026 follow one
pattern. Something the workflow depends on is replaced, and the workflow hands it a
token. These are the rules this repository follows, and each one also stands as a
comment at the line where it acts: in `scripts/browser-server.ts`, in
`playwright.config.ts` or in `tests/visual.spec.ts`.
The settings of the organization honeyglass act on GitHub, not in a file of this repository:
the two rulesets, the workflow token's default, the pinning by commit id and pull requests by
GitHub Actions. The program `organization` of
[honeyglass/actions](https://github.com/honeyglass/actions/tree/main/organization) writes them,
and its README lists them with the steps only the person does in the browser.

## The organization

- **An action runs only when a full commit id names it.** The organization honeyglass has
  GitHub enforce this with `sha_pinning_required`: an action from another repository that a
  workflow names runs only when a full commit id names it. A reusable workflow is not covered
  and can still be named by a tag, so its pin stays the author's rule.
- **The workflow token can only read unless a workflow asks for more.** The organization's
  default for the token is read, and no repository can choose write instead, so a workflow
  that lacks a `permissions` line still gets a token that cannot write.
- **No workflow token opens or approves a pull request.** The organization honeyglass does not
  let GitHub Actions create or approve pull requests, not even for a workflow that asks for
  `pull-requests: write`. No workflow here needs either, so both stay closed: code that runs in
  a job cannot put a change up for merge, or approve one, in the name of GitHub Actions.
  A workflow that must open a pull request uses a GitHub App of its own, installed on that
  repository alone, whose key is shared with that repository only. A stolen key then opens
  no pull request anywhere else.
- **Only the person changes a default branch or a tag.** Two rulesets of the organization
  honeyglass cover every repository, a new one included: `main: only the person` refuses a push,
  a force push and a deletion on the default branch, and `tags: only the person` refuses
  creating, moving and deleting a tag. Only an organization admin bypasses them; the GitHub App
  honeyglass-dependabot-auto-merge bypasses the first one through a pull request only, in the
  repositories the person installed it on. Otherwise a stolen token with write access, or a
  workflow whose token can write, could put code on the default branch or move a tag to other
  code, and every workflow that pins it would run that code.

## Screenshot baselines

- **No workflow writes a baseline, and none holds a key for it.** The workflows that
  regenerated the baselines on CI and opened a pull request with the token of the GitHub App
  honeyglass-baseline-update are gone, and with them every use of the secrets
  `BASELINE_UPDATE_CLIENT_ID` and `BASELINE_UPDATE_PRIVATE_KEY`; the person deletes the app
  and the secrets. A baseline is written only on the person's machine and arrives by commit.
  CI only compares: `updateSnapshots` is `'none'` there.
- **The browsers come from the official Playwright image, named by the lockfile.**
  `scripts/browser-server.ts` runs `mcr.microsoft.com/playwright:v<version>-resolute`, where
  the version is the one of `@playwright/test` in `pnpm-lock.yaml`. The script takes exactly
  one version, and only as digits and dots; anything else stops it, so nothing else reaches
  the image reference. The tag is not pinned by digest: Microsoft can point it at another
  image, and the next run uses that one. A digest would be a second source of the version
  next to the lockfile, which this repository does not keep.
- **Nothing is fetched into the container.** The server in it is the playwright-core from
  `node_modules`, copied in, the version the tests run with. The container gets no
  environment variable, no mount and no token from the machine or the runner.
- **The container has no network.** It runs with `--network=none`: no interface but
  loopback, so no way to the internet, to the Docker host or to its gateway, also not for
  a third-party script the site loads. The only way in is the server connection the script
  carries through `docker exec`; the only way out is Playwright's exposeNetwork tunnel,
  which travels over that same connection. `tests/visual.spec.ts` fails when a browser in
  the container reaches the internet or the Docker host.
- **The server answers on this machine's loopback only, and only while the script runs.**
  The script listens on a free port of 127.0.0.1 and relays each connection into the
  container. The server has no authentication, so a local process can drive its browsers
  while it runs. The container ends, and is removed, when the script ends, also when the
  script is killed: its command ends when the pipe the script holds closes.
- **The container shares the IPC namespace of its host (`--ipc=host`).** Playwright's
  Docker guide asks for it, because Chromium needs the shared memory. The host is the
  colima VM on a Mac and the runner on CI. What runs in the browsers is the site from the
  preview: with no network, no third-party script loads (Google Tag Manager, the cookie
  banner from cdn.jsdelivr.net), also in the projects without a request filter.
- **A browser in the container reaches one port of this machine's loopback.**
  `exposeNetwork` in `playwright.config.ts` is an allow-list: through the server's tunnel, a
  browser reaches on this machine's loopback only the host:port of the server its project
  tests, the preview (`BASE_URL`) or the drafts dev server. The host name must be a plain
  name, since `exposeNetwork` reads `*`, `,` and a leading dot as patterns.
  `playwright.config.ts` refuses to load when a `PW_TEST_CONNECT_*` variable is set, and the
  script removes them from the command's environment, because Playwright would take them
  over the config and its allow-list.
- **A screenshot page reaches only the preview.** In `tests/visual.spec.ts` every HTTP(S)
  request the page or its workers make goes through `context.route`, and only the preview's
  origin passes; every other request is aborted.
  The route does not see a WebSocket or the later hops of a redirect; those find no network
  either, since the container has none.
- **Only a browser that runs on Linux writes a baseline.** The visual tests refuse to run
  when the browser's `navigator.platform` does not start with `Linux`, which Playwright does
  not override. A browser on a Mac is refused, whatever endpoint carries it.
  The limit: a Linux browser outside the image, such as one installed on a CI runner, passes.
- **The site embeds no comment widget.** giscus, a third-party script on every article
  page, is removed.
