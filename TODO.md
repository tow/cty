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
  carry-back, each donation class, capital allowances and CT600A loans;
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

Replace that single random run with three layers:

1. **A fixed qualification corpus, mandatory on every PR.** Build a
   deterministic pairwise covering set from explicit feature states and add
   the named money/date boundaries above. Commit the factor assignments (or
   a generated case manifest), so the exact cases remain stable even when
   the generator changes. Do not choose the case count first. Inventory the
   filing obligations, select a deterministic covering set, and commit the
   resulting manifest. The real count is whatever is required for every
   supported CT600 element/box to be emitted, every in-scope Schematron context
   to fire, every named boundary to be represented, and every declared
   high-risk feature interaction to have a witness.
2. **Committed regression cases, mandatory on every PR.** Every corpus
   failure is reduced to the smallest readable `ReturnInput` that still
   fails and added permanently with the defect it guards. A seed and case
   index are reproduction aids, not the regression artefact. No bug is
   considered closed while its only protection is the chance that a random
   seed produces it again.
3. **A rotating exploration corpus, supplemental.** Continue varying the
   seed to search beyond the fixed matrix in a scheduled job, not in place of
   the fixed PR gate. Run **5,000 accepted inputs or ten minutes, whichever
   comes first**. At the measured Schematron throughput that is a useful
   nightly exploration depth without controlling PR latency. The current
   2,000 has no special status. Record the seed and inputs for a failure and
   promote the minimized case into layer 2 before closing it.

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

---

## Left behind by the car work (items 1 and 2)

### 9. The zero-emission car allowance is untagged in the computations

**[verified]** `src/docs/computations.ts` renders "First year allowance on
zero-emission cars (100%)" as a plain figure rather than an
`ix:nonFraction` fact, because the 2024 computational taxonomy's concept
for it was never confirmed: Arelle needs the HMRC and FRC schema hosts and
those were unreachable when the line was written, and a guessed concept
name fails validation at HMRC rather than degrading quietly. Every other
allowance on that statement is tagged.

The fix is one lookup in `ct-comp-2024.xsd` — the neighbours are
`MainPoolAnnualInvestmentAllowance`, `MainPoolWritingDownAllowances` and
`MainPoolBalancingCharges` — followed by an Arelle run
(`ARELLE_PYTHON=... npx vitest run src/docs/ixbrl.test.ts`) with a
zero-emission car in the fixture. The CT600 is unaffected: box 726 carries
the figure either way.

### 10. Box 760 may be understating qualifying expenditure

**[unverified]** `src/docs/ct600.ts` reports only
`additionsQualifyingForAIA` under `QualifyingExpenditure`. Box 760 is the
memorandum of machinery and plant on which a first-year allowance is
claimed, so a zero-emission car arguably belongs in it too — but the box
numbering in `src/docs/boxes.ts` came from the spec document, which is not
in the repo, and the label there is only "machinery and plant". Nothing is
wrong in the computation either way; this is a memorandum box. Settle it
against CT-specDoc before changing it.

### 11. Selling a zero-emission car produces a balancing charge nobody asks for

**[verified]** A car relieved in full by the first-year allowance carries
no pool value, so disposing of it raises a balancing charge — CT600 box
727, `ZeroEmissionsCars/BalancingCharges`. `disposalProceeds` is documented
and labelled as main-pool disposals only, and the engine subtracts it from
the pool, so a user who sells such a car has nowhere right to put the
proceeds and no refusal stops them putting it in the main-pool box.

Narrower than items 1 and 2 were: it needs the company to have claimed the
allowance in an earlier period and to be selling now, and HMRC closes box
727 for periods starting on or after 1 April 2025 anyway (rule 8009), so
the window is small and shutting. A refusal is probably the whole fix.

---

## Blocked on D5 being built

Not actionable until the property income work in
`plan-property-income.md` §8 happens; recorded here so they are not
rediscovered then.

### 5. Mortgage interest in `bankChargesAndInterest` must refuse

**[verified]** For a purely trading company there is no problem —
interest on trade borrowing *is* a trading debit, which is where the
field puts it. The wrong answer arises only when the borrowing relates to
a let property, where it is a **non-trading** loan relationship debit
CTY does not model. D5 declines to build loan relationships, so the
response is a refusal, not a warning: trigger on property income > 0
**and** `bankChargesAndInterest` > 0.

This is the one silent-wrong-answer path D5's scope would otherwise leave
open, so it ships *with* the property work, not after it.

### 6. Replace the catch-all other-income warning

**[verified]** `src/engine/refusals.ts` currently warns that if other
income "is anything else — rent, grants, capital gains — this tool cannot
file this return correctly". Once property income exists as a real field,
rent has to come out of that sentence and the £5,200 and
expenses-not-exceeding-income refusals take its place.
