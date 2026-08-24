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

Both items below come out of 24 August 2026, when six defects were found
between the computed pence and the whole-pound boxes (plan §3.9 rung 5
records why that layer was blind). They are about the reach and the
honesty of the testing, not about a known wrong answer.

### 7. Arelle sees seven documents; the CT600 sees thousands

**[verified]** `src/docs/ixbrl.test.ts` runs Arelle over seven fixtures.
`src/docs/corpus.test.ts` puts a whole generated corpus through the CT600
schema and HMRC's business rules, but writes only `part.ct600Xml` and
`part.submissionXml` (lines 79–80). The accounts and computations *are*
generated for every case — `prepare()` builds both unconditionally
(`prepare.ts:138,152`) and base64s them into the submission — so a
2000-case CI run already produces them and throws them away unvalidated.
The cost of looking is validation, not generation. So the iXBRL sits today
exactly where the CT600 sat before the corpus existed, and that is the
layer the one dimensional defect came from (`LossesCarriedBack` tagged in
the company context when the taxonomy puts it in the UK trade hypercube).

Arelle is the only oracle that looks inside the two attachments, because
the CT600 schema sees them as base64 and the business rules never reach
them. What it uniquely catches is dimensional validity — whether a fact's
context carries a dimension combination the taxonomy permits, a
relationship declared in the definition linkbase and not expressible in
any schema — and the taxonomy's mandatory-item rules. Both are the
territory of the ChRIS rejections already recorded in the generators:
error 3312 for missing mandatory report metadata (`docs/accounts.ts:36`)
and 3321 for a stale taxonomy vintage (`docs/computations.ts:31`), both
learned the hard way on TPVS. Which is to say: the alternative to catching
these locally is HMRC catching them at submission.

Note the suite is opt-in and silent when the oracle is absent: the tests
are `describe.skipIf(!ARELLE)`, so they simply do not run without
`ARELLE_PYTHON` set, which is why local runs showed them as skipped for a
long time. Anything added here inherits that, and should stay gated the
same way.

Three enabling steps, cheapest first:

- **Cache the taxonomy in CI.** Each document currently refetches the FRC
  and HMRC schemas over the network, which is most of the ~10s per
  document and the whole reason these tests carry 300s timeouts. An
  `actions/cache` step on Arelle's cache directory, keyed on the taxonomy
  versions named in `docs/computations.ts` and `docs/accounts.ts`.
- **Vendor the taxonomies and validate offline.** `vendor/hmrc/` holds
  only the CT600 schema and rule set; the XBRL taxonomies are not there.
  Vendoring them as Arelle taxonomy packages (`--packages`) removes the
  network from the equation entirely — and plan §5 already requires
  taxonomies to ship bundled with the release rather than be fetched at
  runtime, so this is needed anyway.
- **Batch the validation**, mirroring `scripts/schematron-batch.py`: one
  Arelle controller and model manager, the taxonomy loaded once, documents
  validated in a loop. Loading the taxonomy dominates the cost; sharing it
  is what turned Schematron from 8s per document into 45s for 600.

Only then write those documents out and validate them. The iXBRL varies along axes the CT600 does not, so the
generator needs to reach them deliberately: prior-year comparatives
present and absent, nil facts, the long-period split (one accounts
document, two sets of computations), every concept D3 added, and hostile
free text — the company name and principal activity land inside fact
content, not attributes.

Not necessarily case by case, though: `decisions.md` Q4 argues that what
Arelle judges is structure rather than arithmetic, that the structure of
these two documents is a small enumerable inventory, and that the
extension therefore wants deliberate coverage of that inventory rather
than the CT600 corpus's mass.

### 8. The corpus samples naively, and we cannot yet say what a size proves

**[verified]** `src/testing/corpus.ts` draws every factor independently,
so combinations appear only by chance. Measured: 150 corpus submissions
fired 60 of the 620 `sch:rule` contexts in
`vendor/hmrc/CT-2014-v1-994.sch`.

How that was measured, so it needn't be re-derived: lxml's
`isoschematron.Schematron(..., store_report=True)` leaves an SVRL report on
`.validation_report`, and every rule whose context matched appears there as
an `svrl:fired-rule` with a `@context` attribute. Collecting that set
across a run and differencing it against the `sch:rule` contexts in the
rule set gives the coverage figure directly. Nothing records this today —
`scripts/schematron-batch.py` looks only at `svrl:failed-assert` and
discards the rest of the report, so the natural home is an optional flag on
that script.

Two separate problems sit behind those numbers.

**Distribution.** All six defects were at boundaries, not in the bulk:
fractional parts where `floor(a − b) ≠ floor(a) − floor(b)`, day fractions
landing on x.5, the last day of the nine-month relief window. Uniform
sampling reaches those by luck. What is wanted is deliberate adversarial
values — pence in {0, 1, 49, 50, 51, 99}; dates on month ends, 31sts, leap
days and either side of 1 April; period lengths whose day fraction lands
near x.5; repayment dates at the window boundary ± 1 day — and t-wise
(pairwise) coverage across the feature factors instead of independent
draws, so interactions show up in a few hundred cases rather than never.

**What a size buys.** With no failures in n independent cases, the 95%
upper bound on a remaining defect's per-case rate is about 3/n, so the CI
corpus of 2000 supports "anything left affects under roughly 1 return in
700" — and halving that figure costs twice the runtime. Two caveats matter
more than the number itself. The bound is with respect to *the
generator's* distribution, not the distribution of real filings. And it
says nothing whatever about the 560 contexts that never fired. Most of
those are unreachable by design — groups, R&D, controlled foreign
companies, tonnage tax, boxes CTY never emits — but nobody has checked
which, so genuine blind spots are currently indistinguishable from
out-of-scope rules.

The artefact that fixes this is a committed coverage ledger: which rule
contexts have ever fired, cumulative n, and an explicit list of contexts
classified unreachable-given-scope. An unfired context that is not on that
list is then a visible gap rather than a silence. Stratifying the corpus on
the conditions that actually carry risk — pence present, period straddling
1 April, loss claimed, loans outstanding — and reporting the bound per
stratum would say far more than one aggregate number over an unstratified
sample.

The ledger is also what makes the rotating seed worth anything. CI passes
`CORPUS_SEED=${{ github.run_number }}`, so every run explores different
inputs and the evidence should compound; but nothing persists between runs,
so today each run is a fresh 2000 rather than an accumulating total. A
committed ledger updated by CI turns those runs into a growing n and a
growing fired-context set. Whoever picks this up should decide whether the
ledger is committed by CI or reconstructed on demand — the first makes the
history visible in the repo, the second avoids a bot commit on every push.

Sizing, from measurements on a 10-core laptop: Schematron costs roughly
7.8s to compile plus ~0.19s per document single-process, and 600 documents
take about 46s spread across cores — so the runtime is near enough linear
in corpus size, and a target n can be priced directly. Local invocation is
`CORPUS_SIZE=2000 CORPUS_SEED=7 IRMARK_ORACLE=<python-with-lxml> npx
vitest run src/docs/corpus.test.ts`; the corpus is skipped entirely unless
`CORPUS_SIZE` is set, so it never competes with the Arelle suite by
accident.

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
