---
name: sync
description: Commit the local changes, bring the checkout in step with GitHub through `pnpm run sync`, push main once sync passed, and follow CI until it deployed. Use it whenever local work of blog should go to GitHub or GitHub's changes should come in, instead of committing, pulling or pushing by hand. Only the person runs it.
user-invocable: true
# Only the person starts a run, since it pushes main pre-approved: see SECURITY.md.
disable-model-invocation: true
allowed-tools: mcp__lean-code__commit_auto, Bash(git status --short), Bash(git add --all), Bash(git commit -m:*), Bash(pnpm run sync), Bash(git rev-list --count origin/main..main), Bash(git push origin main), Bash(pnpm run ci:watch), Bash(tail -n 0 -F .sync.log), Bash(grep --line-buffered '▸')
---

# Sync

Run the four steps below in order, each once, in the session's working directory, which is the
repository root. Issue each command alone and exactly as written: no pipe, no `cd`, no other
flag; the one pipe is the Monitor command below. Fix nothing, retry nothing, run no other command,
and add no summary of your own but the report at the end.

**Stop** means: end the run and repeat the last 30 lines of the output, unchanged, in a `text`
block.

**Follow** a command means:

1. Start the Monitor tool with the `description` and `timeout_ms` the step gives and exactly
   this `command`, which the Bash rules above allow without a question:
   `tail -n 0 -F .sync.log | grep --line-buffered '▸'`.
   It starts before the command: the command replaces `.sync.log` with a new file, which the
   Monitor then reads from its first line, and no line of an earlier run shows.
2. Then run the command with the Bash tool and `run_in_background: true`. The result names its
   output file.
3. Show each line the Monitor reports as it comes.
4. Wait for the end notice of the Bash run and start nothing else before it. Then stop the
   Monitor with TaskStop and read the output file, whose last line is `[exited with code N]`.

Steps:

1. Commit the local changes:
   - When the tool `commit_auto` of the plugin lean-code is available, call it with `cwd` set to
     the absolute path of the working directory. Pass its answer to the person unchanged: the
     commits, and the files left out with their reasons. A refusal: **stop**.
   - Otherwise, when `git status --short` shows no change, go to step 2. Else run
     `git add --all`, then `git commit -m "<message>"`, with a one-line Conventional Commits
     message that names the change, such as `docs(readme): add the sync section`. Repeat the
     output of `git commit` unchanged. An exit code other than 0: **stop**.
2. **Follow** `pnpm run sync`, with the description `pnpm run sync` and a `timeout_ms` of
   600000. Step 3 starts only after it ended with exit code 0. An exit code other than 0:
   **stop**. Exit code 0: repeat the last line of sync's output unchanged.
3. Run `git rev-list --count origin/main..main`, which counts the commits the push would send.
   An exit code other than 0: **stop**. `0`: say `Nothing to push.` and end; sync already read
   CI of that commit. Otherwise run `git push origin main` and repeat its output unchanged; an
   exit code other than 0: **stop**.
4. **Follow** `pnpm run ci:watch`, with the description `pnpm run ci:watch` and a `timeout_ms`
   of 1260000, a minute more than ci:watch waits. Whatever its exit code, end with the report.

The report, in a `text` block, takes each value from the output named:

```text
Local:  <sync's last line, up to `; CI`>
Pushed: <the range of git push's `main -> main` line> to main
CI:     <ci:watch's last line>
        https://github.com/honeyglass/blog/actions
```
