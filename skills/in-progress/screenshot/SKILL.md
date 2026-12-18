---
name: screenshot
description: Take polished 2x screenshots of a web page. Use when asked to screenshot the app or a page, or when another skill needs a screenshot.
argument-hint: "[page] [--viewport <preset,...|all|WxH>] [--full] [--dark|--light|--both]"
---

You take **shots**: one PNG per page, viewport, and colour scheme. Each one is sharp, still, and free of **devtools**, meaning anything on screen that isn't the product: framework indicators, debug bars, preview toolbars, floating panel toggles, licence nags.

## 1. Scope the shots

Take the pages from the first source that has any: what the invocation describes; the user-visible screens the current branch changes against its base; else ask. A page is a URL, plus the steps that bring it to the state worth showing, such as an open modal or a filled form, and whether it needs a login.

Each page is shot at every viewport `--viewport` names, as a comma-separated list of presets, `all`, or a custom `WxH`, else `desktop`:

| Preset    | Viewport  |
| --------- | --------- |
| `desktop` | 1440×900  |
| `tablet`  | 820×1180  |
| `mobile`  | 390×844   |

Shoot in the page's own colour scheme, unless `--dark` or `--light` emulates one, or `--both` shoots each. `--full` captures the whole length of the page as well as the viewport.

Done when each page has its URL, steps, viewports, and schemes.

## 2. Set the stage

Refuse if `agent-browser` isn't installed: stop and tell the user. When a page is on the local app, note whether the app is already serving, then launch it with the project's own skill for running it, else the **run** skill; refuse likewise if it won't run.

Invoke the **agent-browser** skill. Make a run directory under the system temp dir and copy [`scripts/prepare-page.js`](scripts/prepare-page.js) into it: an init script that hides the selectors in its `devtools` list, freezes CSS motion on its final frame, and defines the `__screenshot` helpers step 3 calls. Run every shot in one session, passing `--session screenshot-<run-dir's suffix>` on each command and `--init-script <run-dir>/prepare-page.js` on its first `open`. When a page sits behind a login, load the brief's saved login with `--state`, or log in and `agent-browser state save <run-dir>/auth.json`, then relaunch with it.

Done when every page's URL loads in the session.

## 3. Shoot

For each page, viewport, and scheme:

1. `set viewport <w> <h> 2`. The `2` is the device pixel ratio that makes the shot 2x. Keep it the only scale setting: launch flags like `--force-device-scale-factor` stack on it and turn full-page shots 4x.
2. `set media [dark|light] reduced-motion`, naming the scheme only when one is emulated. Reduced motion stops JavaScript animation libraries that the init script's CSS can't reach.
3. `open` the URL, take the page's steps, and `wait --load networkidle`.
4. `eval '__screenshot.settle()'` waits up to 10 s for web fonts and requested images to decode. `timed out` means one never did; carry it to step 4.
5. `mouse move -1 -1` parks the cursor off the page. `0 0` would hover whatever sits in the corner.
6. `screenshot <run-dir>/<page-slug>-<viewport>[-<scheme>].png`, slugging the page from its URL path, or its host for a root URL, and naming the scheme only when one is emulated.
7. With `--full`, `eval '__screenshot.unstick()'`, settle again, then `screenshot --full` to the same name with `-full` on the end. `unstick()` loads lazy content and makes sticky and fixed elements scroll with the page, so a sticky header stays at the top of the image. It edits the live page, so it runs after the viewport shot.

Done when every page has a shot at every viewport and scheme, plus a full-length one with `--full`.

## 4. Inspect

Open every shot and look at it, downscaling a full-length one first. Reshoot a page whenever a shot shows:

- **Devtools**: add a selector for each to the copy's `devtools` list and relaunch the session.
- **Motion mid-way**, such as a half-faded element, or a JavaScript-driven demo like a typing animation that ignores both the CSS and reduced motion: `wait` for its final state, or a few seconds when it loops.
- **A loading state or the wrong screen**, including an image `settle()` timed out on: fix the wait or the step.

Done when every shot is sharp, still, fully loaded, free of devtools, and shows the state its page's steps reach.

## 5. Report

First **tear down** the stage: close the session, and stop the app if you launched it in step 2, leaving one that was already serving.

Reply with each shot inline as a Markdown image at its absolute path, and each page you couldn't shoot with what it needs.
