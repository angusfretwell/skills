---
name: t3-polish
description: Start the T3 Code workflow that reviews, QAs, fixes, and simplifies the current branch in rounds.
argument-hint: "[--base <branch>] [--quick]"
disable-model-invocation: true
---

Start a `polish` run on the current branch and hand over to it. The run does the work in threads of its own.

Write the input to a temporary JSON file, then:

```bash
t3 workflow start polish --key <key> --input "$(cat <file>)"
```

## Input

- `checkout`: the branch's working tree, from `git rev-parse --show-toplevel`. A worktree is fine.
- `base`: the branch this one was cut from, when the user names it or when the branch is stacked and has no PR. Without it, the run uses the PR's base, then the default branch.
- `spec`: what the branch was meant to do, when this session holds it. The run sees nothing of this session, so give a link, or the full text of what isn't published. Without it, the run looks for the spec itself.
- `quick`: `true` for `--quick`.

## Key

The branch, then the time: `<branch>-<unix time>`. A key that was used before returns its old run, so only a retry of the same command reuses one.

## Report

Give the run's id, and say that its progress and questions are on T3 Code's Workflows page. The run commits to this checkout, so leave its files and branch alone until the run ends, and tell the user to do the same. If the command fails, report the error and stop.
