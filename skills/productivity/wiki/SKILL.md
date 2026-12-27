---
name: wiki
description: The agent wiki, a shared memory of the user's projects, people and past decisions. Use to look up context, to capture something durable you learned (a decision, a gotcha, a correction from the user), or to ingest or lint the wiki.
---

The **wiki** is a folder of interlinked markdown pages, shared by every agent that works for the user. Knowledge that lives only in your context is lost when the session ends; the wiki is how it reaches the next one.

Your instructions say where it is: a directory, or the MCP tools that reach it. If they don't, agree a location with the user before the first write. Paths here are relative to its root.

- `index.md`: every page, with a link and a one-line summary, grouped by type.
- `Pages/`: the pages, in one flat folder. Each covers one thing, such as a project, a person, a decision or a recurring problem, and links to related pages.
- `Inbox/`: captures waiting to be ingested.
- `Raw/`: captures once ingested, never edited. Their images are in `Raw/Assets/`.
- `log.md`: one line per ingest or lint.

Sources that live elsewhere (issues, PRs, notes, transcripts) are never copied in or edited. Pages cite them.

Read [`references/pages.md`](references/pages.md) before you edit a page: it covers what earns a page, the types and the format.

Keep secrets (passwords, tokens, keys, codes) out of every file here. Nothing else is off limits, personal details included.

## Operations

Four operations keep the wiki alive. In an ordinary session you only query and capture.

### Query

Before a decision, and before briefing a subagent, read `index.md` and the pages it points to. Cite those pages in your answer. If the answer you build is worth keeping, capture it and say so in your reply.

In a repo, find the page whose `repos` frontmatter lists it. Over MCP, search the frontmatter for `<owner>/<repo>`. In a shell, run this from the wiki's root:

```bash
grep -liE '^repos:.*<owner>/<repo>[],]' Pages/*.md
```

Pages are history, so check the code or the tracker before you rely on a claim that may have changed. Use `Raw/` only to check where a claim came from.

### Capture

When you learn something durable (a decision, a user correction, a subagent's finding), write one short file, `Inbox/YYYY-MM-DD-<short-title>.md`, then go back to your task and leave the pages to ingest. Ingest won't have your session, so make the file stand alone, and say where the fact came from.

If a system of record (the implementation, an ADR, a PR, an issue) already holds a decision, capture it only when it is big enough to shape the project, and then briefly, with a link to the record.

### Ingest

Turn `Inbox/` and changed notes into pages, updating every page a source touches and the index, not only a new page. It runs nightly or when the user asks, and needs a shell where both the wiki and the notes are directories. Follow [`references/ingest.md`](references/ingest.md).

### Lint

Look for contradictions, orphan pages, missing links and claims newer sources have overtaken. It runs weekly or when the user asks. Follow [`references/lint.md`](references/lint.md).

## Write history, not the present

The wiki is a historical record. It never claims to describe how things are now, because it cannot keep up with the code.

- Date every claim: "On 2026-10-13, the user decided..."
- When a claim concerns code, cite the commit it was true at, with its repo: "As of `owner/repo@abc1234`, the importer retries twice."
- Write every claim about code with a date or commit beside it, never a bare "currently", "now" or "is".
- When something changes, add a new dated claim and mark the old one superseded. Leave the old one as written.
