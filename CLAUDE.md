# CTY — working in this repo

Free, open-source desktop app (Tauri; all logic in TypeScript) that prepares
and files a UK micro-company's CT600 with HMRC. Read this before anything else.

## Setup and test

```sh
npm install
npm run setup:oracles   # once per checkout: lxml + Arelle into ./.venv
npm test                # ~5 min idle; the iXBRL qualification needs the venv
npm run typecheck
```

The tests shell out to Python oracles (IRmark/Schematron via lxml, iXBRL via
Arelle's UK plug-in; `elementpath` parses HMRC's rule XPaths for the
Schematron index) and resolve the interpreter through
`src/testing/oracles.ts`: `ARELLE_PYTHON` / `IRMARK_ORACLE` if set, else
`./.venv`, else `python3`. An Arelle `ModuleNotFoundError` means the venv is
missing — run `setup:oracles`; don't install elsewhere or invent a workaround.

## Where the rest lives

This repo is the product and the tests that prove a release does what they
say. The maintainer's factory, a separate private repository (on the
maintainer's machine, the folder this checkout sits in), holds what proves those tests are
the right ones and enough of them (the filing universe, the inventories, the
coverage proofs, the corpus, the oracle pass), the planning documents
(`plan.md`, `decisions.md`, `testing.md` with its change table, the filing
universe methodology, the CATO comparison, `design/`) and the process for
changing CTY. **CTY is changed only from a session started in the factory**,
through its `build` skill, which runs every check the change needs. A
session started here can read and run tests; the guard hook in
`.claude/settings.json` refuses its edits and commits. Decision numbers (D1, D14 …) cited in the code are entries
in the factory's `decisions.md`.

## Load-bearing rules

- Judge by the repo's yardstick, not your own. Before reviewing or
  changing anything, find how the repo already decides that kind of thing
  (a model, a contract, a test, a decision entry) and judge by it. Your
  own reading is the fallback when nothing is codified, and say that it is.
- Three testing universes (CT600 structures, iXBRL documents, eligibility
  questions) are deliberately **not multiplied**; each non-multiplication is
  proved (byte invariance, composition invariance). Keep it that way or move
  the factor into the CT600 model and explain the count diff.
- A refusal names a *valid tax case outside the product*, never a claim the
  case is invalid; unanswered questions are a third, separate disposition.
- The validator (`validate()`) is the enforcement boundary; the UI is an
  early explanation of it.
- A test proves behaviour: which finding fires, on which field, with which
  figures, and where the UI shows it. Outside the emitted documents, no test
  types out a sentence of owner text: wording lives in the code, in one
  place, and the copy rules (`copy.test.ts`) hold it.
- Changing a question, answer, visibility rule or refusal code without its
  contract in `src/testing/questionContracts.ts` fails the inventory locks —
  in the same commit, citing the decision.
- Unexplained drift in a committed certificate or report is a failure, not
  a new baseline.
- The evidence CTY is judged by (statutory figures, HMRC's examples and
  schemas, released saves) is locked: `.github/evidence-lock.json`. A pull
  request that changes it waits for the maintainer's `evidence-approved`
  label. Never add that label yourself. Say what changed and on what
  authority, and lock any new evidence of the same kind. Put new
  tests in a new file, and write a locked test's return through `keptInput`,
  so that a new input line leaves the evidence as it was.
- Money is integer pence; dates are ISO strings; `ReturnInput` JSON is the
  save format. From 0.9.0 an update never strands a kept return: a format
  change bumps `schemaVersion` and adds a migration step in
  `src/model/migrate.ts`, with a save from the last release in
  `src/model/saves/`; no earlier version is ever dropped. Adding an optional
  field that old saves simply lack needs no bump.
- HMRC endpoint and vendor ID are compile-time; the vendor ID is never
  committed (`.env.local`: `VITE_HMRC_VENDOR_ID`).
- Error reports and statistics carry nothing from the return or the
  sign-in (D22, D25). Widening what leaves the computer — an event or
  property in `EVENTS`, a field in `ALLOWED_FIELDS` (both `reports.rs`), a
  looser `scrubText`, or PostHog's own SDK — needs a D22/D25 amendment and
  a privacy-page update in the same change.
- A change to what CTY does or sends updates the `datamediate` repo's
  `cty/index.html`, `cty/index.md` and `cty/privacy.html` in the same piece of work.
- This repo is public and holds the product only. Datamediate's company
  details (business ID, D-U-N-S, accounts) live in the private
  `datamediate-context` repo's `company.md`; never commit them, or anyone's address, phone or personal
  email, here.
- This repo is personal work outside the ArcticRex task store
  (`.no-veloci`): action items go in the factory's `plan.md`, not Veloci.

## The form's conventions

Every screen holds these.

- A less common question sits behind a disclosure whose summary is the
  question itself ("Have you been given a scheme reference number…?"). A
  link never reveals form content; it goes somewhere: Help, or an HMRC page.
- Grey text is commentary: an owner can skip it and still answer correctly.
  Anything needed to answer a control, such as the cases a "None of these
  apply" tick covers, is body text, grouped with that tick.
- A note sits under the box it is about and talks only about that box.
- A link to HMRC's guidance sits at the end of the sentence it supports. A
  card's link to its less common cases in Help is its last line, on its own.
- A problem with a figure is shown as an error where the figure is typed,
  as well as at Review.
- A refusal says, in the owner's terms, what puts the company outside CTY,
  with its figure, and what to do instead. How CTY found out isn't said.
