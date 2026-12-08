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

### [`/attach-media`](skills/engineering/attach-media/SKILL.md)

Attaches screenshots and recordings to GitHub issues, PRs, and comments with `gh --attach`.

### [`/browser-qa`](skills/engineering/browser-qa/SKILL.md)

QAs a change against its spec: drives every affected flow in a real browser, probes the edge cases, and reports pass or fail.

Depends on [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser).

### [`/commit`](skills/engineering/commit/SKILL.md)

Creates git commits in [Conventional Commits](https://www.conventionalcommits.org) format.

### [`/explain-irl`](skills/engineering/explain-irl/SKILL.md)

Explains a bug, edge case, limitation, or trade-off by following one invented person through it.

Depends on `/humanize`.

### [`/humanize`](skills/engineering/humanize/SKILL.md)

Style rules for prose that people read: Orwell's six rules, plus ASD-STE100 Simplified Technical English for text the reader acts on.

### [`/interview-me`](skills/engineering/interview-me/SKILL.md)

Asks the session's open questions, stated or not, in rounds of AskUserQuestion.

### [`/merge-risk`](skills/engineering/merge-risk/SKILL.md)

Reports what a PR risks when it lands: each precondition and whether it is met, every one-way door and whether the spec agreed to it, and each high-stakes change with the evidence that proves it.

### [`/open-pr`](skills/engineering/open-pr/SKILL.md)

Opens or refreshes a pull request, with evidence for visual changes and comments on the lines that need explaining. Pass `--capture` or `--annotate` to force either, or their `--no-` forms to skip them.

Depends on [`/mattpocock-skills:pr`](https://github.com/mattpocock/skills), `/attach-media`, and `/humanize`.

### [`/polish`](skills/engineering/polish/SKILL.md)

Reviews, QAs, and fixes a branch in rounds of parallel sub-agents until a round finds nothing to fix, then simplifies and tidies it. Reports what it fixed, what it won't fix and why, and what needs your call.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/browser-qa`, `/commit`, `/humanize`, `/merge-risk`, and `/tidy`.

### [`/review-pr`](skills/engineering/review-pr/SKILL.md)

Reviews a PR with you: runs code review, standards and spec review, and browser QA, sorts the findings into blockers, questions, nits, and drops for you to adjust, then posts the review on GitHub, either submitted in the recommended mode or pending for you to submit.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/browser-qa`, and `/humanize`. Comment shapes adapted from [`/show-me`](https://github.com/humanlayer/skills).

### [`/ship-it`](skills/engineering/ship-it/SKILL.md)

Merges a PR without human review when a fresh judge sub-agent, reading a `/merge-risk` report, rules out each of three reasons to hold it: an unmet precondition, a one-way door the spec never agreed to, and a high-stakes change with no evidence it works. Pass `--dry-run` to get the verdict without merging, or `--comment` to post it on the PR.

Depends on `/merge-risk` and `/humanize`.

### [`/tidy`](skills/engineering/tidy/SKILL.md)

Cleans up a branch's changes: removes AI slop, such as needless comments and defensive code, and spaces the code out so it reads easily.

### [`/tldr`](skills/engineering/tldr/SKILL.md)

Rewrites a verbose explanation as its bottom line, followed only by the facts you would decide or act differently without. Pass `--technical` for a reader in the code, who gets identifiers and a code sketch where one fits, or `--non-technical` for a reader of the product, who gets consequences in product terms.

Depends on `/humanize`. Shapes adapted from [`/show-me`](https://github.com/humanlayer/skills).

### [`/unblock-pr`](skills/engineering/unblock-pr/SKILL.md)

Gets an open PR's checks passing: reruns transient failures, fixes real ones, and merges the base to resolve conflicts, stopping after three pushes. Pass `--cap` to change the limit. A calling skill can supply its own way to wait and to ask a human.

Depends on `/commit`, `/humanize`, and [`/mattpocock-skills:diagnosing-bugs`](https://github.com/mattpocock/skills).

### [`/work-on`](skills/engineering/work-on/SKILL.md)

Carries a spec or its tickets through implementation, `/polish`, and a PR in one workflow, running tickets that don't block each other in parallel. Pass `--ship` to merge each PR through `/ship-it` and then start the tickets it unblocks, or `--no-pr` to stop after polish.

Depends on `/polish`, `/unblock-pr`, `/ship-it`, `/open-pr`, and [`/mattpocock-skills:tdd`](https://github.com/mattpocock/skills).

## Work in progress

### [`/explainer-video`](skills/in-progress/explainer-video/SKILL.md)

Makes a narrated walkthrough video of a PR, an issue, or a brief, for a sprint review or stakeholders. Once you approve its outline, it records the change's flows and cuts them together with slides in Remotion, with zooms, callouts, and sound effects timed to each step. Narration is on-screen text, or pass `--voiceover` for a voiceover from ElevenLabs when it's available, else Kokoro run locally; `--voiceover=local` forces Kokoro. A voiceover's captions ship as a subtitle track viewers can turn on, or pass `--burn-captions` to burn them in. Slides and callouts start from Remotion Elements where one fits. You review the cut in Remotion Studio before it renders.

Depends on `/record-demo` and the [Remotion skills](https://github.com/remotion-dev/skills).

### [`/record-demo`](skills/in-progress/record-demo/SKILL.md)

Records a demo video of each flow you name, or of each user-visible flow your branch changes. A sub-agent rehearses every step first, then records the flow at human pace with a visible cursor and no devtools on screen, and logs when each step starts and settles beside the video. Takes are 1440×900 at 1x and 30 fps; pass `--hd` for 2x at 60 fps, or `--gif` to get a GIF of each video too. A calling skill can supply the flows and the frame.

Depends on [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser).
