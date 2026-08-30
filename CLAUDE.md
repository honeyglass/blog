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
