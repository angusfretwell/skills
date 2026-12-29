---
name: t3-review-pr
description: Start the T3 Code workflow that reviews a PR and drafts the review for you to submit.
argument-hint: "[<pr>] [passes] [notes]"
disable-model-invocation: true
---

Start a `review-pr` run and hand over to it. The run does the work in threads of its own.

Write the input to a temporary JSON file, then:

```bash
t3 workflow start review-pr --key <key> --input "$(cat <file>)"
```

## Input

- `pr`: the PR's full URL, from `gh pr view <pr> --json url`. When the user names no PR, take the current branch's.
- `project`: the main checkout of the PR's repository, the first path in `git worktree list`, even when you are in another worktree.
- `passes`: any of `code-review`, `spec-review`, and `qa`, when the user names them. Without it, the run chooses.
- `notes`: a list of the user's own remarks on the PR, each in their words with its `file:line`. The run puts every one in the review.

## Key

The repository and PR number, then the time: `<repo>-<number>-<unix time>`. A key that was used before returns its old run, so only a retry of the same command reuses one.

## Report

Give the run's id, and say that the draft review will wait for them on T3 Code's Workflows page. If the command fails, report the error and stop.
