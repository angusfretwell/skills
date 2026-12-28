// ship-it: merges a pull request when a judge rules out every reason to hold it, or you say so.
import { askAll, LEAVE } from "./questions.ts";
import { brief, data, gh, inside, Model, RETRY, sections } from "./shared.ts";

const { agent, pullRequests, step, subject, title, workflow } = T3;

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

export const shipIt = workflow(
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
    asks: { held: "Pull requests on hold" },
  },
  Effect.fn(function* (input, run) {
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
    const ruled = [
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
      yield* step("comment", { returns: Schema.Void }, pullRequests.comment(pr, ruled));
    }
    if (input.dryRun === true) {
      return holds.length > 0
        ? { outcome: "hold", detail: holds, report: ruled }
        : { outcome: "merge", detail: ruling.followUps, report: ruled };
    }
    let report = ruled;
    if (holds.length > 0) {
      const [answer] = yield* askAll(run, pr, {
        held: {
          kind: "held",
          title: `Merge ${name}?`,
          links: [{ label: name, url: input.pr }],
          data: { body: ruled },
          choices: [
            {
              value: "merge it",
              description: "Merges the commit the judge read, and no later one.",
            },
            { value: LEAVE, description: "It stays open for you." },
          ],
        },
      });
      const choice = Option.isNone(answer) ? undefined : answer.value.choice;
      if (choice === LEAVE) return { outcome: "hold", detail: holds, report };
      report = `${ruled}\n\n${choice === undefined ? "The PR ended before you answered." : "You chose to merge it."}`;
    }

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
