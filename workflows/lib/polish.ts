import { askAll, LEAVE, type PullRequest } from "./questions.ts";
import {
  brief,
  busy,
  codeReview,
  command,
  data,
  defaultBranch,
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
  sections,
  specReview,
  Thread,
  where,
} from "./shared.ts";

const { agent, invoke, step, stop, title, workflow } = T3;

const ASK_FROM_ROUND = 3;
const FIX_SENSITIVE_THROUGH_ROUND = 5;
const REREAD_ALL_FROM_FIXES = 8;

const WONT_FIX = "won't fix" as const;
const OTHER = { value: "something else", requireReason: true, description: "Say what." };

const Entry = Schema.Struct({
  ...Finding.fields,
  covers: Schema.Array(Schema.Number),
  severity: Schema.Literals(["blocker", "should", "nit"]),
  disposition: Schema.Literals(["fix", WONT_FIX, "defer", "ask"]),
  reason: Schema.String,
  candidates: Schema.Array(Schema.String),
  sensitive: Schema.Boolean,
});
const Recorded = Schema.Struct({
  ...Entry.fields,
  id: Schema.Number,
  decision: Schema.NullOr(Schema.String),
});
type Recorded = typeof Recorded.Type;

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

const Fixed = Schema.Struct({
  fixed: Schema.Array(Schema.Number),
  leftAlone: Schema.Array(Schema.Struct({ id: Schema.Number, reason: Schema.String })),
  noted: Schema.Array(Finding),
  reach: Schema.Literals(["none", "local", "flow", "reshaped"]),
  visible: Schema.Boolean,
});

const Fixes = (ids: ReadonlyArray<number>) =>
  Fixed.check(namesAll(ids, (fixes) => [...fixes.fixed, ...fixes.leftAlone.map(({ id }) => id)]));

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

const Polished = Schema.Struct({
  lead: Thread,
  spec: Schema.NullOr(Schema.String),
  live: Schema.Boolean,
  uncommitted: Schema.String,
  ledger: Schema.Array(Recorded),
  carried: Schema.Record(Schema.String, Schema.String),
  problems: Schema.Array(Schema.String),
  failures: Schema.Array(Schema.String),
  rounds: Schema.Number,
  squashed: Schema.Boolean,
  before: Schema.String,
  after: Schema.String,
});
type Polished = typeof Polished.Type;

const Branch = Schema.Struct({
  checkout: Schema.String,
  project: Schema.optional(Schema.String),
  base: Schema.optional(Schema.String),
  spec: Schema.optional(Schema.String),
  quick: Schema.optional(Schema.Boolean),
  model: Schema.optional(Model),
  lead: Schema.optional(Thread),
});

const polishRounds = workflow(
  "polish-rounds",
  {
    version: 1,
    payload: Schema.Struct({
      ...Branch.fields,
      earlier: Schema.optional(Polished),
      decided: Schema.optional(Schema.Array(Schema.Number)),
    }),
    returns: Polished,
  },
  Effect.fn(function* (input) {
    const { checkout, quick = false, earlier, decided = [] } = input;

    // #region Scope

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
        const prBase = gh(checkout, "pr", "view", "--json", "baseRefName", "--jq", ".baseRefName");
        const base =
          input.base ?? (yield* prBase.pipe(Effect.catch(() => defaultBranch(checkout))));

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

    const headAt = (name: string) =>
      step(name, { returns: Schema.String, retry: RETRY }, git(checkout, "rev-parse", "HEAD"));

    const settle = Effect.fn(function* () {
      const scope = yield* agent("scope", {
        ...(input.lead === undefined
          ? { ...inside(place), title: `Polish ${branch}` }
          : { thread: input.lead, ...PATIENCE }),
        brief: brief(
          `Settle the scope for a polish of the branch checked out at \`${checkout}\`, before any reviewer reads it. It branched at \`${fixedPoint}\`. You will be asked to make the polish's fixes in this thread later.`,
          "1. Commit the uncommitted changes that belong to the branch's work per `/commit`, and leave the rest. When the two can't be separated cleanly, commit nothing. Name what you left in `uncommitted`, or return it empty.",
          input.spec === undefined
            ? "2. Find the spec: issue references in the commit messages, the open PR, or a spec file matching the branch under `docs/`, `specs/`, or `.scratch/`. Return in `spec` where it is and what it asks for, or null when none turns up."
            : `2. Read the spec and return in \`spec\` where it is and what it asks for. The caller gave it as:\n\n${input.spec}`,
          "3. Set `live` to whether browser QA applies: the app is browser-driven, and the branch touches something a user sees.",
        ),
        returns: Schema.Struct({
          spec: Schema.NullOr(Schema.String),
          live: Schema.Boolean,
          uncommitted: Schema.String,
        }),
      });

      return { ...scope.value, lead: scope.thread };
    });

    const { lead, spec, uncommitted, live: visibleApp } = earlier ?? (yield* settle());
    const live = visibleApp && !quick;
    const specLine =
      spec === null
        ? "There is no spec, so judge the change against the intent its commits state."
        : `The spec:\n\n${spec}`;

    const start = yield* headAt("start");
    if (start === fixedPoint) {
      const left = uncommitted === "" ? "" : `, only uncommitted changes: ${uncommitted}`;

      return yield* stop(`the branch has no commits to polish${left}`);
    }

    // #endregion

    // #region Rounds

    let ledger: ReadonlyArray<Recorded> = earlier?.ledger ?? [];
    const recorded = ledger.length;
    const record = (entries: ReadonlyArray<typeof Entry.Type>) => {
      const added = entries.map((entry, index) => ({
        ...entry,
        id: ledger.length + index + 1,
        decision: null,
      }));
      ledger = [...ledger, ...added];

      return added;
    };

    const problems = [...(earlier?.problems ?? [])];
    const carried = new Map(Object.entries(earlier?.carried ?? {}));

    const carriedLine = () =>
      carried.size > 0 && data("What earlier passes carried", Object.fromEntries(carried));
    const ledgerLine = () =>
      ledger.length > 0 &&
      data(
        "What this polish has found so far. In a review, skip a finding that is here as won't fix, defer or ask. Look for regressions in what is here as fix",
        ledger.map(({ id, file, line, claim, disposition, reason, decision }) => ({
          id,
          file,
          line,
          claim,
          disposition,
          reason,
          decision,
        })),
      );

    const fix = Effect.fn(function* (name: string, entries: ReadonlyArray<Recorded>) {
      const ids = entries.map(({ id }) => id);
      const { value: fixes } = yield* agent(name, {
        thread: lead,
        ...PATIENCE,
        brief: brief(
          `Fix these findings on the branch checked out at \`${checkout}\`, whose change is \`${fixedPoint}..HEAD\`. Run every command there. Where one holds a \`decision\`, the user made it: follow it.`,
          ledgerLine(),
          carriedLine(),
          data("The findings", entries),
          fixRules,
        ),
        returns: Fixes(ids),
      });

      for (const { id, reason } of fixes.leftAlone) {
        if (!ids.includes(id)) continue;

        ledger = ledger.map((entry) =>
          entry.id === id
            ? {
                ...entry,
                disposition: WONT_FIX,
                reason: [entry.decision, reason].filter(Boolean).join(". It was left alone: "),
              }
            : entry,
        );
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

    const reviewAfter = (fixes: typeof Fixed.Type | undefined, began: string, head: string) => {
      const changedNothing = fixes === undefined || fixes.reach === "none" || head === began;
      if (quick || changedNothing) return undefined;

      return {
        from: fixes.reach === "reshaped" ? fixedPoint : began,
        effort: fixes.reach === "local" ? "low" : "medium",
        qa: live && fixes.visible,
      };
    };

    let head = start;
    let round = 0;
    let rereadAll = false;
    let next: ReturnType<typeof reviewAfter> = {
      from: fixedPoint,
      effort: quick ? "medium" : "high",
      qa: live,
    };

    if (earlier !== undefined) {
      const fixes = yield* fix(
        "decided",
        ledger.filter(({ id }) => decided.includes(id)),
      );
      head = yield* headAt("decided-head");
      next = reviewAfter(fixes, start, head);
    }

    while (next !== undefined) {
      round += 1;
      if (round > 1) yield* title(`Polish ${branch}, round ${round}`);

      const { from, effort, qa } = next;
      const reviewFrom = rereadAll ? fixedPoint : from;
      const at = (name: string) => `round-${round}/${name}`;
      const began = head;

      const pass = (name: string, passFrom: string, ...task: ReadonlyArray<string>) =>
        agent(at(name), {
          ...inside(place),
          brief: passBrief(
            { checkout, from: passFrom, to: head },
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
        .flatMap(({ name, findings }) => findings.map((finding) => ({ pass: name, ...finding })))
        .map((finding, index) => ({ number: index + 1, ...finding }));
      if (found.length === 0) break;

      const triage = yield* agent(at("triage"), {
        ...inside(place),
        brief: brief(
          `Triage what round ${round} of a polish found on the branch checked out at \`${checkout}\`. Change nothing.`,
          specLine,
          triageRules,
          (round > 1 || earlier !== undefined) && laterRounds,
          ledgerLine(),
          data("The findings", found),
        ),
        returns: Triage(found.map(({ number }) => number)),
      });
      const entries = record(
        triage.value.entries.map((entry) => {
          const late =
            round > FIX_SENSITIVE_THROUGH_ROUND || (round >= ASK_FROM_ROUND && !entry.sensitive);
          const notConverging = late && entry.disposition === "fix" && entry.severity !== "nit";
          if (!notConverging) return entry;

          return {
            ...entry,
            disposition: "ask" as const,
            reason: `Still turning up in round ${round}, so the fixes may not be converging.`,
          };
        }),
      );

      const toFix = entries.filter(({ disposition }) => disposition === "fix");
      const fixes = toFix.length === 0 ? undefined : yield* fix(at("fix"), toFix);

      rereadAll = round === 1 && (fixes?.fixed.length ?? 0) >= REREAD_ALL_FROM_FIXES;
      head = yield* headAt(at("head"));
      next = reviewAfter(fixes, began, head);
    }

    // #endregion

    // #region Simplify, deslop, squash

    const tidyFrom = earlier === undefined ? fixedPoint : start;
    const { value: tidy } = yield* agent("tidy", {
      thread: lead,
      ...PATIENCE,
      brief: brief(
        `Tidy the branch checked out at \`${checkout}\`, over the change \`${tidyFrom}..HEAD\`. Run every command there.`,
        `1. Run \`/simplify\` over that change, then commit per \`/commit\`.
2. Run \`/deslop\` over it, then commit per \`/commit\`.
3. When the commits since \`${start}\` changed anything, run the checks that cover them. Fix each failure they caused, and commit.`,
        uncommitted !== "" && `Leave these changes uncommitted:\n\n${uncommitted}`,
        earlier !== undefined &&
          earlier.failures.length > 0 &&
          data("Checks that failed last time, to return again if they still do", earlier.failures),
        ledgerLine(),
        "Return in `failures` each check you couldn't get to pass, but not one that already failed before the branch's polish. The history is squashed afterwards, so also write two commit messages per `/commit`: `fixSubject`, a `fix` subject line for everything the ledger holds as fix that was fixed since that commit, and `refactorMessage`, a whole `refactor` message for what you changed here.",
      ),
      returns: Schema.Struct({
        failures: Schema.Array(Schema.String),
        fixSubject: Schema.String,
        refactorMessage: Schema.String,
      }),
    });
    const end = yield* headAt("end");

    const handledHere = ledger.filter(({ id }) => id > recorded || decided.includes(id));
    const fixedClaims = handledHere
      .filter(({ disposition }) => disposition === "fix")
      .map(({ claim }) => `- ${claim}`);
    const fixMessage = [tidy.fixSubject, fixedClaims.join("\n")].join("\n\n");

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
        const sign = signs === "true" ? ["-S"] : [];

        let parent = start;
        for (const [sha, message] of [
          [head, fixMessage],
          [end, tidy.refactorMessage],
        ]) {
          const tree = yield* git(checkout, "rev-parse", `${sha}^{tree}`);
          if (tree === (yield* git(checkout, "rev-parse", `${parent}^{tree}`))) continue;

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

          yield* git(checkout, "update-ref", "-m", "polish: squash", "HEAD", squashed, end);
        }),
      );
    }

    // #endregion

    // #region Report

    const size = yield* step(
      "size",
      { returns: Schema.Struct({ before: Schema.String, after: Schema.String }), retry: RETRY },
      Effect.all({
        before: git(checkout, "diff", "--shortstat", fixedPoint, start),
        after: git(checkout, "diff", "--shortstat", fixedPoint, end),
      }),
    );

    return {
      lead,
      spec,
      uncommitted,
      live: visibleApp,
      ledger,
      problems,
      carried: Object.fromEntries(carried),
      failures: tidy.failures,
      rounds: (earlier?.rounds ?? 0) + round,
      squashed: squashed !== null && (earlier?.squashed ?? true),
      before: earlier?.before ?? size.before,
      after: size.after,
    };

    // #endregion
  }, busy),
);

export const reportOf = (polished: Polished, quick = false) => {
  const { ledger, problems, failures, rounds, spec, uncommitted } = polished;

  const sorted = (disposition: string) =>
    ledger.filter((entry) => entry.disposition === disposition);
  const line = (entry: Recorded, why = entry.decision) =>
    [`- **${entry.severity}** ${where(entry)}: ${entry.claim}`, why && `_${why}_`]
      .filter(Boolean)
      .join(" ");

  const needsYou = [
    ...problems.map((problem) => `- A pass didn't run. ${problem}`),
    ...failures.map((failure) => `- Failing check: ${failure}`),
    ...sorted("ask").flatMap((entry) => [
      line(entry, entry.reason),
      ...entry.candidates.map((candidate, index) => `  ${index + 1}. ${candidate}`),
    ]),
    ...sorted("defer").map((entry) => `- Separate work, ${where(entry)}: ${entry.claim}`),
  ];

  return {
    open: sorted("ask").length > 0 || problems.length > 0,
    needsYou,
    report: [
      [
        needsYou.length > 0 ? "The branch has items that need you." : "The branch is ready.",
        `${rounds} round${rounds === 1 ? "" : "s"}${rounds > 3 ? ", more than usual" : ""}.`,
        `Diff before: ${polished.before || "empty"}. After: ${polished.after || "empty"}.`,
        quick && "This was a quick polish: one round, no browser QA, no second look at the fixes.",
        spec === null && "No spec turned up, so it was judged against what its commits say.",
        uncommitted !== "" && `Left uncommitted: ${uncommitted}`,
        !polished.squashed && "Some commits were already pushed, so the history was not squashed.",
      ]
        .filter(Boolean)
        .join(" "),
      sections([
        ["## Fixed", sorted("fix").map((entry) => line(entry))],
        ["## Won't fix", sorted(WONT_FIX).map((entry) => line(entry, entry.reason))],
        ["## Needs you", needsYou],
      ]),
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
};

export const polishAndAsk = Effect.fn(function* <R>(
  run: { readonly id: string },
  branch: typeof Branch.Type,
  publish: (turn: number, polished: Polished) => Effect.Effect<PullRequest | undefined, never, R>,
) {
  const asked = new Set<number>();
  let earlier: Polished | undefined;
  let decided: ReadonlyArray<number> = [];

  for (let turn = 1; ; turn++) {
    const ended = yield* invoke(`polish-${turn}`, polishRounds, { ...branch, earlier, decided });
    if (ended.outcome !== "completed") return ended;

    const polished = ended.value;
    const pr = yield* publish(turn, polished);
    const open = polished.ledger.filter(
      ({ id, disposition }) => disposition === "ask" && !asked.has(id),
    );

    const answers = yield* askAll(
      run,
      pr,
      Object.fromEntries(
        open.map((entry) => [
          `fix-${entry.id}`,
          {
            kind: "finding",
            title: entry.claim,
            links: pr === undefined ? [] : [{ label: "The pull request", url: pr.url }],
            data: { body: [where(entry), entry.why, `_${entry.reason}_`].join("\n\n") },
            choices: [
              ...new Set(entry.candidates.map((candidate) => candidate.trim()).filter(Boolean)),
              OTHER,
              { value: WONT_FIX, description: "The code stays as it is." },
              { value: LEAVE, description: "The report lists it for later." },
            ],
          },
        ]),
      ),
    );

    const prEnded = pr !== undefined && answers.some(Option.isNone);
    if (prEnded) return { outcome: "completed" as const, value: polished };

    for (const { id } of open) asked.add(id);

    const decisions = new Map(
      open.flatMap(({ id }, index) => {
        const answer = Option.getOrUndefined(answers[index]);

        return answer === undefined || answer.choice === LEAVE ? [] : [[id, answer] as const];
      }),
    );

    earlier = {
      ...polished,
      ledger: polished.ledger.map((entry) => {
        const answer = decisions.get(entry.id);
        if (answer === undefined) return entry;

        const { choice, reason } = answer;
        const decision = `You decided: ${choice}${reason ? ` (${reason})` : ""}`;

        return choice === WONT_FIX
          ? { ...entry, disposition: WONT_FIX, reason: decision, decision }
          : { ...entry, disposition: "fix" as const, decision };
      }),
    };
    decided = [...decisions].flatMap(([id, { choice }]) => (choice === WONT_FIX ? [] : [id]));

    if (decided.length === 0) return { outcome: "completed" as const, value: earlier };
  }
});

workflow(
  "polish",
  {
    version: 1,
    payload: Branch,
    returns: Schema.Struct({
      open: Schema.Boolean,
      needsYou: Schema.Array(Schema.String),
      report: Schema.String,
    }),
    asks: { finding: "Fixes to decide" },
  },
  Effect.fn(function* (input, run) {
    yield* title(`Polish ${input.checkout.split("/").at(-1)}`);

    const polished = yield* polishAndAsk(run, input, () => Effect.succeed(undefined));
    if (polished.outcome !== "completed") return yield* stop(polished.reason);

    return reportOf(polished.value, input.quick);
  }),
);
