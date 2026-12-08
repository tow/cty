# Testing — what is proved, by what, and what to do when you change things

This is the record of CTY's test system as it stands. It states facts; the
work still to do is in `plan.md`. The counting method behind the filing
numbers is in `filing-universe-methodology.md`; the product decisions the
tests enforce are in `decisions.md`.

## What can be wrong, and what catches it

The strategy starts from the ways a filed return can be wrong, not from the
tests that exist; each kind needs an oracle outside CTY's own reading, or
the gap is invisible. CTY has no independent accountant review (decided
2026-12-07): kinds 3 and 4 rest on HMRC's own examples and definitions.

| What can be wrong | Oracle | Where | State |
|---|---|---|---|
| 1. The return is malformed or inconsistent | HMRC's schema, business rules and IRmark vectors; Arelle for iXBRL | rungs 1, 4–6 | Every reachable structure |
| 2. A statutory figure is out of date | HMRC's rates pages and each Budget's rates annex, read by a person | Statutory figures | Since 2026-12-07 |
| 3. A rule is applied differently from HMRC | HMRC's worked examples and calculators, expected values copied, never computed by CTY | rung 3, `hmrcExamples.test.ts` | 18 of 24 engine rules have an HMRC example; the other six have none HMRC publishes in a form CTY can take, each with the search recorded. No disagreements open |
| 4. A bright line is drawn in the wrong place (50g/km, new or second-hand, car or van, fixture or equipment, owed at the period end, micro-entity and CASC limits) | HMRC's definition, tested on both sides; the question states the line where the figure is entered | Situation catalogue (each line in `src/testing/brightLines.ts` is an inside and an outside item the coverage guard requires); `src/ui/brightLines.test.ts` (the card beside the figure states it) | 17 lines from HMRC's definitions, each walked through the form on both sides; 14 the owner applies, each stated beside its figure; three CTY applies itself, its refusal naming the limit |
| 5. A case outside CTY gets through, or one inside is refused | refusal classes, question contracts, the eligibility universe | rung 2, Three universes | Every reviewed class |
| 6. An owner enters a real situation in the wrong place | the situation catalogue: real purchases and events, each with where it belongs (HMRC's definition or a decision) and what CTY must do, walked through the form where the labels lead | Situation catalogue | 186 situations derived from the boundaries (HMRC's lines among them), the form's inputs and HMRC's and CATO's lists, guarded for coverage, since 2026-12-07; every one holds, the findings it raised fixed the same day |
| 7. A save, the filing transport or HMRC's reply is mishandled | saves from each release, the rejection map, Test in Live | rungs 5, 7–9; `src/model/saves/` | Covered |

## The ladder

Cheapest first, each rung gating the next. Rungs 1–6 run in CI or the local
release gate; 7–9 are the road to a real filing (`plan.md`).

1. **IRmark vectors.** The ported implementation reproduces HMRC's published
   test vectors byte-for-byte (`src/govtalk/irmark.test.ts`).
2. **Eligibility and refusal gate.** One data-driven witness per refusal
   class, set-equal in both directions to the reviewed class list; direct-JSON
   and preparation-bypass tests; byte-invariance of accepted
   documents under supported declarations (`src/engine/eligibility.test.ts`,
   `src/guards/scopeRefusalClasses.ts`).
3. **Tax engine.** Two halves, with different oracles.
   *Consistency:* property-based tests and CTY's own worked examples,
   cross-checked against HMRC's marginal relief calculator
   (`src/engine/*.test.ts`). These derive their expectations from CTY's own
   reading and constants, so they prove the engine does what CTY thinks the
   law says, never that the law says it.
   *HMRC's worked examples* (`src/engine/hmrcExamples.test.ts`): the
   expected values are copied from an HMRC manual (CA, CTM) or GOV.UK
   guidance page, each example citing its URL and its name there, never
   computed by CTY. Where CTY cannot take an example as written, the test
   says what was adapted and why the rule does not depend on it (usually a
   year moved into the tabled financial years). An example CTY disagrees with
   runs as an expected failure tagged with the `plan.md` item that records
   it: the engine is not changed to fit, and when the engine is put right the
   expected failure passes, the test fails, and the tag comes off with the
   plan item. The same file is the coverage guard: `ENGINE_RULES` lists
   every computational rule in `src/engine/`, each needing an HMRC example
   or a note of the search that found none (a note is refused once an
   example exists); every field of `Computation` and every per-year
   parameter must be assigned a rule or a reason it has none, so a new
   engine figure (a special rate pool, say) fails typecheck until it is
   placed. Rules with no HMRC example as of 2026-12-07: balancing charges,
   the zero-emission car FYA, short-period marginal-relief limits, losses
   carried forward, the s455 charge at 33.75%, the grassroots direct cap.
   This half exists because the 18% main-pool rate outlived its repeal by
   eight months: HMRC's file formats do not check it, and every other test
   agreed with the constant it came from.
4. **iXBRL qualification.** Four committed inputs → nine documents, all
   validated by Arelle's UK plug-in on every PR (below).
5. **Rejection mapping.** HMRC's error numbers and locations, mined from the
   technical pack's business rules into `src/govtalk/rejection-map.json`,
   resolve to the field or box each concerns (`src/govtalk/rejections.test.ts`).
   Schematron itself runs in CI (rung 6), not in the app.
6. **The filing document corpus.** The 32,026 CT600 submission structures
   through XSD, independent IRmark and Schematron (below).
   Three surfaces run documents through HMRC's schema and business rules:
   `regressions.test.ts` (every `npm test`: one exact input per defect an
   oracle has found, with a liveness check, replayable by `npm run
   regression -- <case>`); `deterministicCorpus.test.ts` (CI: the
   covering set — the 51 structures the report chose so that every rule-input
   class combination HMRC's reachable asserts can be shown, and every factor
   value, is reached, `src/guards/covering-set.json` — plus the regressions,
   byte-identical on rerun; `ruleClassCoverage.test.ts` verifies in every
   `npm test` that the set still reaches all 394 and 83); and `corpus.test.ts`
   (`explore.yml`, weekly: the randomised generator with a rotating seed,
   keeping a failure's documents and inputs). HMRC's 620 business-rule
   contexts are each one element path, so which rules the product can ever
   fire is decided by element presence over the universe: 72 reachable, and
   `schematronReachability.ts` holds a reviewed reason for each of the 548
   others. `ruleEnforcement.test.ts` is the
   derived negative control: for every reachable rule whose asserts relate
   the box's value to others, it moves that box in one of our documents and
   confirms HMRC's rules reject it, so "the oracle passes" also means "the
   oracle demonstrably enforces every relation we can trip". All of this
   reads `src/testing/schematron-rules.json`, built from the vendored
   Schematron by `npm run schematron:index` with lxml and an XPath parser —
   the rejection map the app shows is built from the same index.
   `ruleClassCoverage.test.ts` holds the coverage count — the combinations
   of sign classes each reachable HMRC assert has been shown (394 over 145
   asserts) — with a reviewed reason for every assert shown only one way.
   `formatLimits.test.ts` holds the validator's format limits to the XSD's
   own facets from the index: nothing the validator accepts may fall outside
   the schema's pattern, lengths or bounds for that element.
   `inventories.test.ts` closes the question the reachability count cannot:
   did the universe forget a factor? Every element the emitter can produce
   must be produced by some universe case (three named exceptions), and
   every leaf of `ReturnInput` must be varied by the universe or declared in
   `inputInventory.ts` as value-only (the corpus is then required to vary
   it), attachment-only or constant.
7. **TPVS.** Eleven feature fixtures accepted by HMRC's test service on
   2026-09-13 (`scripts/gen-tpvs-fixture.ts`), and again on 2026-10-11.
   A twelfth, a period ending 30 June 2026, accepted on 2026-12-05 with the
   2025 taxonomies; the same return with the FRC 2023 and computational 2024
   taxonomies was rejected there with 3318 and 3320, as a live user's was.
   A thirteenth, an exempt CASC (D24: nil CT600 with box 115, CT600E, the
   accounts and a PDF note in place of the computation), accepted on
   2026-12-07.
   All five of SDST's test passwords authenticate (2026-10-11): up to the
   128-character maximum, with `£ Д Æ`, spaces and `< > & ' \ $`, against
   the baseline fixture (`TPVS_FIXTURE=01-baseline`); one wrong character
   gets Gateway error 1046, so the passes are not a service that ignores
   the password.
   SDST's three CT Recognition scenarios (`scripts/gen-recognition.ts`)
   accepted on 2026-12-04, each conversation recorded message by message
   (`dev/recognition/`, the `recognition` test in `tpvs_e2e.rs`), and a
   `data_request` answered with the shared test account's status report.
   Recovery's poll-and-delete is not run there: on the shared account it
   would delete other developers' finished submissions.
8. **Test-in-Live.**
9. **A real filing.** Reached in December 2026: a user's own company
   return, filed through CTY, accepted by HMRC.

Beside the ladder, and orthogonal to it: the **question contracts** (below),
which prove the eligibility questions mean what they claim.

**Why rung 6 exists.** On 2026-08-24 rungs 3 and 4 were both green while five
real defects sat in the code. The engine's property tests prove the *pence*
arithmetic; the schema proves the XML *shape*. Neither sees the layer between
them — the translation into whole-pound boxes — and that is where all five
lived: subtractions between boxes broken by rounding each box independently,
financial-year apportionment rounded down where HMRC rounds to nearest, a box
omitted when its value was zero, a relief window off by one day. Four were
found only when a generated document met a real validator; the fifth was
actively asserted as correct by a hand-written unit test, because the test and
the code shared one misunderstanding. The lesson generalises: **a fixture you
wrote cannot test an assumption you did not know you were making; only an
oracle you did not write can.**

**Why rungs 4 and 6 are separate.** Arelle checks concepts, contexts,
dimensions and taxonomy relationships inside the accounts and computations;
it does not prove CT600 filing logic or intended fact values. XSD, Schematron
and IRmark validate the submitted package but never look inside the
base64-encoded iXBRL. Different coverage ledgers, different size arguments.

## Three universes, deliberately not multiplied

| Universe | Denominator | Contract | Regenerate with |
|---|---|---|---|
| CT600 submission structures | 32,026 distinct IRenvelope shapes, from 293,516 source-state assignments (core factors multiplied; the three side sections once per position, plan 2.10) | `filing-universe-methodology.md`; `src/guards/filingUniverse.ts` (which structures exist), `src/testing/filingCase.ts` (the canonical return for each, the kit release tests build on); `src/guards/filing-universe-report.json` (counts) and `covering-set.json` (the PR corpus); `REVIEWED_OBLIGATIONS` for what neither HMRC nor the model states | `npm run filing:universe -- --write` (~6 min, whenever the filing model changes) |
| Attached iXBRL documents | 4 inputs / 9 documents / 256 emitter-owned obligations | `src/testing/ixbrlQualification.ts`; `ixbrl-qualification.json`; `ixbrl-coverage-certificate.json` | `npm run ixbrl:certificate` |
| Eligibility questions | 18 contracts (five of them confirmations covering 21 signposted exclusions), four rules, a 3,456-context grid, each contract held to the cost model's placement | `src/testing/questionContracts.ts` (the oracle); `questionChecks.ts` (the rules); `questionContexts.ts` (the grid) | contracts are hand-reviewed; `npm run eligibility:locality` for the static report |

They stay apart because multiplying them adds workload without adding a
distinct outcome, and each non-multiplication is proved rather than assumed:

- **Eligibility answers do not change an accepted document.** Every accepted
  witness carries the single supported declaration; a byte-equivalence test
  proves that changing only those answers changes nothing emitted. Unsupported
  answers stop before generation and live in the refusal universe.
- **Legal form (shares/guarantee) and CIC status change only the accounts
  attachment.** Both are *attachment-composition equivalences*: the iXBRL
  universe covers each state, and a composition test proves the computation
  and CT600 are byte-identical across them. If either ever touches a CT600
  field, it becomes a CT600 factor and the 32,026 must be recounted.
- **Value and structure are separate claims.** Six pence profiles over the
  structures give 192,156 valued witnesses — broad deterministic boundary
  coverage, never an exhaustive value universe; the covering set runs under
  all six in CI. The named limits (rate thresholds, caps, the s455 window,
  the half-pound apportionment) are explicit boundary obligations in
  `valueBoundaries.ts`, each shown a pound either side at the box level.

### CT600 submission structures — the filing corpus

`FilingStructuralSignature` is a finite cross-product of reviewed factors
(period topology, turnover class, profit/loss route, relief state,
capital-allowance outcome and timing, CT600A state, CT600J cardinality,
repayment bank, associated companies) with legality constraints; an
independent product/sum proof (`filingUniverseCountProof()`) reproduces the
293,516 without calling the enumerator. Every assignment is materialised,
the real IRenvelope built, normalised (element tree, cardinality, sign classes,
yes/no, rate branches; not values, dates, text or attribute values) and
deduplicated to 32,026 structures: 11,068 ordinary, 10,515 long first returns,
10,447 long second returns, 4 of them shared between the two long sets (the
dormant pairs, D15). The exempt CASC (D24) is the trade factor's third
value: 8 assignments, 4 ordinary structures, each with its CT600E.

What HMRC states and what the model declares are held by derived tests:
every reachable rule context, every reachable assert's input combinations
and every factor value. The **24 reviewed obligations** (`REVIEWED_OBLIGATIONS`
in `filingUniverse.ts`) name what neither source states — value boundaries
over concrete amounts, the two row quotients, filing-model refusals, the
attachment-side compositions — each with its witnessing test; the scope
refusal classes live in the validator's own inventory
(`scopeRefusalClasses.ts`), not here. Repeated rows use declared
quotients (CT600A zero/one/many with two as the many witness; CT600J absent /
one / two / ten). Reviewed observational equivalences (donation categories,
main-pool car additions, disposal relations) are recorded in the report, not
silently omitted.

What runs where:

- `npm test`: the count proof, a 1,000-cell materialisation/structure subset,
  the value-profile stability checks over the covering set and the sample,
  the s455 window boundary, and every named value boundary below, at and
  above its limit. Not the committed-report byte comparison.
- `npm run filing:universe:check`: recomputes everything and fails on any
  byte of drift in the committed report. About 15 minutes. CI runs it
  (`filing-universe-drift.yml`) on every push and pull request that touches
  a path the report depends on, and it is a required check for pull requests
  into main.
- `npm run filing:oracles:local`: the release gate. Builds the canonical
  manifest (one deterministic representative per structure), runs 64
  resumable batches through XSD, independent IRmark and Schematron, accepts
  only every structure in the committed report (32,026 today; the scripts
  read the denominator from the report); under two hours now that the side sections are not
  multiplied (plan 2.10). `npm run filing:oracles:rehearse` runs the same pipeline first, in about 15
  minutes (most of it the denominator check and the manifest build): four
  batches of five shapes each, every count still held to the report, on the
  working tree as it stands; it never writes a certificate, and a real
  certification refuses its batches. A fresh run clears earlier batch
  results; only `--resume` keeps them. `src/guards/filing-universe-validation.json`
  records the last complete pass — `32026/32026` at `dafa654`, completed
  2026-12-08 in 84 minutes of batches. Run it again before each release
  that changes what the emitter can produce. It is rewritten only by a
  complete passing run.
- CI (`ci.yml`, every push): the vitest suite excluding iXBRL, then the
  deterministic corpus — the covering set plus the regressions — through XSD,
  IRmark and Schematron. The rotating-seed exploration is `explore.yml`,
  weekly; it is not a regression suite and its size is a runtime choice, not
  a coverage claim.

Oracles: `scripts/schematron-batch.py`, `irmark-batch.py`, `c14n-oracle.py`
(lxml); the CT600 XSD via `xmllint`; each has a negative control so an empty
run cannot pass.

### Attached iXBRL — the qualification set

The emitters (`src/docs/accounts.ts`, `computations.ts`) own an inventory of
125 stable fact-site and 22 context-site definitions; the observer only
supplies witnesses and reports unregistered output as `unknown`. The 256
resulting obligations (fact sites, context sites, present/absent states,
value/text classes, schema references, the four accounts branch combinations,
ordinary/long topology) are all covered by four committed inputs producing
four accounts and five computations documents — the proven lower bound (the
accounts template's four prior-comparatives × unpaid-capital combinations are
one component, and one input must be long). The computations list the
add-backs by the expenses card's items, not by expense row (D30, amended
2026-12-07): ten per-row concepts left and six item concepts came in, two
obligations each, so the count fell from 266 to 258; the CT600 did not
change. The detailed profit and loss's donations line then left (D30,
amended 2026-12-08: the donations are within the expense totals), taking
its two obligations, so 256. The same four inputs carry the
complete ordinary/CIC × shares/guarantee cross. Every input is
validator-clean, so Arelle only ever qualifies a return CTY would let a user
prepare.

All nine documents are validated on every PR in Arelle 2.37.75 with
`validate/UK`, explicit `type=accounts`/`type=computation` (the plug-in's
auto-detection misclassifies current computations), offline against the
vendored taxonomy closure (`vendor/arelle/taxonomy-cache.tgz`). Five
mutation controls — wrong concept, wrong context, wrong dimension, missing
mandatory fact, inconsistent duplicate — must each be rejected; they are
controls, not corpus documents. Parsed facts are reconciled to engine results,
balance-sheet inputs and long-period part identities. Both DTSes have no
calculation or Formula relationships; that is asserted, so a taxonomy upgrade
that adds one becomes a new obligation rather than a silent gap. Runtime is
about four minutes locally.

### Eligibility questions — the contracts

The defect this exists for: **a question whose answer does not do what the
product claims** — required but inert, shown where it does not apply, or
still acting after being hidden. The 2026-09-07 share-CIC defect was one:
a required answer that changed nothing for share CICs, invisible to every
document oracle because eligibility answers are never emitted.

A *question* is any select or checkbox on the return-input steps that stores a
finite answer in `ReturnInput`, including section toggles and confirmations.
Figures are not questions. A *confirmation* (D14) is the shape every
verdict-with-refusal-only-consequence takes: CTY lists the situations it
cannot prepare a return for (`src/engine/exclusions.ts`), and the one stored
answer is that none applies — `true` or absent, nothing else satisfies it.
There are five: the company as a whole, the property income, the equipment
and cars, the CT600A Part 3 claim, and the first return at filing. A test
asserts every exclusion line renders on the screen its confirmation sits on. Each has a contract: model path (= `data-field-control` key), step,
control kind, a declarative `shownWhen`, whether required, every answer with
its UI value, model write and declared effect (accepted / refuses a code /
warns / reveals follow-ups / opens its section / changes the documents), and
the `decisions.md` entry that justifies it.

The four rules, judged only on what a user can observe (findings, what is on
screen, the documents that would be filed):

1. **Shown** — in every grid context the form shows exactly the contracted
   questions with exactly the contracted options.
2. **Meaning** — wherever shown and otherwise fileable, any two answers change
   something observable, as declared; unanswered-when-required is refused; the
   refusal codes observed are exactly those declared.
3. **No hidden effect** — wherever not shown, a stored answer changes nothing
   and nothing is required of it. An answer that brings its own question on
   screen (a claim, a section, the dormant tick) is never hidden, so a
   contradiction with the rest of the file is rule 2's to refuse, never
   quietly reread.
4. **Honest controls** — each real control stores exactly its contracted
   value, survives save/load, and a stored state behaves like what its control
   displays.
5. **What the owner reads** (`src/ui/copy.test.ts`, `src/testing/copyRules.ts`)
   — every label, note and list line the return-input steps render, the review
   and Companies House steps, the help, the About and the first-run notice,
   and every finding the validator can raise across the grid, is in the
   owner's words:
   no input jargon (AIA, written-down value, main pool, loan relationship,
   section numbers…), no implementer voice ("is not treated as", "CTY reads"),
   no vague pointer to a category the form names, no sentence over 32 words
   or chained with semicolons or a second dash pair; and a confirmation that
   covers one fact is one sentence, never a one-item list with a separate
   tick. This catches the class of every copy failure found so far, not the
   judgment — reading well is still a person's job.
6. **Every finding has a home** (`src/ui/main.test.ts`) — a finding shows
   inline only in the slot whose key equals its field, so across the grid,
   each contract's answers and adverse variants (every figure negative, every
   name, code and date nonsense, unpaid capital above the called-up) every
   field the validator files against must have a rendered slot on its step.
   A finding filed against a section, or against a key no control carries,
   would otherwise collect at the bottom of the section or vanish from the
   form until review.

Why they cannot be bypassed: the question set is *discovered*, not listed —
every rendered control across the grid, every select/checkbox creation site in
`main.ts` (static scan; declared non-return controls are proved never to touch
the return), every finite-answer leaf of `ReturnInput` (TypeScript checker),
every finding field in the locality report — and each must map to exactly one
contract or a declared non-question. A planted defect per rule proves each
still bites (`questionMutations.test.ts`, `questions.test.ts`). The static
analyser (`src/guards/scripts/analyze-eligibility-locality.mjs`) fails closed on any
construct it cannot account for, and its committed report must be current.

**Where each question sits is derived, not decided.** `questionPlacement.ts`
(D14) prices every way of settling each scope fact — from the register, from
the figures, beside the figure that reveals it, as a line in the one "does any
of this apply?" list, or up front — and a test holds every contract to the
placement the model chooses for its fact. `npm run questions:ledger` prints
the outcome; today one prompt before the first figure. Each contract also
carries the words the owner reads — label, help lines (a confirmation's
signpost among them) and option text — and the ledger prints them in form
order as the wording review; `questions.test.ts` holds the rendered form to
them.

**What the grid proves, exactly.** The grid is eight factors — identity
(register, answered, unavailable, refused entity, register facts that
contradict the type string they were read from, and register dates that
contradict the stored prior-year column), legal form, CIC status,
period length, property, loans, result shape (six, including nothing
entered and the dormant contradiction), and which figures reveal the equipment confirmation (three) — over
one baseline company: 3,456 contexts; rules 2–3 also run over the filing
universe's covering set, so they are judged on the return shapes the product
files as well as the grid. Rules 2–3 are exhaustive over the grid, and the grid
varies every path the eligibility validator reads alongside an answer (a test
asserts this against the locality report). So on the validator side the claim
is complete over declared dependencies. On the *documents* side — an answer
contracted to change the filed output — there is no static bound, and the
grid is a sample: no context has donations, brought-forward losses, CT600J
rows, a first period without comparatives or a period straddling 1 April. A
question inert only alongside one of those would pass. Two further deliberate limits: only an `accepted`
effect forbids errors on a question (codeless input errors on other answers
are tolerated, and only coded refusals are matched); and a question whose own
stored answer satisfies its `shownWhen` — a section toggle, the same-period
claim — is never hidden once answered, so rule 2 is its only guard.

The 2026-09-13 run found six real defects (D13), all fixed. Runtime about
six minutes: two for the model rules, four for the rendered form (which
yields to the event loop every few contexts — happy-dom holds nodes through
WeakRefs, and V8 keeps every dereferenced target alive until the job ends).

## Situation catalogue

The catalogue is derived, not chosen. `src/guards/situationInventory.ts`
builds the list of what it must cover from three inventories that exist
apart from it:

1. **Boundaries.** Every scope refusal class (`scopeRefusalClasses.ts`),
   every signposted line (`EXCLUSIONS` in `src/engine/exclusions.ts`),
   every scope fact (`questionPlacement.ts`) and every statutory figure (the
   table in `architecture.md` §3.1), each twice: one situation just inside,
   one just outside. Every answer of every question contract
   (`questionContracts.ts`) once. And every line HMRC defines that the
   engine or a question relies on (`src/testing/brightLines.ts`, kind 4),
   from both sides.
2. **The form.** Every input the rendered form can show, read from the form
   itself over returns that open each card (shares and guarantee, CIC, CASC,
   a long period, every optional card on, the register unavailable).
3. **HMRC's and CATO's own lists of what micro-companies have**, each item
   with its source: GOV.UK's capital-allowances pages (what you can claim
   on, integral features, the special rate pool, business cars, the AIA),
   GOV.UK's allowable expenses for a limited company, CAA 2001 s21 List A
   and s23 List C, and the adjustments, reliefs and eligibility conditions
   CATO asked about (`cato-comparison.md`).

`src/testing/situations.ts` then holds 186 situations in the owner's words.
Each names the inventory items it covers, where an owner would naturally
enter it and why (the labels as a newcomer reads them), where it belongs
(the Act, HMRC's manual or a `decisions.md` entry), and what CTY must do: a
figure in a CT600 box, a question, or a named refusal. The guard in
`src/ui/situations.test.ts` fails while any inventory item has neither a
situation (by its `covers` list, or for a form input, by a walk that typed
there) nor a note in `NOT_NEEDED` saying why no owner's situation can be
misrouted there; it also fails on a note for an item that is covered or
gone. A new refusal class, exclusion line, answer, figure or form input is
therefore a missing situation at once.

The test walks each situation through the real form. It starts from an
ordinary year with the confirmations cleared, types each figure into the
first control whose label names the thing (later labels in the list are
fallbacks for a form without the earlier one), reads every signposted list
and ticks its confirmation unless a line, or the confirmation itself, names the owner's case, enters a
balance sheet that balances, and holds the prepared CT600 to the expected
boxes. The yardstick is HMRC's, not CTY's own computation: a box is checked
against the figure the cited rule gives.

A situation is `holds`, a `finding` (the form misroutes it today; the test
requires it still to fail, so a fix shows as a failure that says to make it
hold), or `pending` a named branch, which the test detects from the form or
the engine and then requires to hold. On 2026-12-07 every situation
holds: the findings it raised were fixed that day, and the cars, fixtures
and 14% hybrid rate it awaited landed with the WDA branch. The walk takes about 30
seconds. `SITUATIONS_REPORT=<file> npx vitest run src/ui/situations.test.ts`
writes what each walk saw.

Its limit is the reading: where an owner would naturally go is a judgement,
recorded with its reason so it can be argued with, and an inventory only
covers what its source lists. A situation found by reading the screen or
from a user's return that no inventory produced is a missing inventory item
as well as a missing situation.

## Change discipline

| If you change… | You must also… |
|---|---|
| a question, an answer, where it is shown, or a refusal code | change its contract in `questionContracts.ts` in the same commit — the inventory locks make this unavoidable — citing the `decisions.md` entry |
| the meaning of a question (the product boundary) | add or amend a `decisions.md` entry; never add an exception to the four rules — a case that does not fit is a decision to raise |
| `validateEligibility()` | `npm run eligibility:locality` and commit the report (a drift test fails otherwise) |
| accepted inputs, a computation, an emitted CT600/CT600A/CT600J branch, long-period splitting, attachment topology, the observer, or the pence profiles | `npm run filing:universe -- --write`, review the diff, and say in the commit which definition or branch changed; unexplained count drift is a failure, not a new baseline |
| a computational rule in `src/engine/` (a new allowance, relief, limit or its treatment) | a row in `ENGINE_RULES` in `hmrcExamples.test.ts` and an HMRC worked example copied into it, or a note of the search that found none; a new `Computation` field or `FYParams` key fails typecheck there until it is assigned. An example CTY disagrees with is a `plan.md` item and an expected failure, never a changed expectation |
| a statutory rate, limit, cap or date | change it in `src/engine/statutoryFigures.json`, the one place it lives, with its row's value, source and date checked; then `npm run statutory:table` regenerates `architecture.md`'s "Statutory figures" table (`statutoryFigures.test.ts` fails until it does). A new figure is a new entry in `values` (or a financial-year parameter) named by a row's `figures`. `valueBoundaries.test.ts` reads the constant and places each named boundary a pound either side of it; a new limit needs a new boundary there, and its reviewed obligation cites it |
| `src/docs/boxes.ts` | `boxes.index.test.ts` holds every mapped path that has HMRC rules to the box those rules name |
| the vendored Schematron (`vendor/hmrc/CT-2014-v1-994.sch`) | `npm run schematron:index` (lxml + elementpath in the venv) to rebuild `src/testing/schematron-rules.json`, then `npm run filing:universe -- --write`; the reachability test fails while the index's source hash is stale |
| a factor's meaning (which CT600 elements it moves) or a new factor | declare its elements in `factorElements.ts`; `factorCoupling.test.ts` holds the declaration to what the emitter moves and derives the coupling from HMRC's rules over it |
| a side-section builder (`buildCT600A`, `buildCT600J`, `buildRepayment`) reading anything beyond its slice | its factor is a core factor again: move it into the multiplied loops and the count proof, and say so in the methodology |
| which elements the CT600 emitter can produce (a new box, a dropped one) | `npm run filing:universe -- --write` recomputes `schematronRuleCoverage`; then give every newly unreachable HMRC rule context a reason in `src/guards/schematronReachability.ts`, or remove the reason for one now reached — `schematronReachability.test.ts` fails otherwise |
| a new input leaf on `ReturnInput`, or a new element in `ct600.ts` | `inventories.test.ts` fails until the leaf is a factor's input or declared in `inputInventory.ts`, and until the element is emitted by the universe or listed in `emitterInventory.ts` |
| a CT600 element emitted, or a form control created, in any file but `ct600.ts` or `main.ts` | `discovery.test.ts` fails: the emitter and question inventories read only those two files, so the new site must move there or a scanner must read its file (and `discovery.test.ts`'s `SCANNED` name it) |
| a line HMRC defines that the engine or a question relies on (an emissions band, a date, a limit, who counts as what), or the wording beside its figure | its row in `src/testing/brightLines.ts` with HMRC's definition and source; the coverage guard in `situations.test.ts` then requires a situation on each side; for a line the owner applies, the phrases the card must state (`brightLines.test.ts`). A wording gap is a `plan.md` item and a `gap` entry, which fails once the wording is fixed until it is retired |
| a form label, a card's wording, a box, a signposted line, a refusal class, a question answer or a statutory figure | run `src/ui/situations.test.ts`; a finding that now holds becomes `holds`, a situation the change misroutes is fixed, not re-read, and a new boundary or input gets its situations (or a `NOT_NEEDED` reason) before the coverage guard passes |
| a defect found by an oracle (corpus, explore, a real HMRC rejection) | add its exact input to `src/testing/regressions/` with a liveness check in `regressions.test.ts`; it then runs in every `npm test` and in the deterministic corpus |
| a scope refusal class or a confirmation | `scopeRefusalClasses.ts` and its witness in `eligibility.test.ts`; the filing report is untouched |
| a taxonomy version an emitter references | its window in `src/engine/taxonomyWindows.ts` from HMRC's accepted-taxonomies page (a test fails until the version matches); rebuild `vendor/arelle/taxonomy-cache.tgz` by its README (CI validates offline and fails otherwise); a TPVS fixture with a period inside the new window and outside the old one |
| an iXBRL emitter, concept, context, branch or topology | `npm run ixbrl:certificate`; `uncovered: []` and `unknown: []` must hold; a validity failure means the model was incomplete — add the obligation, do not grow a second pile of Arelle documents |
| the product scope | `README.md` "Who it's for", `architecture.md` §1, `cato-comparison.md`, `src/guards/scopeRefusalClasses.ts` (and a refusal witness) |
| the deterministic value profiles or a row quotient | the methodology document and the report |

A refusal names a *valid tax case outside the product*, never a claim that the
case is invalid; unanswered questions are a third, separate disposition. A
structural cell may be classified unreachable only with a reviewed constraint
or refusal reason — failure to generate it randomly is not evidence. The
validator is the enforcement boundary; the UI is an early explanation of it.

## Statutory figures

The engine's rates, limits, caps and dates come from Parliament, not from
HMRC's schema: HMRC's business rules check only some of them, and every
CTY test derives its expected values from the same constants, so the suite
proves consistency, never currency. (The main-pool writing-down allowance
fell from 18% to 14% on 1 April 2026 and nothing failed.) Currency is a
release step, by hand:

- **After each Budget and each Finance Act**, read the Budget's OOTLAR
  Annex A (rates and allowances) and HMRC's Corporation Tax rates page
  against `src/engine/statutoryFigures.json` (its table is `architecture.md`'s
  "Statutory figures"); for a figure neither shows, its row's own source. A
  figure that has changed, or a financial year the engine will reach that
  the file does not yet cover, becomes a `plan.md` item; the `checked` date
  in each re-checked row of the file moves, and `npm run statutory:table`
  carries it to the document.
- **Before each release**, the same check if a Budget, Finance Act or
  rates-page update has landed since the table's last dates.

The guards are automatic: `statutoryFigures.test.ts` fails when a financial
year beyond `CHECKED_THROUGH_FY` is tabled in `statutoryFigures.json`, when
a figure in the file has no sourced, dated row, or when `architecture.md`'s
table is not the one generated from the file. Raising `CHECKED_THROUGH_FY`
records that the new year's row was checked against its source.

## Running it

```sh
npm run setup:oracles     # once: lxml + Arelle into ./.venv
npm test                  # ~5 min idle; iXBRL needs the venv
CORPUS_SIZE=300 npm test  # also the randomised document corpus
npm run filing:universe:check
npm run filing:oracles:local [-- --resume]
```

Interpreters resolve through `src/testing/oracles.ts`: `ARELLE_PYTHON` /
`IRMARK_ORACLE`, else `./.venv`, else `python3`. The filing-universe test
enumerates 1.9M records at import (about 3½ minutes idle); its per-test
timeouts are set for a loaded machine, and sharing the CPU with the Arelle
suite makes both crawl.

Statistics and error reports have one live check, run by hand against the
real PostHog project (not in `npm test` or CI): it sends one of every event
in `EVENTS` and an error report through the app's own commands, from the
install ID `7e57…7e57`, which it marks as a test user so the project's
test-account filter leaves it out. Ingestion takes a few minutes; then
check what landed with PostHog's MCP or SQL: each event with only its
listed properties, no `$ip` or `$geoip_*` on the events or the person, and
the report as an Error Tracking issue.

```sh
(cd src-tauri && CTY_POSTHOG_KEY=$(gh variable get CTY_POSTHOG_KEY) \
  cargo test --lib live_posthog -- --ignored)
```
