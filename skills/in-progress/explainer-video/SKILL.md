---
name: explainer-video
description: Make a narrated walkthrough video of a change, cutting demo footage together with slides in Remotion. Use when asked for an explainer or walkthrough video of a PR, an issue, or a feature.
argument-hint: "[PR | issue | brief]"
---

An **explainer** walks people outside the code, such as stakeholders or a sprint review, through one change. It cuts **takes**, `/record-demo` footage of the change's flows, together with **slides**, as a Remotion composition. Every step runs in this session; `/record-demo` dispatches its own camera operator.

## Slides

Build each slide from the source's material, and leave out any slide the source gives nothing for.

- **Title card**: the feature's name, the PR or issue reference, and the date.
- **Context**: why the change exists, from the PR or issue.
- **Flow intro**: a card before each take, naming what the viewer is about to see.
- **Callouts**: zooms and highlights over a take, on the step that matters.
- **Summary**: what changed, and the next steps.

Good practice:

- Write in product terms: what a user can now do, rather than which files changed.
- One idea per slide, held long enough to read twice, or as long as its voiceover line.
- Let the takes carry the explainer, with slides framing them.
- One callout on screen at a time, and one transition style throughout.

## Look

Take the colours, fonts, and logo from the app: its theme or design tokens, its font imports, its logo asset. When none turn up, use a **neutral** style: greys with one accent, one sans-serif font, and no logo.

## 1. Outline

Read the source: a PR's description, linked issues, and diff; an issue's body, comments, and the PR that closes it; or the brief and whatever it points at.

Write the outline:

- **Scenes**, in order: each one's slide or take, and its copy.
- **Flows** to record: each as its start screen, the steps a person performs, and the payoff screen it ends on.
- **Narration**: on-screen text only, or a voiceover with captions burned in. Take what the brief asks for, else propose one. For a voiceover, pick its provider per [references/voiceover.md](references/voiceover.md) and give each scene its spoken line.

Show the user the outline and revise it on their notes.

Done when the user has approved the outline.

## 2. Record

Invoke `/record-demo` with the outline's flows and `--hd`. Its 1440×900 frame at 2x leaves the pixels for sharp zooms inside a 1920×1080 canvas.

Done when every flow has a take and a step timeline, or the user has agreed to cut its scenes from the outline.

## 3. Build

Choose where the Remotion project and its render live, keeping the app's working tree clean. Invoke `/remotion-best-practices`, which routes to the other Remotion skills, and scaffold with `/remotion-create`. Build a 1920×1080 composition at the takes' fps, one sequence per scene, in the look.

With a voiceover, generate it and its captions per [references/voiceover.md](references/voiceover.md). With on-screen text, the copy sits on the slides and as short captions over the takes.

Place everything over a take from its **step timeline**, `<flow>.timeline.json` beside the video. Each step gives, in seconds from the take's first frame, `start` (the cursor sets off), `acted` (the click lands or the last key is typed), and `settled` (the page has responded), plus the target's `box` in CSS pixels. A take fitted to the canvas's height scales by 1080 ÷ 1800 = 0.6, so a box maps to canvas pixels as the take's offset plus `box × 2 × 0.6`, and a zoom stays sharp up to about 1.6x.

- **Zoom** onto a step's box from `start`, hold through `settled`, and ease back out before the next step.
- **Highlight** a box from `acted` to `settled`.
- **Captions** over a take run from one step's `start` to the next's.
- **Trim** a take's holds where the slide before it already showed that screen.

Sound: a few quiet effects from the hosted list in the `remotion-markup` skill's `sfx.md`, using only `whoosh` or `page-turn` on a transition between scenes, `mouse-click` at each click step's `acted`, and `ding` on a flow's payoff. Add music only when the brief supplies a track, and keep it under the voiceover.

Done when every scene in the approved outline is in the composition, and stills rendered at each callout's frame show it on its step's target.

## 4. Review

Open the composition in Remotion Studio for the user, and revise it on their notes.

Done when the user approves the cut.

## 5. Render

Render the composition per `/remotion-render`.

Reply with the video's absolute path, duration, and size, and the Remotion project's path for later edits. The user can attach the video to the PR or issue with `/attach-media`.
