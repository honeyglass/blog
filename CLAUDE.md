# honey.glass

## Releases

- Never commit, push or update baselines by hand in this repo — the tools own
  that.
- "commit" / "commit messages" / "committe das" → commit through the
  `commit_auto` tool.
- "deploy" / "release" / "sync" / "veröffentlichen" / "live stellen" → run
  `/sync` (`.claude/skills/sync/SKILL.md`). It commits local changes through
  `commit_auto`, or through `git commit` where lean-code is missing, runs
  `pnpm run sync` (fetch, CI of `main`, rebase, install, the content and visual
  tests of your own commits) and pushes with `git push origin main`. CI then
  runs every test and deploys a green `main` — do not run those steps
  individually.
- After a commit run that left commits unpushed, offer `/sync`
  in one sentence; never start it unasked.

## Diagrams

- Every image in `public/` that is drawn, not photographed, has its HTML source in
  `diagrams/<name>.html`. Create and edit that source there, never in the scratchpad.
- A drawn image of a draft lives next to the draft until the article is published:
  its source as `src/drafts/<name>.html`, rendered to `src/drafts/<name>.png`, which the
  draft references as `./<name>.png`. Both stay out of the repository with the draft.
  Publishing the article moves them to `diagrams/<name>.html` and `public/<name>.png`,
  and the reference becomes `/<name>.png`.
- The existing diagrams are the style reference. A new one follows their layout and
  links `diagrams/theme.css` for the palette and the fonts (`../../diagrams/theme.css`
  from `src/drafts/`).
- Render it with the command in `diagrams/README.md`, to `public/<name>.png` or, for a
  draft, to `src/drafts/<name>.png`, and list its height there once its source is in
  `diagrams/`.
