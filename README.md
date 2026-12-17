# honey.glass

The personal blog and project site at <https://honey.glass>, built with [Astro](https://astro.build) 7,
MDX and Tailwind CSS 4. A push to `main` publishes it, once CI has compared every public page with
its saved accessibility tree and screenshot.

This page gets you from a fresh clone to a published post. Every detail stands in
[REFERENCE.md](REFERENCE.md).

**Publish with `/sync`.** In a Claude Code session in this repository, `/sync` commits your
changes, runs `pnpm run sync`, pushes `main` and follows CI until it deploys it. Only you start
it, never Claude on its own. Without Claude Code you run the same four steps by hand
([Publishing](REFERENCE.md#publishing)).

## An example: publish a post

1. `mkdir -p src/drafts` and write `src/drafts/my-post.mdx` with a `title` and a `publishDate`.
2. `pnpm run dev` shows it at <http://localhost:4321/blog/my-post/>, and its card in the archive
   at <http://localhost:4321/blog/> has a magenta outline.
3. Start `pnpm run test:watch` in a second terminal.
4. `mv src/drafts/my-post.mdx src/content/blog/` publishes it, under the same URL. The watcher
   builds, finds the new pages and asks to write their baselines; answer `y`.
5. Run `/sync`. CI tests it again and deploys it.

The opposite case is a draft: anything in `src/drafts/` shows only under `pnpm run dev`, and the
build, the baselines and the website never see it. `.gitignore` keeps the folder out of the repository.

## How a change reaches the website

```text
 1 write             2 test               3 sync              4 push            5 deploy

 a post or code ──▶  pnpm run test  ──▶   pnpm run sync  ──▶  git push    ──▶   CI tests and
 in src/             against dist/        main's CI, rebase   origin main       deploys main
```

1. **Write** a post or a change in `src/`. A post goes to `src/drafts/` while it is not ready.
2. **Test** against a build in `dist/`: the tests read the pages from its sitemap and compare each
   with its baselines: the saved accessibility tree and two screenshots, light and dark.
3. **Sync** with `pnpm run sync`: it checks that CI of `main` is not red, puts your commits on top
   of `main` and runs the content and visual tests on them in a fresh copy. It never pushes.
4. **Push** `main`. Only an admin of the organization honeyglass may push to `main`.
5. **Deploy**: CI runs every check again; once format, lint, typecheck, build and test passed, the
   newest commit of `main` goes to Cloudflare Pages.

`/sync` runs steps 3 and 4 for you, after it committed your changes, and follows step 5 with
`pnpm run ci:watch`.

Dependabot proposes npm updates every Sunday and action updates once a month. A patch or minor npm
update that passes every check merges automatically and deploys; the rest waits for you, see
[Dependabot](REFERENCE.md#dependabot).

## Setup

1. Node 24, as `.nvmrc` names it: `nvm use`.
2. pnpm, as `package.json` pins it with its hash: `corepack enable`.
3. Docker, as every test run takes its browsers from the Playwright image. On a Mac install
   [colima](https://github.com/abiosoft/colima) and the Docker CLI (`brew install colima docker`);
   the scripts start colima when no Docker answers, and stop it again when they end and no other
   container runs.
4. The GitHub CLI, logged in, for `pnpm run sync` and `pnpm run ci:watch`: `gh auth login`.
5. `pnpm install --frozen-lockfile`, then `pnpm run dev` serves the site on
   <http://localhost:4321>.

More on each one: [Requirements](REFERENCE.md#requirements).

## Commands

| Command | What it does |
| :--- | :--- |
| `pnpm run dev` | the site with your drafts, on `localhost:4321` |
| `pnpm run build:only` | builds the site into `dist/`, which the tests need |
| `pnpm run test:watch` | runs the content tests on every change and offers baselines for new pages |
| `pnpm run test` | every test against `dist/`, and offers to accept changed baselines |
| `pnpm run sync` | checks CI of `main`, puts your commits on top and runs the content and visual tests on them |
| `pnpm run ci:watch` | follows CI of the commit you pushed until it is deployed or red |
| `/sync` in Claude Code | commits, runs `pnpm run sync`, pushes `main` and runs `pnpm run ci:watch` |

Every command, the update scripts included: [Commands](REFERENCE.md#commands).

## When something fails

| You see | Do this |
| :--- | :--- |
| `dist/ not found - run pnpm run build before the tests.` | run `pnpm run build:only` first |
| A screenshot or accessibility tree differs, and it is the change you made | answer `y` to the question after the run, or run `pnpm run test:visual:update` and `pnpm run test:content:update`, then commit the new baselines |
| A difference you did not make | a regression: fix the code, not the baseline |
| `pnpm run sync` lists failed jobs and a link to the run | `main` is red: fix it before you push |
| `this browser runs on MacIntel` | run the tests through a `pnpm run` script, which starts the Playwright image |
| `colima start` fails | start Docker yourself, then run the command again |

## Security

The rules this repository follows against supply chain attacks, and how to report a
vulnerability: [SECURITY.md](SECURITY.md).

## License

[GPL-3.0](LICENSE). The site started as a fork of the
[dante-astro-theme](https://github.com/JustGoodUI/dante-astro-theme) by JustGoodUI, which is
GPL-3.0 as well.
