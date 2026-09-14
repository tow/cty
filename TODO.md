# TODO — bugs and dev items

Working list of concrete code items. Decisions live in `decisions.md`,
scoped work in the `plan-*.md` files; this file is only for things
someone can pick up and fix.

Each item says how it was established, so nobody has to re-derive that:
**[verified]** means checked against the code or a primary source in this
repo; **[sourced]** means it came from an archived HMRC page cited in
`cato-comparison.md`; **[unverified]** means it is an observation nobody
has confirmed yet.

---

## Correctness — can produce a wrong return today

*Nothing open. Items 1–4 (cars in the AIA box, the missing first-year
allowance, the unmentioned ATED charge and the first-slice-only WDA rate)
were fixed together; what they left behind is items 9–11 below.*

---

## Test coverage

Canonical implementation sequence: [`plan-test-corpora.md`](plan-test-corpora.md).
This section records the rationale and coverage requirements; that plan owns
the final file layout, CI topology, failure-promotion workflow and delivery
gates.

The remaining document-test work described here is the filing corpus. Its
delivered counterpart and maintenance contract are recorded in
`plan-test-corpora.md`, not retained as open work here.

The filing-corpus item below comes out of 24 August 2026, when six defects were found
between the computed pence and the whole-pound boxes (plan §3.9 rung 5
records why that layer was blind). They are about the reach and honesty of
the testing, not about a known wrong answer.

### 7. Build and measure the filing document corpus explicitly

#### Filing logic and the submitted CT600 package (exists)

**[verified]** `src/docs/corpus.test.ts` generates accepted returns, runs
each through `prepare()`, and validates every resulting CT600 against the
v1.994 XSD and every GovTalk submission against HMRC's published
Schematron business rules. Long periods produce two returns. This corpus
tests the path from pence-level input through the engine, whole-pound box
translation, conditional CT600 schedules, attachment/envelope assembly and
IRmark production. It deliberately does not use Arelle and therefore makes
no claim about the contents of the base64-encoded accounts or computations.

Its required breadth is driven by filing behaviour:

- profit, loss and nil outcomes; the small-profits, marginal-relief and main
  rate regions; one and two financial years; zero and non-zero boxes;
- ordinary, short, leap-year, 1-April-straddling and long periods (including
  the one-accounts/two-returns attachment topology);
- every supported relief and schedule both absent and present, alone and in
  pairwise combinations: brought-forward losses, same-period relief,
  carry-back, each donation class, capital allowances, CT600A loans and
  CT600J avoidance-reference rows;
- pence and date boundaries that have caused defects: fractional parts in
  {0, 1, 49, 50, 51, 99}, month ends, 31sts, leap days, either side of
  1 April, apportionments near x.5, and the nine-month repayment boundary
  ± 1 day;
- every CT600 element/box CTY can emit and every in-scope Schematron rule
  context. Out-of-scope rule contexts must be classified explicitly rather
  than silently omitted.

**[verified]** the generator currently draws factors independently, so
combinations and boundaries appear only by chance. Measured: 150 corpus
submissions fired 60 of the 620 `sch:rule` contexts in
`vendor/hmrc/CT-2014-v1-994.sch`. The current CI size of 2,000 is a runtime
choice, not a coverage-derived target. Its rotating seed discovers new cases
but does not reliably rerun yesterday's cases, so on its own it is not a
regression suite.

Replace that single random run with one explicitly counted universe and two
ways of exercising it:

1. **The submission-structure universe.** Complete IRenvelope normalization now
   identifies 595,642 distinct individual submission structures. The separate
   1,943,728 source-state assignments generate 2,146,528 duplicate-inclusive
   documents and must not be used as the external-oracle denominator. The
   definitions and rerun method are in
   [`filing-universe-methodology.md`](filing-universe-methodology.md).
2. **Committed regression cases, mandatory on every PR.** Every corpus
   failure is reduced to the smallest readable `ReturnInput` that still
   fails and added permanently with the defect it guards. A seed and case
   index are reproduction aids, not the regression artefact. No bug is
   considered closed while its only protection is the chance that a random
   seed produces it again.
3. **The valued layer.** Deterministic boundaries and seeded interior values
   are applied over canonical submission-structure representatives. Exploration
   visits submission keys in a seeded order without replacement and reports
   cumulative submission-structure coverage;
   it is not a second undefined universe and a run count is not a statistical
   release claim. Record exact failed inputs and promote them into layer 2.

Add an optional coverage-output mode to `scripts/schematron-batch.py`:
lxml's `isoschematron.Schematron(..., store_report=True)` exposes every
matched context as `svrl:fired-rule`, which can be differenced against the
rule set. The filing coverage ledger records fixed case IDs, accepted cases
by stratum, CT600 boxes/elements emitted, Schematron contexts fired, named
boundaries and feature pairs, plus the reviewed list of rule contexts
unreachable within CTY's scope.

The statistical rule of three — no failures in n independent cases gives a
95% upper bound of about 3/n — applies only to the exploration generator's
own distribution. It cannot establish filing-population risk and must not be
used as the release gate. Schematron costs roughly 7.8s to compile plus
~0.19s per document single-process; 600 documents measured about 46s across
ten cores, so exploration depth can be set from the CI time budget. A local
full exploration run is `CORPUS_SIZE=5000 CORPUS_SEED=7
IRMARK_ORACLE=<python-with-lxml> npx vitest run src/docs/corpus.test.ts`.

### 8. Close the filing-universe audit gaps before calling its denominator exhaustive

**Resolved 1 September 2026.** Accepted structures and value branches were
added, the invalid sub-pound CT600A path now refuses, and valid cases outside
the v1 product are retained in a named refusal certificate instead of being
called illegal. Extended for CT600J on 6 September 2026, the source model has
1,943,728 assignments and the exhaustive individual submission-structure
denominator is 595,642. The details below remain as the audit trail.

The structural count uses reviewed observational equivalences, not silent
omission. Donation categories share one structural cell because every emitted
document collapses them to the same totals and paths; their distinct cap
arithmetic is in the valued ledger. Main-pool brought-forward value, car
additions and AIA spill likewise share pool outcomes, but a second-period-only
addition has its own `wda-second` state. Disposal below/equal/above the pool
maps to the existing WDA/none/balancing outcomes. These quotients and their
canonical witnesses are included in the generated report.

The structural audit on 1 September 2026 found four different kinds of work.
They must remain distinct in the certificate: accepted filing structures,
accepted value/boundary profiles, valid tax cases CTY deliberately refuses,
and invalid inputs that CTY must refuse. A case cannot disappear merely because
it is awkward to generate.

#### Correctness bugs — resolved or explicitly refused

- **[verified] Sub-pound CT600A rows are accepted and emitted invalidly.** A
  loan or repayment of 1–99p passes `validate()`, then whole-pound serialization
  emits `0.00` into A10/A15/A20 or A25 fields whose XSD types require a non-zero
  whole-pound amount. Refuse any row that becomes zero when whole-pounded (or
  define a lawful aggregation rule before emission), and retain an XSD negative
  control.
- **[verified] The long-period carry-back refusal is over-broad.** A long period
  of accounts is two CT accounting periods. The second can carry a loss back to
  the first, and an established company's first part can carry back into an
  earlier accounting period. The current single whole-period carry-back input
  cannot express that allocation and `refusals.ts` incorrectly says every long
  period is a company's first. Add per-part claims or retain a precisely worded,
  explicitly tested product refusal; do not classify the tax case as illegal.

#### Accepted-universe omissions — resolved

- **[verified] Main-pool car additions are absent from the structural model.**
  Cover absent/first/second/both timing where legal.
- **[verified] AIA cap outcomes are absent.** Cover below cap, exactly at cap,
  and above cap with the excess entering the main pool, including short and
  long-period prorated caps.
- **[verified] Main-pool disposal relations are incomplete.** Cover no disposal,
  disposal below the pool (reduced positive pool/WDA), exactly exhausting the
  pool, and exceeding it (balancing charge), with long-period timing.
- **[verified] Repayment bank details are incorrectly tied to carry-back
  witnesses.** Cover details absent/present independently, carry-back with and
  without details, and details present without carry-back.
- **[verified] Carry-back outcome states are incomplete.** Cover no current
  profits, same-period relief first, prior profits smaller/equal/larger than the
  remaining loss, zero prior profits/no relief, and the no-bank warning shape.
- **[verified] Donation categories and cap outcomes are incomplete.** Cover
  charitable, governing-body, direct-below-cap, direct-at-cap and direct-above-
  cap payments, including exact/excess relief and long-period timing.
- **[verified] CT600A row and tax outcomes are incomplete.** Add full release or
  write-off relief, mixed repayment/release full relief, multiple release rows,
  repeated same-name part-1 loans, and the supported current/earlier-period
  combinations.
- **[verified] Exact repeated-row cardinality is not a practical finite test
  dimension.** HMRC's XSD permits unbounded A10/A25 rows. Declare and prove the
  emitter/oracle equivalence used by the structural universe (normally
  zero/one/many, with two as the canonical many witness), or impose and justify
  an application-level maximum. CT600J is bounded at ten rows and separately
  retains absence, one, canonical-many and the ten-row boundary, with counts
  three through nine declared as homogeneous-row repetitions. Report both
  quotients explicitly.

#### Valid v1 product refusals — reviewed

- **[verified] Loans to participators in a long period are valid but refused.**
  Add per-CT-accounting-period allocation for loans, repayments and earlier
  outstanding balances, or retain this as a named v1 product refusal with an
  exhaustive refusal obligation.
- **[verified] CT600A Part 3 / later s458 relief is valid but deliberately not
  prepared.** Model `LoanLaterReliefNow` and its row/tax shapes, or retain the
  separate-claim route as a named product refusal with a test proving CTY never
  implies the relief was included.

#### Deliberate product-boundary refusal universe — reviewed

The accepted filing denominator excludes these only because the product scope
does. Schema v9 now represents the reviewed legal forms, special statuses,
accounts paths, activity regimes, original/amended state and detailed tax-path
edges explicitly. Every valid excluded class has a stable refusal code and
data-driven witness; required but unanswered states form a separate
invalid-input matrix. The refusal certificate is separate from the
accepted-return denominator.

Gate met: every item above is either represented by accepted witnesses or
appears in the reviewed refusal certificate. The schema-10 certificate has 109
obligations: 29 accepted, 51 valid-but-out-of-product and 29 invalid/incomplete,
with zero unknown obligations.
Eligibility-only/refusal-only dimensions do not multiply the accepted document
universe. Decision: `decisions.md` D11.

### 15. Prove eligibility questions are relevant and semantically effective

**Done 2026-09-13 (`decisions.md` D13).** Every question has a contract and four
rules run in `npm test` across a 768-context grid: shown exactly where
contracted; answers change something observable where shown; no effect where
hidden; controls store what they display. The question set is discovered, not
listed, and each rule has a planted defect. The rules found five real defects,
now fixed (see D13). The audit trail below is retained.

**Implementation plan:**
[`plan-eligibility-semantics.md`](plan-eligibility-semantics.md) defines the
fail-closed static analysis, finite local universe, question-contract oracle,
independent UI/model/validator observations, mutation controls, generated
certificates and release gates required to close this item.

**[verified]** The schema-v9 eligibility work exposed a class of defect that
the existing unit, filing-corpus, XSD, Schematron and Arelle gates do not
necessarily detect. A required `hasOwnerDistributions` answer was shown for
both share and guarantee CICs, but `true` changed validation only for a
guarantee CIC. The supported test fixture fixed the answer at `false`, and the
document oracles could not observe it because eligibility answers are not
emitted. The question could therefore be mandatory, tested and covered while
having no meaning in one of the contexts where the UI displayed it.

Design a test method for the general class, not only this field. It should be
able to establish at least these properties:

- **Applicability:** a question is displayed and required exactly in the
  contexts where its subject exists; an irrelevant question is neither shown
  nor required.
- **Semantic effect:** in every applicable context, changing an answer has a
  specified effect on validation, derived state or an emitted artefact. A
  purely informational notice or acknowledgement must be classified as such,
  not represented as a required company fact.
- **Supported and refused witnesses:** every blocking question has a supported
  answer and at least one precise refusal witness; context-sensitive questions
  have those witnesses for every context that changes their meaning.
- **Independence:** a persisted answer must not duplicate a fact already
  derivable from entered amounts, legal form or Companies House state unless a
  documented reconciliation rule proves the two cannot silently disagree.
- **UI/validator agreement:** visibility, requiredness, field routing and
  refusal codes cannot drift between the form and the canonical validator.

A likely implementation is a declarative question registry containing an
explicit applicability predicate and answer semantics, used by both UI and
validation, with generated context-cross tests that toggle every answer. But
that alone risks restating the same mistake in metadata and tests. Decide what
independent inventory or mutation check proves that each question has a real
effect rather than merely executing its configured branch.

Also decide how this question-relevance certificate relates to the existing
source-state/refusal certificate. It must not inflate the accepted filing-
document denominator: these are input semantics, and most are deliberately
unobservable to HMRC's document oracles.

**Static upper bound implemented (2026-09-07).**
`scripts/analyze-eligibility-locality.mjs` parses `validateEligibility()` and
commits its conservative finding-control dependency report at
`src/testing/eligibility-locality.json`. It includes paths in each finding,
transitive local initialisers and enclosing predicates, and statically unrolls
the tuple question tables. The current 26 finding behaviours have this arity
upper-bound distribution: 17 unary, 4 binary, 1 ternary and 4 six-field; the
median is one and the mean is two. The maximum of six is entirely the shared
property-presence predicate read by each conditional property question; the
largest connected dependency component also has six paths. A fast drift test
fails when code and report diverge. This is the requested first step only: it
bounds validator-side control dependencies, but does not yet prove minimality,
UI agreement, non-interference or additive composition.

**Phase 0 done (2026-09-13, schema 10, `decisions.md` D12).** The model and
questions were normalized before certification: CIC status has one authority,
special tax status and mutual-trading income are independent facts, the accounts
path is one plain positive question with a reason follow-up, CT600E is derived,
the car answers are stored once, and removed schema-9 fields are refused in raw
input. The regenerated static report has 33 behaviours.

### 16. The iXBRL qualification inputs are not scope-complete

**Done 2026-09-14.** The missing answers are now "no", which changes no
qualification document (the certificate regenerates byte-identical), and
`ixbrl.test.ts` asserts every qualification input is validator-clean.

**[verified 2026-09-13]** Three of the four committed inputs in
`src/testing/ixbrl-qualification.json` fail `validate()` on unanswered scope
questions: two lack `participatorLoans.laterSection458Relief` and the
guarantee carry-back case lacks all four property follow-ups. This predates
schema 10 (the schema-9 inputs fail identically). The iXBRL tests build
documents without calling the validator, so nothing notices. Answer the
questions in the inputs and assert every qualification input is
validator-clean, so the Arelle gate only ever qualifies returns CTY would let
a user prepare.

---

## Completed CT600J work (2026-09-06)

### 12. Add disclosure of tax avoidance schemes without deciding reportability

**[built]** Schema v6 adds an optional one-to-ten-row CT600J input. Each row
preserves the eight-digit SRN or PRN and a real ISO date for the last day of
the earliest accounting period in which the expected advantage arises. The
gated UI and help state that CTY does not determine whether an arrangement is
reportable. The generator emits box 65, box 140 and the repeatable
`TaxAvoidanceSchemes/AvoidanceSchemes` rows together; XSD and Schematron tests
include negative controls.

A whole-period CT600J input is refused for a long period of account because it
cannot identify whether each reference belongs on the first CT return, the
second, or both. The long-period splitter strips the rows as a second guard,
so it cannot silently duplicate or invent the mapping. Decision: `decisions.md`
D8.

---

## Completed company legal-form work (2026-09-06)

### 13. Support non-charitable companies limited by guarantee

**[built]** Schema v7 records shares or guarantee and defaults older saves to
shares. Guarantee companies record the positive maximum per-member guarantee,
cannot carry called-up or unpaid share capital, reconcile net assets to
reserves alone, and emit `uk-bus:CompanyLimitedByGuarantee` plus the tagged
no-share-capital/guarantee note. Dividend wording becomes member-distribution
wording without guessing what the company's articles permit.

The public Companies House type is parsed and compared with the selected form,
and the WebFiling co-pilot uses members' funds and omits share-capital rows.
Both legal forms are in the iXBRL qualification and seeded document corpus.
Because legal form changes the accounts attachment but not the tax engine or
CT600, a reviewed composition invariant replaces a redundant doubling of the
595,642-shape CT600 denominator. Decision: `decisions.md` D9.

### 14. Support ordinary-trading Community Interest Companies

**[built]** Schema v8 layers `ordinary` or `cic` status over the existing
shares/guarantee form and defaults schemas v1–v7 to ordinary. CIC accounts use
the FRC `uk-bus:CommunityInterestCompanyCIC` legal-form member and retain the
underlying share-capital or guarantee equity presentation. The Companies House
check reads the separate CIC subtype; the filing co-pilot routes CICs away from
WebFiling and names the mandatory separate CIC34 report.

CTY preserves the ordinary Corporation Tax calculation. Schema v9 corrects the
original conservative boundary: community-interest, political-activity and
performance-interest compliance is explained as CIC34/Regulator work, not
misrepresented as a CT600 or FRS 105 eligibility refusal. CTY derives and
refuses owner distributions from a guarantee CIC, and a share CIC with
dividends must classify the actual amount subject to the current 35% aggregate
cap. It does not determine community-interest status, dividend exemption or
CIC34 content. CIC status is an accounts-only composition
dimension backed by the complete ordinary/CIC × shares/guarantee iXBRL cross
and a CT600/tax invariance test. Decision: `decisions.md` D10.

---

## Completed car audit edges (2026-09-06)

### 9. The zero-emission car allowance is untagged in the computations

**[built]** The 2024 computation taxonomy contains the exact concept
`MainPoolFYAForCarsWithLowCO2Emissions`. The computation row now emits that
fact in the trade context. A zero-emission-car witness is in the reviewed
iXBRL fixture and both its present and absent states are recorded in the
coverage certificate; the full Arelle UK qualification passes.

### 10. Box 760 may be understating qualifying expenditure

**[settled and built]** HMRC's CT600 guide says box 760 is the total
expenditure incurred in the accounting period on which first-year allowances
are claimed. A zero-emission car therefore belongs in it. Annual Investment
Allowance is not a first-year allowance, so an AIA-only return must not fill
box 760. `src/docs/ct600.ts` now follows both sides of that rule and the car
tests assert them.

The same source review caught HMRC's later extension of the car allowance to
31 March 2027. The eligibility date and UI have been updated. For accounting
periods beginning from 1 April 2026, HMRC's transitional guidance says to use
the other-allowances box while its online service still rejects box 726, so
the generator routes the in-trade allowance to box 725 and still reports the
qualifying expenditure in box 760.

### 11. Selling a zero-emission car produces a balancing charge nobody asks for

**[built]** The versioned capital-allowance model and Cars UI now ask whether
the company disposed of a zero-emission car that previously received the
100% first-year allowance. A positive answer is a hard refusal explaining
that the separate disposal value and possible balancing charge are outside
the tool. It cannot be silently entered as a main-pool disposal. This is
deliberately a refusal rather than a box 727 calculation: the required prior
claim and disposal detail are not modelled, and HMRC also closes box 727 for
periods starting on or after 1 April 2025 (rule 8009).

---

## Completed with D5 (2026-09-06)

These checks shipped with the property-income work in
`plan-property-income.md` §8; retained here as the reasoning record.

### 5. Mortgage interest in `bankChargesAndInterest` must refuse

**[built]** For a purely trading company there is no problem —
interest on trade borrowing *is* a trading debit, which is where the
field puts it. The wrong answer arises only when the borrowing relates to
a let property, where it is a **non-trading** loan relationship debit
CTY does not model. D5 declines to build loan relationships, so the
response is a refusal, not a warning: trigger on property income > 0
**and** `bankChargesAndInterest` > 0.

This is the one silent-wrong-answer path D5's scope would otherwise leave
open, so it ships *with* the property work, not after it.

### 6. Replace the catch-all other-income warning

**[built]** `src/engine/refusals.ts` previously warned that if other
income "is anything else — rent, grants, capital gains — this tool cannot
file this return correctly". Once property income exists as a real field,
rent has to come out of that sentence and the £5,200 and
expenses-not-exceeding-income refusals take its place.
