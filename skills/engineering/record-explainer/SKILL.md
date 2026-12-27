---
name: record-explainer
description: Make an explainer video that walks through a change. Use when asked for an explainer or walkthrough video.
argument-hint: "[PR | issue | brief] [--elevenlabs] [--burn-captions]"
---

An **explainer** walks people outside the code, such as stakeholders or a sprint review, through one change. It cuts **slides** together with **takes**, `/record-demo` footage of the flows the change shows in the app, as a Remotion composition.

## 1. Outline

Read the source: a PR's description, linked issues, and diff; an issue's body, comments, and the PR that closes it; or the brief and whatever it points at. When the source spans several features, such as a whole project, ask which one to cover.

Write the outline:

- **Scenes**, in order: each one's slide or take, and its copy.
- **Flows** to record, one for each part of the change a person can see in the app: each as its start screen, the steps a person performs, and the payoff screen it ends on.
- **Narration**: each scene's spoken line, for a voiceover per [references/voiceover.md](references/voiceover.md).

The takes carry the explainer, and the slides frame them. A change with nothing to see in the app, such as a refactor, a performance fix, or an API change, has no flows, and the slides carry it.

The usual slides, each used when the source has material for it:

- **Title card**: the feature's name, the PR or issue reference, and the date.
- **Context**: why the change exists, from the PR or issue.
- **Flow intro**: a card before each take, naming what the viewer is about to see.
- **Scenario**: one invented person followed through the change, before it and after, a beat per slide, from `/explain-irl` run on the change with a path on each side of it. It suits an effect easier to follow than to see, such as a bug fix or a limit lifted.
- **Illustration**: a part of the change no take can show, as a diagram of what moved, a before and after, or a number the source gives.
- **Terminal**: a command and its output, captured from a real run, for a change that shows on the command line.
- **Summary**: what changed, and the next steps.

Give a scene any other form that explains its idea better.

Write the copy in product terms, what a user can now do or what the change makes faster, safer, or cheaper, rather than which files changed, with one idea per slide.

Show the user the outline and revise it on their notes.

Done when the user has approved the outline.

## 2. Stage and record

This step runs when the outline has flows; without them, go to step 3.

Launch the app with the project's own skill for running it, else the **run** skill. Stage the demo data the flows need, for the account the takes use, and open each flow's screens: where the app differs from the outline's copy, rewrite the copy to what the app shows.

Invoke `/record-demo` with the flows; the frame, a 1440×810 viewport at 2x and 60 fps; and what you know of the stage: the saved login, a command that resets the demo data, the targets you found. Have its camera operator shoot in the background while you build.

Done when the operator is shooting, and each flow's screens show the staged data as the outline describes.

## 3. Build the composition

Put the Remotion project in a new directory under the system temp dir. Invoke `/remotion-best-practices`, which routes to the other Remotion skills, and scaffold with `/remotion-create`. Build a 1920×1080 composition at the takes' fps, or 30 without takes, one sequence per scene, with a placeholder sequence where each take will go.

- **Look**: take the colours, fonts, and logo from the app: its theme or design tokens, its font imports, its logo asset. When none turn up, go neutral: greys with one accent, one sans-serif font, and no logo.
- **Elements**: start each piece from an Element where one fits, per `/remotion-elements`, restyled to the look: a title or lower third for a card, a chart for a number, a marker or highlight for a callout, a camera over a screen recording for zooms, a caption style when burning captions in. Take Elements from Remotion's own library only, since installing one copies its code into the project.
- **Narration**: generate the voiceover and its captions per [references/voiceover.md](references/voiceover.md).
- **Transitions**: one style throughout.

Done when every slide scene is built, and every take scene has its placeholder.

## 4. Cut in the takes

Without takes, only **Sound** below applies.

When `/record-demo` returns, watch each take against its scene's copy, and rewrite any line that describes what the take doesn't show.

Place everything over a take from its **step timeline**, `<flow>.timeline.json` beside the video. Each step gives its `action` and, in seconds from the take's first frame, `start` (the cursor sets off), `acted` (the action is done), and `settled` (the page has responded), plus the target's `box` in CSS pixels. The take fills the canvas at 4/3 canvas pixels per CSS pixel, and its 2x pixels keep a zoom sharp to 1.5x.

- **Callouts** are zooms and highlights on the step that matters, one on screen at a time. Zoom onto a step's box from `start`, hold through `settled`, and ease back out before the next step. Highlight a box from `acted` to `settled`. A callout on something other than a step's target, such as the payoff, takes its box from a frame of the take.
- **Sound**: every sound effect has a visible cause on screen at its frame: `mouse-click` on a click step's `acted`, `whoosh` or `page-turn` on a transition that moves across the frame, `switch` on a toggle. Cuts, fades, zooms, reveals, and payoffs play silent. Take the effects from the hosted list in the `remotion-markup` skill's `sfx.md`, keep them quiet under the narration, and add music only when the brief supplies a track.
- **Pace** a take to its narration by trimming its holds, or by speeding up holds and typing to at most 2x. A stretch where the cursor moves plays at 1x, since sampling it faster makes the cursor stutter. When a take still outruns its line, give its scene more to say; when a line outruns its take, shorten the line or hold the take's last frame.

Done when every scene in the approved outline is in the composition, and stills rendered at each callout's frame show it on its step's target.

## 5. Review

Open the composition in Remotion Studio for the user, and revise it on their notes.

Done when the user approves the cut.

## 6. Render

Render the composition per `/remotion-render`; the user's approval in step 5 is the explicit request it asks for. On Linux, pass `--gl=angle-egl`: Remotion's Chrome paints on the CPU there by default, and this puts it on the GPU when there is one. Unless they are burned in, ship the captions per [references/voiceover.md](references/voiceover.md).

Then **tear down**: stop the app if you launched it in step 2.

Reply with the video's absolute path, duration, and size, and the Remotion project's path for later edits. The user can attach the video to the PR or issue with `/attach-media`.
