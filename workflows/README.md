# Workflows

My [T3 Code workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md), and a Claude Code plugin with a skill to start each one.

A run works in threads of its own, so you can close the session that started it. When it needs a decision, it asks on T3 Code's Workflows page and waits for you.

## Install

The workflows go in `~/.t3/workflows/`: copy `work-on.ts`, `review-pr.ts`, and `lib/`.

The skills are a plugin. In Claude Code:

```text
/plugin marketplace add angusfretwell/skills
/plugin install workflows@angusfretwell
```

The workflows' agents use skills from two more plugins in that marketplace, `angus` and `mattpocock-skills`.

## Skills

Only you can run these. An agent can't start a workflow with them on its own.

### [`/workflows:work-on`](skills/work-on/SKILL.md)

```text
/workflows:work-on <spec or tickets> [--base <branch>] [--no-pr] [--ship] [--quick]
```

Takes a spec or tickets from implementation to a PR. Each ticket gets its own worktree and branch, is polished, and becomes one PR. Tickets that don't depend on each other run in parallel. A ticket that depends on another starts when that one's PR merges.

- `--ship` gets each PR's checks passing, then merges it with `/angus:ship`, without human review. If `/angus:ship` finds a reason to hold the PR, the run asks you.
- `--no-pr` stops after the polish and leaves you the branch.
- `--quick` makes each polish a quick one.
- `--base` builds on a branch other than the default. The branch must be on `origin`.

### [`/workflows:polish`](skills/polish/SKILL.md)

```text
/workflows:polish [--base <branch>] [--quick]
```

Reviews the current branch, runs its checks, tests it in a browser when users can see the change, and fixes what it finds. It repeats this until there is nothing left worth another round, then simplifies the code and squashes its own commits. Fixes that need your decision come to you at the end.

The run commits to your checkout. Leave the checkout alone until the run ends.

- `--quick` does one round, without the browser test.
- `--base` names the branch this one was cut from. You need it only for a stacked branch with no PR.

### [`/workflows:review-pr`](skills/review-pr/SKILL.md)

```text
/workflows:review-pr [<pr>] [passes] [notes]
```

Reviews a PR and drafts its comments as a pending review, which only you can see. You can edit the draft on GitHub, ask the run for changes, or tell it to submit. Without a PR, it reviews the current branch's.

- Passes are `code-review`, `spec-review`, and `qa`. Name the ones you want, or let the run choose.
- Notes are your own remarks, such as `src/cart.ts:40 why not reuse the helper?`. Each one goes in the review.
