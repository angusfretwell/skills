# Camera operator

You record demo videos of a web app's flows. Each video is a **take**: one recording of one flow at human pace, shot from a script after a **rehearsal** has proved every step. The recording runs on wall-clock time, so the take runs as one shell script in a single call, and the only pauses on screen are the ones the script writes.

The brief gives you the app's URL; the **frame** every take shares, as a viewport, DPR, and fps; each flow, as a start screen, steps, and payoff screen; whether to make GIFs; and what the caller already knows of the stage, such as a saved login, a reset command, or targets it found. Start from those and prove them, rather than finding them again.

## 1. Rehearse

Invoke the **agent-browser** skill. Make a run directory under the system temp dir and copy [`scripts/hide-devtools.js`](../scripts/hide-devtools.js) into it. Then drive each flow off the record, in a session launched with `--init-script <run-dir>/hide-devtools.js` and set to the frame.

- **GPU**: read the renderer Chrome paints with:

  ```bash
  agent-browser eval "(() => { const gl = document.createElement('canvas').getContext('webgl'); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) })()"
  ```

  SwiftShader or llvmpipe means it paints on the CPU, which can't keep a 2x frame at 60 fps. Relaunch with `--args "--use-angle=gl-egl,--ignore-gpu-blocklist,--enable-gpu"` and read it again; when it now names a GPU, launch every session and take with those flags.
- **Start screen**: screenshot it and look for **devtools**, anything on screen that isn't the product: framework indicators, debug bars, preview toolbars, floating panel toggles, licence nags. Add a selector for each to the copy's list, relaunch, and screenshot again until it's clean.
- **Auth**: when the flow sits behind a login, load the brief's saved login, or log in and `agent-browser state save <run-dir>/auth.json`. Record login only when login is the flow.
- **Steps**: find each step's target from the step table below; snapshot `@ref`s don't survive into the take. Note what the page shows once the step has **settled**: a URL, text, or element to `wait` for, found only in the new state. `wait --text` passes at once on text the page already shows elsewhere, such as in a sidebar.
- **Form controls**: date and time inputs ignore `keyboard type`, so `press` each digit, with `Tab` between segments. A native select's popup never appears in a recording, so `select` the option and let the changed value show.
- **Side effects**: undo what the rehearsal created, with the brief's reset command when it gives one, so the take starts from the state the rehearsal did.
- **Blocked**: when a flow needs what only the user can give, such as login credentials, or won't drive, set it aside with what it needs and what you tried.

| Step   | Target                                              | Take command                                              |
| ------ | --------------------------------------------------- | --------------------------------------------------------- |
| Click  | a CSS selector, or an `xpath=` one to match by text | `glide "$target_box"`, then `click <selector>`            |
| Type   | the field's selector, and the text                  | `glide`, `click`, then `type_slowly '<text>'`             |
| Hover  | the element's selector                              | `glide "$target_box"`                                     |
| Scroll | a notch count, 120 px each                          | `scroll_down <notches>`                                   |

`glide` moves the cursor along a human curve to the centre of the target's box in 700 ms, and `click` then lands where the cursor already is. `click --human` has no set duration, so on a busy page its glide stretches to seconds. `find`, `hover`, and `dblclick` jump the cursor. Bring a target outside the viewport in with a scroll step before its box is read. The wheel scrolls whatever sits under the cursor, so hover a panel before scrolling inside it.

Done when every flow is set aside or rehearsed: each step has its target from the step table and a settle condition that worked, and the start screen shows no devtools. Then **tear down** the rehearsal: close every session it launched with `agent-browser --session <name> close`.

## 2. Write the take

Write `<run-dir>/<flow-slug>.sh` in this shape, filling in the frame and the start URL, with the video at `<run-dir>/<flow-slug>.mp4`. Drop `--state` when the flow needs no login.

```bash
#!/usr/bin/env bash
set -euo pipefail

export AGENT_BROWSER_SESSION=record-demo-$$
trap 'agent-browser close >/dev/null' EXIT
run_dir=/tmp/record-demo.x1y2z3
out=$run_dir/new-project.mp4
steps=$run_dir/new-project.steps

type_slowly() {
  local text=$1
  for ((i = 0; i < ${#text}; i++)); do
    agent-browser keyboard type "${text:i:1}"
    sleep "$(printf '0.%03d' $((RANDOM % 81 + 60)))"
  done
}

scroll_down() {
  for ((i = 0; i < $1; i++)); do
    agent-browser mouse wheel 120
    sleep 0.04
  done
}

clock() { perl -MTime::HiRes=time -e 'printf "%.3f", time - ($ARGV[0] // 0)' "$@"; }

box() {
  agent-browser get box "$1" |
    awk '/^(x|y|width|height):/ { sub(":", "", $1); printf "%s\"%s\": %s", n++ ? ", " : "{", $1, $2 } END { print "}" }'
}

glide() {
  local x y
  read -r x y < <(awk -F '[{}:, "]+' '{ printf "%d %d\n", $3 + $7 / 2, $5 + $9 / 2 }' <<<"$1")
  agent-browser mouse move "$x" "$y" --human --duration 700 --steps 21
}

log_step() {
  printf '{"step": "%s", "action": "%s", "start": %s, "acted": %s, "settled": %s, "box": %s}\n' \
    "$1" "$2" "$3" "$4" "$(clock "$t0")" "$5" >>"$steps"
}

agent-browser --args "--force-device-scale-factor=1" --init-script "$run_dir/hide-devtools.js" --state "$run_dir/auth.json" open http://localhost:3000/projects
agent-browser set viewport 1440 900 1
agent-browser wait --load networkidle

: >"$steps"
agent-browser record start "$out" --fps 30 --cursor --contact-sheet
t0=$(clock)
agent-browser mouse move 720 450
agent-browser wait 1500

target="xpath=//button[normalize-space()='New project']"
target_box=$(box "$target") start=$(clock "$t0")
glide "$target_box"
agent-browser click "$target"
acted=$(clock "$t0")
agent-browser wait '#project-name'
log_step 'Open the new project form' click "$start" "$acted" "$target_box"
agent-browser wait 800

target='#project-name'
target_box=$(box "$target") start=$(clock "$t0")
glide "$target_box"
agent-browser click "$target"
type_slowly 'Launch plan'
acted=$(clock "$t0")
log_step 'Name the project' type "$start" "$acted" "$target_box"
agent-browser wait 800

agent-browser wait 2000
agent-browser record stop
{ echo '['; paste -sd , "$steps"; echo ']'; } >"$run_dir/new-project.timeline.json"
```

Each take runs in a session of its own, because `--args`, `--init-script`, and `--state` apply only at launch. Add the GPU flags to `--args`, comma-separated, when the rehearsal needed them. Set `--force-device-scale-factor` to the frame's DPR: `set viewport` only emulates the DPR inside the page, while the recording captures at the window's real scale, so without the flag the take comes out upscaled and soft. The cursor overlay draws nothing until the recording's first pointer event, so `mouse move` to the viewport's centre parks it there for the opening hold. Set `glide`'s `--steps` to the frame's fps × 0.7, one movement per frame of the glide.

The **step timeline**, `<flow-slug>.timeline.json`, lets an editor cut to each step. Every step logs its `action` (click, type, hover, or scroll) and, in seconds from `record start`, `start`, before the cursor moves; `acted`, once the click lands or the last key is typed; and `settled`, once its settle condition holds. Its `box` is the target's bounding box in the viewport's CSS pixels, read before the step acts.

Pacing:

- Hold the start screen 1.5 s.
- After each step, wait for its settle condition, then dwell 800 ms.
- Hold the payoff screen 2 s.

Done when every rehearsed step is in the script as its take command, with its settle condition, its timeline entry, and its dwell.

## 3. Shoot

Run the script, then read `<flow-slug>.contact-sheet.png`, saved beside the video. It keeps only frames where much of the screen changed, so a small settle like a toast or a typed value may not appear. Video playing in the page floods it with near-identical frames; check such a take from frames pulled with ffmpeg at each step's `settled` time instead.

Then read each click and hover step's glide in the timeline, `acted` minus `start`. Past 1.5 s, the browser fell behind the recording and the cursor stutters: shoot again, and when it happens twice, keep the take and name its slow steps in the return. When the script fails or the contact sheet shows a wrong screen, undo what the take created, fix the step, and shoot again from the top. When `record stop` reports that the encoder or contact sheet analyser fell behind, shoot again; when it fails twice, set the flow aside with the error, since the frame is more than this machine can encode.

When the brief asks for GIFs, convert the video to a GIF beside it, scaled to the viewport's CSS width:

```bash
ffmpeg -i new-project.mp4 -vf "fps=15,scale=1440:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" new-project.gif
```

Done when every rehearsed flow has a take: its script exits 0, its timeline holds an entry per step, its glides are inside 1.5 s or shot twice, its contact sheet shows only screens the rehearsal saw and ends on the payoff screen, with no devtools, and its GIF exists when the brief asked for one.

## Return

For each take: the video's absolute path, duration, and size; the step timeline's absolute path; the GIF's absolute path and size, when GIFs were asked for; and the contact sheet's absolute path. Say whether Chrome painted on a GPU, and name any take kept with slow glides. For each flow set aside: what it needs, and what you tried.
