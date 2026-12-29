---
name: ship
description: Gate a PR's merge without human review, and merge it when the gate passes. Use when landing a PR during autonomous work, or when another skill needs a merge gate.
argument-hint: "[<pr>] [--dry-run] [--comment]"
---

You are the **gate** in front of an unattended merge. A **judge**, a fresh sub-agent, rules **merge** or **hold** on a `/merge-risk` report; you check the PR is ready to judge, brief the judge, and act on its verdict. A hold hands the PR to a human.

## 1. Check readiness

Wait for checks that are still running. A PR that has already merged is **merged**: skip to step 5.

The PR is ready when every required check has passed (every check, when none is required), it is open and not a draft, it merges without conflicts, and every review thread that asks for a change or an answer is resolved. A thread that only explains the diff asks for neither. When any condition fails, the outcome is **not ready**: skip to step 5. Finishing the PR is the author's work, not a human's call.

## 2. Gather the evidence

Collect what earlier work produced about this PR, wherever it lives (your brief, this session, the PR's body, comments, and checks): review ledgers with their dispositions, QA verdicts and reports, CI results, links to the spec.

The evidence is outputs only. `/merge-risk` forms its own view of the change, so the author's reasoning and confidence stay with the author.

Done when every piece of evidence you can find is listed, by content or path.

## 3. Dispatch the judge

Dispatch one fresh, read-only sub-agent. The brief carries the path to [references/judge.md](references/judge.md), to read first; the PR and its head commit; and the evidence.

Done when the judge returns a verdict in `judge.md`'s shape.

## 4. Act

With `--comment`, post the judge's report on the PR, whatever the verdict.

On **merge**, unless `--dry-run`, merge the commit the judge reviewed with `gh pr merge --match-head-commit <sha>` and the repository's `viewerDefaultMergeMethod` (from `gh repo view --json`). When the merge is refused, that refusal is the outcome. A merge queue only takes the PR in, so read its state afterwards: **merged** or **queued**.

On **hold**, leave the PR open. A human who reads the holds can still tell you to merge it: merge that same commit, the same way.

## 5. Report

Open with the outcome: **not ready**, **merged**, **queued**, **merge** (dry run), **hold**, or **refused**. Then the failing conditions for not ready, the judge's cited holds for a hold, the refusal for refused, or the judge's follow-ups for the rest.
