// polish, ship-it, and work-on, which runs the other two for each piece of work. They share a file
// because a workflow can invoke another only through the definition `workflow(…)` returned.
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

const { workflow, step, agent, ask, invoke, within, stop, title, subject, pullRequests } = T3;

/** The heavy work, shared by every run on the server: each place runs several agents or the app. */
const busy = <A, E, R>(work: Effect.Effect<A, E, R>) => within("work-on", { limit: 4 }, work);

// ==== polish ====

/** From this round, a serious finding is a question for you: the fixes aren't converging. */
const ASK_FROM_ROUND = 3;
/** Findings in a sensitive area are still fixed through this round. */
const SENSITIVE_THROUGH_ROUND = 5;
/** This many fixes in round 1 leaves misses, so round 2 reads the unchanged code again. */
const DENSE = 8;
/** A question nobody answers in this long stays open, and the run goes on. */
const ANSWER_WITHIN = "2 days";

const Entry = Schema.Struct({
  ...Finding.fields,
  covers: Schema.Array(Schema.Number),
  severity: Schema.Literals(["blocker", "should", "nit"]),
  disposition: Schema.Literals(["fix", "won't fix", "defer", "ask"]),
  reason: Schema.String,
  candidates: Schema.Array(Schema.String),
  sensitive: Schema.Boolean,
});
/** One finding in the ledger, which holds every round's. Its id is its place there. */
type Entry = typeof Entry.Type & { readonly id: number };

const Triage = (found: ReadonlyArray<number>) =>
  Schema.Struct({
    entries: Schema.Array(Entry).check(
      namesAll(found, (entries) => entries.flatMap(({ covers }) => covers)),
    ),
  });

const triageRules = `Merge findings that make the same claim into one entry whose \`covers\` lists every number it stands for. Every finding belongs to one entry. Then judge each entry on its face, whatever its pass called it.

The **severity** is measured against the spec, or the intent the commits state when there is none:

- **blocker**: the case the spec intends is wrong, or the branch makes a check fail.
- **should**: a real bug that callers will hit within the spec.
- **nit**: everything else, including other paths, rare cases, and small costs.

The **disposition**, with a one-line \`reason\`:

- **fix**: valid, and fixed this round. When it is a bug an earlier round fixed, back by a new route, that fix was too shallow: name it in \`why\`, with the cause the two share.
- **won't fix**: invalid, or the change costs more than it earns. So is a finding whose fix would undo an earlier round's: the earlier fix stands, so name it.
- **defer**: valid, but separate work.
- **ask**: the fix is a one-way door, as \`/merge-risk\` defines it, and you lack a strong case for which way to go.

Give every blocker, should and ask its candidate fixes in \`candidates\`, one line each and your recommendation first. Set \`sensitive\` on a bug in security, auth, permissions, data loss, or concurrency.`;

const laterRounds = `This is round 2 or later, so a naming finding, test names included, is a **fix** only when the name misleads: it claims something the code doesn't do, or contradicts the project's glossary. A name that could merely be better is **won't fix**.`;

const Fixes = (ids: ReadonlyArray<number>) =>
  Schema.Struct({
    fixed: Schema.Array(Schema.Number),
    leftAlone: Schema.Array(Schema.Struct({ id: Schema.Number, reason: Schema.String })),
    noted: Schema.Array(Finding),
    reach: Schema.Literals(["none", "local", "flow", "reshaped"]),
    visible: Schema.Boolean,
  }).check(namesAll(ids, (fixes) => [...fixes.fixed, ...fixes.leftAlone.map(({ id }) => id)]));

const fixRules = `- Confirm each finding holds before you change code.
- Fix the class: find the same bug elsewhere in the code the branch changes and fix those instances too. Return any instance outside it in \`noted\`, unfixed.
- Trace every path into the code you change and run the tests that cover it, so the fix lands no regression.
- When the findings fall into groups that touch different files, you may give each group to its own sub-agent.
- Commit per \`/commit\`.

Return every finding's id, in \`fixed\` or in \`leftAlone\` with the reason. Then give the \`reach\` of the fixes to blockers and shoulds together, the widest that applies:

- \`none\`: none of them changed behaviour.
- \`local\`: small, contained fixes.
- \`flow\`: one changed control flow, error handling, or state shared across callers, or fixed a bug that had come back.
- \`reshaped\`: one reshaped the branch's change.

Set \`visible\` when they touch something a user sees.`;

/** What polish leaves for you: what wasn't checked, then open questions, then separate work. */
const needsYou = (
  ledger: ReadonlyArray<Entry>,
  problems: ReadonlyArray<string>,
  failures: ReadonlyArray<string>,
) => [
  ...problems.map((problem) => `- A pass didn't run. ${problem}`),
  ...failures.map((failure) => `- Failing check: ${failure}`),
  ...ledger
    .filter(({ disposition }) => disposition === "ask")
    .flatMap((entry) => [
      `- **${entry.severity}** ${where(entry)}: ${entry.claim} _${entry.reason}_`,
      ...entry.candidates.map((candidate, index) => `  ${index + 1}. ${candidate}`),
    ]),
  ...ledger
    .filter(({ disposition }) => disposition === "defer")
    .map((entry) => `- Separate work, ${where(entry)}: ${entry.claim}`),
];

// ---- Questions ----

const OTHER = { value: "something else", requireReason: true, description: "Say what." };
const WONT_FIX = "won't fix";
const LEAVE_OPEN = "leave it open";

/** The choices an agent suggested, each one once and none blank. */
const choicesFrom = (suggested: ReadonlyArray<string>) => [
  ...new Set(suggested.map((choice) => choice.trim()).filter(Boolean)),
];

const said = (answer: Option.Option<{ readonly choice: string; readonly reason?: string }>) =>
  Option.match(answer, {
    onNone: () => "none was given, so decide yourself.",
    onSome: ({ choice, reason }) => [choice, reason].filter(Boolean).join(": "),
  });

const Question = Schema.Struct({
  title: Schema.String,
  detail: Schema.String,
  choices: Schema.Array(Schema.String),
});

const polish = workflow(
  "polish",
  {
    version: 1,
    payload: Schema.Struct({
      /** The absolute path of the branch's working tree. */
      checkout: Schema.String,
      /** The folder T3 Code has the project registered at. Defaults to the main worktree. */
      project: Schema.optional(Schema.String),
      /** What the branch is compared with, as a branch or a commit. */
      base: Schema.optional(Schema.String),
      /** The spec, or where to find it. */
      spec: Schema.optional(Schema.String),
      quick: Schema.optional(Schema.Boolean),
      model: Schema.optional(Model),
    }),
    returns: Schema.Struct({
      /** Whether a question is still open or a pass didn't run, so the branch isn't reviewed yet. */
      open: Schema.Boolean,
      needsYou: Schema.Array(Schema.String),
      report: Schema.String,
    }),
    asks: { scope: "Polish needs its scope", finding: "Findings to decide" },
  },
  Effect.fn(function* (input) {
    const { checkout, quick = false } = input;

    // ---- Scope ----

    const { project, branch, fixedPoint } = yield* step(
      "repository",
      {
        returns: Schema.Struct({
          project: Schema.String,
          branch: Schema.String,
          fixedPoint: Schema.String,
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const worktrees = yield* git(checkout, "worktree", "list", "--porcelain");
        const base =
          input.base ??
          (yield* gh(checkout, "pr", "view", "--json", "baseRefName", "--jq", ".baseRefName").pipe(
            // A branch with no pull request yet will be merged into the default branch.
            Effect.catch(() =>
              gh(
                checkout,
                ...["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"],
              ),
            ),
          ));
        // A base that only exists here, or is a commit, has nothing to fetch.
        yield* Effect.ignore(git(checkout, "fetch", "--quiet", "origin", base));
        return {
          project: input.project ?? worktrees.split("\n")[0].replace(/^worktree /, ""),
          branch: yield* git(checkout, "rev-parse", "--abbrev-ref", "HEAD"),
          fixedPoint: yield* git(checkout, "merge-base", "HEAD", `origin/${base}`).pipe(
            Effect.catch(() => git(checkout, "merge-base", "HEAD", base)),
          ),
        };
      }),
    );
    const place = { project, checkout, model: input.model };
    yield* title(`Polish ${branch}`);

    const Scope = Schema.Struct({
      question: Schema.NullOr(Question),
      spec: Schema.NullOr(Schema.String),
      live: Schema.Boolean,
      uncommitted: Schema.String,
    });
    let scope = yield* agent("scope", {
      ...inside(place),
      brief: brief(
        `Settle the scope for a polish of the branch checked out at \`${checkout}\`, before any reviewer reads it. It branched at \`${fixedPoint}\`.`,
        "1. Commit the uncommitted changes that belong to the branch's work per `/commit`, and leave the rest. When the two can't be separated cleanly, commit nothing and ask. Return what you left in `uncommitted`.",
        input.spec === undefined
          ? `2. Find the spec: issue references in the commit messages, the open PR, or a spec file matching the branch under \`docs/\`, \`specs/\`, or \`.scratch/\`. Return in \`spec\` where it is and what it asks for. When none turns up, ${quick ? "return null" : "ask once where it is, and return null if there is none"}.`
          : `2. Read the spec and return in \`spec\` where it is and what it asks for. The caller gave it as:\n\n${input.spec}`,
        "3. Set `live` to whether browser QA applies: the app is browser-driven, and the branch touches something a user sees.",
        "Those two questions can reach the user: put one in `question`, with the answers you'd suggest as `choices`, and the reply comes back to you here. Otherwise `question` is null.",
      ),
      returns: Scope,
    });
    for (let n = 1; scope.value.question !== null; n++) {
      const { question } = scope.value;
      const answer = yield* ask(`scope-question-${n}`, {
        kind: "scope",
        title: question.title,
        data: { body: question.detail },
        choices: [...choicesFrom(question.choices), OTHER],
      });
      scope = yield* agent(`scope-${n + 1}`, {
        thread: scope.thread,
        brief: `The user's answer: ${said(answer)}\n\nAct on it, then return the whole scope again.`,
        returns: Scope,
        ...PATIENCE,
      });
    }
    const { spec, uncommitted } = scope.value;
    const live = scope.value.live && !quick;
    const specLine =
      spec === null
        ? "There is no spec, so judge the change against the intent its commits state."
        : `The spec:\n\n${spec}`;

    const headAt = (name: string) =>
      step(name, { returns: Schema.String, retry: RETRY }, git(checkout, "rev-parse", "HEAD"));
    const start = yield* headAt("start");
    if (start === fixedPoint) return yield* stop("the branch has no commits to polish");

    // ---- Rounds ----

    let ledger: ReadonlyArray<Entry> = [];
    const record = (entries: ReadonlyArray<typeof Entry.Type>) => {
      const added = entries.map((entry, index) => ({ ...entry, id: ledger.length + index + 1 }));
      ledger = [...ledger, ...added];
      return added;
    };
    const change = (id: number, to: Partial<Entry>) => {
      ledger = ledger.map((entry) => (entry.id === id ? { ...entry, ...to } : entry));
    };
    const problems: Array<string> = [];
    const carried = new Map<string, string>();
    const carriedLine = () =>
      carried.size > 0 && data("What earlier passes carried", Object.fromEntries(carried));
    const ledgerLine = () =>
      ledger.length > 0 &&
      data(
        "What this polish has found so far. In a review, skip a finding that is here as won't fix, defer or ask. Look for regressions in what is here as fix",
        ledger.map(({ id, file, line, claim, disposition, reason }) => ({
          ...{ id, file, line, claim, disposition, reason },
        })),
      );

    const fix = Effect.fn(function* (name: string, entries: ReadonlyArray<Entry>) {
      const ids = entries.map(({ id }) => id);
      const { value: fixes } = yield* agent(name, {
        ...inside(place),
        brief: brief(
          `Fix these findings on the branch checked out at \`${checkout}\`, whose change is \`${fixedPoint}..HEAD\`. Run every command there.`,
          specLine,
          ledgerLine(),
          carriedLine(),
          data("The findings", entries),
          fixRules,
        ),
        returns: Fixes(ids),
      });
      for (const { id, reason } of fixes.leftAlone) {
        if (ids.includes(id)) change(id, { disposition: "won't fix", reason });
      }
      record(
        fixes.noted.map((finding) => ({
          ...finding,
          covers: [],
          severity: "nit",
          disposition: "defer",
          reason: "The same bug, outside the code this branch changes.",
          candidates: [],
          sensitive: false,
        })),
      );
      return fixes;
    });

    const asked = new Set<number>();
    let from = fixedPoint;
    let reviewFrom = fixedPoint;
    let effort = quick ? "medium" : "high";
    let qa = live;
    let round = 1;
    let head = start;

    while (true) {
      const at = (name: string) => `round-${round}/${name}`;
      const began = head;

      let fixes = yield* busy(
        Effect.gen(function* () {
          const pass = (name: string, start: string, ...task: ReadonlyArray<string>) =>
            agent(at(name), {
              ...inside(place),
              brief: passBrief(
                { checkout, from: start, to: head },
                ...task,
                specLine,
                ledgerLine(),
                carriedLine(),
              ),
              returns: Pass,
            }).pipe(Effect.map(({ value }) => ({ name, ...value })));

          const passes = yield* Effect.all(
            [
              pass(
                "checks",
                from,
                "Run the project's tests, typecheck, and lint that cover the change, in their read-only forms. Return each failure the branch caused as a finding. List in `carry` the failures it didn't cause, so that nobody chases them.",
              ),
              pass("code-review", reviewFrom, codeReview(effort, { from: reviewFrom, to: head })),
              ...(quick && spec === null ? [] : [pass("spec-review", from, specReview(from))]),
              ...(qa
                ? [
                    pass(
                      "qa",
                      from,
                      QA,
                      "Build the test data its flows need, unless an earlier pass carried it. Return it in `carry`: each fixture with how to reach it (ID, URL, or sign-in), and where its flow's effects land outside the app, such as a CRM record or an analytics event.",
                    ),
                  ]
                : []),
            ],
            { concurrency: "unbounded" },
          );
          for (const { name, problem, carry } of passes) {
            if (problem !== null) problems.push(`Round ${round}, ${name}: ${problem}`);
            if (carry !== null) carried.set(name, carry);
          }

          const found = passes
            .flatMap(({ name, findings }) =>
              findings.map((finding) => ({ pass: name, ...finding })),
            )
            .map((finding, index) => ({ number: index + 1, ...finding }));
          if (found.length === 0) return undefined;

          const triage = yield* agent(at("triage"), {
            ...inside(place),
            brief: brief(
              `Triage what round ${round} of a polish found on the branch checked out at \`${checkout}\`. Change nothing.`,
              specLine,
              triageRules,
              round > 1 && laterRounds,
              ledgerLine(),
              data("The findings", found),
            ),
            returns: Triage(found.map(({ number }) => number)),
          });
          const entries = record(
            triage.value.entries.map((entry) => {
              const late =
                round > SENSITIVE_THROUGH_ROUND || (round >= ASK_FROM_ROUND && !entry.sensitive);
              return late && entry.disposition === "fix" && entry.severity !== "nit"
                ? {
                    ...entry,
                    disposition: "ask" as const,
                    reason: `Still turning up in round ${round}, so the fixes may not be converging.`,
                  }
                : entry;
            }),
          );
          const toFix = entries.filter(({ disposition }) => disposition === "fix");
          return toFix.length === 0 ? undefined : yield* fix(at("fix"), toFix);
        }),
      );
      const dense = round === 1 && (fixes?.fixed.length ?? 0) >= DENSE;

      // The questions wait for the end of the rounds, so that everything else is done by then.
      if (quick || fixes === undefined || fixes.reach === "none") {
        const open = ledger.filter(
          ({ id, disposition }) => disposition === "ask" && !asked.has(id),
        );
        yield* Effect.all(
          open.map((entry) =>
            Effect.gen(function* () {
              asked.add(entry.id);
              const answer = yield* ask(at(`question-${entry.id}`), {
                kind: "finding",
                title: `${branch}: ${entry.claim}`,
                data: { body: [where(entry), entry.why, `_${entry.reason}_`].join("\n\n") },
                choices: [
                  ...choicesFrom(entry.candidates),
                  OTHER,
                  { value: WONT_FIX, description: "The code stays as it is." },
                  { value: LEAVE_OPEN, description: "The report lists it for later." },
                ],
                timeout: ANSWER_WITHIN,
              });
              const choice = Option.isNone(answer) ? LEAVE_OPEN : answer.value.choice;
              if (choice === LEAVE_OPEN) return;
              change(entry.id, {
                disposition: choice === WONT_FIX ? "won't fix" : "fix",
                reason: `The user decided: ${said(answer)}`,
              });
            }),
          ),
          { concurrency: "unbounded" },
        );
        const decided = ledger.filter(
          ({ id, disposition }) => disposition === "fix" && open.some((entry) => entry.id === id),
        );
        fixes = decided.length === 0 ? undefined : yield* busy(fix(at("answers"), decided));
      }

      head = yield* headAt(at("head"));
      if (quick || fixes === undefined || fixes.reach === "none" || head === began) break;

      from = fixes.reach === "reshaped" ? fixedPoint : began;
      reviewFrom = dense ? fixedPoint : from;
      effort = fixes.reach === "local" ? "low" : "medium";
      qa = live && fixes.visible;
      round += 1;
      yield* title(`Polish ${branch}, round ${round}`);
    }

    // ---- Simplify, deslop, squash ----

    const { value: tidy } = yield* busy(
      agent("tidy", {
        ...inside(place),
        brief: brief(
          `Tidy the branch checked out at \`${checkout}\`, whose change is \`${fixedPoint}..HEAD\`. Run every command there.`,
          `1. Run \`/simplify\` over that change, then commit per \`/commit\`.
2. Run \`/deslop\` over it, then commit per \`/commit\`.
3. When the commits since \`${start}\` changed anything, run the checks that cover them. Fix each failure they caused, and commit.`,
          uncommitted !== "" && `Leave these changes uncommitted:\n\n${uncommitted}`,
          ledgerLine(),
          "Return in `failures` each check you couldn't get to pass, but not one that already failed before these commits. The history is squashed afterwards, so also write two commit messages per `/commit`: `fixSubject`, a `fix` subject line for everything the ledger holds as fix, and `refactorMessage`, a whole `refactor` message for what you changed.",
        ),
        returns: Schema.Struct({
          failures: Schema.Array(Schema.String),
          fixSubject: Schema.String,
          refactorMessage: Schema.String,
        }),
      }),
    );
    const end = yield* headAt("end");
    const withDisposition = (disposition: string) =>
      ledger.filter((entry) => entry.disposition === disposition);
    const fixMessage = [
      tidy.fixSubject,
      withDisposition("fix")
        .map(({ claim }) => `- ${claim}`)
        .join("\n"),
    ].join("\n\n");

    // Built in one step and moved to in the next, so running either one twice changes nothing.
    const squashed = yield* step(
      "squash",
      { returns: Schema.NullOr(Schema.String), retry: RETRY },
      Effect.gen(function* () {
        const range = ["rev-list", "--count", `${start}..${end}`];
        const made = yield* git(checkout, ...range);
        const unpushed = yield* git(checkout, ...range, "--not", "--remotes");
        if (made !== unpushed) return null;
        const signs = yield* git(checkout, "config", "--type=bool", "commit.gpgsign").pipe(
          Effect.catch(() => Effect.succeed("false")),
        );
        let parent = start;
        for (const [sha, message] of [
          [head, fixMessage],
          [end, tidy.refactorMessage],
        ]) {
          const tree = yield* git(checkout, "rev-parse", `${sha}^{tree}`);
          if (tree === (yield* git(checkout, "rev-parse", `${parent}^{tree}`))) continue;
          const sign = signs === "true" ? ["-S"] : [];
          const args = ["commit-tree", tree, "-p", parent, ...sign, "-F", "-"];
          parent = yield* command(checkout, "git", args, message);
        }
        return parent;
      }),
    );
    if (squashed !== null) {
      yield* step(
        "move-branch",
        { returns: Schema.Void },
        Effect.gen(function* () {
          if ((yield* git(checkout, "rev-parse", "HEAD")) === squashed) return;
          // Refused when the branch is no longer where the squash started from.
          yield* git(checkout, "update-ref", "-m", "polish: squash", "HEAD", squashed, end);
        }),
      );
    }

    // ---- Report ----

    const size = yield* step(
      "size",
      { returns: Schema.Struct({ before: Schema.String, after: Schema.String }), retry: RETRY },
      Effect.all({
        before: git(checkout, "diff", "--shortstat", fixedPoint, start),
        after: git(checkout, "diff", "--shortstat", fixedPoint, end),
      }),
    );
    const needs = needsYou(ledger, problems, tidy.failures);
    return {
      open: withDisposition("ask").length > 0 || problems.length > 0,
      needsYou: needs,
      report: [
        [
          needs.length > 0 ? "The branch has items that need you." : "The branch is ready.",
          `${round} round${round === 1 ? "" : "s"}${round > 3 ? ", more than usual" : ""}.`,
          `Diff before: ${size.before || "empty"}. After: ${size.after || "empty"}.`,
          quick &&
            "This was a quick polish: one round, no browser QA, no second look at the fixes.",
          squashed === null && "Some commits were already pushed, so the history was not squashed.",
        ]
          .filter(Boolean)
          .join(" "),
        sections([
          [
            "## Fixed",
            withDisposition("fix").map(
              (entry) => `- **${entry.severity}** ${where(entry)}: ${entry.claim}`,
            ),
          ],
          [
            "## Won't fix",
            withDisposition("won't fix").map(
              (entry) => `- ${where(entry)}: ${entry.claim} _${entry.reason}_`,
            ),
          ],
          ["## Needs you", needs],
        ]),
      ]
        .filter(Boolean)
        .join("\n\n"),
    };
  }),
);

// ==== ship-it ====

/** One reason to hold a merge: ruled out by evidence, or held at something specific. */
const Ground = Schema.Struct({
  ruledOut: Schema.Boolean,
  evidence: Schema.String,
  holds: Schema.Array(
    Schema.Struct({ at: Schema.String, concern: Schema.String, check: Schema.String }),
  ),
}).check(
  Schema.makeFilter(
    ({ ruledOut, holds }) =>
      ruledOut === (holds.length === 0) ||
      "a ground is ruled out exactly when it has no holds; one you can't rule out needs a hold",
  ),
);

const Ruling = Schema.Struct({
  unmetPrecondition: Ground,
  unblessedOneWayDoor: Ground,
  unprovenHighStakesChange: Ground,
  followUps: Schema.Array(Schema.String),
});

const judgeRules = `You rule whether a PR merges with no human review. A **hold** sends the PR to a human, so a wrong hold costs minutes; a wrong merge can cost an outage or lost data. Assume a merge reaches production at once.

Run \`/merge-risk\` on the PR, its head commit, and the evidence below, then rule on its report. Its definitions apply here.

Only three **grounds** can hold a PR, and it merges when you rule out all three against the report. A ground you cannot rule out is a hold. An entry whose check or citation does not support it rules nothing out, and without a report for the head commit no ground can be ruled out. Style, papercuts, cosmetic and UX issues, low-impact bugs, and designs you would have done differently are follow-ups at most.

- \`unmetPrecondition\`: a precondition the report marks unmet or couldn't verify, or a review thread that still asks for a change or an answer.
- \`unblessedOneWayDoor\`: a one-way door the report marks not blessed.
- \`unprovenHighStakesChange\`: a high-stakes change the report shows with no evidence, or with a finding about it still open.

Every hold points at the specific thing in \`at\` (a file and line, a precondition, a thread, an effect), states the concern, and says in \`check\` what a human should check to clear it. A concern that cannot name all three is a follow-up.

\`followUps\` takes the report's later work, and anything worth a human's attention that does not hold. All of it may be posted on the PR, so write it for a reviewer per \`/humanize\`.`;

const ShipReport = Schema.Struct({
  outcome: Schema.Literals(["not ready", "merged", "merge", "hold", "refused"]),
  detail: Schema.Array(Schema.String),
  report: Schema.String,
});

const shipIt = workflow(
  "ship-it",
  {
    version: 1,
    payload: Schema.Struct({
      /** The pull request's URL. */
      pr: Schema.String,
      /** The folder T3 Code has the project registered at. */
      project: Schema.String,
      checkout: Schema.optional(Schema.String),
      /** What earlier work produced about the change: outputs only. */
      evidence: Schema.optional(Schema.String),
      dryRun: Schema.optional(Schema.Boolean),
      comment: Schema.optional(Schema.Boolean),
      model: Schema.optional(Model),
    }),
    returns: ShipReport,
  },
  Effect.fn(function* (input) {
    const { project, checkout = project } = input;
    const pr = { project, url: input.pr };
    yield* subject(input.pr);

    // ---- Readiness ----

    yield* pullRequests.wait("checks", pr, { until: "checks", timeout: "3 hours" });
    const { name, head, unready } = yield* step(
      "readiness",
      {
        returns: Schema.Struct({
          name: Schema.String,
          head: Schema.String,
          unready: Schema.Array(Schema.String),
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const now = yield* pullRequests.read(pr);
        const required = now.checks.filter((check) => check.required);
        const waiting = (required.length > 0 ? required : now.checks).filter(
          ({ status }) => !["success", "skipped", "neutral"].includes(status),
        );
        return {
          name: `#${now.number} ${now.title}`,
          head: now.headSha,
          unready: [
            now.state !== "open" && `It is ${now.state}, not open.`,
            now.isDraft && "It is a draft.",
            now.mergeability === "conflicting" && "It conflicts with its base.",
            ...waiting.map(
              ({ name, status, url }) => `The check ${name} is ${status}. ${url ?? ""}`,
            ),
          ].filter((reason) => reason !== false),
        };
      }),
    );
    yield* title(`Ship ${name}`);
    if (unready.length > 0) {
      return {
        outcome: "not ready",
        detail: unready,
        report: ["**Not ready**", ...unready.map((reason) => `- ${reason}`)].join("\n"),
      };
    }

    // ---- The judge ----

    const { value: ruling } = yield* agent("judge", {
      ...inside({ project, checkout, model: input.model }),
      brief: brief(
        judgeRules,
        `The PR is ${input.pr}, at head commit \`${head}\`. Stay read-only. Your checkout may be on another commit, so fetch the head and read files with \`git show ${head}:<path>\`.`,
        "Take evidence from the PR's body, comments, and checks, and from any spec they link. Take outputs only, and leave the author's reasoning and confidence with the author.",
        input.evidence !== undefined && data("Evidence from earlier work", input.evidence),
      ),
      returns: Ruling,
    });
    const grounds = [
      ["Unmet precondition", ruling.unmetPrecondition],
      ["Unblessed one-way door", ruling.unblessedOneWayDoor],
      ["Unproven high-stakes change", ruling.unprovenHighStakesChange],
    ] as const;
    const holds = grounds.flatMap(([name, ground]) =>
      ground.holds.map(
        ({ at, concern, check }) => `${name}, ${at}: ${concern} To clear it: ${check}`,
      ),
    );
    const report = [
      `**${holds.length === 0 ? "Merge" : "Hold"}** at ${head}`,
      sections([
        ["### Holds", holds.map((hold) => `- ${hold}`)],
        [
          "### Ruled out",
          grounds
            .filter(([, ground]) => ground.ruledOut)
            .map(([name, ground]) => `- ${name}: ${ground.evidence}`),
        ],
        ["### Follow-ups", ruling.followUps.map((item) => `- ${item}`)],
      ]),
    ].join("\n\n");
    if (input.comment === true) {
      yield* step("comment", { returns: Schema.Void }, pullRequests.comment(pr, report));
    }
    if (holds.length > 0) return { outcome: "hold", detail: holds, report };
    if (input.dryRun === true) return { outcome: "merge", detail: ruling.followUps, report };

    // ---- Merge ----

    const merge = yield* step.try(
      "merge",
      { returns: Schema.Void },
      Effect.gen(function* () {
        if ((yield* pullRequests.read(pr)).state === "merged") return;
        const [, repository] = /^https?:\/\/([^/]+\/[^/]+\/[^/]+)\/pull\//.exec(input.pr) ?? [];
        const method = yield* gh(
          checkout,
          ...["repo", "view", repository, "--json", "viewerDefaultMergeMethod"],
          ...["--jq", ".viewerDefaultMergeMethod"],
        );
        // `pullRequests.act` can't name the commit it merges, and only the judged one may merge.
        const pinned = ["--match-head-commit", head];
        yield* gh(checkout, "pr", "merge", input.pr, `--${method.toLowerCase()}`, ...pinned);
      }),
    );
    if (merge.outcome === "failed") return { outcome: "refused", detail: [merge.reason], report };
    // A base with a merge queue takes the pull request now and merges it later.
    const landed = yield* pullRequests.wait("merged", pr, { until: "merged", timeout: "3 hours" });
    return Option.isSome(landed) && landed.value.state === "merged"
      ? { outcome: "merged", detail: ruling.followUps, report }
      : {
          outcome: "refused",
          detail: ["The merge queue took it but hadn't merged it 3 hours later."],
          report,
        };
  }),
);

// ==== work-on ====

/** How many times an agent may push or rerun to get one pull request's checks passing. */
const UNBLOCK_TRIES = 4;

const unblockRules = `Do one of these, then stop. T3 Code waits for the checks and comes back to you if they still don't pass.

1. **It conflicts with its base.** Merge the base into the branch and resolve each hunk from both sides' intent, read from the commits and PRs behind them. Keep git's default message on the merge commit, and push. When a hunk turns on intent those sources don't settle, run \`git merge --abort\` and return \`stuck\`.
2. **A check failed because of this PR.** Fix the cause of every such failure in one push, with the failing step's command, run locally, as your loop. A step that can't run locally is verified by the push. A test changes only when the PR deliberately changed what it pins. GitHub runs \`pull_request\` workflows on the branch merged into its base, so a failure that won't reproduce may need the base merged first. When a cause isn't plain from the log and the diff, use \`/mattpocock-skills:diagnosing-bugs\`. Commit per \`/commit\`.
3. **Every failure traces to nothing the PR changes,** such as a timeout or a runner, network, or install error, and its run is on its first attempt. Rerun it with \`gh run rerun <run-id> --failed\`. A run past its first attempt, or a check from outside GitHub Actions, counts as 2.
4. **The base's latest run of the same workflow fails the same step the same way,** or the cause is out of the branch's reach, such as an expired secret or an outage. Change nothing and return \`stuck\`.

Push plainly on top of the branch's history: no force-push, no rebase. Return \`acted\` when you pushed or reran something, and say in \`reason\` what you did, or what is stuck and what would unblock it. Leave comments and reviews for the PR's author, and name any that arrived in \`reason\` too.`;

const WorkItem = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  spec: Schema.String,
  blockedBy: Schema.Array(Schema.String),
  waitingOn: Schema.Array(Schema.String),
});

const ItemReport = Schema.Struct({
  // prettier-ignore
  outcome: Schema.Literals(["merged", "held", "not ready", "draft", "PR open", "branch only", "failed", "blocked"]),
  reasons: Schema.Array(Schema.String),
  branch: Schema.optional(Schema.String),
  pr: Schema.optional(Schema.String),
  needsYou: Schema.Array(Schema.String),
  /** Each stage's own report. */
  stages: Schema.Record(Schema.String, Schema.String),
});

const workOnItem = workflow(
  "work-on-item",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      base: Schema.String,
      item: WorkItem,
      noPr: Schema.Boolean,
      ship: Schema.Boolean,
      quick: Schema.Boolean,
      model: Schema.optional(Model),
    }),
    returns: ItemReport,
  },
  Effect.fn(function* (input) {
    const { project, base, item, model } = input;
    yield* title(`${item.id} ${item.title}`);
    let report = { needsYou: [], stages: {} } as Omit<
      typeof ItemReport.Type,
      "outcome" | "reasons"
    >;
    const ended = (outcome: (typeof ItemReport.Type)["outcome"], ...reasons: Array<string>) => ({
      ...report,
      outcome,
      reasons,
    });

    // ---- Implement ----

    const { value: built } = yield* busy(
      agent("implement", {
        project,
        workspace: { type: "worktree", baseRef: `origin/${base}`, startFromOrigin: true },
        model,
        ...PATIENCE,
        timeout: "8 hours",
        brief: brief(
          `Implement this work item in your worktree, on the branch it is on.\n\n# ${item.id}: ${item.title}\n\n${item.spec}`,
          "Use `/mattpocock-skills:tdd` where possible. The seams the spec names count as agreed; where it names none, pick them and report your choice. Run typechecking and single test files regularly, and the full test suite once at the end. Commit everything to the branch per `/commit`. Don't push, and don't open a PR.",
          "Return `done`, the root of your worktree in `checkout`, its `branch`, and a `summary` that names the seams you picked. When you can't finish, set `done` to false and say why in `summary`.",
        ),
        returns: Schema.Struct({
          done: Schema.Boolean,
          checkout: Schema.String,
          branch: Schema.String,
          summary: Schema.String,
        }),
      }),
    );
    const { checkout, branch } = built;
    report = { ...report, branch, stages: { implement: built.summary } };
    if (!built.done) return ended("failed", `Implement: ${built.summary}`);
    if (checkout === project) return ended("failed", "Implement: it worked outside its worktree.");

    // ---- Polish ----

    const polished = yield* invoke("polish", polish, {
      project,
      checkout,
      base,
      spec: item.spec,
      quick: input.quick,
      model,
    });
    if (polished.outcome !== "completed") {
      return ended("failed", `Polish ${polished.outcome}: ${polished.reason}`);
    }
    const { open, needsYou: needs, report: polishReport } = polished.value;
    report = { ...report, needsYou: needs, stages: { ...report.stages, polish: polishReport } };
    if (input.noPr) return ended("branch only");

    // ---- Open the pull request ----

    const opened = yield* agent("open-pr", {
      ...inside({ project, checkout, model }),
      brief: brief(
        `Run \`/pr\` for the branch checked out at \`${checkout}\`, against \`${base}\`. Open it ${open ? "as a draft, because its polish left something open" : "ready for review"}. Return its URL.`,
        `The work item it delivers:\n\n${item.spec}`,
        data("What the implementer reported", built.summary),
        data("What polish reported", polishReport),
      ),
      returns: Schema.Struct({ url: Schema.String }),
    });
    const { url } = opened.value;
    const pr = { project, url };
    report = { ...report, pr: url };
    yield* subject(url);
    if (open) return ended("draft");
    if (!input.ship) return ended("PR open");

    // ---- Get its checks passing ----

    let thread = opened.thread;
    let evidence = polishReport;
    for (let n = 1; ; n++) {
      const at = yield* pullRequests.wait(`checks-${n}`, pr, {
        until: "checks",
        timeout: "5 hours",
      });
      if (Option.isNone(at))
        return ended("not ready", "Its checks were still running after 5 hours.");
      const { state, checks, mergeability } = at.value;
      if (state === "merged") return ended("merged");
      if (state === "closed") return ended("not ready", "It was closed.");
      if (checks !== "failing" && mergeability !== "conflicting") break;
      if (n > UNBLOCK_TRIES)
        return ended("not ready", `Still blocked after ${UNBLOCK_TRIES} tries.`);
      const unblocked = yield* busy(
        agent(`unblock-${n}`, {
          thread,
          ...PATIENCE,
          brief: brief(
            `${url} doesn't merge yet: its checks are ${checks}, and it is ${mergeability}. Work in \`${checkout}\`, and read the failures with \`gh pr checks\` and \`gh run view <run-id> --log-failed\`.`,
            unblockRules,
          ),
          returns: Schema.Struct({
            outcome: Schema.Literals(["acted", "stuck"]),
            reason: Schema.String,
          }),
        }),
      );
      thread = unblocked.thread;
      evidence = `${evidence}\n\nAfter the polish, to unblock the PR: ${unblocked.value.reason}`;
      report = {
        ...report,
        stages: { ...report.stages, [`unblock ${n}`]: unblocked.value.reason },
      };
      if (unblocked.value.outcome === "stuck") return ended("not ready", unblocked.value.reason);
    }

    // ---- Ship ----

    const shipped = yield* invoke("ship", shipIt, {
      pr: url,
      project,
      checkout,
      evidence,
      comment: true,
      model,
    });
    if (shipped.outcome !== "completed") {
      return ended("failed", `Ship ${shipped.outcome}: ${shipped.reason}`);
    }
    const { outcome, detail, report: shipReport } = shipped.value;
    report = { ...report, stages: { ...report.stages, ship: shipReport } };
    if (outcome === "merged") return ended("merged");
    return ended(outcome === "hold" ? "held" : "not ready", ...detail);
  }),
);

/** The work items, each listed after the ones that block it, so that none can block each other. */
const WorkMap = Schema.Struct({
  items: Schema.Array(WorkItem).check(
    Schema.isMinLength(1),
    Schema.makeFilter((items) =>
      items.flatMap(({ id, blockedBy }, index) => {
        const earlier = items.slice(0, index).map((item) => item.id);
        return [
          ...(earlier.includes(id) ? [`two work items have the id ${id}`] : []),
          ...blockedBy
            .filter((blocker) => !earlier.includes(blocker))
            .map((blocker) => `${id} is blocked by ${blocker}, which is not listed before it`),
        ];
      }),
    ),
  ),
});

workflow(
  "work-on",
  {
    version: 1,
    payload: Schema.Struct({
      /** The folder T3 Code has the project registered at. */
      project: Schema.String,
      /** The spec or tickets: links, paths, or the text itself. */
      work: Schema.String,
      /** The branch to cut each work item from. Defaults to the repository's default branch. */
      base: Schema.optional(Schema.String),
      /** Stop each work item after its polish. */
      noPr: Schema.optional(Schema.Boolean),
      /** Merge each pull request through ship-it. */
      ship: Schema.optional(Schema.Boolean),
      quick: Schema.optional(Schema.Boolean),
      model: Schema.optional(Model),
    }),
    returns: Schema.Struct({
      items: Schema.Record(Schema.String, ItemReport),
      report: Schema.String,
    }),
  },
  Effect.fn(function* (input) {
    const { project, model, ship = false, noPr = false, quick = false } = input;
    if (ship && noPr) return yield* stop("ship needs a PR, so it can't go with noPr");

    const mapped = yield* agent("map", {
      ...inside({ project, checkout: project, model }),
      brief: brief(
        `Split this work into work items. Change nothing.\n\n${input.work}`,
        `Each ticket is one work item, with the spec as context when there is one. A spec without tickets is one work item.

Work item B is **blocked by** work item A when B's ticket declares it, and also when the dependency is implicit:

- B needs something A produces: code, infrastructure, or data,
- B and A touch overlapping files or modules: a collision, not an order; pick one to go first and treat the other as blocked by it, or
- B's requirements hinge on a decision or interface A will establish.

A blocker is done when its PR has merged. Leave out blockers that are done.`,
        "Give each work item a short unique `id` (the ticket's own when it has one), its `title`, and a `spec` that stands alone: the ticket's text or link, plus what the wider spec says about it. `blockedBy` lists the ids of work items in this batch, and each work item comes after the ones that block it. `waitingOn` names each blocker outside the batch that is not done.",
      ),
      returns: WorkMap,
    });
    const { items } = mapped.value;
    yield* title(`Work on ${items.map(({ id }) => id).join(", ")}`);
    const base =
      input.base ??
      (yield* step(
        "base",
        { returns: Schema.String, retry: RETRY },
        gh(project, "repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"),
      ));

    // ---- Start each item once its blockers have merged ----

    const reports = new Map<string, Effect.Effect<typeof ItemReport.Type>>();
    const landed = new Set<string>();
    for (const item of items) {
      const chain = Effect.gen(function* () {
        const unstarted = (outcome: "blocked" | "failed", ...reasons: Array<string>) => ({
          ...{ outcome, reasons, needsYou: [], stages: {} },
        });
        // Whoever merges a blocker's pull request, ship-it or you, this item starts then.
        const unmerged = yield* Effect.all(
          item.blockedBy.map((id) =>
            Effect.gen(function* () {
              const { outcome, pr: url } = yield* reports.get(id);
              if (outcome === "merged") return undefined;
              if (url === undefined) return id;
              const at = yield* pullRequests.wait(
                `${item.id}/after/${id}`,
                { project, url },
                { until: "merged", timeout: "30 days" },
              );
              if (Option.isNone(at) || at.value.state !== "merged") return id;
              landed.add(id);
              return undefined;
            }),
          ),
          { concurrency: "unbounded" },
        );
        const blockers = [...item.waitingOn, ...unmerged.filter((id) => id !== undefined)];
        if (blockers.length > 0) {
          return unstarted("blocked", `Waiting for ${blockers.join(", ")} to merge.`);
        }
        const ended = yield* invoke(`${item.id}/work`, workOnItem, {
          project,
          base,
          item,
          noPr,
          ship,
          quick,
          model,
        });
        return ended.outcome === "completed"
          ? ended.value
          : unstarted("failed", `${ended.outcome}: ${ended.reason}`);
      });
      // Cached, so an item that blocks several others still runs once.
      reports.set(item.id, yield* Effect.cached(chain));
    }
    const ends = yield* Effect.all(Object.fromEntries(reports), { concurrency: "unbounded" });
    // A pull request someone merged while a later item waited for it has nothing left to report.
    const done = Object.fromEntries(
      Object.entries(ends).map(([id, end]) => [
        id,
        landed.has(id) ? { ...end, outcome: "merged" as const, reasons: [], needsYou: [] } : end,
      ]),
    );

    // ---- Report ----

    const lines = Object.entries(done).map(
      ([id, { outcome, reasons, pr, branch, needsYou: needs }]) => {
        const at = pr ?? (branch === undefined ? "" : `\`${branch}\``);
        const why = reasons.map((reason) => `- ${outcome}: ${reason}`);
        return {
          line: `- ${[id, outcome, at].filter(Boolean).join(", ")}`,
          id,
          at,
          all: [...why, ...needs],
        };
      },
    );
    return {
      items: done,
      report: [
        lines.map(({ line }) => line).join("\n"),
        sections([
          [
            "## Needs you",
            lines
              .filter(({ all }) => all.length > 0)
              .flatMap(({ id, at, all }) => [`### ${id} ${at}`.trim(), "", ...all, ""]),
          ],
        ]),
      ]
        .filter(Boolean)
        .join("\n\n")
        .trim(),
    };
  }),
);
