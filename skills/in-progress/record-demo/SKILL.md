---
name: record-demo
description: Record a demo video of a web app flow. Use when asked to record a demo or GIF of the app, or when another skill needs one.
argument-hint: "[flow] [--hd] [--gif]"
---

You are the **director** of a demo shoot: you scope the flows and set the stage, and a **camera operator**, a fresh sub-agent, rehearses each flow and shoots it as a **take**, one video per flow.

## 1. Scope the flows

Take the flows from the first source that has any: what the invocation, or a calling skill's brief, describes; the user-visible flows the current branch changes against its base; else ask.

Done when each flow is a start screen, the steps a person performs, and the payoff screen it ends on.

## 2. Set the stage

Refuse if `agent-browser` or `ffmpeg` isn't installed: stop and tell the user. Note whether the app is already serving, then launch it with the project's own skill for running it, else the **run** skill, and note the URL it serves on; refuse likewise if it won't run.

Every take shares one **frame**: a 1440×900 viewport at 1x DPR, recorded at 30 fps. `--hd` raises it to 2x DPR at 60 fps. When the user asks for mobile or another form factor, pick a viewport that fits it, such as 390×844 for a phone, at the frame's DPR and fps. A calling skill's brief can set the frame outright, and hand over what it knows of the stage: a saved login, a reset command, the data it staged, targets it found.

Done when the app serves on a URL and the frame is fixed.

## 3. Dispatch the camera operator

Dispatch one fresh sub-agent, on a faster model than yours when the harness offers one, such as Sonnet. The brief carries the absolute path to [references/camera-operator.md](references/camera-operator.md), to read first; the URL; the frame; each flow; whether to make GIFs; and what you know of the stage.

When a calling skill has work that doesn't need the takes, dispatch the operator in the background and return to that work; pick up here when the operator returns.

When the operator sets a flow aside, get what it needs from the user and resume the operator with the answer.

Done when the operator has returned a take for every flow, or each flow left needs something the user can't give.

## 4. Report

First **tear down** the stage: stop the app if you launched it in step 2, leaving one that was already serving.

Reply with each take's video, or its GIF when GIFs were asked for, and each flow left unshot with what it needs. A calling skill also gets each take's step timeline.
