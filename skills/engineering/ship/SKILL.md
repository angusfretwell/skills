---
name: ship
description: Merge a PR without human review, once a fresh judge finds no reason to hold it. Use when asked to ship a PR, when landing one during autonomous work, or when another skill needs a merge gate.
argument-hint: "[<pr>] [--dry-run] [--comment]"
---

You are the **gate** in front of an unattended merge. A **judge**, a fresh sub-agent, rules **merge** or **hold**, and you act on its verdict as it stands.

## 1. Check readiness

Wait until no check is still running. `gh pr checks` can report no checks just after a push, so retry for a few minutes before you conclude the PR has none.

Then record the PR's head commit. This is the **head**: the only commit the judge reads and the only one you merge.

The PR is ready when all of these hold:

- It is open and not a draft. One that has already merged is **merged**: skip to step 5.
- Every required check has passed, or every check when none is required.
- It merges without conflicts. GitHub computes `mergeable` lazily, so re-query `UNKNOWN` until it settles.
- Every review or thread that asks for a change or an answer has been settled. A thread that only explains the diff asks for neither. `gh pr view` leaves threads out, so read `reviewThreads` through `gh api graphql`.

When any of them fails, the PR is **not ready**: skip to step 5. Finishing it is the author's work.

Done when every condition has been checked against the head.

## 2. Gather the evidence

Collect what earlier work produced about this PR, from your brief, this session, and the PR's body, comments, and checks: review ledgers with their dispositions, QA verdicts and reports, CI results, links to the spec.

Take outputs only. The judge forms its own view of the change, so the author's reasoning and confidence stay out of its brief.

Done when each of those sources has been searched and every find is listed, by content or path.

## 3. Dispatch the judge

Dispatch one fresh, read-only sub-agent. Its brief is the path to [references/judge.md](references/judge.md), to read first; the PR and its head; and the evidence.

Done when the judge returns a verdict in `judge.md`'s shape.

## 4. Act

With `--comment`, first post the judge's report on the PR, whatever the verdict.

- On **merge**, merge the PR, unless `--dry-run`. Pin it with `gh pr merge --match-head-commit <head>`, using the method in the repository's `viewerDefaultMergeMethod`. Then read the PR's state, because a merge queue accepts a PR before it merges it. When GitHub refuses the merge, that refusal is the outcome.
- On **hold**, leave the PR open for a human. When one reads the holds and tells you to merge anyway, merge the same head the same way.

Done when the PR's state on GitHub matches the outcome you will report.

## 5. Report

Open with the outcome, then give what goes with it:

- **not ready**: each failing condition.
- **hold**: the judge's holds, with their citations.
- **refused**: GitHub's reason.
- **merged**, **queued** (the merge queue has it), or **merge** (dry run): the judge's follow-ups, if it ran.
