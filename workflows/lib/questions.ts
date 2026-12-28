const { ask, cancel, invoke, pullRequests, runs, step, title, withdraw, workflow } = T3;

type Question = Parameters<typeof ask>[1];
export type PullRequest = { readonly project: string; readonly url: string };

export const LEAVE = "leave it";

const watchPr = workflow(
  "watch-pr",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      url: Schema.String,
      run: Schema.String,
      questions: Schema.Array(Schema.String),
    }),
  },
  Effect.fn(function* ({ project, url, run, questions }) {
    yield* title(`Watch ${url}`);
    yield* pullRequests.wait("ended", { project, url }, { until: "merged" });
    yield* step(
      "withdraw",
      { returns: Schema.Void },
      Effect.forEach(
        questions,
        (name) => withdraw({ run, name, reason: "The pull request was merged or closed." }),
        { discard: true },
      ),
    );
  }),
);

export const askAll = Effect.fn(function* (
  run: { readonly id: string },
  pr: PullRequest | undefined,
  questions: Readonly<Record<string, Question>>,
) {
  const names = Object.keys(questions);
  const answers = Effect.all(
    names.map((name) => ask(name, questions[name])),
    { concurrency: "unbounded" },
  );
  if (pr === undefined || names.length === 0) return yield* answers;
  const watch = `${names[0]}/watch`;
  const key = `${run.id}/${watch}/`;
  const [answered] = yield* Effect.all(
    [
      Effect.gen(function* () {
        const answered = yield* answers;
        yield* step(
          `${watch}/stop`,
          { returns: Schema.Void },
          Effect.gen(function* () {
            for (const { id } of yield* runs({ workflow: watchPr, keyPrefix: key })) {
              yield* cancel(id, "every question was answered");
            }
          }),
        );
        return answered;
      }),
      invoke(watch, watchPr, { ...pr, run: run.id, questions: names }, { key }),
    ],
    { concurrency: "unbounded" },
  );
  return answered;
});
