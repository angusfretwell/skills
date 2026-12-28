// work-on: takes tickets through implementation, polish, a pull request, and ship-it.
// T3 Code registers `polish` and `ship-it` from here, because this file imports them. They live in
// lib/ because it loads every file beside this one by itself, and would register them twice.
import { polishAndAsk, reportOf } from "./lib/polish.ts";
import { askAll, LEAVE, type PullRequest } from "./lib/questions.ts";
import { brief, busy, data, gh, inside, Model, PATIENCE, RETRY, sections } from "./lib/shared.ts";
import { shipIt } from "./lib/ship-it.ts";

const { agent, invoke, pullRequests, step, stop, subject, title, workflow } = T3;

/** How many times an agent may push or rerun before it asks you what to do. */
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
    asks: { finding: "Fixes to decide", stuck: "Pull requests that are stuck" },
  },
  Effect.fn(function* (input, run) {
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

    const { value: built, thread: lead } = yield* busy(
      agent("implement", {
        title: `${item.id}: ${item.title}`,
        project,
        workspace: { type: "worktree", baseRef: `origin/${base}`, startFromOrigin: true },
        model,
        ...PATIENCE,
        timeout: "8 hours",
        brief: brief(
          `Implement this work item in your worktree, on the branch it is on. This thread leads the work item: you will be asked here to make its review's fixes, open its PR, and get its checks passing.\n\n# ${item.id}: ${item.title}\n\n${item.spec}`,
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

    // ---- Polish, and open the pull request ----

    let pr: PullRequest | undefined;
    const polished = yield* polishAndAsk(
      run,
      { project, checkout, base, spec: item.spec, quick: input.quick, model, lead },
      (turn, soFar) =>
        Effect.gen(function* () {
          if (input.noPr) return undefined;
          const { open, report: polishReport } = reportOf(soFar, input.quick);
          const { value } = yield* agent(`pr-${turn}`, {
            thread: lead,
            ...PATIENCE,
            brief: brief(
              pr === undefined
                ? `Run \`/pr\` for the branch checked out at \`${checkout}\`, against \`${base}\`. Open it ${open ? "as a draft, because its polish left something open" : "ready for review"}. Return its URL.`
                : `Push the branch's new commits to ${pr.url}, then run \`/pr\` to bring its title and body up to date. Leave it a draft. Return its URL.`,
              data("What polish reported", polishReport),
            ),
            returns: Schema.Struct({ url: Schema.String }),
          });
          pr = { project, url: value.url };
          yield* subject(value.url);
          return pr;
        }),
    );
    if (polished.outcome !== "completed") {
      return ended("failed", `Polish ${polished.outcome}: ${polished.reason}`);
    }
    const { open, needsYou, report: polishReport } = reportOf(polished.value, input.quick);
    report = { ...report, needsYou, stages: { ...report.stages, polish: polishReport } };
    if (pr === undefined) return ended("branch only");
    const { url } = pr;
    report = { ...report, pr: url };
    const standing = yield* step(
      "ready",
      { returns: Schema.String, retry: RETRY },
      Effect.gen(function* () {
        const now = yield* pullRequests.read({ project, url });
        if (!open && now.state === "open" && now.isDraft) yield* gh(checkout, "pr", "ready", url);
        return now.state;
      }),
    );
    if (standing === "merged") return ended("merged");
    if (open) return ended("draft");
    if (!input.ship) return ended("PR open");

    // ---- Get its checks passing ----

    let evidence = polishReport;
    let tries = 0;
    let words = "";
    for (let n = 1; ; n++) {
      const at = yield* pullRequests.wait(`checks-${n}`, pr, {
        until: "checks",
        timeout: "5 hours",
      });
      let stuck = "Its checks were still running after 5 hours.";
      if (Option.isSome(at)) {
        const { state, checks, mergeability } = at.value;
        if (state === "merged") return ended("merged");
        if (state === "closed") return ended("not ready", "It was closed.");
        if (checks !== "failing" && mergeability !== "conflicting") break;
        stuck = `Still blocked after ${UNBLOCK_TRIES} tries.`;
        if (tries < UNBLOCK_TRIES) {
          tries += 1;
          const { value } = yield* busy(
            agent(`unblock-${n}`, {
              thread: lead,
              ...PATIENCE,
              brief: brief(
                `${url} doesn't merge yet: its checks are ${checks}, and it is ${mergeability}. Work in \`${checkout}\`, and read the failures with \`gh pr checks\` and \`gh run view <run-id> --log-failed\`.`,
                words !== "" && `You were stuck, and the user said what to do:\n\n${words}`,
                unblockRules,
              ),
              returns: Schema.Struct({
                outcome: Schema.Literals(["acted", "stuck"]),
                reason: Schema.String,
              }),
            }),
          );
          evidence = `${evidence}\n\nAfter the polish, to unblock the PR: ${value.reason}`;
          report = { ...report, stages: { ...report.stages, [`unblock ${n}`]: value.reason } };
          if (value.outcome === "acted") continue;
          stuck = value.reason;
        }
      }
      const [answer] = yield* askAll(run, pr, {
        [`stuck-${n}`]: {
          kind: "stuck",
          title: `${item.id} is stuck. What next?`,
          links: [{ label: "The pull request", url }],
          data: { body: stuck },
          choices: [
            { value: "try again", description: "Say what to do, if you know." },
            { value: LEAVE, description: "The report says what is stuck." },
          ],
        },
      });
      // Unanswered, the pull request has ended, which the next wait sees.
      if (Option.isNone(answer)) continue;
      if (answer.value.choice === LEAVE) return ended("not ready", stuck);
      tries = 0;
      words = answer.value.reason ?? "";
      if (words !== "") evidence = `${evidence}\n\nThe user said how to unblock it: ${words}`;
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
