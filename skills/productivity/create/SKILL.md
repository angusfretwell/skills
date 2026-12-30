---
name: create
description: Make a finished media file with local tools. Use when asked for a PDF, Word document, slide deck, diagram, vector art, image cut-out, terminal recording, captions, voiceover, music, 3D render or model, or Godot scene.
argument-hint: "<what to make>"
---

You make a **piece**: a finished file, built from source you keep. Every piece goes through the **proof loop** in step 3 before the user sees it.

## 1. Brief

Settle what the piece is for, where it will be seen, its size or length, and its format. Take the colours, fonts and logo from the project it belongs to: its theme or design tokens, its font imports, its logo file. With no project to borrow from, go neutral: greys, one accent, one font. Ask only for what you can't find and can't sensibly choose.

Done when you can name the output file and its dimensions.

## 2. Route and build

A job with its own skill goes there, and that skill's own checks replace step 3:

| Job                                | Skill                      |
| ---------------------------------- | -------------------------- |
| Explainer video of a change        | `/record-explainer`        |
| Recording of a web app             | `/record-demo`             |
| Screenshot of a web page           | `/screenshot`              |
| Any other edited or animated video | `/remotion-best-practices` |

Otherwise pick the tool here:

| Job                                          | Tool                              | Reference                              |
| -------------------------------------------- | --------------------------------- | -------------------------------------- |
| PDF, report, invoice, one-pager              | Typst                             | [documents](references/documents.md)   |
| Word document, or converting between formats | Pandoc                            | [documents](references/documents.md)   |
| Slide deck to present from a browser or PDF  | Slidev                            | [documents](references/documents.md)   |
| Diagram                                      | HTML diagram kit, D2 or Mermaid   | [graphics](references/graphics.md)     |
| Icon, logo, vector art, SVG export           | Hand-written SVG, resvg, Inkscape | [graphics](references/graphics.md)     |
| Background removal                           | rembg                             | [graphics](references/graphics.md)     |
| Terminal recording                           | VHS                               | [recordings](references/recordings.md) |
| Captions, word timings, transcript           | WhisperX                          | [recordings](references/recordings.md) |
| Voiceover from a script                      | Drama3-small                      | [voiceover](references/voiceover.md)   |
| Music loop, bed or game soundtrack           | Strudel                           | [music](references/music.md)           |
| 3D render, animation or model                | Blender                           | [3d](references/3d.md)                 |
| Smaller 3D model for the web                 | glTF Transform                    | [3d](references/3d.md)                 |
| Accurate glass, lenses and light             | Mitsuba                           | [3d](references/3d.md)                 |
| Interactive 3D, or a game                    | Godot                             | [3d](references/3d.md)                 |

Read the reference before you build: it has a tested command for the tool, and the ways it fails without an error. When a command isn't found, or fails with "No version is set for shim", put `mise x <tool> --` in front of it.

Work in a new directory, and keep the source there. When the piece has more than a few words of copy, write them per `/humanize`.

Done when the piece renders without errors.

## 3. Proof loop

Render a **proof**, open it as an image, list what is wrong with it, fix the source, and render again. A clean exit code says nothing about how the piece looks.

Get the pictures to look at like this, and keep the slow ones cheap with few samples and a small frame:

- **Pages and stills**: two PNGs, one at the size the piece will be seen (96 ppi for a page) and one at 250 ppi or 2x for the details.
- **Video**: a contact sheet, then single frames around each cut and callout.

  ```bash
  ffmpeg -i piece.mp4 -vf "fps=1/2,scale=480:-1,tile=4x4" -frames:v 1 sheet.png
  ffmpeg -ss 12.4 -i piece.mp4 -frames:v 1 frame.png
  ```

- **3D**: the final camera, plus the object from the front, side and top.

Check each proof for:

- **Text**: all of it present, in the intended font, inside its box, and readable at the size it will be seen. That means at least 28 px on a 1080p frame, 12 px on a web page, and 8 pt in print, labels inside diagrams included.
- **Contrast**: 4.5:1 for text, and 3:1 for large text and for lines that carry meaning.
- **Composition**: one clear focal point, even spacing, edges aligned, nothing cropped or overlapping by accident.
- **Accuracy**: names, numbers and arrows match the source, and anything you assumed is marked for the user.
- **Pace**, for video: each line stays up long enough to read aloud, and nothing sits still for more than 3 seconds without a reason.
- **Sound**: you can't hear it, so measure it. Speech sits near -16 LUFS with peaks under -1 dBFS. Tell the user that nobody has listened to it.

  ```bash
  ffmpeg -hide_banner -nostats -i piece.mp4 -af ebur128=peak=true -f null -
  ```

Done when a fresh proof at final quality passes every check that applies to it.

## 4. Deliver

Reply with the piece shown inline where its format allows, its absolute path, dimensions or length, and size, and the path of its source. Name anything you couldn't check.
