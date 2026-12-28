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

### Deprecated

#### [`/polish`](skills/deprecated/polish/SKILL.md)

Reviews, QAs, and fixes a branch in rounds of parallel sub-agents until a round finds nothing to fix, then simplifies and deslops it. Reports what it fixed, what it won't fix and why, and what needs your call.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/qa`, `/commit`, `/humanize`, `/merge-risk`, and `/deslop`.

#### [`/review-pr`](skills/deprecated/review-pr/SKILL.md)

Reviews a PR with you: runs code review, standards and spec review, and browser QA, sorts the findings into blockers, questions, nits, and drops for you to adjust, then posts the review on GitHub, either submitted in the recommended mode or pending for you to submit.

Depends on [`/mattpocock-skills:code-review`](https://github.com/mattpocock/skills), `/qa`, and `/humanize`. Comment shapes adapted from [`/show-me`](https://github.com/humanlayer/skills).

#### [`/ship-it`](skills/deprecated/ship-it/SKILL.md)

Merges a PR without human review when a fresh judge sub-agent, reading a `/merge-risk` report, rules out each of three reasons to hold it: an unmet precondition, a one-way door the spec never agreed to, and a high-stakes change with no evidence it works. Pass `--dry-run` to get the verdict without merging, or `--comment` to post it on the PR.

Depends on `/merge-risk` and `/humanize`.

#### [`/unblock-pr`](skills/deprecated/unblock-pr/SKILL.md)

Gets an open PR's checks passing: reruns transient failures, fixes real ones, and merges the base to resolve conflicts, stopping after three pushes. Pass `--cap` to change the limit. A calling skill can supply its own way to wait and to ask a human.

Depends on `/commit`, `/humanize`, and [`/mattpocock-skills:diagnosing-bugs`](https://github.com/mattpocock/skills).

#### [`/work-on`](skills/deprecated/work-on/SKILL.md)

Carries a spec or its tickets through implementation, `/polish`, and a PR in one workflow, running tickets that don't block each other in parallel. Pass `--ship` to merge each PR through `/ship-it` and then start the tickets it unblocks, or `--no-pr` to stop after polish.

Depends on `/polish`, `/unblock-pr`, `/ship-it`, `/pr`, and [`/mattpocock-skills:tdd`](https://github.com/mattpocock/skills).

## T3 Code workflows

Four of the deprecated skills, rebuilt as [T3 Code](https://github.com/pingdotgg/t3code) workflows. A workflow carries the loops, limits, and merge checks, so a run survives a restart. Agents do the work that needs judgement, each in a thread you can open.

### Set up

1. In T3 Code, turn on Settings → Labs → Workflows.
2. Copy the workflows from a clone of this repo:

   ```bash
   cp -r workflows/. ~/.t3/workflows/
   ```

3. Install the skills the agents call: this repo's, [`mattpocock/skills`](https://github.com/mattpocock/skills), and [`/agent-browser`](https://www.skills.sh/vercel-labs/agent-browser/agent-browser) for browser QA.

The agents also call Claude Code's own `/code-review` and `/simplify`, so the project's default model must be a Claude model. To use another default, pass `model` in the input. The server needs `git` and a signed-in `gh`.

### Run

`project` is the folder T3 Code has the project registered at. `--key` names the run: the same key never starts a second one.

```bash
t3 workflow start work-on --key auth-spec \
  --input '{"project": "/home/me/app", "work": "https://github.com/me/app/issues/12", "ship": true}'
```

A run does all it can without you, then puts its questions on the Workflows page, where they wait for as long as you need. Every question has a choice that leaves things as they are. To talk one through first, open the thread shown with it. A question about a PR closes when someone merges or closes that PR.

#### [`polish`](workflows/work-on.ts)

Reviews, QAs, and fixes a branch in rounds until a round finds nothing serious to fix. Then it simplifies, deslops, and squashes the branch. Last, it asks you about the fixes it couldn't decide, with a choice for each candidate. It makes the ones you pick and, unless the polish is `quick`, reviews them. One thread makes every fix, and fresh threads do the reviews and triage.

Input: `checkout`, the branch's working tree. Optional: `project`, `base`, `spec`, `quick`, `model`.

#### [`review-pr`](workflows/review-pr.ts)

Reviews a PR and drafts the comments as a pending review, which only you can see on GitHub. Then it shows you the triage and asks whether to submit the review, change something, or leave it.

Input: `pr` (its URL) and `project`. Optional: `passes` (`code-review`, `spec-review`, `qa`), `notes`, `model`.

#### [`ship-it`](workflows/work-on.ts)

Waits for a PR's checks, then merges it without human review when it is ready and a judge rules out every reason to hold it. If the judge holds it, you choose whether to merge it anyway.

Input: `pr` (its URL) and `project`. Optional: `checkout`, `evidence`, `dryRun`, `comment`, `model`.

#### [`work-on`](workflows/work-on.ts)

Takes a spec or its tickets through implementation, `polish`, and a PR. With `ship`, it gets each PR's checks passing and merges it through `ship-it`. When a repo marks some checks as required, it fixes only those.

Each ticket has a lead thread, which implements it, makes the fixes from its review, opens the PR, and gets the checks passing. A ticket asks its questions as soon as it finishes, while the others carry on: which fixes to make, what to do about a PR that is stuck, and whether to merge one on hold. Its PR is a draft while a fix is undecided or a review pass didn't run.

A ticket blocked by another starts once that one's PR merges, whether `ship-it` merges it or you do within 30 days.

Input: `project` and `work` (links, paths, or text). Optional: `base`, `noPr`, `ship`, `quick`, `model`.

Across every run on the server, at most four tickets or polishes are worked on at once. One that waits for you doesn't count.
