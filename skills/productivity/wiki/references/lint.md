# Lint

Read [`pages.md`](pages.md) first, and follow it for every page you touch.

1. Read every page in `Pages/`, and list:
   - **Contradictions**: pages that disagree.
   - **Overtaken claims**: claims that a newer source or page has overtaken.
   - **Undated claims**: claims with no date or commit.
   - **In-flight work**: anything that belongs in the issue tracker or the user's notes.
   - **Orphans**: pages that no other page links to, or that `index.md` doesn't list.
   - **Missing links**: mentions of a page that don't link to it, and links to pages that don't exist.
   - **Moved notes**: `obsidian://` links whose file is no longer at that path in the notes vault.
   - **Open questions**: `> [!question]` callouts that the user or a newer source has since answered.

2. Fix the links and `index.md` yourself. Point a moved note's link at its new path, including one in `Archives/`. If the note is gone, remove the link.

3. When a source settles a contradiction, an overtaken claim or an open question, add the newer claim and mark the old one superseded. When nothing settles it, follow "Conflicts" in `pages.md`.

4. Date an undated claim from the source it cites, not from today. Remove in-flight work and answered callouts.

5. Add one line to `log.md`: the time, `lint`, and what you fixed and asked.

The lint is done when every page has been read, every problem on the list is either fixed or asked about, and `log.md` has its line.
