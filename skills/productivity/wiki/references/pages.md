# Writing pages

"Write history, not the present" in `SKILL.md` applies to every page. The one or two sentences that open a page say what the thing is, and don't need a date.

## What earns a page

A page covers one thing that a future session will look up by name. Before creating one, search `index.md` for the thing under other names. A fact too small for a page goes on the page of whatever it's about.

The wiki holds what no system of record does: why something was chosen outside a repo or tracker, who does what, how things connect. When the code, an ADR, a PR or an issue already records something, link to it.

In-flight work stays where it's tracked: open PRs, next steps, bugs, checklists and who's waiting on what belong in the issue tracker or the user's notes.

## Types

| `type` | Covers | Usual sections |
| --- | --- | --- |
| `project` | Something being built or run, machines included | Context, Decisions, Ideas |
| `person` | Someone the user deals with | Role, Context |
| `organisation` | A company, group or party | <User's name>'s involvement, People, Projects |
| `concept` | A subject, tool or idea | Whatever fits |
| `process` | Something done repeatedly | Steps, Gotchas |
| `decision` | A choice that affects several pages | Decision, Reasons, Ruled out |
| `source` | An article, paper, talk or book worth summarising | Summary, Key claims, Bears on |
| `synthesis` | An answer, comparison or analysis drawn from several pages | Whatever fits |

Leave out a section with nothing in it. Captures and notes don't get a `source` page: the pages they feed cite them directly.

## Page format

```markdown
---
type: project
aliases: [New Storefront]
repos: [github.com/acme/storefront]
updated: 2026-12-28
---
One or two sentences saying what this is.
## Context
- 2026-12-23: The staging site is behind the company login. ([[Raw/2026-12-23-storefront-access|source]])
## Decisions
- 2026-12-23: Agents get the docs bundled in the repo, because the site is behind a login. ([#35](https://github.com/acme/storefront/pull/35))
- 2026-12-17: ~~Agents fetch the docs from the site.~~ Superseded 2026-12-23.
```

- Name the file with the page's readable title, `Storefront.md`, so `[[Storefront]]` resolves. Obsidian shows the filename as the title, so start with the summary rather than a `#` heading.
- `aliases` holds other names people use for it. `repos` is for projects with code, and is how a session finds the page for the repo it's in.
- `updated` is the date the page's content last changed.
- Link the first mention of anything that has a page.
- Put no blank lines between headings, paragraphs and lists. Tables and callouts need one before them.

## Decisions

A decision that a system of record already holds stays there. Only one big enough to shape the project gets a line here too, with the choice, a short reason and a link to the record.

A decision recorded nowhere else goes under `## Decisions` on the page it affects, newest first, as the date, the choice and the reason. When it affects several pages, it gets its own `decision` page, linked from each.

## Ideas

An idea stays while nothing else records it. Date it, and remove it once it's built, ticketed or turned down. If it was turned down for a reason worth keeping, that's a decision.

## Sources

Cite a claim when there is something worth opening: a PR, an ADR, a note, a URL or a file in `Raw/`. Put the citation on the claim itself. A page has no blanket source line, because claims added later would seem to come from it.

## Conflicts

When sources conflict about what a page should say and nothing else settles it, ask the user in the thread, and put a `> [!question]` callout on the page until it is settled.

## Size

When a page passes about 1,000 words, first remove what repeats another page or is now in a system of record. If it's still over, move its largest self-contained subject to a new page and link it.

## `index.md`

One heading per type, pages in alphabetical order, one line each: `- [[Storefront]]: Acme's online shop`.

## `log.md`

One line per operation, newest last: `- 2026-12-28T03:00:00+11:00 ingest: 4 captures, 2 notes; updated [[Storefront]], created [[Payments]]`.
