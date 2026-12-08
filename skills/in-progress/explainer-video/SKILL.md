---
name: explainer-video
description: Make a narrated walkthrough video of a change, cutting demo footage together with slides in Remotion. Use when asked for an explainer or walkthrough video of a PR, an issue, or a feature.
argument-hint: "[PR | issue | brief] [--voiceover[=local]] [--burn-captions]"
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

**Elements**: before building a piece by hand, look for an Element that does it, per `/remotion-elements`: a title or lower third for a card, a marker or highlight for a callout, a camera over a screen recording for zooms, a caption style when burning captions in. Search Remotion's own library first, then [snapcn](https://snapcn.dev/docs/components), and take Elements from these two only, since installing one copies its code into the project. Restyle each to the look.

## Look

Take the colours, fonts, and logo from the app: its theme or design tokens, its font imports, its logo asset. When none turn up, use a **neutral** style: greys with one accent, one sans-serif font, and no logo.

## Sound

Every sound effect has a visible cause on screen at its frame: `mouse-click` on a click step's `acted`, `whoosh` or `page-turn` on a transition that moves across the frame, `switch` on a toggle. Cuts, fades, zooms, reveals, and payoffs play silent. Take the effects from the hosted list in the `remotion-markup` skill's `sfx.md`, keep them quiet under the narration, and add music only when the brief supplies a track.

## 1. Outline

Read the source: a PR's description, linked issues, and diff; an issue's body, comments, and the PR that closes it; or the brief and whatever it points at. When the source spans several features, such as a whole project, ask which one to cover.

Write the outline:

- **Scenes**, in order: each one's slide or take, and its copy.
- **Flows** to record: each as its start screen, the steps a person performs, and the payoff screen it ends on.
- **Narration**: on-screen text, or, with `--voiceover`, a voiceover with captions. For a voiceover, pick its provider per [references/voiceover.md](references/voiceover.md) and give each scene its spoken line.

Show the user the outline and revise it on their notes.

Done when the user has approved the outline.

## 2. Stage and record

Launch the app with the project's own skill for running it, else the **run** skill. Stage the demo data the flows need, for the account the takes use, and open each flow's screens: where the app differs from the outline's copy, rewrite the copy to what the app shows.

Invoke `/record-demo` with the flows; the frame, a 1600×900 viewport at 2x and 60 fps; and what you know of the stage: the saved login, a command that resets the demo data, the targets you found. Have its camera operator shoot in the background while you build.

Done when the operator is shooting, and each flow's screens show the staged data as the outline describes.

## 3. Build the frame

Put the Remotion project somewhere durable outside the app's working tree, since the user edits it later. Invoke `/remotion-best-practices`, which routes to the other Remotion skills, and scaffold with `/remotion-create`. Build a 1920×1080 composition at the takes' fps, one sequence per scene, in the look, with a placeholder sequence where each take will go.

With a voiceover, generate it per [references/voiceover.md](references/voiceover.md). With on-screen text, the copy sits on the slides and as short captions over the takes.

Done when every slide scene is built, and every take scene has its placeholder.

## 4. Cut in the takes

When `/record-demo` returns, watch each take against its scene's copy, and rewrite any line that describes what the take doesn't show.

Place everything over a take from its **step timeline**, `<flow>.timeline.json` beside the video. Each step gives its `action` and, in seconds from the take's first frame, `start` (the cursor sets off), `acted` (the click lands or the last key is typed), and `settled` (the page has responded), plus the target's `box` in CSS pixels. A 1600×900 take at 2x is 3200×1800 and scales by 0.6 to fill the canvas, so a box maps to canvas pixels as `box × 1.2`, and a zoom stays sharp up to about 1.6x.

- **Zoom** onto a step's box from `start`, hold through `settled`, and ease back out before the next step.
- **Highlight** a box from `acted` to `settled`. A callout on something other than a step's target, such as the payoff, takes its box from a frame of the take.
- **Captions** over a take run from one step's `start` to the next's.
- **Pace** a take to its narration by trimming its holds, or by speeding up holds and typing to at most 2x. A stretch where the cursor moves plays at 1x, since sampling it faster makes the cursor stutter. When a take still outruns its narration, give its scene more to say.

Done when every scene in the approved outline is in the composition, and stills rendered at each callout's frame show it on its step's target.

## 5. Review

Open the composition in Remotion Studio for the user, and revise it on their notes.

Done when the user approves the cut.

## 6. Render

Render the composition per `/remotion-render`; the user's approval in step 5 is the explicit request it asks for. On Linux, pass `--gl=angle-egl`: Remotion's Chrome paints on the CPU there by default, and this puts it on the GPU when there is one. With a voiceover, add its captions per [references/voiceover.md](references/voiceover.md).

Reply with the video's absolute path, duration, and size, and the Remotion project's path for later edits. The user can attach the video to the PR or issue with `/attach-media`.
