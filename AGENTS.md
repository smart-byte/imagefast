# AGENTS.md

Guidance for AI coding agents working in this repository. Everything in
[CONTRIBUTING.md](CONTRIBUTING.md) applies as well, and in `js/` everything in
[js/CONTRIBUTING.md](js/CONTRIBUTING.md).

## Project

imagefast reads, scales, and writes images. The repository holds two products,
each with a version, a changelog, and release tags of its own:

- The library, written in Blood (tags `v*`). `imagefast/` finds out the format
  and has the builds for C, the shell, and WebAssembly; `pix/` has one package
  per format. [DESIGN.md](DESIGN.md) lists the packages and the contracts that
  they keep.
- The npm package `imagefast` in `js/`, written in TypeScript (tags `js-v*`).
  It leaves most of the work to the browser and shares no code with the library.

`site/` is imagefast.dev, with the page of the npm package below `/js/`.
`bench/` compares the library with others.

## Commands

```bash
blood check && blood lint
blood test pix.jpeg --engine native --release   # affected packages first
blood test --engine native --release
node --test imagefast/web/loader.test.mjs site/build.test.mjs
```

Run one `blood` command at a time: two in the same workspace break each other.
The checks of `js/` are listed in its CONTRIBUTING.md. A failing check is caused
by your change until you show it also fails on `main`.

## Changes

- Correctness comes first, reviewer fatigue second.
- Keep the diff minimal. Do not touch unrelated code: no drive-by renames,
  reformatting, reworded comments, or typo fixes.
- Prefer the design that removes code. When a change leaves code unused,
  delete it.
- Add code only with a caller in the same change: no unused functions,
  parameters, options, or flags.
- Keep one source of truth. Search `pix/` for an existing helper, type, or
  constant before adding one.
- Treat every image file as hostile: validate it, and bound every allocation,
  loop, and wait it can drive before it starts. A broken file ends in an error.
- Before 1.0, prefer a clean break with a changelog entry over compatibility
  shims, aliases, or legacy fallbacks. Code that was never released needs no
  compatibility at all.
- Never edit generated files by hand. `js/src/libraw.js` and `libraw.wasm` come
  from `npm run build:wasm`.
- Speeds and sizes stand in `README.md`, `bench/`, and `site/`. Change them only
  after a new measurement, and everywhere at once: `site/build.mjs` stops when the
  page disagrees with the other two, but never compares those with each other.
- When the public API changes, update `README.md`, `site/llms.txt`, and
  `context7.json`; for the npm package `js/README.md` and
  `js/site/public/llms.txt`.

## Ask first

- Before adding, removing, or upgrading a dependency, including Blood, which
  `workspace.blood` pins. The library itself has none and stays that way.
- Before a change that puts the HEVC decoder into another build. `PATENTS.md`
  says which ones contain it.
- Before adding a file that somebody else made: a test image, a font, a profile.
- Before editing CI or release workflows, and before tagging, publishing,
  deploying, or dispatching a workflow.

## Tests

- Reproduce a bug with a failing test before fixing it, and keep that test.
- Never skip, ignore, or weaken a failing or flaky test to get a green run. Fix
  the cause, or report it with a reproduction.
- Check a decoder against the usual library of its format, and say which version
  a stored hash comes from.
- Tests stay offline. Fixtures have a few kilobytes and are best made from
  computed pictures. `SOURCES.md` beside them says where each one comes from.
- Look inside an image before adding it. Colour profiles in it can be under
  copyright, and metadata names owners, places, and serial numbers.
- Wait on conditions instead of sleeping.
- Before deleting a test as redundant, show that another test fails when the
  line it guards breaks.

## Comments

- Prefer self-documenting code. Comment only what the code cannot say: the why
  behind a non-obvious choice, an invariant, a workaround, a reference to a
  specification, an edge case.
- A comment states one non-obvious fact. Do not restate the code or narrate
  the change.
- When in doubt, leave the comment out.
- Comments must make sense on `main` to a reader who never saw your session:
  no references to the task, a review, the previous version, or what is "new",
  and no dates, incident stories, or lists of callers.
- Never commit commented-out code.
- Keep existing comments and TODOs when moving code. When behavior changes,
  update everything that describes it: doc comments, error messages, docs, and
  the changelog.
- Document new public items: when they are called, what they promise, and what
  `None`, `false`, or an error means.

## Privacy

- Plans, raw measurements, design explorations, and scratch files go under the
  ignored `.private/`. Deleting a committed file does not remove it from history.
- Never commit local user paths, credentials, personal data from photos, or
  references to files and scripts that exist only on your machine.

## Commits and pull requests

- Conventional, imperative subjects with a short scope, e.g.
  `fix(tiff): read strips without an end code`. Mark a breaking change with
  `!`, as in `refactor!: move the npm package to js/`. The body explains why.
- Write commit messages and pull request descriptions for readers who never
  saw your session: no prompts, iteration history, or "as requested".
- User-visible changes get an entry in `CHANGELOG.md`, for the npm package in
  `js/CHANGELOG.md`.
- Back performance claims with measurements.

## This file

Add a rule only when agents got something wrong more than once and the rule is
specific. Do not edit this file as part of other work; suggest additions in
your summary.
