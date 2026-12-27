// review-pr: reviews a pull request with you. One reviewer thread triages what the passes find and
// drafts the comments as a pending review, which only you can see until you submit it.
import {
  brief,
  codeReview,
  data,
  Finding,
  gh,
  git,
  inside,
  Model,
  namesAll,
  Pass,
  passBrief,
  PATIENCE,
  QA,
  RETRY,
  run as command,
  sections,
  specReview,
  where,
} from "./lib/shared.ts";

const { workflow, step, agent, ask, stop, title, subject, pullRequests } = T3;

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
    entries: Schema.Array(Entry).check(
      namesAll(found, (entries) => entries.flatMap(({ covers }) => covers)),
    ),
    mode: Schema.NullOr(Schema.Literals(Object.keys(MODES))),
    reply: Schema.String,
  });

const triageRules = `Merge findings that make the same claim into one entry whose \`covers\` lists every number it stands for. Every finding belongs to one entry. Compare each with the PR's existing review threads, and name in \`raisedBy\` who already raised one that repeats a thread.

Judge each entry on its face, from what it claims and what you already know, and give it a \`disposition\`:

- **blocker**: would do harm on merge: a bug, a missed requirement, a risk to data.
- **question**: a suspected problem the code can't settle; it goes in the review as a question.
- **nit**: valid but optional; the author can take it or leave it.
- **drop**: invalid, already raised, or not worth the author's time.

When you can't place one without reading the code, have a fresh sub-agent investigate whether it holds, all of them in parallel, and put what each one found in \`evidence\`. An inconclusive investigation makes it a question.

A finding whose pass is \`note\` is the user's own: set \`note\` on its entry and never drop it. The user's pending review on this PR, if there is one, is notes too: add an entry for each of its comments, with \`covers\` empty.

Order blockers by harm on merge, worst first. Open a missed requirement's claim with **Spec:**, phrase a question's claim as its question, and end a drop's claim with why it drops. \`mode\` is null and \`reply\` is empty unless the user asks for a change.`;

const draftRules = `Write a comment for each finding that isn't a drop, from the code. Load \`/humanize\`, which governs every one. Write as the user, a teammate talking to the author. Show, don't tell:

- When the fix replaces lines inside the diff's hunks, the comment is a \`suggestion\` block over those lines with a one-sentence caption.
- When the point is about logic, flow, or structure, a shape carries it and one sentence captions it: pseudocode, a call tree, a component tree or a file tree in a \`text\` block; a \`diff\` of a shape that already exists; or a Mermaid diagram for how components interact. Give the whole block when most of it would change or the author needs a copyable target.
- Otherwise, write one or two sentences: the problem, then the fix. Add why it matters only when the author couldn't infer it.
- Phrase a question as the question the user wants answered, open a nit with \`Nit:\`, and give a QA failure as its repro.

Then edit each comment against \`/humanize\`: cut every sentence the shape already shows or the author would infer.

Anchor each comment on the line that owns it: the line where the cause sits. GitHub accepts anchors only inside the diff's hunks, so when the cause sits outside them, anchor on the changed line that brings it into play. Anchor a \`suggestion\` on the lines it replaces, from \`start_line\` to \`line\` when it spans several. \`side\` is \`RIGHT\`, or \`LEFT\` on a line the PR deletes. A comment with no owning line in the hunks goes in the review's body, which holds nothing else.`;

workflow(
  "review-pr",
  {
    version: 1,
    payload: Schema.Struct({
      /** The pull request's URL. */
      pr: Schema.String,
      /** The folder T3 Code has the project registered at. */
      project: Schema.String,
      /** The passes to run, in place of the ones the workflow would choose. */
      passes: Schema.optional(Schema.Array(Schema.Literals(PASSES))),
      /** Your own findings, as `file:line` and a rough remark each. */
      notes: Schema.optional(Schema.Array(Schema.String)),
      model: Schema.optional(Model),
    }),
    returns: Schema.Struct({
      url: Schema.String,
      mode: Schema.Literals(Object.keys(MODES)),
      submitted: Schema.Boolean,
    }),
    asks: { triage: "Triage to read", review: "Reviews to submit" },
  },
  Effect.fn(function* (input) {
    const { project } = input;
    yield* subject(input.pr);

    // ---- The pull request ----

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
        yield* git(
          project,
          ...["fetch", "--quiet", "origin", now.baseBranch, `pull/${now.number}/head`],
        );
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

    // ---- The passes ----

    const reviewer = yield* agent("reviewer", {
      project,
      workspace: { type: "worktree", baseRef: pr.head },
      model: input.model,
      ...PATIENCE,
      brief: brief(
        `You are reviewing ${input.pr} for the user, who will read your triage before anything is posted. Its commits are \`${pr.base}..${pr.head}\`, and your worktree is checked out at its head. Leave the worktree's files and HEAD as they are, because other agents read them too.`,
        "Read the PR's title, body, and every existing review thread. Return your worktree's root in `checkout`, and in `qa` whether a browser test applies: the app is browser-driven, and the diff touches something a user sees. When the code can't settle it, it applies.",
      ),
      returns: Schema.Struct({ checkout: Schema.String, qa: Schema.Boolean }),
    });
    const { checkout, qa } = reviewer.value;
    const over = { checkout, from: pr.base, to: pr.head };
    const tasks = {
      "code-review": codeReview("high", over),
      "spec-review": specReview(pr.base),
      qa: QA,
    };
    const passes = input.passes ?? PASSES.filter((pass) => pass !== "qa" || qa);
    const results = yield* Effect.all(
      passes.map((pass) =>
        agent(`pass-${pass}`, {
          ...inside({ project, checkout, model: input.model }),
          brief: passBrief(over, tasks[pass]),
          returns: Pass,
        }).pipe(Effect.map(({ value }) => ({ pass, ...value }))),
      ),
      { concurrency: "unbounded" },
    );

    // ---- Triage, agreed with you ----

    const found = [
      ...(input.notes ?? []).map((claim) => ({ pass: "note", claim })),
      ...results.flatMap(({ pass, findings }) => findings.map((finding) => ({ pass, ...finding }))),
    ].map((finding, index) => ({ number: index + 1, ...finding }));
    const triaged = Triage(found.map(({ number }) => number));

    /** Continues the reviewer's thread, which has read the PR and remembers what was said. */
    const review = <A, I>(name: string, returns: Schema.Codec<A, I>, ...parts: Array<string>) =>
      agent(name, { thread: reviewer.thread, brief: brief(...parts), returns, ...PATIENCE });
    const inOrder = (entries: ReadonlyArray<Entry>) =>
      DISPOSITIONS.flatMap((kind) => entries.filter(({ disposition }) => disposition === kind));
    const numbered = () => entries.map((entry, index) => ({ id: index + 1, ...entry }));

    let {
      entries,
      mode: chosen,
      reply,
    } = (yield* review(
      "triage",
      triaged,
      "Triage what the review's passes found. Change nothing.",
      triageRules,
      data("The findings", found),
    )).value;
    entries = inOrder(entries);

    const mode = () => {
      // GitHub offers only a comment on your own pull request.
      if (pr.own) return "COMMENT";
      if (chosen !== null) return chosen;
      const worst = entries[0]?.disposition;
      if (worst === "blocker") return "REQUEST_CHANGES";
      // A pass that didn't run found nothing, which is no reason to approve.
      const partial = results.some(({ problem }) => problem !== null);
      return worst === "question" || partial ? "COMMENT" : "APPROVE";
    };
    const comments = () => entries.filter(({ disposition }) => disposition !== "drop").length;
    const triage = () =>
      [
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
      ]
        .filter(Boolean)
        .join("\n\n");

    const change = Effect.fn(function* (name: string, words: string) {
      const changed = yield* review(
        name,
        triaged,
        `The user read your triage and said:\n\n${words}`,
        data("The triage they read, by the numbers they saw", numbered()),
        "Apply it and return the whole triage again, unchanged where they didn't touch it. A new note is an entry with `note` set and `covers` empty. Set `mode` only when they asked for one. When they asked for an explanation, give it in `reply`; otherwise say there what changed.",
      );
      entries = inOrder(changed.value.entries);
      chosen = changed.value.mode ?? chosen;
      reply = changed.value.reply;
    });
    const CHANGE = {
      value: "change something",
      requireReason: true,
      description: "Move findings, add notes, change the mode or a comment, or ask about one.",
    };

    for (let turn = 1; ; turn++) {
      const answer = yield* ask(`triage-${turn}`, {
        kind: "triage",
        title: `Agree the triage of ${pr.name}?`,
        links,
        data: { body: triage() },
        choices: [
          { value: "agree", description: "Next, I draft the comments. Nothing is public yet." },
          CHANGE,
          {
            value: "interview me",
            description:
              "One question per finding. Name some by number, or leave it blank for all.",
          },
        ],
      });
      if (Option.isNone(answer)) return yield* stop("the review's question was withdrawn");
      const { choice, reason = "" } = answer.value;
      if (choice === "interview me") {
        const named = (reason.match(/\d+/g) ?? []).map(Number);
        const picked = numbered().filter(({ id }) => named.length === 0 || named.includes(id));
        const decisions = yield* Effect.all(
          picked.map((entry) =>
            ask(`interview-${turn}/${entry.id}`, {
              kind: "triage",
              title: `${entry.id}. ${entry.claim}`,
              links,
              data: {
                body: [where(entry), entry.why, entry.evidence].filter(Boolean).join("\n\n"),
              },
              choices: [...new Set([entry.disposition, ...DISPOSITIONS])],
            }).pipe(
              Effect.map((said) =>
                Option.isNone(said)
                  ? ""
                  : `${entry.id}: ${said.value.choice}. ${said.value.reason ?? ""}`,
              ),
            ),
          ),
          { concurrency: "unbounded" },
        );
        yield* change(`change-${turn}`, decisions.filter(Boolean).join("\n"));
      } else if (choice === CHANGE.value || reason.trim() !== "") {
        // Words typed next to "agree" are changes to make first.
        yield* change(`change-${turn}`, reason);
      } else {
        reply = "";
        break;
      }
    }

    // ---- The draft, as a pending review ----

    const Draft = Schema.Struct({ id: Schema.Number, url: Schema.String });
    const Drafted = Schema.Struct({ reviewId: Schema.Number });
    let draft: typeof Draft.Type | null = null;
    for (let turn = 1; ; turn++) {
      if (comments() > 0) {
        const { value } = yield* review(
          `draft-${turn}`,
          Drafted,
          "Draft the review as a **pending** review on the PR, which only the user can see. Never submit it: they do that.",
          data("The agreed triage", numbered()),
          draftRules,
          `Create it in one call, \`gh api ${pr.api} --input <file>\`, with \`commit_id\` set to \`${pr.head}\`, the \`body\`, \`comments[]\` of \`{path, line, side, body}\`, and no \`event\`. GitHub allows the user one pending review per PR. One that is there already holds either notes this triage covers or your last draft, which they may have edited: read it, carry over what they wrote, then delete it. Return the new review's ID.`,
        );
        // The draft must be what you will be asked to submit: unsent, and about the commit reviewed.
        draft = yield* step(
          `drafted-${turn}`,
          { returns: Draft, retry: RETRY },
          Effect.gen(function* () {
            const made = JSON.parse(yield* gh(project, "api", `${pr.api}/${value.reviewId}`));
            if (made.state === "PENDING" && made.commit_id === pr.head) {
              return { id: made.id, url: made.html_url };
            }
            return yield* Effect.fail(
              new Error(`Review ${made.id} is ${made.state} on ${made.commit_id}, not a draft.`),
            );
          }),
        );
      } else {
        if (draft !== null) {
          const discard = gh(project, "api", "-X", "DELETE", `${pr.api}/${draft.id}`);
          yield* step(`discard-${turn}`, { returns: Schema.Void }, Effect.ignore(discard));
          draft = null;
        }
        if (mode() !== "APPROVE") return yield* stop("the review holds nothing to post");
      }

      const submit = `submit: ${MODES[mode()]}`;
      const answer = yield* ask(`submit-${turn}`, {
        kind: "review",
        title: `Submit the review of ${pr.name}?`,
        links: draft === null ? links : [{ label: "The pending review", url: draft.url }, ...links],
        data: {
          body:
            draft === null
              ? "It holds no comments."
              : `${comments()} comment${comments() === 1 ? " is" : "s are"} waiting on GitHub as a pending review. Read and edit them there. ${reply}`.trim(),
        },
        choices: [
          submit,
          { value: "leave it", description: "I submit it from GitHub myself, or not at all." },
          CHANGE,
        ],
      });
      const { choice, reason = "" } = Option.getOrElse(answer, () => ({
        choice: "leave it",
        reason: "",
      }));
      if (choice === "leave it") {
        return { url: draft?.url ?? input.pr, mode: mode(), submitted: false };
      }
      if (choice === submit && reason.trim() === "") break;
      yield* change(`change-draft-${turn}`, reason);
    }

    // ---- Submit ----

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
        // Already submitted, by an earlier try of this step or by you on GitHub.
        if (state !== "PENDING") return draft.url;
        const send = ["api", `${pr.api}/${draft.id}/events`, "-f", `event=${event}`];
        return yield* gh(project, ...send, "--jq", ".html_url");
      }),
    );
    return { url, mode: event, submitted: true };
  }),
);
