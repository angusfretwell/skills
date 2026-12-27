# Ingest

Run this only in a shell where both the wiki and the notes are directories. Over MCP, leave captures in `Inbox/` for the nightly run.

Read [`pages.md`](pages.md) first, and follow it for every page you touch.

1. Note the start time in ISO 8601 with its offset, such as `2026-01-31T03:00:00+11:00`. Find the start time of the last ingest in `log.md`.

2. List the sources: every file in `Inbox/`, and every note changed since the last ingest, which this command finds:

   ```bash
   cd "<notes directory>"
   find . \( -path ./Archives -o -path './.*' \) -prune -o \
     -name '*.md' -newerct '<last start time>' -print
   ```

   Keep `-newerct`: it also finds notes that were edited on another device and synced here later. If `log.md` has no ingest yet, leave out `-newerct` and its time to list every note.

3. Work through the sources one at a time. Update every page a source affects, not only the most obvious one, and create the pages it calls for.
   - **Inbox file**: remove any secret it holds, move it to `Raw/` once its pages are updated, and cite it there.
   - **Note**: leave it unedited where it is. Cite it with a link and the date you read it, without copying its text: `[<title>](obsidian://open?vault=<notes vault name>&file=<URL-encoded path>) (read YYYY-MM-DD)`. Take the vault name from the note links already in `Pages/`; if there are none, ask the user.

4. Update `index.md` for every page you created, renamed or changed the subject of.

5. Add one line to `log.md`: the start time from step 1, `ingest`, and what changed. The next ingest looks for changes from that time.

The ingest is done when `Inbox/` is empty, every note on the list is either cited on a page or judged to hold nothing durable, and `log.md` has its line.
