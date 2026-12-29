// T3 Code runs each top-level file separately, so a workflow that two of them load registers twice.
// That is why polish and questions are in lib/, and only this file imports them.
import { polishAndAsk, reportOf } from "./lib/polish.ts";
import { askAll, type PullRequest } from "./lib/questions.ts";
import {
  agent,
  busy,
  data,
  defaultBranch,
  inside,
  LEAVE,
  Model,
  paragraphs,
  RETRY,
  sections,
} from "./lib/shared.ts";

const { invoke, pullRequests, step, stop, subject, title, workflow } = T3;

const UNBLOCK_TRIES = 4;

const unblockRules = `Do one of these, then stop. T3 Code waits for the checks and comes back to you if they still don't pass.

1. **It conflicts with its base.** Merge the base into the branch and resolve each hunk from both sides' intent, read from the commits and PRs behind them. Keep git's default message on the merge commit, and push. When a hunk turns on intent those sources don't settle, run \`git merge --abort\` and return \`stuck\`.
2. **A check failed because of this PR.** Fix the cause of every such failure in one push, with the failing step's command, run locally, as your loop. A step that can't run locally is verified by the push. A test changes only when the PR deliberately changed what it pins. GitHub runs \`pull_request\` workflows on the branch merged into its base, so a failure that won't reproduce may need the base merged first. When a cause isn't plain from the log and the diff, use \`/mattpocock-skills:diagnosing-bugs\`. Commit per \`/angus:commit\`.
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
  branch: Schema.optional(Schema.String),
  pr: Schema.optional(Schema.String),
  needsYou: Schema.Array(Schema.String),
  stages: Schema.Record(Schema.String, Schema.String),
});

const workOnItem = workflow(
  "work-on-item",
  {
    version: 2,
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
    asks: {
      finding: "Fixes to decide",
      stuck: "Pull requests that are stuck",
      held: "Pull requests on hold",
    },
  },
  Effect.fn(function* (input, run) {
    const { project, base, item, model } = input;
    yield* title(`${item.id} ${item.title}`);

    let report: Omit<typeof ItemReport.Type, "outcome" | "reasons"> = { needsYou: [], stages: {} };
    const ended = (outcome: (typeof ItemReport.Type)["outcome"], ...reasons: Array<string>) => ({
      ...report,
      outcome,
      reasons,
    });

    // #region Implement

    const { value: built, thread: lead } = yield* busy(
      agent("implement", {
        title: `${item.id}: ${item.title}`,
        project,
        workspace: { type: "worktree", baseRef: `origin/${base}`, startFromOrigin: true },
        model,
        timeout: "8 hours",
        brief: paragraphs(
          `Implement this work item in your worktree, on the branch it is on. This thread leads the work item: you will be asked here to make its review's fixes, open its PR, and get its checks passing.\n\n# ${item.id}: ${item.title}\n\n${item.spec}`,
          "Use `/mattpocock-skills:tdd` where possible. The seams the spec names count as agreed; where it names none, pick them and report your choice. Run typechecking and single test files regularly, and the full test suite once at the end. Commit everything to the branch per `/angus:commit`. Don't push, and don't open a PR.",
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

    // #endregion

    // #region Polish and open the pull request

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
            brief: paragraphs(
              pr === undefined
                ? `Run \`/angus:pr\` for the branch checked out at \`${checkout}\`, against \`${base}\`. Open it ${open ? "as a draft, because its polish left something open" : "ready for review"}. Return its URL.`
                : `Push the branch's new commits to ${pr.url}, then run \`/angus:pr\` to bring its title and body up to date. Leave it a draft. Return its URL.`,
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
        const canLeaveDraft = !open && now.state === "open" && now.isDraft;

        if (canLeaveDraft) yield* pullRequests.act({ project, url }, "ready");

        return now.state;
      }),
    );

    if (standing === "merged") return ended("merged");

    if (open) return ended("draft");

    if (!input.ship) return ended("PR open");

    // #endregion

    // #region Get its checks passing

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

        const unblocked = checks !== "failing" && mergeability !== "conflicting";
        if (unblocked) break;

        stuck = `Still blocked after ${UNBLOCK_TRIES} tries.`;

        if (tries < UNBLOCK_TRIES) {
          tries += 1;

          const { value } = yield* busy(
            agent(`unblock-${n}`, {
              thread: lead,
              brief: paragraphs(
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
      const prEnded = Option.isNone(answer);
      if (prEnded) continue;

      if (answer.value.choice === LEAVE) return ended("not ready", stuck);

      tries = 0;
      words = answer.value.reason ?? "";
      if (words !== "") evidence = `${evidence}\n\nThe user said how to unblock it: ${words}`;
    }

    // #endregion

    // #region Ship

    const { value: shipped, thread: gate } = yield* agent("ship", {
      ...inside({ project, checkout, model }),
      brief: paragraphs(
        `Run \`/angus:ship ${url} --comment\`. Return its \`outcome\` and its whole \`report\`. \`reasons\` takes each failing condition, hold, or refusal as its own entry, and is empty when it merged or is queued.`,
        data("Evidence from earlier work", evidence),
      ),
      returns: Schema.Struct({
        outcome: Schema.Literals(["not ready", "merged", "queued", "hold", "refused"]),
        reasons: Schema.Array(Schema.String),
        report: Schema.String,
      }),
    });
    report = { ...report, stages: { ...report.stages, ship: shipped.report } };

    if (shipped.outcome === "not ready" || shipped.outcome === "refused") {
      return ended("not ready", ...shipped.reasons);
    }

    if (shipped.outcome === "hold") {
      const [answer] = yield* askAll(run, pr, {
        held: {
          kind: "held",
          title: `Merge ${item.id} ${item.title}?`,
          links: [{ label: "The pull request", url }],
          data: { body: shipped.report },
          choices: [
            {
              value: "merge it",
              description: "Merges the commit the judge read, and no later one.",
            },
            { value: LEAVE, description: "It stays open for you." },
          ],
        },
      });

      if (Option.isSome(answer)) {
        if (answer.value.choice === LEAVE) return ended("held", ...shipped.reasons);

        const { value: merge } = yield* agent("merge-held", {
          thread: gate,
          brief:
            "The user read the holds and chose to merge the PR. Merge it as `/angus:ship` says, pinned to the commit the judge reviewed. Set `refusal` to why GitHub refused the merge, or to null when it merged or is queued.",
          returns: Schema.Struct({ refusal: Schema.NullOr(Schema.String) }),
        });
        if (merge.refusal !== null) return ended("not ready", merge.refusal);
      }
    }

    const landed = yield* pullRequests.wait("landed", pr, { until: "merged", timeout: "3 hours" });
    if (Option.isNone(landed)) {
      return ended("not ready", "It still hadn't merged after 3 hours in the merge queue.");
    }

    return landed.value.state === "merged" ? ended("merged") : ended("not ready", "It was closed.");

    // #endregion
  }),
);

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
      project: Schema.String,
      work: Schema.String,
      base: Schema.optional(Schema.String),
      noPr: Schema.optional(Schema.Boolean),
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
      brief: paragraphs(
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
      (yield* step("base", { returns: Schema.String, retry: RETRY }, defaultBranch(project)));

    // #region Start each item once its blockers have merged

    const reports = new Map<string, Effect.Effect<typeof ItemReport.Type>>();
    const merges = new Map<string, Effect.Effect<boolean>>();
    const mergedWhileWaiting = new Set<string>();

    for (const item of items) {
      const chain = Effect.gen(function* () {
        const unstarted = (outcome: "blocked" | "failed", ...reasons: Array<string>) => ({
          outcome,
          reasons,
          needsYou: [],
          stages: {},
        });

        const unmerged = yield* Effect.all(
          item.blockedBy.map((id) =>
            Effect.map(merges.get(id), (isMerged) => (isMerged ? [] : [id])),
          ),
          { concurrency: "unbounded" },
        );
        const blockers = [...item.waitingOn, ...unmerged.flat()];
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

      const report = yield* Effect.cached(chain);
      const merge = Effect.gen(function* () {
        const { outcome, pr: url } = yield* report;
        if (outcome === "merged") return true;

        if (url === undefined) return false;

        const at = yield* pullRequests.wait(
          `${item.id}/merged`,
          { project, url },
          { until: "merged", timeout: "30 days" },
        );
        const isMerged = Option.exists(at, ({ state }) => state === "merged");
        if (isMerged) mergedWhileWaiting.add(item.id);

        return isMerged;
      });

      reports.set(item.id, report);
      merges.set(item.id, yield* Effect.cached(merge));
    }

    const ends = yield* Effect.all(Object.fromEntries(reports), { concurrency: "unbounded" });
    const done = Object.fromEntries(
      Object.entries(ends).map(([id, end]) => [
        id,
        mergedWhileWaiting.has(id)
          ? { ...end, outcome: "merged" as const, reasons: [], needsYou: [] }
          : end,
      ]),
    );

    // #endregion

    // #region Report

    const lines = Object.entries(done).map(([id, { outcome, reasons, pr, branch, needsYou }]) => {
      const at = pr ?? (branch === undefined ? "" : `\`${branch}\``);
      const why = reasons.map((reason) => `- ${outcome}: ${reason}`);

      return {
        line: `- ${[id, outcome, at].filter(Boolean).join(", ")}`,
        heading: `### ${id} ${at}`.trim(),
        needs: [...why, ...needsYou],
      };
    });
    const needs = sections(lines.map((item) => [item.heading, item.needs]));

    return {
      items: done,
      report: paragraphs(
        lines.map(({ line }) => line).join("\n"),
        needs !== "" && `## Needs you\n\n${needs}`,
      ),
    };

    // #endregion
  }),
);
