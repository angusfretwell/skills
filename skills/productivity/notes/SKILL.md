---
name: notes
description: The user's own notes. Use to find or read something they wrote, or when they ask you to write, file or delete a note.
---

The notes are an Obsidian vault. Your instructions say where it is: a directory, or the MCP tools that reach it. If they don't, ask the user.

- `Scratch/`: unsorted notes, and daily notes, which are named `YYYY-MM-DD.md`.
- `Projects/`, `Areas/`, `Resources/`, `Archives/`: filed notes, by PARA.
- `Templates/`: starting points for new notes.
- `Attachments/`: files that notes embed.
- `.trash/`: deleted notes.

Read anything here. Change notes only when the user asks you to in this session: you may then create, edit, file and archive them. Anything you want to record on your own initiative goes in the wiki, through `/wiki`.

## Filing

A project or area is a single loose note in `Projects/` or `Areas/`. Give it a folder only when it is broad enough to expect several notes, like an employer, or when the user asks for one.

- If the folder has a main note, name it after the folder (`Projects/<name>/<name>.md`), so existing links keep working.
- Keep folders one level deep: put notes in them, not more folders.

## Deleting

Delete a note only by moving it to `.trash/`. The Obsidian MCP server's `delete_note` does that when you pass `trashMode: "local"`; without it, the note is deleted permanently.
