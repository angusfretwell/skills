---
name: write-tests
description: Write few tests, each one worth keeping. Use before adding or changing any test, including during TDD or a bug fix, and when asked to trim low-value tests.
---

Every test is code someone has to review, run, and maintain, so a test starts as a cost and has to **earn its keep**. Aim for the smallest set that would stop a bad change. A small change often needs one or two, or none.

The project's own testing docs win wherever they differ from this skill.

## 1. Plan the tests

Read the project's testing docs, then find the tests that already reach the code you're changing: its own, its callers', and the page, route, or end-to-end tests above it. Search test names before opening long files.

Before writing any test, list the candidates. Give each its **break**: the small wrong edit to the source that it alone would catch.

Then cut the list. A candidate stays only when all three hold:

- **Decision.** The break is in logic someone could plausibly get wrong: a condition, a calculation, an ordering, a boundary between systems. A call that is simply there, a one-line function, a mapping, a constant, and config decide nothing. Neither does anything the type checker, the framework, or a library guarantees.
- **Consequence.** Someone would be hurt by the break, and it would ship unnoticed. A narrow race or contrived state with a trivial outcome fails this.
- **Sole cover.** No existing test and no other candidate goes red on the same break, at any layer.

Merge the repeats in what's left, keeping one scenario per test:

- One case per path through the source. Two hosts, roles, or error codes that the source treats alike are one case.
- One test per decision, at the layer that makes it. Its callers are covered by the one main-path test of their own flow.
- One assertion on the whole result, in place of a test per field.

The plan is done when removing any one test from it would let through a break you'd be embarrassed to ship.

## 2. Write them

- Assert what a user or caller observes through the public interface, against a literal taken from the requirement. A request or analytics event sent to an outside system counts as observed.
- Pair "this never happens" with a case where it does, so the negative can't pass because nothing ran.
- A bug fix gets one test, red without the fix.

New candidates that occur to you while writing go through the same cut.

## 3. Prove them

Each test must go from green to **red** when its break is made in the source, one break per decision it covers. One you saw fail before the code existed has passed. For the rest, make the breaks in one scripted pass that runs only the affected test files, then restore the source.

Tighten or delete a test that stays green. If two tests go red on all the same breaks, keep one.

Finish when every test has gone red on its own break and the source is restored. Report the tests you kept, and the candidates you cut in a line or two.

## Trimming

When asked to trim, put the tests the branch added through the cut in step 1, unless told to look wider. Before deleting one as already covered, make its break and watch the covering test go red. If nothing does, the test was the only cover, so judge it on decision and consequence alone.
