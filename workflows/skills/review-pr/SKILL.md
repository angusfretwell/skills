---
name: review-pr
description: Start the T3 Code workflow that reviews a PR and drafts the review for you to submit.
argument-hint: "[<pr>] [passes] [notes]"
disable-model-invocation: true
---

Start a `review-pr` run and hand over to it: the run does the work in threads of its own, and your part ends at the report.

Write the input to a temporary JSON file, then:

```bash
t3 workflow start review-pr --key <key> --input "$(cat <file>)"
```

## Input

- `pr`: the PR's full URL, from `gh pr view <pr> --json url`. When the user names no PR, take the current branch's.
- `project`: the main checkout of the PR's repository, the first path in `git worktree list`.
- `passes`: any of `code-review`, `spec-review`, and `qa`, when the user names them. Without it, the run chooses.
- `notes`: a list of the user's own remarks for the review, each in their words with its `file:line`. The run puts every one in the review and sees nothing of this session, so include those made earlier in it.

## Key

The repository and PR number, then the time: `<repo>-<number>-<unix time>`. Starting again with a used key returns its old run. So retry a command that failed or timed out with the same key, and give a new run a new one.

## Report

Give the run's id, and say that the draft review will wait for them on T3 Code's Workflows page. If the command still fails on a retry, give the error instead.
