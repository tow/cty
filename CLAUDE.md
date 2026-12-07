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
The randomised document corpus is opt-in (`CORPUS_SIZE=300 npm test`); the
exhaustive filing-universe oracle pass is a local release gate
(`npm run filing:oracles:local`), not part of `npm test`.

## The documents, and what each one is for

Facts live in three files, decisions in one, remaining work in one. Do not
add a plan file; extend `plan.md`. When work lands, its fact moves into
`architecture.md` or `testing.md` and its item leaves `plan.md`.

- `README.md` — what the product does and who it is for (user-facing).
- `architecture.md` — scope, architecture, components as built, HMRC
  process, threat model. Fact voice.
- `testing.md` — the test ladder, the three testing universes, what runs
  where, and the **change-discipline table**: if you change X, regenerate Y.
  Read that table before touching the engine, emitters, validator or a
  question.
- `filing-universe-methodology.md` — how the 32,026 / 293,516 / 266
  denominators are counted and when to recount.
- `decisions.md` — D1–D17 and open questions. Every question contract and
  every scope refusal cites one; a change of product meaning needs an entry.
- `cato-comparison.md` — sourced record of what CATO did; the parity
  yardstick behind the scope.
- `plan.md` — everything remaining, ordered; `design/` holds the design
  material for the larger unbuilt items (MCP, Companies House package route,
  the un-chosen property build, CASCs).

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
- Changing a question, answer, visibility rule or refusal code without its
  contract in `src/testing/questionContracts.ts` fails the inventory locks —
  in the same commit, citing the decision.
- Unexplained drift in a committed certificate/report is a failure, not a
  new baseline. `filing:universe:check` runs in CI and is required for pull
  requests into main; a direct push to main is checked only after it lands,
  so run it yourself first after any change the table names.
- While a change is still moving, run only the tests for what you touch.
  The full suite, the corpus, `filing:universe:check` and every regeneration
  (`filing:universe -- --write`, certificates) run once, when the change is
  complete and before it is pushed. A session working on a branch for
  someone who will merge it runs none of them: the merge runs them.
- Money is integer pence; dates are ISO strings; `ReturnInput` JSON is the
  save format. From 1.0 an update never strands a kept return: a format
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
  (`.no-veloci`): action items go in `plan.md`, not Veloci.
