import {
  agent,
  codeReview,
  command,
  coversAll,
  data,
  Finding,
  gh,
  git,
  LEAVE,
  MERGE_FINDINGS,
  Model,
  paragraphs,
  QA,
  RETRY,
  reviewPass,
  sections,
  specReview,
  where,
} from "./lib/shared.ts";

const { workflow, step, ask, stop, title, subject, pullRequests } = T3;

const PASSES = ["code-review", "spec-review", "qa"] as const;
const MODES = { REQUEST_CHANGES: "request changes", COMMENT: "comment", APPROVE: "approve" };
const HEADINGS = { blocker: "Blockers", question: "Questions", nit: "Nits", drop: "Drops" };
const DISPOSITIONS = Object.keys(HEADINGS);

const Entry = Schema.Struct({
  ...Finding.fields,
  covers: Schema.Array(Schema.Number),
  disposition: Schema.Literals(DISPOSITIONS),
  evidence: Schema.NullOr(Schema.String),
  raisedBy: Schema.NullOr(Schema.String),
  note: Schema.Boolean,
}).check(
  Schema.makeFilter(
    ({ note, disposition }) =>
      !(note && disposition === "drop") || "a note is the user's own, so it can't be dropped",
  ),
);
type Entry = typeof Entry.Type;

const Triage = (found: ReadonlyArray<number>) =>
  Schema.Struct({
    entries: Schema.Array(Entry).check(coversAll(found)),
    mode: Schema.NullOr(Schema.Literals(Object.keys(MODES))),
    reply: Schema.String,
  });

const triageRules = `${MERGE_FINDINGS} Compare each with the PR's existing review threads, and name in \`raisedBy\` who already raised one that repeats a thread.

Judge each entry on its face, from what it claims and what you already know, and give it a \`disposition\`:

- **blocker**: would do harm on merge: a bug, a missed requirement, a risk to data.
- **question**: a suspected problem the code can't settle; it goes in the review as a question.
- **nit**: valid but optional; the author can take it or leave it.
- **drop**: invalid, already raised, or not worth the author's time.

When you can't place one without reading the code, have a fresh sub-agent investigate whether it holds, all of them in parallel, and put what each one found in \`evidence\`. An inconclusive investigation makes it a question.

A finding whose pass is \`note\` is the user's own: set \`note\` on its entry and never drop it. The user's pending review on this PR, if there is one, is notes too: add an entry for each of its comments, with \`covers\` empty.

Order blockers by harm on merge, worst first. Open a missed requirement's claim with **Spec:**, phrase a question's claim as its question, and end a drop's claim with why it drops. \`mode\` is null and \`reply\` is empty unless the user asks for a change.`;

const draftRules = `Write a comment for each finding that isn't a drop, from the code. Load \`/angus:humanize\`, which governs every one. Write as the user, a teammate talking to the author. Show, don't tell:

- When the fix replaces lines inside the diff's hunks, the comment is a \`suggestion\` block over those lines with a one-sentence caption.
- When the point is about logic, flow, or structure, a shape carries it and one sentence captions it: pseudocode, a call tree, a component tree or a file tree in a \`text\` block; a \`diff\` of a shape that already exists; or a Mermaid diagram for how components interact. Give the whole block when most of it would change or the author needs a copyable target.
- Otherwise, write one or two sentences: the problem, then the fix. Add why it matters only when the author couldn't infer it.
- Phrase a question as the question the user wants answered, open a nit with \`Nit:\`, and give a QA failure as its repro.

Then edit each comment against \`/angus:humanize\`: cut every sentence the shape already shows or the author would infer.

Anchor each comment on the line that owns it: the line where the cause sits. GitHub accepts anchors only inside the diff's hunks, so when the cause sits outside them, anchor on the changed line that brings it into play. Anchor a \`suggestion\` on the lines it replaces, from \`start_line\` to \`line\` when it spans several. \`side\` is \`RIGHT\`, or \`LEFT\` on a line the PR deletes. A comment with no owning line in the hunks goes in the review's body, which holds nothing else.`;

workflow(
  "review-pr",
  {
    version: 1,
    payload: Schema.Struct({
      pr: Schema.String,
      project: Schema.String,
      passes: Schema.optional(Schema.Array(Schema.Literals(PASSES))),
      notes: Schema.optional(Schema.Array(Schema.String)),
      model: Schema.optional(Model),
    }),
    returns: Schema.Struct({
      url: Schema.String,
      mode: Schema.Literals(Object.keys(MODES)),
      submitted: Schema.Boolean,
    }),
    asks: { review: "Reviews to submit" },
  },
  Effect.fn(function* (input) {
    const { project } = input;
    yield* subject(input.pr);

    // #region The pull request

    const pr = yield* step(
      "pull-request",
      {
        returns: Schema.Struct({
          name: Schema.String,
          state: Schema.String,
          api: Schema.String,
          own: Schema.Boolean,
          head: Schema.String,
          base: Schema.String,
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const now = yield* pullRequests.read({ project, url: input.pr });
        const viewer = yield* gh(project, "api", "user", "--jq", ".login");
        const headRef = `pull/${now.number}/head`;

        yield* git(project, "fetch", "--quiet", "origin", now.baseBranch, headRef);

        return {
          name: `#${now.number} ${now.title}`,
          state: now.state,
          api: `repos/${now.repository}/pulls/${now.number}/reviews`,
          own: now.author?.login === viewer,
          head: now.headSha,
          base: yield* git(project, "merge-base", `origin/${now.baseBranch}`, now.headSha),
        };
      }),
    );
    yield* title(`Review ${pr.name}`);
    if (pr.state !== "open") return yield* stop(`it is ${pr.state}, not open`);

    const links = [{ label: pr.name, url: input.pr }];

    // #endregion

    // #region The passes

    const reviewer = yield* agent("reviewer", {
      project,
      workspace: { type: "worktree", baseRef: pr.head },
      model: input.model,
      brief: paragraphs(
        `You are reviewing ${input.pr} for the user, who decides at the end whether to submit your review. Its commits are \`${pr.base}..${pr.head}\`, and your worktree is checked out at its head. Leave the worktree's files and HEAD as they are, because other agents read them too.`,
        "Read the PR's title, body, and every existing review thread. Return your worktree's root in `checkout`, and in `qa` whether a browser test applies: the app is browser-driven, and the diff touches something a user sees. When the code can't settle it, it applies.",
      ),
      returns: Schema.Struct({ checkout: Schema.String, qa: Schema.Boolean }),
    });

    const { checkout, qa } = reviewer.value;
    const place = { project, checkout, model: input.model };
    const range = { from: pr.base, to: pr.head };
    const tasks = {
      "code-review": codeReview("high", range),
      "spec-review": specReview(pr.base),
      qa: QA,
    };

    const passes = input.passes ?? PASSES.filter((pass) => pass !== "qa" || qa);
    const results = yield* Effect.all(
      passes.map((pass) => reviewPass(`pass-${pass}`, pass, place, range, tasks[pass])),
      { concurrency: "unbounded" },
    );

    // #endregion

    // #region Triage

    const found = [
      ...(input.notes ?? []).map((claim) => ({ pass: "note", claim })),
      ...results.flatMap(({ pass, findings }) => findings.map((finding) => ({ pass, ...finding }))),
    ].map((finding, index) => ({ number: index + 1, ...finding }));
    const triaged = Triage(found.map(({ number }) => number));

    const review = <A, I>(name: string, returns: Schema.Codec<A, I>, ...parts: Array<string>) =>
      agent(name, { thread: reviewer.thread, brief: paragraphs(...parts), returns });

    const inOrder = (entries: ReadonlyArray<Entry>) =>
      DISPOSITIONS.flatMap((kind) => entries.filter(({ disposition }) => disposition === kind));

    const first = yield* review(
      "triage",
      triaged,
      "Triage what the review's passes found. Change nothing.",
      triageRules,
      data("The findings", found),
    );
    let entries = inOrder(first.value.entries);
    let chosen = first.value.mode;
    let reply = first.value.reply;
    let redraft = true;

    const numbered = () => entries.map((entry, index) => ({ id: index + 1, ...entry }));
    const mode = () => {
      // GitHub offers only a comment on your own pull request.
      if (pr.own) return "COMMENT";

      if (chosen !== null) return chosen;

      const worst = entries[0]?.disposition;
      if (worst === "blocker") return "REQUEST_CHANGES";

      const partial = results.some(({ problem }) => problem !== null);
      return worst === "question" || partial ? "COMMENT" : "APPROVE";
    };
    const comments = () => entries.filter(({ disposition }) => disposition !== "drop").length;
    const triage = () =>
      paragraphs(
        reply,
        `Reviewed with ${passes.join(", ")}. ${entries.length} finding${entries.length === 1 ? "" : "s"}, so I'd **${MODES[mode()]}**.`,
        ...results.flatMap(({ pass, problem }) =>
          problem === null ? [] : [`${pass}: ${problem}`],
        ),
        sections(
          Object.entries(HEADINGS).map(([kind, heading]) => {
            const under = numbered().filter(({ disposition }) => disposition === kind);

            return [
              `### ${heading} (${under.length})`,
              under.flatMap((entry) => [
                [
                  `- **${entry.id}.** ${where(entry)}`,
                  entry.note && "**Your note:**",
                  entry.claim,
                  entry.raisedBy !== null && `(raised by ${entry.raisedBy})`,
                ]
                  .filter(Boolean)
                  .join(" "),
                ...(entry.evidence === null ? [] : [`  _Investigated: ${entry.evidence}_`]),
              ]),
            ];
          }),
        ),
      );

    const change = Effect.fn(function* (name: string, words: string) {
      const changed = yield* review(
        name,
        Schema.Struct({ ...triaged.fields, redraft: Schema.Boolean }),
        `The user read your triage and said:\n\n${words}`,
        data("The triage they read, by the numbers they saw", numbered()),
        "Apply it and return the whole triage again, unchanged where they didn't touch it. A new note is an entry with `note` set and `covers` empty. Set `mode` only when they asked for one. When they asked for an explanation, give it in `reply`; otherwise say there what changed. Set `redraft` to false only when every comment on the pending review and its body stay as they are, as when they asked only for an explanation or another mode.",
      );

      entries = inOrder(changed.value.entries);
      chosen = changed.value.mode ?? chosen;
      reply = changed.value.reply;
      redraft = changed.value.redraft;
    });

    // #endregion

    // #region Draft the review and ask

    const Draft = Schema.Struct({ id: Schema.Number, url: Schema.String });
    const Drafted = Schema.Struct({ reviewId: Schema.Number });
    let draft: typeof Draft.Type | null = null;

    for (let turn = 1; ; turn++) {
      const stillDrafted = draft !== null && !redraft;
      if (comments() > 0 && !stillDrafted) {
        const { value } = yield* review(
          `draft-${turn}`,
          Drafted,
          "Draft the review from the triage you just returned, as a **pending** review on the PR, which only the user can see. Never submit it: they do that.",
          draftRules,
          `Create it in one call, \`gh api ${pr.api} --input <file>\`, with \`commit_id\` set to \`${pr.head}\`, the \`body\`, \`comments[]\` of \`{path, line, side, body}\`, and no \`event\`. GitHub allows the user one pending review per PR. One that is there already holds either notes this triage covers or your last draft, which they may have edited: read it, carry over what they wrote, then delete it. Return the new review's ID.`,
        );

        draft = yield* step(
          `drafted-${turn}`,
          { returns: Draft, retry: RETRY },
          Effect.gen(function* () {
            const made = JSON.parse(yield* gh(project, "api", `${pr.api}/${value.reviewId}`));
            const isDraftOfHead = made.state === "PENDING" && made.commit_id === pr.head;

            if (!isDraftOfHead) {
              return yield* Effect.fail(
                new Error(`Review ${made.id} is ${made.state} on ${made.commit_id}, not a draft.`),
              );
            }

            return { id: made.id, url: made.html_url };
          }),
        );
      } else if (comments() === 0 && draft !== null) {
        const discard = gh(project, "api", "-X", "DELETE", `${pr.api}/${draft.id}`);
        yield* step(`discard-${turn}`, { returns: Schema.Void }, Effect.ignore(discard));
        draft = null;
      }

      const submit = `submit: ${MODES[mode()]}`;
      // GitHub takes a review with no comments only as an approval.
      const postable = draft !== null || mode() === "APPROVE";
      const answer = yield* ask(`submit-${turn}`, {
        kind: "review",
        title: postable ? `Submit the review of ${pr.name}?` : `Nothing to post on ${pr.name}`,
        links: draft === null ? links : [{ label: "The pending review", url: draft.url }, ...links],
        data: {
          body: paragraphs(
            draft !== null &&
              `${comments()} comment${comments() === 1 ? " is" : "s are"} waiting on GitHub as a pending review. Read and edit them there.`,
            triage(),
          ),
        },
        choices: [
          ...(postable ? [submit] : []),
          {
            value: "change something",
            requireReason: true,
            description:
              "Move findings by number, add notes, change the mode or a comment, or ask about one.",
          },
          { value: LEAVE, description: "I submit it from GitHub myself, or not at all." },
        ],
      });

      if (Option.isNone(answer) || answer.value.choice === LEAVE) {
        return { url: draft?.url ?? input.pr, mode: mode(), submitted: false };
      }

      const { choice, reason = "" } = answer.value;
      if (choice === submit && reason.trim() === "") break;

      yield* change(`change-${turn}`, reason);
    }

    // #endregion

    // #region Submit

    const event = mode();
    const url = yield* step(
      "submit",
      { returns: Schema.String },
      Effect.gen(function* () {
        if (draft === null) {
          const approval = JSON.stringify({ commit_id: pr.head, event });
          const args = ["api", pr.api, "--input", "-", "--jq", ".html_url"];

          return yield* command(project, "gh", args, approval);
        }

        const state = yield* gh(project, "api", `${pr.api}/${draft.id}`, "--jq", ".state");
        const alreadySubmitted = state !== "PENDING";
        if (alreadySubmitted) return draft.url;

        const endpoint = `${pr.api}/${draft.id}/events`;

        return yield* gh(project, "api", endpoint, "-f", `event=${event}`, "--jq", ".html_url");
      }),
    );

    return { url, mode: event, submitted: true };

    // #endregion
  }),
);
