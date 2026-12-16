---
name: sync
description: Commit the local changes, bring the checkout in step with GitHub through `pnpm run sync`, and push main once sync passed. Use it whenever local work of blog should go to GitHub or GitHub's changes should come in, instead of committing, pulling or pushing by hand. Only the person runs it.
user-invocable: true
# Only the person starts a run, since it pushes main pre-approved: see SECURITY.md.
disable-model-invocation: true
allowed-tools: mcp__lean-code__commit_auto, Bash(git status --short), Bash(git add --all), Bash(git commit -m:*), Bash(pnpm run sync), Bash(git push origin main)
---

# Sync

Run the three steps below in order, each once, in the session's working directory, which is the
repository root. Issue each command alone and exactly as written: no pipe, no `cd`, no other
flag. Fix nothing, retry nothing, run no other command, and add no summary of your own.

**Stop** means: end the run and repeat the last 30 lines of the output, unchanged, in a `text`
block.

1. Commit the local changes:
   - When the tool `commit_auto` of the plugin lean-code is available, call it with `cwd` set to
     the absolute path of the working directory. Pass its answer to the person unchanged: the
     commits, and the files left out with their reasons. A refusal: **stop**.
   - Otherwise, when `git status --short` shows no change, go to step 2. Else run
     `git add --all`, then `git commit -m "<message>"`, with a one-line Conventional Commits
     message that names the change, such as `docs(readme): add the sync section`. Repeat the
     output of `git commit` unchanged. An exit code other than 0: **stop**.
2. Run `pnpm run sync` with a timeout of 600000 ms. Step 3 starts only after it ended with exit
   code 0. When Claude Code moves the run to the background, wait for its end notice and start
   nothing before it; then read the output from the file the Bash result named, whose last line
   gives the exit code. An exit code other than 0: **stop**. Exit code 0: repeat the last line
   of sync's output unchanged.
3. Run `git rev-list --count origin/main..main`, which counts the commits the push would send.
   An exit code other than 0: **stop**. `0`: say `Nothing to push.` and end. Otherwise run
   `git push origin main` and repeat its output unchanged; an exit code other than 0: **stop**.
