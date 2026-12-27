// polish, ship-it, and work-on, which runs the other two for each piece of work. They share a file
// because a workflow can invoke another only through the definition `workflow(…)` returned.
import {
  addressOf,
  brief,
  codeReviewBrief,
  data,
  defaultBranch,
  exec,
  Finding,
  gh,
  ghJson,
  git,
  inside,
  Model,
  Pass,
  passFields,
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

const { workflow, step, agent, ask, invoke, sleep, stop, title, subject, pullRequests } = T3;

// ==== polish ====

/** From this round, a serious finding is a question for a human: the fixes aren't converging. */
const ASK_FROM_ROUND = 3;
/** Findings in a sensitive area are still fixed through this round. */
const SENSITIVE_THROUGH_ROUND = 5;
/** This many fixes in round 1 makes it dense, so round 2 reads the unchanged code again. */
const DENSE = 8;

const PolishInput = Schema.Struct({
  /** The absolute path of the branch's working tree. */
  checkout: Schema.String,
  /** The folder T3 Code has the project registered at. Defaults to the repository's main worktree. */
  project: Schema.optional(Schema.String),
  /** What the branch is compared with, as a branch or a commit. */
  base: Schema.optional(Schema.String),
  /** The spec, or where to find it. */
  spec: Schema.optional(Schema.String),
  quick: Schema.optional(Schema.Boolean),
  model: Schema.optional(Model),
});

const Severity = Schema.Literals(["blocker", "should", "nit"]);
const Disposition = Schema.Literals(["fix", "won't fix", "defer", "ask", "settled"]);

const Entry = Schema.Struct({
  id: Schema.Number,
  round: Schema.Number,
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
  claim: Schema.String,
  why: Schema.String,
  sources: Schema.Array(Schema.String),
  severity: Severity,
  disposition: Disposition,
  reason: Schema.String,
  candidates: Schema.Array(Schema.String),
});
type Entry = typeof Entry.Type;

const PolishReport = Schema.Struct({
  ready: Schema.Boolean,
  rounds: Schema.Number,
  start: Schema.String,
  head: Schema.String,
  ledger: Schema.Array(Entry),
  failures: Schema.Array(Schema.String),
  report: Schema.String,
});

const Checks = Schema.Struct({
  ran: Schema.Boolean,
  note: Schema.String,
  checks: Schema.Array(Schema.Struct({ name: Schema.String, passed: Schema.Boolean })),
  findings: Schema.Array(
    Schema.Struct({ ...Finding.fields, causedByBranch: Schema.Boolean }),
  ),
});

const Fixture = Schema.Struct({
  name: Schema.String,
  reach: Schema.String,
  effects: Schema.String,
});
const Qa = Schema.Struct({ ...passFields, fixtures: Schema.Array(Fixture) });

const Triage = Schema.Struct({
  entries: Schema.Array(
    Schema.Struct({
      findings: Schema.Array(Schema.Number),
      file: Schema.NullOr(Schema.String),
      line: Schema.NullOr(Schema.Number),
      claim: Schema.String,
      why: Schema.String,
      severity: Severity,
      disposition: Disposition,
      reason: Schema.String,
      candidates: Schema.Array(Schema.String),
      sensitive: Schema.Boolean,
      recurrenceOf: Schema.NullOr(Schema.Number),
      touches: Schema.Array(Schema.String),
    }),
  ),
});

const Fixes = Schema.Struct({
  fixed: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      change: Schema.String,
      movedBehaviour: Schema.Boolean,
      reach: Schema.Literals(["local", "flow", "reshaped"]),
      visible: Schema.Boolean,
    }),
  ),
  leftAlone: Schema.Array(Schema.Struct({ id: Schema.Number, reason: Schema.String })),
  noted: Schema.Array(Finding),
});

const triageRules = `Merge findings that make the same claim into one entry that lists every number it covers. Every finding belongs to exactly one entry. Then judge each entry on its face, whatever its pass called it.

The **severity** is measured against the spec, or the intent the commits state when there is none:

- **blocker**: the case the spec intends is wrong.
- **should**: a real bug that callers will hit within the spec.
- **nit**: everything else, including other paths, rare cases, and small costs.

The **disposition**:

- **fix**: valid, and fixed this round.
- **won't fix**: invalid, or the change costs more than it earns.
- **defer**: valid, but separate work.
- **ask**: the fix is a one-way door, as \`/merge-risk\` defines it, and you lack a strong case for which way to go.
- **settled**: its fix would undo a fix from an earlier round. The earlier fix stands; name it in \`reason\`.

For each entry also return:

- \`reason\`: one line on the disposition.
- \`candidates\`: the candidate fixes, your recommendation first, for every **ask**, **blocker** and **should**. Otherwise empty.
- \`sensitive\`: whether it is a bug in security, auth, permissions, data loss, or concurrency.
- \`recurrenceOf\`: the ledger id of an earlier fix, when this is the bug it fixed, back by a new route. Otherwise null.
- \`touches\`: the files its fix will change, for a **fix**.`;

const laterRoundRules = `This is round 2 or later, so a naming finding, test names included, is a **fix** only when the name misleads: it claims something the code doesn't do, or contradicts the project's glossary. A name that could merely be better is **won't fix**.`;

const ledgerFor = (ledger: ReadonlyArray<Entry>) =>
  ledger.length === 0
    ? undefined
    : [
        "The ledger so far. Skip any finding it holds as won't fix, defer, ask, or settled. Look for regressions in what it holds as fix:",
        data(
          "The ledger",
          ledger.map(({ why, sources, severity, candidates, ...entry }) => entry),
        ),
      ].join("\n\n");

/** Groups fixes that touch a file in common, so two agents never edit the same one at once. */
const clustersOf = <F extends { readonly touches: ReadonlyArray<string> }>(
  fixes: ReadonlyArray<F>,
) => {
  let clusters: Array<{ files: Set<string>; fixes: Array<F> }> = [];
  for (const fix of fixes) {
    const joined = clusters.filter(({ files }) => fix.touches.some((file) => files.has(file)));
    clusters = [
      ...clusters.filter((cluster) => !joined.includes(cluster)),
      {
        files: new Set([...joined.flatMap(({ files }) => [...files]), ...fix.touches]),
        fixes: [...joined.flatMap((cluster) => cluster.fixes), fix],
      },
    ];
  }
  return clusters.map((cluster) => cluster.fixes);
};

/** Squashes what polish committed into a `fix` and a `refactor` commit, unless it was pushed. */
const squash = (
  cwd: string,
  shas: { readonly start: string; readonly fixed: string; readonly end: string },
  messages: { readonly fix: string; readonly refactor: string },
) =>
  Effect.gen(function* () {
    const { start, fixed, end } = shas;
    const head = yield* git(cwd, "rev-parse", "HEAD");
    const treeOf = (sha: string) => git(cwd, "rev-parse", `${sha}^{tree}`);
    const endTree = yield* treeOf(end);
    if (head !== end) {
      // An earlier try of this step already moved the branch.
      if ((yield* treeOf(head)) === endTree) return { head, pushed: false };
      return yield* Effect.fail(new Error(`HEAD moved to ${head} while polish was running.`));
    }
    const count = (...revisions: ReadonlyArray<string>) =>
      Effect.map(git(cwd, "rev-list", "--count", ...revisions), Number);
    const made = yield* count(`${start}..${end}`);
    const local = yield* count(end, `^${start}`, "--not", "--remotes");
    if (made === 0) return { head, pushed: false };
    if (local < made) return { head, pushed: true };

    const signing = yield* exec("git", ["config", "--type=bool", "commit.gpgsign"], { cwd });
    const sign = signing.stdout.trim() === "true" ? ["-S"] : [];
    let parent = start;
    let parentTree = yield* treeOf(start);
    for (const [sha, message] of [
      [fixed, messages.fix],
      [end, messages.refactor],
    ] as const) {
      const tree = yield* treeOf(sha);
      if (tree === parentTree) continue;
      parent = yield* command("git", ["commit-tree", tree, "-p", parent, ...sign, "-F", "-"], {
        cwd,
        input: message,
      });
      parentTree = tree;
    }
    yield* git(cwd, "update-ref", "-m", "polish: squash", "HEAD", parent, end);
    return { head: parent, pushed: false };
  });

/** What polish leaves for a human: failing checks, then questions, then separate work. */
const needsYou = (ledger: ReadonlyArray<Entry>, failures: ReadonlyArray<string>) => [
  ...failures.map((failure) => `- Failing check: ${failure}`),
  ...ledger
    .filter(({ disposition }) => disposition === "ask")
    .flatMap((entry) => [
      `- **${entry.severity}** ${where(entry)}: ${entry.claim} _${entry.reason}_`,
      ...entry.candidates.map(
        (candidate, index) => `  ${index + 1}. ${candidate}${index === 0 ? " (recommended)" : ""}`,
      ),
    ]),
  ...ledger
    .filter(({ disposition }) => disposition === "defer")
    .map((entry) => `- Separate work, ${where(entry)}: ${entry.claim}`),
];

const polishReport = (
  ledger: ReadonlyArray<Entry>,
  facts: {
    readonly quick: boolean;
    readonly rounds: number;
    readonly before: string;
    readonly after: string;
    readonly pushed: boolean;
    readonly notes: ReadonlyArray<string>;
    readonly failures: ReadonlyArray<string>;
  },
) => {
  const having = (...dispositions: ReadonlyArray<string>) =>
    ledger.filter((entry) => dispositions.includes(entry.disposition));
  const needs = needsYou(ledger, facts.failures);
  const opening = [
    needs.length > 0 ? "The branch has items that need you." : "The branch is ready.",
    `${facts.rounds} round${facts.rounds === 1 ? "" : "s"}${facts.rounds > 3 ? ", more than usual" : ""}.`,
    `Diff before: ${facts.before || "empty"}. After: ${facts.after || "empty"}.`,
    facts.quick &&
      "This was a quick polish: one round, with no browser QA and no second look at the fixes.",
    facts.pushed && "Some of its commits were already pushed, so the history was not squashed.",
    ...facts.notes,
  ];
  return [
    opening.filter(Boolean).join(" "),
    sections([
      [
        "## Fixed",
        having("fix").map((entry) => `- **${entry.severity}** ${where(entry)}: ${entry.claim}`),
      ],
      [
        "## Won't fix",
        having("won't fix", "settled").map(
          (entry) => `- ${where(entry)}: ${entry.claim} _${entry.reason}_`,
        ),
      ],
      ["## Needs you", needs],
    ]),
  ]
    .filter(Boolean)
    .join("\n\n");
};

const polish = workflow(
  "polish",
  {
    version: 1,
    payload: PolishInput,
    returns: PolishReport,
    asks: { scope: "Polish needs its scope" },
  },
  Effect.fn(function* (input) {
    const { checkout } = input;
    const quick = input.quick === true;

    // ---- Scope ----

    const repository = yield* step(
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
        const pr = yield* exec("gh", ["pr", "view", "--json", "baseRefName"], { cwd: checkout });
        const base =
          input.base ??
          (pr.code === 0 ? JSON.parse(pr.stdout).baseRefName : yield* defaultBranch(checkout));
        // A base that only exists here, or is a commit, has nothing to fetch.
        yield* exec("git", ["fetch", "--quiet", "origin", base], { cwd: checkout });
        const remote = yield* exec(
          "git",
          ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`],
          { cwd: checkout },
        );
        return {
          project: input.project ?? worktrees.split("\n")[0].replace(/^worktree /, ""),
          branch: yield* git(checkout, "rev-parse", "--abbrev-ref", "HEAD"),
          fixedPoint: yield* git(
            checkout,
            ...["merge-base", "HEAD", remote.code === 0 ? remote.stdout.trim() : base],
          ),
        };
      }),
    );
    const { fixedPoint } = repository;
    const place = { project: repository.project, checkout, model: input.model };
    yield* title(`Polish ${repository.branch}`);

    const scope = yield* agent("scope", {
      ...inside(place),
      brief: brief(
        `Settle the scope for a polish of the branch checked out at \`${checkout}\`, before any reviewer reads it. It branched at \`${fixedPoint}\`.`,
        "1. Commit the uncommitted changes that belong to the branch's work per `/commit`, and leave the rest uncommitted. When the two can't be separated cleanly, commit nothing and set `uncommitted` to `unclear`, with what is mixed up in `detail`.",
        input.spec === undefined
          ? "2. Find the spec: issue references in the commit messages, the open PR, or a spec file matching the branch under `docs/`, `specs/`, or `.scratch/`. Return in `spec` where it is and what it asks for, or null when none turns up."
          : `2. Read the spec and return in \`spec\` where it is and what it asks for. The caller gave it as:\n\n${input.spec}`,
        "3. Set `live` to whether browser QA applies: the app is browser-driven, and the branch touches something a user sees.",
      ),
      returns: Schema.Struct({
        uncommitted: Schema.Literals(["none", "committed", "unclear"]),
        detail: Schema.String,
        spec: Schema.NullOr(Schema.String),
        live: Schema.Boolean,
      }),
    });

    if (scope.value.uncommitted === "unclear") {
      const answer = yield* ask("uncommitted", {
        kind: "scope",
        title: `Which uncommitted changes belong to ${repository.branch}?`,
        data: { body: scope.value.detail },
        choices: [
          { value: "commit them all" },
          { value: "commit some", requireReason: true, description: "Say which ones." },
          { value: "leave them all" },
        ],
      });
      if (Option.isSome(answer) && answer.value.choice !== "leave them all") {
        yield* agent("commit", {
          thread: scope.thread,
          brief: brief(
            answer.value.choice === "commit them all"
              ? "Commit every uncommitted change per `/commit`."
              : `Commit these uncommitted changes per \`/commit\`, and leave the rest: ${answer.value.reason}`,
          ),
          returns: Schema.Struct({ committed: Schema.Boolean }),
          ...PATIENCE,
        });
      }
    }

    let spec = scope.value.spec ?? input.spec;
    if (spec === undefined && !quick) {
      const answer = yield* ask("spec", {
        kind: "scope",
        title: `Where is the spec for ${repository.branch}?`,
        choices: [
          { value: "there is none" },
          { value: "use this", requireReason: true, description: "Give a link, a path, or the text." },
        ],
      });
      if (Option.isSome(answer) && answer.value.choice === "use this") spec = answer.value.reason;
    }
    const specLine =
      spec === undefined
        ? "There is no spec, so judge the change against the intent its commits state."
        : `The spec:\n\n${spec}`;
    const live = scope.value.live && !quick;

    const headOf = (name: string) =>
      step(name, { returns: Schema.String, retry: RETRY }, git(checkout, "rev-parse", "HEAD"));
    const sizeOf = (name: string) =>
      step(
        name,
        { returns: Schema.String, retry: RETRY },
        git(checkout, "diff", "--shortstat", fixedPoint, "HEAD"),
      );
    const start = yield* headOf("start");
    if (start === fixedPoint) return yield* stop("the branch has no commits to polish");
    const before = yield* sizeOf("size-before");
    const leftovers = yield* step(
      "leftovers",
      { returns: Schema.String, retry: RETRY },
      git(checkout, "status", "--porcelain"),
    );

    // ---- Rounds ----

    let ledger: Array<Entry> = [];
    let fixtures: ReadonlyArray<typeof Fixture.Type> = [];
    const notes: Array<string> = [];
    let round = 1;
    let head = start;
    let plan = {
      from: fixedPoint,
      reviewFrom: fixedPoint,
      effort: quick ? "medium" : "high",
      specReview: !quick || spec !== undefined,
      qa: live,
    };

    while (true) {
      const at = (name: string) => `round-${round}/${name}`;
      const context = (from: string) =>
        [
          `You are one pass in round ${round} of a polish of the branch checked out at \`${checkout}\`. Run every command there. Review the commits \`${from}..${head}\`; HEAD is \`${head}\`.`,
          READ_ONLY,
          specLine,
          ledgerFor(ledger),
        ] as const;

      const [checks, review, specReview, qa] = yield* Effect.all(
        [
          agent(at("checks"), {
            ...inside(place),
            brief: brief(
              ...context(plan.from),
              "Run the project's tests, typecheck, and lint that cover the change, in their read-only forms. Return each check's result, and each failure as a finding whose `causedByBranch` says whether the branch caused it. Skip the failures the ledger already calls pre-existing.",
              RETURN_FINDINGS,
            ),
            returns: Checks,
          }),
          agent(at("code-review"), {
            ...inside(place),
            brief: brief(
              ...context(plan.reviewFrom),
              codeReviewBrief(plan.effort, plan.reviewFrom, head),
              RETURN_FINDINGS,
            ),
            returns: Pass,
          }),
          plan.specReview
            ? agent(at("spec-review"), {
                ...inside(place),
                brief: brief(
                  ...context(plan.from),
                  specReviewBrief(plan.from, head),
                  RETURN_FINDINGS,
                ),
                returns: Pass,
              })
            : Effect.succeed(undefined),
          plan.qa
            ? agent(at("qa"), {
                ...inside(place),
                brief: brief(
                  ...context(plan.from),
                  "Invoke `/qa` on that range.",
                  fixtures.length === 0
                    ? "Build the test data its flows need, and return it in `fixtures`: each with how to reach it (ID, URL, or sign-in), and where its flow's effects land outside the app, such as a CRM record or an analytics event."
                    : data("Fixtures an earlier round built. Use them, and return them with any you add", fixtures),
                  RETURN_FINDINGS,
                  "Give each failure's repro in `why`: the steps, then expected against actual.",
                ),
                returns: Qa,
              })
            : Effect.succeed(undefined),
        ],
        { concurrency: "unbounded" },
      );
      if (qa !== undefined && qa.value.fixtures.length > 0) fixtures = qa.value.fixtures;

      const passes = [
        ["checks", checks],
        ["/code-review", review],
        ["/mattpocock-skills:code-review", specReview],
        ["/qa", qa],
      ] as const;
      for (const [name, pass] of passes) {
        if (pass !== undefined && !pass.value.ran)
          notes.push(`In round ${round}, ${name} did not run: ${pass.value.note}`);
      }

      // ---- Triage ----

      const found = passes
        .flatMap(([source, pass]) =>
          (pass?.value.findings ?? []).map((finding) => ({ source, ...finding })),
        )
        .map((finding, index) => ({ number: index + 1, ...finding }));
      let entries: ReadonlyArray<(typeof Triage.Type)["entries"][number]> = [];
      let missed = found;
      if (found.length > 0) {
        const triage = yield* agent(at("triage"), {
          ...inside(place),
          brief: brief(
            `Triage the findings from round ${round} of a polish of the branch checked out at \`${checkout}\`. Change nothing.`,
            specLine,
            triageRules,
            round > 1 && laterRoundRules,
            ledgerFor(ledger),
            data("The findings", found),
          ),
          returns: Triage,
        });
        const unplaced = (placed: typeof entries) =>
          found.filter(({ number }) => !placed.some((entry) => entry.findings.includes(number)));
        entries = triage.value.entries;
        missed = unplaced(entries);
        if (missed.length > 0) {
          const again = yield* agent(at("triage-again"), {
            thread: triage.thread,
            brief: `No entry covers these findings: ${missed.map(({ number }) => number).join(", ")}. Return the whole list of entries again, with every finding in exactly one.`,
            returns: Triage,
            ...PATIENCE,
          });
          entries = again.value.entries;
          missed = unplaced(entries);
        }
      }

      // The rules that don't need judgement are applied here, whatever triage returned.
      const seriousIsAsk = (sensitive: boolean) =>
        round > SENSITIVE_THROUGH_ROUND || (round >= ASK_FROM_ROUND && !sensitive);
      const judged = [
        ...entries.map((entry) => {
          const covered = found.filter(({ number }) => entry.findings.includes(number));
          const caused = covered.map((finding) =>
            "causedByBranch" in finding ? finding.causedByBranch : undefined,
          );
          let { severity, disposition, reason } = entry;
          if (caused.includes(true)) {
            severity = "blocker";
            if (disposition !== "ask") disposition = "fix";
          } else if (caused.length > 0 && caused.every((byBranch) => byBranch === false)) {
            disposition = "won't fix";
            reason = "Pre-existing: the branch didn't cause it.";
          }
          if (disposition === "fix" && severity !== "nit" && seriousIsAsk(entry.sensitive)) {
            disposition = "ask";
            reason = `Still turning up in round ${round}, so the fixes may not be converging.`;
          }
          return { ...entry, severity, disposition, reason, covered };
        }),
        ...missed.map((finding) => ({
          ...finding,
          severity: "should" as const,
          disposition: "ask" as const,
          reason: "Triage left it unplaced.",
          candidates: [],
          recurrenceOf: null,
          touches: [],
          covered: [finding],
        })),
      ].map((entry, index) => ({ ...entry, id: ledger.length + index + 1 }));

      ledger = [
        ...ledger,
        ...judged.map((entry): Entry => ({
          id: entry.id,
          round,
          file: entry.file,
          line: entry.line,
          claim: entry.claim,
          why: entry.why,
          sources: [...new Set(entry.covered.map(({ source }) => source))],
          severity: entry.severity,
          disposition: entry.disposition,
          reason: entry.reason,
          candidates: entry.candidates,
        })),
      ];

      // ---- Fix ----

      const toFix = judged.filter(({ disposition }) => disposition === "fix");
      const settled = judged.some(({ disposition }) => disposition === "settled");
      const roundStart = head;
      const fixCluster = (cluster: typeof toFix, name: string) =>
        agent(at(name), {
          ...inside(place),
          brief: brief(
            `Fix these findings on the branch checked out at \`${checkout}\`. Run every command there.`,
            specLine,
            data(
              "The findings",
              cluster.map(({ id, file, line, claim, why, severity, candidates, recurrenceOf }) => ({
                ...{ id, file, line, claim, why, severity, candidates },
                earlierFix: ledger.find((entry) => entry.id === recurrenceOf),
              })),
            ),
            `- Confirm each finding holds before changing code. One that doesn't goes in \`leftAlone\` with the reason.
- A finding with an \`earlierFix\` is that bug back by a new route. That fix was too shallow, so target the cause they share.
- Fix the class: find the same bug elsewhere in the code the branch changes (\`git diff ${fixedPoint} HEAD\`) and fix those instances too. Return any instance outside it in \`noted\`, unfixed.
- Trace every path into the code you change and run the tests that cover it, so the fix lands no regression.
- Commit per \`/commit\`. Other agents are fixing other files in this checkout at the same time, so stage and commit only your own files by path, and try again when git's index is locked.`,
            `Return every finding's id in \`fixed\` or \`leftAlone\`. For each fix, say what changed, whether behaviour moved, and its \`reach\`: \`local\` for a small, contained fix; \`flow\` when it changed control flow, error handling, or state shared across callers; \`reshaped\` when it reshaped the branch's change. Set \`visible\` when it touches something a user sees.`,
          ),
          returns: Fixes,
        });
      // A fix that couldn't say which files it touches runs alone, after the others.
      const clusters = clustersOf(toFix.filter(({ touches }) => touches.length > 0));
      const homeless = toFix.filter(({ touches }) => touches.length === 0);
      const results = yield* Effect.all(
        clusters.map((cluster, index) => fixCluster(cluster, `fix-${index + 1}`)),
        { concurrency: 4 },
      );
      if (homeless.length > 0) results.push(yield* fixCluster(homeless, "fix-rest"));

      const fixed = results.flatMap(({ value }) => value.fixed);
      const leftAlone = results.flatMap(({ value }) => value.leftAlone);
      for (const { id } of toFix) {
        if (fixed.some((fix) => fix.id === id)) continue;
        const reason = leftAlone.find((item) => item.id === id)?.reason;
        ledger = ledger.map((entry) =>
          entry.id !== id
            ? entry
            : reason === undefined
              ? { ...entry, disposition: "ask", reason: "Its fixer never said whether it was fixed." }
              : { ...entry, disposition: "won't fix", reason },
        );
      }
      for (const noted of results.flatMap(({ value }) => value.noted)) {
        ledger.push({
          ...noted,
          id: ledger.length + 1,
          round,
          sources: ["fix"],
          severity: "nit",
          disposition: "defer",
          reason: "The same bug, outside the code this branch changes.",
          candidates: [],
        });
      }
      if (toFix.length > 0) head = yield* headOf(at("head"));

      // ---- Plan the next round ----

      const landed = fixed.flatMap((fix) => {
        const finding = toFix.find(({ id }) => id === fix.id);
        return finding === undefined ? [] : [{ ...fix, finding }];
      });
      const again = landed.some((fix) => fix.movedBehaviour && fix.finding.severity !== "nit");
      if (quick || !again || head === roundStart) break;

      const reshaped = landed.some(({ reach }) => reach === "reshaped");
      const deep = landed.some(
        ({ reach, finding }) => reach !== "local" || finding.recurrenceOf !== null,
      );
      const from = reshaped ? fixedPoint : roundStart;
      plan = {
        from,
        // A dense round leaves misses in unchanged code. A settled finding predicts more
        // oscillation, which calls for less review rather than more.
        reviewFrom: round === 1 && landed.length >= DENSE && !settled ? fixedPoint : from,
        effort: deep && !settled ? "medium" : "low",
        specReview: !settled,
        qa: live && landed.some(({ visible }) => visible),
      };
      round += 1;
      yield* title(`Polish ${repository.branch}, round ${round}`);
    }

    // ---- Simplify, deslop, squash ----

    const fixedHead = head;
    const fixes = ledger.filter(({ disposition }) => disposition === "fix");
    const tidy = yield* agent("tidy", {
      ...inside(place),
      brief: brief(
        `Tidy the branch checked out at \`${checkout}\`, whose diff is \`${fixedPoint}..HEAD\`. Run every command there.`,
        `1. Run \`/simplify\` over the branch diff, then commit per \`/commit\`.
2. Run \`/deslop\` over it, then commit per \`/commit\`.
3. When the commits since \`${start}\` changed anything, run the checks that cover them. Fix each failure they caused, and commit.`,
        leftovers !== "" &&
          `These changes were uncommitted before the polish began. Leave them that way:\n\n${leftovers}`,
        ledgerFor(ledger),
        `Return what each skill changed, and each check's result, with \`preExisting\` set on a failure these commits didn't cause.`,
        `Also write two commit messages per \`/commit\`, since the history is squashed afterwards. \`fixSubject\` is a \`fix\` subject line for the ledger's fixes as a whole. \`refactorMessage\` is a whole \`refactor\` message for what you changed.`,
      ),
      returns: Schema.Struct({
        simplify: Schema.String,
        deslop: Schema.String,
        checks: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            passed: Schema.Boolean,
            preExisting: Schema.Boolean,
            detail: Schema.String,
          }),
        ),
        fixSubject: Schema.String,
        refactorMessage: Schema.String,
      }),
    });
    const end = yield* headOf("tidied");
    const squashed = yield* step(
      "squash",
      { returns: Schema.Struct({ head: Schema.String, pushed: Schema.Boolean }) },
      squash(
        checkout,
        { start, fixed: fixedHead, end },
        {
          fix: [
            tidy.value.fixSubject.trim() || "fix: address review findings",
            fixes.map((entry) => `- ${entry.claim}`).join("\n"),
          ].join("\n\n"),
          refactor: tidy.value.refactorMessage.trim() || "refactor: simplify the branch's changes",
        },
      ),
    );

    // ---- Report ----

    const failures = tidy.value.checks
      .filter((check) => !check.passed && !check.preExisting)
      .map((check) => `${check.name}. ${check.detail}`);
    const report = polishReport(ledger, {
      quick,
      rounds: round,
      before,
      after: yield* sizeOf("size-after"),
      pushed: squashed.pushed,
      notes,
      failures,
    });
    return {
      ready:
        failures.length === 0 &&
        !ledger.some(({ disposition }) => disposition === "ask" || disposition === "defer"),
      rounds: round,
      start,
      head: squashed.head,
      ledger,
      failures,
      report,
    };
  }),
);

// ==== ship-it ====

const ShipInput = Schema.Struct({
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
});

const ShipReport = Schema.Struct({
  outcome: Schema.Literals(["not ready", "merged", "merge", "hold", "refused"]),
  detail: Schema.Array(Schema.String),
  head: Schema.String,
  report: Schema.String,
});

const GROUNDS = ["unmet precondition", "unblessed one-way door", "unproven high-stakes change"];

const Ruling = Schema.Struct({
  verdict: Schema.Literals(["merge", "hold"]),
  grounds: Schema.Array(
    Schema.Struct({
      ground: Schema.Literals(GROUNDS),
      ruledOut: Schema.Boolean,
      evidence: Schema.String,
      holds: Schema.Array(
        Schema.Struct({
          at: Schema.String,
          concern: Schema.String,
          check: Schema.String,
        }),
      ),
    }),
  ),
  followUps: Schema.Array(Schema.String),
});

const judgeBrief = `You rule whether a PR merges with no human review: **merge** or **hold**. A hold sends the PR to a human, so a wrong hold costs minutes; a wrong merge can cost an outage or lost data. Assume a merge reaches production at once.

Run \`/merge-risk\` on the PR, its head commit, and the evidence below, then rule on its report. Its definitions apply here.

Only three **grounds** can hold a PR. Rule out each one against the report; a ground you cannot rule out is a hold. An entry whose check or citation does not support it rules nothing out, and without a report for the head commit no ground can be ruled out. Style, papercuts, cosmetic and UX issues, low-impact bugs, and designs you would have done differently are follow-ups at most.

- **unmet precondition**: a precondition the report marks unmet or couldn't verify.
- **unblessed one-way door**: a one-way door the report marks not blessed.
- **unproven high-stakes change**: a high-stakes change the report shows with no evidence, or with a ledger finding still open.

Every hold points at the specific thing in \`at\` (a file and line, a precondition, an effect), states the concern, and says in \`check\` what a human should check to clear it. A concern that cannot name all three is a follow-up.

Return all three grounds, each ruled out with the evidence that rules it out, or with its holds. \`followUps\` takes the report's later work, and anything worth a human's attention that does not hold. All of it may be posted on the PR, so write it for a reviewer per \`/humanize\`.`;

const PullRequestState = Schema.Struct({
  state: Schema.String,
  isDraft: Schema.Boolean,
  mergeable: Schema.String,
  headRefOid: Schema.String,
  number: Schema.Number,
  title: Schema.String,
});

/** The pull request's state, once GitHub has worked out whether it merges cleanly. */
const pullRequestState = (cwd: string, url: string) => {
  const fields = Object.keys(PullRequestState.fields).join(",");
  const read = ghJson(cwd, "pr", "view", url, "--json", fields);
  return Effect.gen(function* () {
    let state = yield* read;
    for (let tries = 0; state.state === "OPEN" && state.mergeable === "UNKNOWN" && tries < 10; tries++) {
      yield* Effect.sleep("3 seconds");
      state = yield* read;
    }
    return state;
  });
};

const Check = Schema.Struct({ name: Schema.String, bucket: Schema.String, link: Schema.String });

/** The checks on the head commit. `gh` exits with an error for failing, pending, or no checks. */
const checksOn = (cwd: string, url: string, ...flags: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const args = ["pr", "checks", url, "--json", "name,bucket,link", ...flags];
    const { code, stdout, stderr } = yield* exec("gh", args, { cwd });
    if (stdout.trim().startsWith("[")) return JSON.parse(stdout);
    if (/no (required )?checks reported/.test(stderr)) return [];
    return yield* Effect.fail(new Error(`gh pr checks: ${stderr.trim() || `exit ${code}`}`));
  });

const MERGE_FLAGS = { MERGE: "--merge", SQUASH: "--squash", REBASE: "--rebase" };

const shipIt = workflow(
  "ship-it",
  { version: 1, payload: ShipInput, returns: ShipReport },
  Effect.fn(function* (input) {
    const { pr } = input;
    const cwd = input.checkout ?? input.project;
    const place = { project: input.project, checkout: cwd, model: input.model };
    yield* subject(pr);

    // ---- Readiness ----

    const readiness = yield* step(
      "readiness",
      {
        returns: Schema.Struct({
          ...PullRequestState.fields,
          required: Schema.Array(Check),
          open: Schema.Array(Thread),
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        return {
          ...(yield* pullRequestState(cwd, pr)),
          required: yield* checksOn(cwd, pr, "--required"),
          open: (yield* reviewThreads(cwd, pr)).filter((thread) => !thread.resolved),
        };
      }),
    );
    const head = readiness.headRefOid;
    yield* title(`Ship #${readiness.number} ${readiness.title}`);

    const failing = [
      readiness.state !== "OPEN" && `It is ${readiness.state.toLowerCase()}, not open.`,
      readiness.isDraft && "It is a draft.",
      readiness.mergeable === "CONFLICTING" && "It conflicts with its base.",
      readiness.mergeable === "UNKNOWN" && "GitHub hasn't worked out whether it merges cleanly.",
      ...readiness.required
        .filter((check) => check.bucket !== "pass" && check.bucket !== "skipping")
        .map((check) => `The required check ${check.name} is ${check.bucket}: ${check.link}`),
    ].filter((reason) => reason !== false);

    if (failing.length === 0 && readiness.open.length > 0) {
      const threads = yield* agent("threads", {
        ...inside(place),
        brief: brief(
          `These are the unresolved review threads on ${pr}. Return the URL of each one that still asks for a change or an answer, with what it asks. A thread that only explains the diff asks for neither. Change nothing.`,
          data("The threads", readiness.open),
        ),
        returns: Schema.Struct({
          asking: Schema.Array(Schema.Struct({ url: Schema.String, asks: Schema.String })),
        }),
      });
      failing.push(
        ...threads.value.asking.map(({ url, asks }) => `An open thread asks: ${asks} ${url}`),
      );
    }
    if (failing.length > 0) {
      return {
        outcome: "not ready",
        detail: failing,
        head,
        report: ["**Not ready**", ...failing.map((reason) => `- ${reason}`)].join("\n"),
      };
    }

    // ---- The judge ----

    const judge = yield* agent("judge", {
      ...inside(place),
      brief: brief(
        judgeBrief,
        `The PR is ${pr}, at head commit \`${head}\`. Stay read-only. Your checkout may be on another commit, so fetch the head and read files with \`git show ${head}:<path>\`.`,
        "Take evidence from the PR's body, comments, and checks, and from any spec they link. Take outputs only, and leave the author's reasoning and confidence with the author.",
        input.evidence !== undefined && data("Evidence from earlier work", input.evidence),
      ),
      returns: Ruling,
    });
    const ruling = judge.value;
    // A merge needs all three grounds ruled out, whatever the verdict says.
    const ruledOut = (ground: string) => {
      const entries = ruling.grounds.filter((entry) => entry.ground === ground);
      return entries.length > 0 && entries.every((entry) => entry.ruledOut && entry.holds.length === 0);
    };
    const merges = ruling.verdict === "merge" && GROUNDS.every(ruledOut);
    const holds = ruling.grounds.flatMap(({ ground, holds }) =>
      holds.map((hold) => `${ground}, ${hold.at}: ${hold.concern} To clear it: ${hold.check}`),
    );
    const unruled = GROUNDS.filter((ground) => !ruledOut(ground)).filter(
      (ground) => !ruling.grounds.some((entry) => entry.ground === ground && entry.holds.length > 0),
    );
    const report = [
      `**${merges ? "merge" : "hold"}** at ${head}`,
      sections([
        [
          "### Grounds",
          [
            ...ruling.grounds
              .filter((entry) => entry.holds.length === 0 && entry.ruledOut)
              .map((entry) => `- ${entry.ground}: ruled out. ${entry.evidence}`),
            ...holds.map((hold) => `- ${hold}`),
            ...unruled.map((ground) => `- ${ground}: not ruled out.`),
          ],
        ],
        ["### Follow-ups", ruling.followUps.map((item) => `- ${item}`)],
      ]),
    ].join("\n\n");

    // ---- Act ----

    let outcome = merges ? "merge" : "hold";
    let detail = merges
      ? ruling.followUps
      : [...holds, ...unruled.map((ground) => `${ground}: not ruled out.`)];
    if (merges && input.dryRun !== true) {
      const merge = yield* step.try(
        "merge",
        { returns: Schema.Boolean },
        Effect.gen(function* () {
          const isMerged = Effect.map(
            ghJson(cwd, "pr", "view", pr, "--json", "state"),
            ({ state }) => state === "MERGED",
          );
          if (yield* isMerged) return true;
          const { owner, repo } = addressOf(pr);
          const settings = yield* ghJson(
            cwd,
            ...["repo", "view", `${owner}/${repo}`, "--json", "viewerDefaultMergeMethod"],
          );
          const method = MERGE_FLAGS[settings.viewerDefaultMergeMethod] ?? "--merge";
          yield* gh(cwd, "pr", "merge", pr, method, "--match-head-commit", head);
          return yield* isMerged;
        }),
      );
      if (merge.outcome === "failed") {
        outcome = "refused";
        detail = [merge.reason];
      } else if (merge.value) {
        outcome = "merged";
      } else {
        // The base has a merge queue, which took the pull request instead of merging it.
        const landed = yield* pullRequests.wait(
          "merge-queue",
          { project: input.project, url: pr },
          { until: "merged", timeout: "3 hours" },
        );
        const merged = Option.isSome(landed) && landed.value.state === "merged";
        outcome = merged ? "merged" : "refused";
        if (!merged) detail = ["The merge queue took it but didn't merge it."];
      }
    }
    if (input.comment === true) {
      yield* step(
        "comment",
        { returns: Schema.Void },
        Effect.asVoid(
          command("gh", ["pr", "comment", pr, "--body-file", "-"], { cwd, input: report }),
        ),
      );
    }
    return { outcome, detail, head, report };
  }),
);

// ==== work-on ====

/** How many times one work item may push while getting its checks to pass. */
const PUSH_CAP = 3;
/** Checks are looked at once a minute, for this many minutes in all. */
const MAX_LOOKS = 300;
/** GitHub can list no checks just after a push, so it gets this many looks before that counts. */
const EMPTY_LOOKS = 5;

const WorkOnInput = Schema.Struct({
  /** The folder T3 Code has the project registered at. */
  project: Schema.String,
  /** The spec or tickets: links, paths, or the text itself. */
  work: Schema.String,
  /** The branch to cut each work item from. Defaults to the repository's default branch. */
  base: Schema.optional(Schema.String),
  /** Stop each work item after its polish. */
  noPr: Schema.optional(Schema.Boolean),
  /** Merge each pull request through ship-it, then start the work items it unblocks. */
  ship: Schema.optional(Schema.Boolean),
  quick: Schema.optional(Schema.Boolean),
  model: Schema.optional(Model),
});

const WorkItem = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  spec: Schema.String,
  blockedBy: Schema.Array(Schema.String),
  waitingOn: Schema.Array(Schema.String),
});
type WorkItem = typeof WorkItem.Type;

const WorkItemReport = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  outcome: Schema.Literals([
    "merged",
    "held",
    "not ready",
    "draft",
    "PR open",
    "branch only",
    "failed",
    "blocked",
  ]),
  reasons: Schema.Array(Schema.String),
  branch: Schema.NullOr(Schema.String),
  pr: Schema.NullOr(Schema.String),
  /** What the implementer reported. */
  implement: Schema.NullOr(Schema.String),
  polish: Schema.NullOr(PolishReport),
  ship: Schema.NullOr(ShipReport),
});

const Pushed = Schema.Struct({ pushed: Schema.Boolean, reason: Schema.String });

/** Gets the pull request's checks to pass: conflicts first, then reruns and fixes, within the cap. */
const unblock = Effect.fn(function* (place, pr: string) {
  const { checkout } = place;
  let pushes = 0;
  let emptyLooks = 0;
  const stuck = (reason: string) => ({ outcome: "stuck" as const, reason });
  const push = (name: string, task: string) =>
    agent(`${name}-${pushes + 1}`, {
      ...inside(place),
      brief: brief(
        `You are getting ${pr} to pass its checks, from the checkout of its branch at \`${checkout}\`. Run every command there.`,
        task,
        "Push once, plainly on top of the branch's history: no force-push, no rebase. Return `pushed`, and in `reason` what you did or what stopped you.",
      ),
      returns: Pushed,
    });

  for (let look = 1; look <= MAX_LOOKS; look++) {
    const now = yield* step(
      `checks-${look}`,
      {
        returns: Schema.Struct({ ...PullRequestState.fields, checks: Schema.Array(Check) }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const state = yield* pullRequestState(checkout, pr);
        return { ...state, checks: yield* checksOn(checkout, pr) };
      }),
    );
    if (now.state !== "OPEN") return stuck(`The PR is ${now.state.toLowerCase()}.`);

    // GitHub starts no `pull_request` workflow on a branch that conflicts, so this comes first.
    if (now.mergeable === "CONFLICTING") {
      if (pushes === PUSH_CAP) return stuck(`It conflicts again after ${PUSH_CAP} pushes.`);
      const resolved = yield* push(
        "resolve",
        "It conflicts with its base. Merge the base into the branch and resolve each hunk from both sides' intent, read from the commits and PRs behind them. Keep git's default message on the merge commit. When a hunk turns on intent those sources don't settle, run `git merge --abort`, push nothing, and say in `reason` which side needs choosing.",
      );
      if (!resolved.value.pushed) return stuck(resolved.value.reason);
      pushes += 1;
      yield* sleep(`settle-${look}`, "1 minute");
      continue;
    }
    if (now.checks.length === 0) {
      emptyLooks += 1;
      if (emptyLooks >= EMPTY_LOOKS) return { outcome: "green" as const, reason: "It runs no checks." };
      yield* sleep(`settle-${look}`, "1 minute");
      continue;
    }
    if (now.checks.some((check) => check.bucket === "pending")) {
      yield* sleep(`settle-${look}`, "1 minute");
      continue;
    }
    const failed = now.checks.filter(({ bucket }) => bucket === "fail" || bucket === "cancel");
    if (failed.length === 0) return { outcome: "green" as const, reason: "Every check passes." };

    const classified = yield* agent(`classify-${look}`, {
      ...inside(place),
      brief: brief(
        `Classify each failed check on ${pr}. Change nothing. Read each failed step with \`gh run view <run-id> --log-failed\`, taking the run ID from its link, and give it the first class that fits:`,
        `1. **shared**: the base's latest completed run of the same workflow fails the same step the same way.
2. **transient**: the failure traces to nothing the PR changes, such as a timeout or a runner, network, or install error.
3. **real**: everything else.`,
        data("The failed checks", failed),
      ),
      returns: Schema.Struct({
        checks: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            class: Schema.Literals(["shared", "transient", "real"]),
            why: Schema.String,
          }),
        ),
      }),
    });
    const classed = failed.map((check) => ({
      ...check,
      runId: /\/actions\/runs\/(\d+)/.exec(check.link)?.[1],
      ...(classified.value.checks.find(({ name }) => name === check.name) ?? {
        class: "real" as const,
        why: "It was left unclassified.",
      }),
    }));
    const { owner, repo } = addressOf(pr);
    const transient = classed.filter((check) => check.class === "transient");
    // Only a GitHub Actions run on its first attempt is worth a rerun.
    const rerunnable =
      transient.length === 0
        ? []
        : yield* step(
            `attempts-${look}`,
            { returns: Schema.Array(Schema.String), retry: RETRY },
            Effect.gen(function* () {
              const ids = new Set(transient.flatMap(({ runId }) => (runId === undefined ? [] : [runId])));
              const first: Array<string> = [];
              for (const id of ids) {
                const { attempt } = yield* ghJson(
                  checkout,
                  ...["run", "view", id, "--repo", `${owner}/${repo}`, "--json", "attempt"],
                );
                if (attempt === 1) first.push(id);
              }
              return first;
            }),
          );
    const real = classed.filter(
      (check) =>
        check.class === "real" ||
        (check.class === "transient" && !rerunnable.includes(check.runId ?? "")),
    );
    if (real.length > 0) {
      const names = real.map(({ name, why }) => `${name} (${why})`).join("; ");
      if (pushes === PUSH_CAP) return stuck(`Still failing after ${PUSH_CAP} pushes: ${names}`);
      const fixed = yield* push(
        "repair",
        [
          "Fix the cause of every failure below in one push, with the failing step's command, run locally, as your loop. A step that can't run locally is verified by the push. A test changes only when the PR deliberately changed what it pins. GitHub runs `pull_request` workflows on the branch merged into its base, so a failure that won't reproduce may need the base merged first. When a cause isn't plain from the log and the diff, use `/mattpocock-skills:diagnosing-bugs`. Commit per `/commit`.",
          "When a cause is outside the branch, such as an expired secret or an outage, push nothing and say so.",
          data("The failures", real),
        ].join("\n\n"),
      );
      if (!fixed.value.pushed) return stuck(fixed.value.reason);
      pushes += 1;
    } else if (rerunnable.length > 0) {
      yield* step(
        `rerun-${look}`,
        { returns: Schema.Void },
        Effect.forEach(
          rerunnable,
          (id) => gh(checkout, "run", "rerun", id, "--failed", "--repo", `${owner}/${repo}`),
          { discard: true },
        ),
      );
    } else {
      return {
        outcome: "main red" as const,
        reason: `The base fails the same checks: ${classed.map(({ name }) => name).join(", ")}.`,
      };
    }
    yield* sleep(`settle-${look}`, "1 minute");
  }
  return stuck(`Its checks were still running after ${MAX_LOOKS} minutes.`);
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
    returns: WorkItemReport,
    // Each one runs several agents, and maybe the app, at the same time.
    concurrency: 4,
  },
  Effect.fn(function* (input) {
    const { project, base, item, model } = input;
    yield* title(`${item.id} ${item.title}`);
    let progress = {
      id: item.id,
      title: item.title,
      reasons: [] as ReadonlyArray<string>,
      branch: null as string | null,
      pr: null as string | null,
      implement: null as string | null,
      polish: null as typeof PolishReport.Type | null,
      ship: null as typeof ShipReport.Type | null,
    };
    const ended = (outcome: string, ...reasons: ReadonlyArray<string>) => ({
      ...progress,
      outcome,
      reasons,
    });

    // ---- Implement ----

    const { quiet, timeout } = PATIENCE;
    const built = yield* agent("implement", {
      project,
      workspace: { type: "worktree", baseRef: `origin/${base}`, startFromOrigin: true },
      ...(model === undefined ? {} : { model }),
      quiet,
      timeout: "8 hours",
      brief: brief(
        `Implement this work item in your worktree, on the branch it is on.\n\n# ${item.id}: ${item.title}\n\n${item.spec}`,
        "Use `/mattpocock-skills:tdd` where possible. The seams the spec names count as agreed; where it names none, pick them and report your choice. Run typechecking and single test files regularly, and the full test suite once at the end. Commit everything to the branch per `/commit`. Don't push, and don't open a PR.",
        "Return `done`, the absolute path of your worktree in `checkout`, and a `summary` that names the seams you picked. When you can't finish, set `done` to false and say why in `summary`.",
      ),
      returns: Schema.Struct({
        done: Schema.Boolean,
        checkout: Schema.String,
        summary: Schema.String,
      }),
    });
    progress = { ...progress, implement: built.value.summary };
    if (!built.value.done) return ended("failed", `Implement: ${built.value.summary}`);

    const branch = yield* step(
      "branch",
      {
        returns: Schema.Struct({
          checkout: Schema.String,
          name: Schema.String,
          fixedPoint: Schema.String,
          commits: Schema.Number,
        }),
        retry: RETRY,
      },
      Effect.gen(function* () {
        const checkout = yield* git(built.value.checkout, "rev-parse", "--show-toplevel");
        const fixedPoint = yield* git(checkout, "merge-base", "HEAD", `origin/${base}`);
        return {
          checkout,
          name: yield* git(checkout, "rev-parse", "--abbrev-ref", "HEAD"),
          fixedPoint,
          commits: Number(yield* git(checkout, "rev-list", "--count", `${fixedPoint}..HEAD`)),
        };
      }),
    );
    progress = { ...progress, branch: branch.name };
    if (branch.checkout === project) {
      return ended("failed", "Implement: it worked in the project's own checkout, not a worktree.");
    }
    if (branch.commits === 0) return ended("failed", "Implement: it committed nothing.");
    const place = { project, checkout: branch.checkout, model };

    // ---- Polish ----

    const polished = yield* invoke("polish", polish, {
      project,
      checkout: branch.checkout,
      base: branch.fixedPoint,
      spec: item.spec,
      quick: input.quick,
      ...(model === undefined ? {} : { model }),
    });
    if (polished.outcome !== "completed") {
      return ended("failed", `Polish ${polished.outcome}: ${polished.reason}`);
    }
    progress = { ...progress, polish: polished.value };
    if (input.noPr) return ended("branch only");

    // ---- Open the pull request ----

    const asks = polished.value.ledger.filter(({ disposition }) => disposition === "ask");
    const draft = asks.length > 0;
    const opened = yield* agent("open-pr", {
      ...inside(place),
      brief: brief(
        `Run \`/pr\` for the branch checked out at \`${branch.checkout}\`, against \`${base}\`. Open it ${draft ? "as a draft, because polish left questions for a human" : "ready for review"}.`,
        `The work item it delivers:\n\n${item.spec}`,
        data("What the implementer reported", built.value.summary),
        data("What polish reported", polished.value.report),
        "Return the PR's URL.",
      ),
      returns: Schema.Struct({ url: Schema.String }),
    });
    const pr = opened.value.url;
    progress = { ...progress, pr };
    yield* subject(pr);
    const isDraft = yield* step(
      "pull-request",
      { returns: Schema.Boolean, retry: RETRY },
      Effect.gen(function* () {
        const state = yield* pullRequestState(branch.checkout, pr);
        if (draft && !state.isDraft) yield* gh(branch.checkout, "pr", "ready", pr, "--undo");
        return draft || state.isDraft;
      }),
    );
    if (isDraft) return ended("draft");
    if (!input.ship) return ended("PR open");

    // ---- Ship ----

    const unblocked = yield* unblock(place, pr);
    if (unblocked.outcome !== "green") {
      return ended("not ready", `${unblocked.outcome}: ${unblocked.reason}`);
    }
    const shipped = yield* invoke("ship", shipIt, {
      pr,
      project,
      checkout: branch.checkout,
      evidence: polished.value.report,
      comment: true,
      ...(model === undefined ? {} : { model }),
    });
    if (shipped.outcome !== "completed") {
      return ended("failed", `Ship ${shipped.outcome}: ${shipped.reason}`);
    }
    progress = { ...progress, ship: shipped.value };
    const { outcome, detail } = shipped.value;
    if (outcome === "merged") return ended("merged");
    return ended(outcome === "hold" ? "held" : "not ready", ...detail);
  }),
);

/** Orders the items so each comes after its blockers, or says what is wrong with them. */
const ordered = (items: ReadonlyArray<WorkItem>) => {
  const ids = new Set(items.map(({ id }) => id));
  if (items.length === 0) return { problem: "There are no work items." };
  if (ids.size < items.length) return { problem: "Two work items share an id." };
  for (const { id, blockedBy } of items) {
    const unknown = blockedBy.filter((blocker) => !ids.has(blocker));
    if (unknown.length > 0) {
      return { problem: `${id} is blocked by ${unknown.join(", ")}, which is not a work item.` };
    }
  }
  const order: Array<WorkItem> = [];
  while (order.length < items.length) {
    const next = items.filter(
      (item) =>
        !order.includes(item) &&
        item.blockedBy.every((blocker) => order.some(({ id }) => id === blocker)),
    );
    if (next.length === 0) {
      const rest = items.filter((item) => !order.includes(item)).map(({ id }) => id);
      return { problem: `These work items block each other: ${rest.join(", ")}.` };
    }
    order.push(...next);
  }
  return { order };
};

const workOnReport = (items: ReadonlyArray<typeof WorkItemReport.Type>) => {
  const link = (item: (typeof items)[number]) => item.pr ?? (item.branch && `\`${item.branch}\``);
  const needs = items.flatMap((item) => {
    const lines = [
      ...(item.polish === null ? [] : needsYou(item.polish.ledger, item.polish.failures)),
      ...(["held", "not ready"].includes(item.outcome)
        ? item.reasons.map((reason) => `- ${item.outcome}: ${reason}`)
        : []),
    ];
    return lines.length === 0 ? [] : [`### ${item.id} ${link(item) ?? ""}`.trim(), "", ...lines, ""];
  });
  return [
    items
      .map((item) => {
        const why = ["failed", "blocked"].includes(item.outcome) ? item.reasons.join(" ") : "";
        return `- ${[item.id, item.outcome, link(item), why].filter(Boolean).join(", ")}`;
      })
      .join("\n"),
    sections([["## Needs you", needs]]),
  ]
    .filter(Boolean)
    .join("\n\n")
    .trim();
};

workflow(
  "work-on",
  {
    version: 1,
    payload: WorkOnInput,
    returns: Schema.Struct({ items: Schema.Array(WorkItemReport), report: Schema.String }),
  },
  Effect.fn(function* (input) {
    const { project, model } = input;
    const ship = input.ship === true;
    const noPr = input.noPr === true;
    if (ship && noPr) return yield* stop("ship needs a PR, so it can't go with noPr");

    // ---- Map the work ----

    const mapped = yield* agent("map", {
      ...inside({ project, checkout: project, model }),
      brief: brief(
        `Split this work into work items. Change nothing.\n\n${input.work}`,
        `Each ticket is one work item, with the spec as context when there is one. A spec without tickets is one work item.

Work item B is **blocked by** work item A when B's ticket declares it, and also when the dependency is implicit:

- B needs something A produces: code, infrastructure, or data,
- B and A touch overlapping files or modules: a collision, not an order; pick one to go first and treat the other as blocked by it, or
- B's requirements hinge on a decision or interface A will establish.

A blocker is **done** when its PR has merged. Leave out blockers that are done.`,
        `For each work item return a short unique \`id\` (the ticket's own when it has one), its \`title\`, and a \`spec\` that stands alone: the ticket's text or link, plus what the wider spec says about it. \`blockedBy\` lists the ids of work items in this batch. \`waitingOn\` names each blocker outside the batch that is not done.`,
      ),
      returns: Schema.Struct({ items: Schema.Array(WorkItem) }),
    });
    let plan = ordered(mapped.value.items);
    if (plan.order === undefined) {
      const again = yield* agent("map-again", {
        thread: mapped.thread,
        brief: `${plan.problem} Return the whole list of work items again with that put right.`,
        returns: Schema.Struct({ items: Schema.Array(WorkItem) }),
        ...PATIENCE,
      });
      plan = ordered(again.value.items);
    }
    if (plan.order === undefined) return yield* stop(plan.problem);
    const { order } = plan;
    yield* title(`Work on ${order.map(({ id }) => id).join(", ")}`);

    const base =
      input.base ??
      (yield* step("base", { returns: Schema.String, retry: RETRY }, defaultBranch(project)));

    // ---- Run each item once its blockers have merged ----

    const running = new Map<string, Effect.Effect<typeof WorkItemReport.Type>>();
    for (const item of order) {
      const chain = Effect.gen(function* () {
        const blockers = yield* Effect.all(
          item.blockedBy.map((id) => running.get(id)),
          { concurrency: "unbounded" },
        );
        const waitingOn = [
          ...item.waitingOn,
          ...blockers.filter(({ outcome }) => outcome !== "merged").map(({ id }) => id),
        ];
        const unstarted = {
          id: item.id,
          title: item.title,
          branch: null,
          pr: null,
          implement: null,
          polish: null,
          ship: null,
        };
        if (waitingOn.length > 0) {
          return {
            ...unstarted,
            outcome: "blocked" as const,
            reasons: [`Waiting for ${waitingOn.join(", ")} to merge.`],
          };
        }
        const ended = yield* invoke(`item-${item.id}`, workOnItem, {
          project,
          base,
          item,
          noPr,
          ship,
          quick: input.quick === true,
          ...(model === undefined ? {} : { model }),
        });
        return ended.outcome === "completed"
          ? ended.value
          : { ...unstarted, outcome: "failed" as const, reasons: [`${ended.outcome}: ${ended.reason}`] };
      });
      // Cached, so an item that blocks several others still runs once.
      running.set(item.id, yield* Effect.cached(chain));
    }
    const items = yield* Effect.all([...running.values()], { concurrency: "unbounded" });
    return { items, report: workOnReport(items) };
  }),
);
