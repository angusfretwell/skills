---
name: t3-work-on
description: Start the T3 Code workflow that carries a spec or tickets through implementation, polish, and PRs.
argument-hint: "<spec or tickets> [--base <branch>] [--no-pr] [--ship] [--quick]"
disable-model-invocation: true
---

Start a `work-on` run and hand over to it. The run does the work in threads of its own.

Write the input to a temporary JSON file, then:

```bash
t3 workflow start work-on --key <key> --input "$(cat <file>)"
```

## Input

- `project`: the repository's main checkout, the first path in `git worktree list`, even when you are in another worktree.
- `work`: the spec or tickets. The run sees nothing of this session, so make it stand alone: links to what is published, the full text of what isn't, and any decision the user made here.
- `base`: the branch to build on, when the user names one. It must be on `origin`. Without it, the run uses the default branch.
- `noPr`, `ship`, `quick`: `true` for each flag the user passed. `ship` merges PRs without human review, so it takes the user's explicit word.

## Key

The ticket ids or a short slug, then the time: `eng-21-<unix time>`. A key that was used before returns its old run, so only a retry of the same command reuses one.

## Report

Give the run's id, and say that its progress and questions are on T3 Code's Workflows page. If the command fails, report the error and stop.
