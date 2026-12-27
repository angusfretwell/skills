---
name: wiki
description: The agent wiki, a shared memory of the user's projects, people and past decisions. Use to look up context before a decision, to capture something durable you learned (a decision, a gotcha, a correction from the user), or to ingest or lint the wiki.
---

The **wiki** is a folder of interlinked markdown pages, shared by every agent that works for the user. Knowledge that lives only in your context is lost when the session ends; the wiki is how it reaches the next one.

Your instructions say where it is: a directory, or the MCP tools that reach it. If they don't, ask the user. Paths here are relative to its root.

- `index.md`: every page, with a link and a one-line summary.
- `Pages/`: the pages, in one flat folder. Read [`references/pages.md`](references/pages.md) before you edit one.
- `Inbox/`: captures waiting to be ingested.
- `Raw/`: captures once ingested, kept as they were written. Their images are in `Raw/Assets/`.
- `log.md`: one line per ingest or lint.

## What belongs here

The wiki holds durable knowledge that no **system of record** (the code, an ADR, a PR, an issue) does: why something was chosen, who does what, how things connect.

- When a system of record holds something, leave it there and link to it. A decision big enough to shape the project also gets a line here: the choice, a short reason and the link.
- **In-flight work** (open PRs, next steps, bugs, checklists, who's waiting on what) belongs in the issue tracker or the user's notes.
- Keep secrets (passwords, tokens, keys, codes) out of every file. Nothing else is off limits, personal details included.

## Operations

In an ordinary session you only query and capture.

### Query

Before a decision, and before briefing a subagent, read `index.md` and the pages it points to. In a repo, also find the page whose `repos` frontmatter lists `<owner>/<repo>`. Cite the pages you used in your answer.

Pages are **history**: each claim was true on its date. Check the code or the tracker before you rely on one that may have changed.

If the answer you build is worth keeping, capture it and say so in your reply.

### Capture

When you learn something durable (a decision, a user correction, a subagent's finding), write one short file, `Inbox/YYYY-MM-DD-<short-title>.md`, then go back to your task and leave the pages to ingest.

Ingest won't have your session, so make the file stand alone. Say where each fact came from and when it was true: a date, or for code the commit (`owner/repo@abc1234`).

### Ingest

Turn `Inbox/` and changed notes into pages. It runs nightly or when the user asks, and needs a shell where both the wiki and the notes are directories. Follow [`references/ingest.md`](references/ingest.md).

### Lint

Repair the pages: contradictions, overtaken claims, orphans and broken links. It runs weekly or when the user asks. Follow [`references/lint.md`](references/lint.md).
