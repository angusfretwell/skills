// review-pr: reviews a pull request with you, then posts the review to GitHub.
import {
  addressOf,
  brief,
  codeReviewBrief,
  data,
  Finding,
  gh,
  ghJson,
  git,
  inside,
  Model,
  Pass,
  PATIENCE,
  READ_ONLY,
  RETRY,
  RETURN_FINDINGS,
  reviewThreads,
  run as command,
  sections,
  specReviewBrief,
  Thread,
  where,
} from "./lib/shared.ts";

const { workflow, step, agent, ask, stop, title, subject } = T3;

const PASSES = ["code-review", "spec-review", "qa"];

const ReviewInput = Schema.Struct({
  /** The pull request's URL. */
  pr: Schema.String,
  /** The folder T3 Code has the project registered at. */
  project: Schema.String,
  /** The passes to run, in place of the ones the workflow would choose. */
  passes: Schema.optional(Schema.Array(Schema.Literals(PASSES))),
  /** Your own findings, as `file:line` and a rough remark each. */
  notes: Schema.optional(Schema.Array(Schema.String)),
  model: Schema.optional(Model),
});

const Mode = Schema.Literals(["REQUEST_CHANGES", "COMMENT", "APPROVE"]);
const MODE_NAMES = { REQUEST_CHANGES: "request changes", COMMENT: "comment", APPROVE: "approve" };

const DISPOSITIONS = ["blocker", "question", "nit", "drop"];
const Disposition = Schema.Literals(DISPOSITIONS);

const Item = Schema.Struct({
  id: Schema.Number,
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
  claim: Schema.String,
  why: Schema.String,
  disposition: Disposition,
  note: Schema.Boolean,
  evidence: Schema.NullOr(Schema.String),
  raisedBy: Schema.NullOr(Schema.String),
  /** What the user said about it, for whoever writes the comment. */
  remark: Schema.NullOr(Schema.String),
});
type Item = typeof Item.Type;

const PENDING = `query($owner: String!, $repo: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviews(states: PENDING, first: 1) {
        nodes { databaseId body comments(first: 100) { nodes { path line body } } }
      }
    }
  }
}`;

/** One hunk of the diff, as the line ranges GitHub accepts comments in. */
const Hunk = Schema.Struct({
  path: Schema.String,
  left: Schema.Array(Schema.Number),
  right: Schema.Array(Schema.Number),
});

const hunksIn = (diff: string) => {
  const hunks: Array<typeof Hunk.Type> = [];
  let path = "";
  // Only a file's header says its paths, since a changed line can look like one.
  let header = false;
  let remaining = 0;
  for (const line of diff.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (remaining > 0) {
      if (line.startsWith("\\")) continue;
      remaining -= line.startsWith("+") || line.startsWith("-") ? 1 : 2;
    } else if (hunk !== null) {
      const [left, leftLines, right, rightLines] = [1, 2, 3, 4].map((n) => Number(hunk[n] ?? 1));
      hunks.push({
        path,
        left: [left, left + leftLines - 1],
        right: [right, right + rightLines - 1],
      });
      remaining = leftLines + rightLines;
      header = false;
    } else if (line.startsWith("diff --git ")) {
      header = true;
    } else if (header && /^(---|\+\+\+) [ab]\//.test(line)) {
      // A deleted file has no `+++ b/` line, so its old path stands.
      path = line.slice(6).replace(/\t$/, "");
    }
  }
  return hunks;
};

const Comment = Schema.Struct({
  finding: Schema.Number,
  path: Schema.NullOr(Schema.String),
  startLine: Schema.NullOr(Schema.Number),
  line: Schema.NullOr(Schema.Number),
  side: Schema.Literals(["LEFT", "RIGHT"]),
  body: Schema.String,
});
type Comment = typeof Comment.Type;
const Comments = Schema.Struct({ comments: Schema.Array(Comment) });

/** Why GitHub would refuse a comment, or undefined when it would take it. */
const misanchored = (comment: Comment, hunks: ReadonlyArray<typeof Hunk.Type>) => {
  const { path, line, side, body } = comment;
  const suggests = body.includes("```suggestion");
  if (path === null || line === null) {
    return suggests ? "a suggestion needs the lines it replaces" : undefined;
  }
  if (suggests && side === "LEFT") return "a suggestion can't replace a deleted line";
  const first = comment.startLine ?? line;
  if (first > line) return "its startLine comes after its line";
  const fits = hunks.some((hunk) => {
    const [from, to] = side === "LEFT" ? hunk.left : hunk.right;
    return hunk.path === path && from <= first && line <= to;
  });
  return fits ? undefined : `${path}:${first}-${line} (${side}) is not inside one of the diff's hunks`;
};

const shapes = `When a point is about logic, flow, or structure, a shape stands in for prose: the comment's sentence captions it, and the shape carries the rest. Pick from:

- A simple fix, complete as written and confined to lines inside the diff's hunks: a GitHub \`suggestion\` block the author applies in one click.
- Logic or an algorithm: pseudocode in a \`text\` block.
- Runtime control flow: a call tree in a \`text\` block, callees indented under callers.
- UI structure: a component tree in a \`text\` block, with the state and module boundaries that matter.
- File responsibility: a shallow file tree, with a short comment on each directory.
- Component interaction or data flow: a Mermaid diagram.
- A change to a shape that already exists: a \`diff\` block of that shape.
- The whole block, when most of it would change, when omitted context would hide ownership or order, or when the author needs a copyable target.`;

const triageRules = `Merge findings that make the same claim into one entry that lists every number it covers. Every finding belongs to exactly one entry. Compare each with the existing review threads, and name in \`raisedBy\` who already raised one that repeats a thread.

Then judge each on its face, from what it claims and what you already know, and give it a disposition:

- **blocker**: would do harm on merge: a bug, a missed requirement, a risk to data.
- **question**: a suspected problem the code can't settle; it goes in the review as a question.
- **nit**: valid but optional; the author can take it or leave it.
- **drop**: invalid, already raised, or not worth the author's time.

A finding whose source is \`note\` is the user's own: triage it like any other, but never drop it. Set \`investigate\` on an entry that can't be placed without reading the code, and give it your best guess for now. Order the blockers by harm on merge, worst first. Open a missed requirement's claim with **Spec:**, phrase a **question**'s claim as its question, and end a **drop**'s claim with why it drops.`;

const HEADINGS = { blocker: "Blockers", question: "Questions", nit: "Nits", drop: "Drops" };

const triageText = (items: ReadonlyArray<Item>) =>
  sections(
    DISPOSITIONS.map((disposition) => {
      const under = items.filter((item) => item.disposition === disposition);
      return [
        `### ${HEADINGS[disposition]} (${under.length})`,
        under.flatMap((item) => [
          [
            `- **${item.id}.** ${where(item)}`,
            item.note && "**Your note:**",
            item.claim,
            item.raisedBy !== null && `(raised by ${item.raisedBy})`,
          ]
            .filter(Boolean)
            .join(" "),
          ...(item.evidence === null ? [] : [`  _Investigated: ${item.evidence}_`]),
        ]),
      ] as const;
    }),
  );

const commentText = (comments: ReadonlyArray<Comment>) =>
  comments
    .map((comment) => {
      const start = comment.startLine === null ? "" : `${comment.startLine}-`;
      const at =
        comment.path === null || comment.line === null
          ? "In the review's body"
          : `\`${comment.path}:${start}${comment.line}\``;
      return `**${comment.finding}.** ${at}\n\n${comment.body}`;
    })
    .join("\n\n---\n\n");

workflow(
  "review-pr",
  {
    version: 1,
    payload: ReviewInput,
    returns: Schema.Struct({ url: Schema.String, mode: Mode, pending: Schema.Boolean }),
    asks: { passes: "Which passes to run", triage: "Triage to read", comments: "Comments to read" },
  },
  Effect.fn(function* (input) {
    const { project } = input;
    const { owner, repo, number } = yield* step(
      "address",
      {
        returns: Schema.Struct({
          owner: Schema.String,
          repo: Schema.String,
          number: Schema.Number,
        }),
      },
      Effect.try({ try: () => addressOf(input.pr), catch: (error) => error }),
    );
    yield* subject(input.pr);

    // ---- The pull request ----

    const pr = yield* step(
      "pull-request",
      {
        returns: Schema.Struct({
          title: Schema.String,
          body: Schema.String,
          url: Schema.String,
          own: Schema.Boolean,
          head: Schema.String,
          base: Schema.String,
          hunks: Schema.Array(Hunk),
          threads: Schema.Array(Thread),
          pending: Schema.NullOr(
            Schema.Struct({ id: Schema.Number, notes: Schema.Array(Finding) }),
          ),
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const fields = "title,body,url,author,headRefOid,baseRefName";
        const view = yield* ghJson(project, "pr", "view", input.pr, "--json", fields);
        const { data: mine } = yield* ghJson(
          project,
          ...["api", "graphql", "-f", `query=${PENDING}`, "-f", `owner=${owner}`],
          ...["-f", `repo=${repo}`, "-F", `number=${number}`],
        );
        const pending = mine.repository.pullRequest.reviews.nodes[0];
        const head = view.headRefOid;
        yield* git(
          project,
          ...["fetch", "--quiet", "origin", view.baseRefName, `pull/${number}/head`],
        );
        const base = yield* git(project, "merge-base", `origin/${view.baseRefName}`, head);
        const diff = yield* git(
          project,
          ...["-c", "core.quotepath=off", "diff", "--no-color", "--no-ext-diff", "--unified=3"],
          ...["-M", "--src-prefix=a/", "--dst-prefix=b/", base, head],
        );
        return {
          title: view.title,
          body: view.body,
          url: view.url,
          own: view.author.login === mine.viewer.login,
          head,
          base,
          hunks: hunksIn(diff),
          threads: yield* reviewThreads(project, input.pr),
          pending:
            pending === undefined
              ? null
              : {
                  id: pending.databaseId,
                  notes: [
                    ...(pending.body.trim() === ""
                      ? []
                      : [{ file: null, line: null, claim: pending.body, why: "" }]),
                    ...pending.comments.nodes.map((comment) => ({
                      file: comment.path,
                      line: comment.line,
                      claim: comment.body,
                      why: "",
                    })),
                  ],
                },
        };
      }),
    );
    yield* title(`Review #${number} ${pr.title}`);
    const about = `The pull request is ${pr.url}, "${pr.title}". Its commits are \`${pr.base}..${pr.head}\`.`;

    // ---- The passes ----

    const scope = yield* agent("scope", {
      project,
      workspace: { type: "worktree", baseRef: pr.head },
      ...(input.model === undefined ? {} : { model: input.model }),
      ...PATIENCE,
      brief: brief(
        `${about} Your worktree is checked out at its head, for every later agent of this review to read. Leave its files and HEAD as they are.`,
        "Return the absolute path of your worktree in `checkout`. Then say in `qa` whether to test the change in a browser: `yes` when the app is browser-driven and the diff touches something a user sees, `no` when either is false, and `unsure` when the code can't settle it. Give the reason in one line.",
      ),
      returns: Schema.Struct({
        checkout: Schema.String,
        qa: Schema.Literals(["yes", "no", "unsure"]),
        reason: Schema.String,
      }),
    });
    const checkout = yield* step(
      "checkout",
      { returns: Schema.String, retry: RETRY },
      Effect.gen(function* () {
        const root = yield* git(scope.value.checkout, "rev-parse", "--show-toplevel");
        const head = yield* git(root, "rev-parse", "HEAD");
        if (head === pr.head) return root;
        return yield* Effect.fail(new Error(`${root} is at ${head}, not the PR's head ${pr.head}.`));
      }),
    );
    const place = { project, checkout, model: input.model };

    let passes = input.passes;
    if (passes === undefined) {
      let qa = scope.value.qa === "yes";
      if (scope.value.qa === "unsure") {
        const answer = yield* ask("qa", {
          kind: "passes",
          title: `Test #${number} in a browser too?`,
          data: { body: scope.value.reason },
          choices: ["yes", "no"],
        });
        qa = Option.isSome(answer) && answer.value.choice === "yes";
      }
      passes = PASSES.filter((pass) => pass !== "qa" || qa);
    }
    const tasks = {
      "code-review": codeReviewBrief("high", pr.base, pr.head),
      "spec-review": specReviewBrief(pr.base, pr.head),
      qa: `Invoke \`/qa\` on that range. Give each failure as a repro in \`why\`: steps to reproduce, then expected against actual.`,
    };
    const results = yield* Effect.all(
      passes.map((pass) =>
        agent(`pass-${pass}`, {
          ...inside(place),
          brief: brief(
            `${about} It is checked out at \`${checkout}\`. Run every command there.`,
            READ_ONLY,
            tasks[pass],
            RETURN_FINDINGS,
          ),
          returns: Pass,
        }),
      ),
      { concurrency: "unbounded" },
    );
    const notRun = passes.flatMap((pass, index) =>
      results[index].value.ran ? [] : [`${pass} did not run: ${results[index].value.note}`],
    );

    // ---- Triage ----

    const found = [
      ...(pr.pending?.notes ?? []).map((note) => ({ source: "note", ...note })),
      ...(input.notes ?? []).map((claim) => ({
        ...{ source: "note", file: null, line: null, claim, why: "" },
      })),
      ...passes.flatMap((pass, index) =>
        results[index].value.findings.map((finding) => ({ source: pass, ...finding })),
      ),
    ].map((finding, index) => ({ number: index + 1, ...finding }));
    const Triage = Schema.Struct({
      entries: Schema.Array(
        Schema.Struct({
          findings: Schema.Array(Schema.Number),
          ...Finding.fields,
          disposition: Disposition,
          raisedBy: Schema.NullOr(Schema.String),
          investigate: Schema.Boolean,
        }),
      ),
    });
    let entries: ReadonlyArray<(typeof Triage.Type)["entries"][number]> = [];
    if (found.length > 0) {
      const triage = yield* agent("triage", {
        ...inside(place),
        brief: brief(
          `${about} Triage what its reviewers found. Change nothing.`,
          triageRules,
          data("The findings", found),
          data("The existing review threads", pr.threads),
        ),
        returns: Triage,
      });
      const unplaced = (placed: typeof entries) =>
        found.filter((finding) => !placed.some((entry) => entry.findings.includes(finding.number)));
      entries = triage.value.entries;
      if (unplaced(entries).length > 0) {
        const again = yield* agent("triage-again", {
          thread: triage.thread,
          brief: `No entry covers these findings: ${unplaced(entries)
            .map((finding) => finding.number)
            .join(", ")}. Return the whole list of entries again, with every finding in exactly one.`,
          returns: Triage,
          ...PATIENCE,
        });
        entries = again.value.entries;
      }
      entries = [
        ...entries,
        ...unplaced(entries).map(({ number: covered, source, ...finding }) => ({
          ...finding,
          findings: [covered],
          disposition: "question" as const,
          raisedBy: null,
          investigate: true,
        })),
      ];
    }

    const investigated = yield* Effect.all(
      entries.map((entry, index) =>
        entry.investigate
          ? agent(`investigate-${index + 1}`, {
              ...inside(place),
              brief: brief(
                `${about} It is checked out at \`${checkout}\`.`,
                READ_ONLY,
                data("Read the code and settle whether this finding holds", {
                  ...{ file: entry.file, line: entry.line, claim: entry.claim, why: entry.why },
                }),
                "Return the evidence in one line. When it holds, say whether it is a `blocker` (would do harm on merge) or a `nit` (valid but optional).",
              ),
              returns: Schema.Struct({
                holds: Schema.Literals(["yes", "no", "inconclusive"]),
                weight: Schema.Literals(["blocker", "nit"]),
                evidence: Schema.String,
              }),
            })
          : Effect.succeed(undefined),
      ),
      { concurrency: 4 },
    );
    /** A note is the user's own, so it is never dropped. */
    const keepNote = (disposition: string, note: boolean) =>
      note && disposition === "drop" ? "nit" : disposition;
    let items: ReadonlyArray<Item> = entries
      .map((entry, index) => {
        const result = investigated[index]?.value;
        const note = found.some(
          (finding) => finding.source === "note" && entry.findings.includes(finding.number),
        );
        const placed =
          result === undefined
            ? entry.disposition
            : { yes: result.weight, no: "drop", inconclusive: "question" }[result.holds];
        return {
          file: entry.file,
          line: entry.line,
          claim: entry.claim,
          why: entry.why,
          disposition: keepNote(placed, note),
          note,
          evidence: result?.evidence ?? null,
          raisedBy: entry.raisedBy,
          remark: null,
        };
      })
      .sort(
        (left, right) =>
          DISPOSITIONS.indexOf(left.disposition) - DISPOSITIONS.indexOf(right.disposition),
      )
      .map((item, index) => ({ id: index + 1, ...item }));
    const checked = investigated.filter((result) => result !== undefined).length;

    // ---- Agree the triage and the comments with the user ----

    let chosenMode: typeof Mode.Type | null = null;
    const modeNow = (): typeof Mode.Type => {
      // GitHub offers only a comment on your own pull request.
      if (pr.own) return "COMMENT";
      if (chosenMode !== null) return chosenMode;
      const has = (disposition: string) => items.some((item) => item.disposition === disposition);
      return has("blocker") ? "REQUEST_CHANGES" : has("question") ? "COMMENT" : "APPROVE";
    };
    let changed = "";

    const revise = Effect.fn(function* (name: string, words: string) {
      const revised = yield* agent(name, {
        ...inside(place),
        brief: brief(
          `${about} Apply what its reviewer said to the triage of its findings. Change nothing in the checkout.`,
          `The reviewer said:\n\n${words}`,
          data("The triage", items),
          `The review's mode is ${modeNow()}.`,
          "Return only the findings that change, each whole, and keep its `id`. A new note from the reviewer gets a null `id`. `remark` takes anything the reviewer wants its comment to say. Set `mode` only when the reviewer asked for one, else null. When they asked for an explanation, give it in `reply`; otherwise say there what changed.",
        ),
        returns: Schema.Struct({
          findings: Schema.Array(
            Schema.Struct({
              ...{ id: Schema.NullOr(Schema.Number), ...Finding.fields },
              ...{ disposition: Disposition, remark: Schema.NullOr(Schema.String) },
            }),
          ),
          mode: Schema.NullOr(Mode),
          reply: Schema.String,
        }),
      });
      const { findings, mode, reply } = revised.value;
      items = items.map((item) => {
        const { id, ...change } = findings.find((finding) => finding.id === item.id) ?? { id: 0 };
        return { ...item, ...change };
      });
      const added = findings.filter(({ id }) => !items.some((item) => item.id === id));
      items = [
        ...items,
        ...added.map((finding, index) => ({
          ...finding,
          id: items.length + index + 1,
          note: true,
          evidence: null,
          raisedBy: null,
        })),
      ];
      if (mode !== null) chosenMode = mode;
      changed = reply;
    });

    let written: { comments: ReadonlyArray<Comment>; thread: unknown } | undefined;
    /** Has the comments written, or edited to `words`, until GitHub would take every one. */
    const write = Effect.fn(function* (name: string, words?: string) {
      const kept = items.filter((item) => item.disposition !== "drop");
      if (kept.length === 0) {
        written = { comments: [], thread: undefined };
        return;
      }
      const task =
        words !== undefined && written?.thread !== undefined
          ? {
              thread: written.thread,
              brief: `The reviewer said this about the comments:\n\n${words}\n\nReturn every comment again with that applied.`,
              ...PATIENCE,
            }
          : {
              ...inside(place),
              brief: brief(
                `${about} It is checked out at \`${checkout}\`. Write its review comments, one for each finding below, from the code. Change nothing.`,
                READ_ONLY,
                data("The findings", kept),
                `Load \`/humanize\`, which governs every comment. Write as the user, a teammate talking to the author. Show, don't tell:

- When the fix replaces lines inside the diff's hunks, the comment is a \`suggestion\` block over those lines with a one-sentence caption.
- When the point is about logic, flow, or structure, pick its shape and caption it.
- Otherwise, write one or two sentences: the problem, then the fix. Add why it matters only when the author couldn't infer it.
- Phrase a **question** as the question the user wants answered.
- Open a **nit** with \`Nit:\`.
- Give a QA failure as its repro.
- Follow a finding's \`remark\`.

Then edit each comment against \`/humanize\`: cut every sentence the shape already shows or the author would infer.`,
                shapes,
                `Anchor each comment on the line that owns it: the line where the cause sits. GitHub accepts anchors only inside the diff's hunks (\`git diff ${pr.base} ${pr.head}\`), so when the cause sits outside them, anchor on the changed line that brings it into play. Anchor a \`suggestion\` on the lines it replaces, from \`startLine\` to \`line\` when it spans several. \`side\` is \`RIGHT\`, or \`LEFT\` on a line the PR deletes. A comment with no owning line in the hunks goes in the review's body: give it a null \`path\` and \`line\`.`,
              ),
            };
      let result = yield* agent(name, { ...task, returns: Comments });
      const problemsIn = (comments: ReadonlyArray<Comment>) => [
        ...comments.flatMap((comment) => {
          const problem = misanchored(comment, pr.hunks);
          return problem === undefined ? [] : [`Finding ${comment.finding}: ${problem}.`];
        }),
        ...kept
          .filter((item) => !comments.some((comment) => comment.finding === item.id))
          .map((item) => `Finding ${item.id} has no comment.`),
      ];
      const problems = problemsIn(result.value.comments);
      if (problems.length > 0) {
        result = yield* agent(`${name}-again`, {
          thread: result.thread,
          brief: `GitHub would refuse some of these comments, or some are missing:\n\n${problems.join("\n")}\n\nReturn every comment again with those put right.`,
          returns: Comments,
          ...PATIENCE,
        });
      }
      written = {
        thread: result.thread,
        // One that still can't be anchored goes in the body, with where it belongs.
        comments: result.value.comments.map((comment) =>
          misanchored(comment, pr.hunks) === undefined
            ? comment
            : {
                ...comment,
                path: null,
                startLine: null,
                line: null,
                body: [
                  comment.path !== null && `\`${comment.path}:${comment.line}\``,
                  comment.body.replaceAll("```suggestion", "```"),
                ]
                  .filter(Boolean)
                  .join("\n\n"),
              },
        ),
      };
    });

    let pending: boolean | undefined;
    for (let turn = 1; pending === undefined; turn++) {
      const submit = `submit as ${MODE_NAMES[modeNow()]}`;
      const empty = items.every((item) => item.disposition === "drop");
      const post = [
        { value: "post as pending", description: "Read it on GitHub, then submit it there." },
        { value: submit, description: "Read the comments here first, then post it submitted." },
      ];
      const answer = yield* ask(`triage-${turn}`, {
        kind: "triage",
        title: `Post the review of #${number} ${pr.title}?`,
        links: [{ label: `#${number}`, url: pr.url }],
        data: {
          body: [
            changed,
            `Reviewed with ${passes.join(", ")}. ${items.length} finding${items.length === 1 ? "" : "s"}; ${checked} investigated before sorting.`,
            ...notRun,
            triageText(items),
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
        choices: [
          ...(empty ? post.toReversed() : post),
          {
            value: "interview me",
            description: "One question per finding. Name some by number, or leave it blank for all.",
          },
          {
            value: "change something",
            requireReason: true,
            description: "Move findings, add notes, change the mode, or ask about one.",
          },
        ],
      });
      changed = "";
      if (Option.isNone(answer)) return yield* stop("the review's question was withdrawn");
      const { choice, reason = "" } = answer.value;

      if (choice === "interview me") {
        const named = (reason.match(/\d+/g) ?? []).map(Number);
        const picked = items.filter((item) => named.length === 0 || named.includes(item.id));
        const answers = yield* Effect.all(
          picked.map((item) =>
            ask(`interview-${turn}-${item.id}`, {
              kind: "triage",
              title: `${item.id}. ${item.claim}`,
              data: { body: [where(item), item.why, item.evidence].filter(Boolean).join("\n\n") },
              choices: [
                item.disposition,
                ...DISPOSITIONS.filter((disposition) => disposition !== item.disposition),
              ],
            }),
          ),
          { concurrency: 4 },
        );
        items = items.map((item) => {
          const index = picked.indexOf(item);
          if (index === -1) return item;
          const said = Option.getOrUndefined(answers[index]);
          if (said === undefined) return item;
          return { ...item, disposition: said.choice, remark: said.reason ?? item.remark };
        });
        written = undefined;
        continue;
      }
      // Words typed next to "post" are changes to make before posting.
      if (choice === "change something" || reason.trim() !== "") {
        yield* revise(`revise-${turn}`, reason);
        written = undefined;
        continue;
      }

      if (written === undefined) yield* write(`comments-${turn}`);
      if (choice === "post as pending") {
        pending = true;
        continue;
      }
      for (let edit = 1; pending === undefined; edit++) {
        const confirmed = yield* ask(`confirm-${turn}-${edit}`, {
          kind: "comments",
          title: `Submit the review of #${number} as ${MODE_NAMES[modeNow()]}?`,
          links: [{ label: `#${number}`, url: pr.url }],
          data: { body: commentText(written.comments) || "The review holds no comments." },
          choices: [
            submit,
            "post as pending",
            { value: "edit the comments", requireReason: true, description: "Say what to change." },
          ],
        });
        if (Option.isNone(confirmed)) return yield* stop("the review's question was withdrawn");
        const said = confirmed.value;
        const words = said.reason?.trim() ?? "";
        if (words !== "" && written.comments.length > 0) {
          yield* write(`comments-${turn}-${edit}`, words);
        } else if (said.choice !== "edit the comments") {
          pending = said.choice === "post as pending";
        }
      }
    }

    // ---- Post ----

    const { comments } = written;
    const mode = modeNow();
    const anchored = comments.filter(({ path, line }) => path !== null && line !== null);
    const body = comments
      .filter((comment) => !anchored.includes(comment))
      .map((comment) => comment.body)
      .join("\n\n");
    if (comments.length === 0 && (pending || mode !== "APPROVE")) {
      return yield* stop("the review holds nothing to post");
    }

    const reviews = `repos/${owner}/${repo}/pulls/${number}/reviews`;
    if (pr.pending !== null) {
      // GitHub allows one pending review each. Its comments live on here, as notes.
      const { id } = pr.pending;
      yield* step(
        "replace-pending",
        { returns: Schema.Void },
        gh(project, "api", "-X", "DELETE", `${reviews}/${id}`).pipe(
          Effect.catch((error) =>
            error.message.includes("404") ? Effect.void : Effect.fail(error),
          ),
          Effect.asVoid,
        ),
      );
    }
    const url = yield* step(
      "post",
      { returns: Schema.String },
      command("gh", ["api", reviews, "--input", "-", "--jq", ".html_url"], {
        cwd: project,
        input: JSON.stringify({
          commit_id: pr.head,
          body,
          comments: anchored.map((comment) => ({
            path: comment.path,
            line: comment.line,
            side: comment.side,
            ...(comment.startLine === null || comment.startLine === comment.line
              ? {}
              : { start_line: comment.startLine, start_side: comment.side }),
            body: comment.body,
          })),
          ...(pending ? {} : { event: mode }),
        }),
      }),
    );
    return { url, mode, pending };
  }),
);
