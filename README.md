# Skills

[![skills.sh](https://skills.sh/b/angusfretwell/skills)](https://skills.sh/angusfretwell/skills)

[Agent Skills](https://skills.sh) for Claude Code and other coding agents.

## Install

Globally, for every project:

```bash
npx skills add angusfretwell/skills --global
```

Or for the current project only:

```bash
npx skills add angusfretwell/skills
```

## Available skills

### Productivity

#### [`/explain-irl`](skills/productivity/explain-irl/SKILL.md)

Explains a bug, edge case, limitation, or trade-off by following one invented person through it.

Depends on `/humanize`.

#### [`/humanize`](skills/productivity/humanize/SKILL.md)

Style rules for prose that people read: Orwell's six rules, plus ASD-STE100 Simplified Technical English for text the reader acts on.

#### [`/interview-me`](skills/productivity/interview-me/SKILL.md)

Asks the session's open questions, stated or not, in rounds of AskUserQuestion.

#### [`/notes`](skills/productivity/notes/SKILL.md)

Finds and reads notes in your Obsidian vault, and changes them only when you ask. Put the vault's location in your global instructions: a directory, or the MCP tools that reach it.

Depends on `/wiki`.

#### [`/tldr`](skills/productivity/tldr/SKILL.md)

Rewrites a verbose explanation as its bottom line, followed only by the facts you would decide or act differently without. Pass `--technical` for a reader in the code, who gets identifiers and a code sketch where one fits, or `--non-technical` for a reader of the product, who gets consequences in product terms.

Depends on `/humanize`. Shapes adapted from [`/show-me`](https://github.com/humanlayer/skills).

#### [`/wiki`](skills/productivity/wiki/SKILL.md)

Gives your agents a shared memory in an Obsidian vault. They check it before decisions and save what they learn to its inbox. Ask for an ingest to turn the inbox and your changed notes into dated pages, or a lint to repair the pages; both can run on a schedule.

Put the vault's location in your global instructions, as for `/notes`.

### Engineering

#### [`/attach-media`](skills/engineering/attach-media/SKILL.md)

Attaches screenshots and recordings to GitHub issues, PRs, and comments with `gh --attach`.

#### [`/commit`](skills/engineering/commit/SKILL.md)

Creates git commits in [Conventional Commits](https://www.conventionalcommits.org) format.

#### [`/deslop`](skills/engineering/deslop/SKILL.md)

Cleans up a branch's changes: removes AI slop, such as needless comments and defensive code, and spaces the code out so it reads easily.

#### [`/merge-risk`](skills/engineering/merge-risk/SKILL.md)

Reports what a PR risks when it lands: each precondition and whether it is met, every one-way door and whether the spec agreed to it, and each high-stakes change with the evidence that proves it.

#### [`/pr`](skills/engineering/pr/SKILL.md)

Opens or refreshes a pull request, with evidence for visual changes and comments on the lines that need explaining. Pass `--capture` or `--annotate` to force either, or their `--no-` forms to skip them.

Depends on [`/mattpocock-skills:pr`](https://github.com/mattpocock/skills), `/attach-media`, and `/humanize`.

#### [`/qa`](skills/engineering/qa/SKILL.md)

QAs a change against its spec: drives every affected flow in a real browser, probes the edge cases, and reports pass or fail.

Depends on [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser).

#### [`/record-demo`](skills/engineering/record-demo/SKILL.md)

Records a demo video of each flow you name, or of each user-visible flow your branch changes, at human pace with a visible cursor and no devtools on screen. Pass `--hd` to record at 2x and 60 fps, or `--gif` to get a GIF of each video too.

Depends on [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser).

#### [`/record-explainer`](skills/engineering/record-explainer/SKILL.md)

Makes a narrated walkthrough video of a PR, an issue, or a brief, for stakeholders or a sprint review. It records the change in the running app and cuts the recordings together with slides, zooming in on the steps that matter. A change with nothing to see in the app gets slides alone, such as a diagram, a before and after, or an `/explain-irl` scenario. You approve the outline before it records and the cut before it renders. Pass `--elevenlabs` for an ElevenLabs voice in place of the local one, or `--burn-captions` to burn in the captions, which otherwise ship as a subtitle track.

Depends on `/record-demo` and the [Remotion skills](https://github.com/remotion-dev/skills).

#### [`/screenshot`](skills/engineering/screenshot/SKILL.md)

Takes 2x screenshots of each page you name, or of each screen your branch changes, with devtools hidden and animations frozen. Pass `--viewport` with `tablet`, `mobile`, `all`, or a `WxH` size to replace the desktop default, `--full` to add a full-length shot, or `--dark`, `--light`, or `--both` to set the colour scheme.

Depends on [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser).

#### [`/ship`](skills/engineering/ship/SKILL.md)

Merges a PR without human review when a fresh judge sub-agent, reading a `/merge-risk` report, rules out each of three reasons to hold it: an unmet precondition, a one-way door the spec never agreed to, and a high-stakes change with no evidence it works. Pass `--dry-run` to get the verdict without merging, or `--comment` to post it on the PR.

Depends on `/merge-risk` and `/humanize`.

#### [`/t3-polish`](skills/engineering/t3-polish/SKILL.md)

Starts the `polish` workflow on the current branch, which reviews, QAs, fixes, and simplifies it in rounds. Pass `--quick` for one round without browser QA, or `--base` to name the branch it was cut from.

This skill, `/t3-review-pr`, and `/t3-work-on` need [T3 Code](https://github.com/pingdotgg/t3code) with workflows turned on in Settings → Labs, and the contents of [`workflows/`](workflows) copied to `~/.t3/workflows/`. They run only when you type their names; an agent can't start them on its own.

#### [`/t3-review-pr`](skills/engineering/t3-review-pr/SKILL.md)

Starts the `review-pr` workflow, which reviews a PR and drafts a pending review for you to edit and submit. Name the passes to run, or add your own notes for it to include.

#### [`/t3-work-on`](skills/engineering/t3-work-on/SKILL.md)

Starts the `work-on` workflow, which carries a spec or tickets through implementation, polish, and PRs. Pass `--ship` to merge each PR that passes `/ship`, `--no-pr` to stop after polish, `--quick` for a quick polish, or `--base` to build on a branch other than the default.

### Deprecated

#### [`/polish`](skills/deprecated/polish/SKILL.md)

Reviews, QAs, and fixes a branch in rounds of parallel sub-agents until a round finds nothing to fix, then simplifies and deslops it. Reports what it fixed, what it won't fix and why, and what needs your call.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/qa`, `/commit`, `/humanize`, `/merge-risk`, and `/deslop`.

#### [`/review-pr`](skills/deprecated/review-pr/SKILL.md)

Reviews a PR with you: runs code review, standards and spec review, and browser QA, sorts the findings into blockers, questions, nits, and drops for you to adjust, then posts the review on GitHub, either submitted in the recommended mode or pending for you to submit.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/qa`, and `/humanize`. Comment shapes adapted from [`/show-me`](https://github.com/humanlayer/skills).

#### [`/unblock-pr`](skills/deprecated/unblock-pr/SKILL.md)

Gets an open PR's checks passing: reruns transient failures, fixes real ones, and merges the base to resolve conflicts, stopping after three pushes. Pass `--cap` to change the limit. A calling skill can supply its own way to wait and to ask a human.

Depends on `/commit`, `/humanize`, and [`/mattpocock-skills:diagnosing-bugs`](https://github.com/mattpocock/skills).

#### [`/work-on`](skills/deprecated/work-on/SKILL.md)

Carries a spec or its tickets through implementation, `/polish`, and a PR in one workflow, running tickets that don't block each other in parallel. Pass `--ship` to merge each PR through `/ship` and then start the tickets it unblocks, or `--no-pr` to stop after polish.

Depends on `/polish`, `/unblock-pr`, `/ship`, `/pr`, and [`/mattpocock-skills:tdd`](https://github.com/mattpocock/skills).
