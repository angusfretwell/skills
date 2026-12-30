---
name: write-tests
description: Write few tests, each earning its keep. Use before adding or changing any test, and when asked to trim low-value ones.
---

Someone has to review, run, and maintain every test, so each one must **earn its keep**. Aim for the smallest set that would stop a bad change: often one or two tests for a small change, or none.

The project's own testing docs override this skill.

## 1. Plan

Read the project's testing docs, then find the tests that already reach the code: its own, its callers', and the page, route, or end-to-end tests above it. Search test names before opening long files.

List candidate tests before writing any. Give each its **break**: the small wrong edit to the source that it would catch. Keep a candidate only when its break is all three:

- **Plausible.** It's in logic someone could get wrong: a condition, a calculation, an ordering, a boundary between systems. Pass-through calls, mappings, constants, and config don't qualify, nor does anything the type checker, framework, or a library guarantees.
- **Harmful.** Someone would be hurt if it shipped. A narrow race or contrived state with a trivial outcome doesn't qualify.
- **Uncaught.** No existing test or other candidate, at any layer, goes red on it.

Then merge repeats. One test can catch several breaks as long as it reads as one scenario:

- One case per path through the source. Two roles or error codes the source treats alike are one case.
- One test per decision, at the layer that makes it. Each caller gets at most one main-path test of its own flow.
- One assertion on the whole result, in place of a test per field.

The plan is done when removing any one test would let through a break you'd be embarrassed to ship.

## 2. Write

- Assert what a user or caller observes through the public interface, against a literal taken from the requirement. A request or analytics event sent to an outside system counts as observed.
- Pair "this never happens" with a case where it does, so the negative can't pass because nothing ran.
- Give a bug fix one test, red without the fix.

Put any candidate that occurs to you while writing through step 1.

## 3. Prove

Make each break in the source and watch its test go **red**. A test you saw fail before the code existed is already proven. Script the rest as one pass, running only the tests each break could reach.

If a test stays green, try another break in case that one changed no behaviour. If it's still green, tighten or delete the test. Where two tests go red on all the same breaks, keep one.

Finish when every test has gone red on its own break and the source is restored. Report the tests you kept, then the candidates you cut in a line or two.

## Trimming

Put the tests the branch added through step 1, unless told to look wider. Delete those whose break isn't plausible or harmful. Before deleting one as already caught, make its break and watch another test or the type checker go red; if nothing does, keep it.

Prove the tests you merged or tightened as in step 3. Report any untested break you notice, and leave adding a test for it to the user.
