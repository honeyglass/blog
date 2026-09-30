# honey.glass

## Releases

- Never commit, push or update baselines by hand in this repo — the skills own
  that.
- "commit" / "commit messages" / "committe das" → run `/git:commit` (pass any
  flags the user gives through unchanged).
- "deploy" / "release" / "veröffentlichen" / "live stellen" → run
  `/astro:deploy`. It runs the whole cycle itself (tests, baselines, commits
  via `/git:commit`, push, CI, linux baselines, pull) — do not run those steps
  individually.
- After a `/git:commit` run that left commits unpushed, offer `/astro:deploy`
  in one sentence; never start it unasked.

## Diagrams

- Every image in `public/` that is drawn, not photographed, has its HTML source in
  `diagrams/<name>.html`. Create and edit that source there, never in the scratchpad.
- The existing diagrams are the style reference. A new one follows their layout and
  links `diagrams/theme.css` for the palette and the fonts.
- Render it to `public/<name>.png` with the command in `diagrams/README.md`,
  and list its height there.
