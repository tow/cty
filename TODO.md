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

The document tests are two corpora with different jobs. They may share the
same valid `ReturnInput` generator, but they must remain separate test jobs,
use separate oracles, keep separate coverage ledgers, and make separate
claims. A larger Arelle run does not strengthen the filing-logic claim;
passing HMRC's CT600 rules does not say that either iXBRL attachment is
taxonomy-valid.

Both items below come out of 24 August 2026, when six defects were found
between the computed pence and the whole-pound boxes (plan §3.9 rung 5
records why that layer was blind). They are about the reach and honesty of
the testing, not about a known wrong answer.

### 7. Build and measure both document corpora explicitly

#### Corpus A — filing logic and the submitted CT600 package (exists)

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

#### Corpus B — accounts and computations iXBRL (to build)

**[verified]** `src/docs/ixbrl.test.ts` currently runs Arelle over seven
hand-written documents. `src/docs/corpus.test.ts` calls `prepare()`, so the
iXBRL is built, but the test writes and examines only `part.ct600Xml` and
`part.submissionXml`; Arelle never sees the generated attachments. This is
the same blind layer in which `LossesCarriedBack` was put in the company
context although the taxonomy requires the UK trade hypercube.

Arelle is the external oracle for facts that the CT600 validators cannot
see: taxonomy concept availability, mandatory facts, period and instant
contexts, explicit and typed dimensions, definition-linkbase relationships,
and taxonomy entry-point compatibility. The current accounts and computations
DTSes contain no calculation and no XBRL Formula relationships; a taxonomy
upgrade adding either must expand the coverage contract. ChRIS errors already
recorded in the generators show the risk: 3312 for missing mandatory report
metadata (`docs/accounts.ts:36`) and 3321 for a stale taxonomy vintage
(`docs/computations.ts:31`). Arelle does not prove the tax arithmetic or
that a fact carries the intended value, so retain targeted assertions that
generated facts reconcile to `ReturnInput`/`Computation` and that company,
period and long-period part identities agree across the filing package.

The iXBRL selection must be deliberate rather than a second copy of the
2,000-return random sample. Generate enough accepted returns to cover:

- accounts with and without prior-year comparatives; positive, zero and
  negative balance-sheet totals; called-up capital not paid absent and
  present; zero and non-zero employee counts;
- profit, loss and nil computations; other income absent and present; every
  expense line absent and present and every disallowable-adjustment concept
  emitted at least once;
- AIA, writing-down allowance and balancing-charge paths; every loss and
  donation fact; zero, partial and excess relief; associated-company and
  all three tax-rate regions; one versus two financial-year blocks;
- no loans versus an s455 charge, and ordinary versus long periods. A long
  period must yield one whole-period accounts document and two independently
  valid computations documents, while the filing corpus checks which return
  carries the accounts attachment;
- hostile and boundary text in company name, director name and principal
  activity: XML metacharacters, non-ASCII, long allowed values and empty
  values wherever the input contract permits them;
- every emitted iXBRL concept, every distinct context signature
  (period/instant plus explicit and typed dimensions), and both presence and
  omission of every conditional fact block.

**[analysed] The current iXBRL qualification size is four inputs producing
nine documents: four accounts and five computations.** The inventory found 38
accounts concepts (37 unconditional, one conditional), 66 computations
concepts (23 unconditional, 43 conditional), nine fixed current accounts
contexts plus three prior contexts, and seven computations context signatures.
The accounts branch condition creates four reachable combinations of prior
comparatives absent/present and called-up capital not paid absent/present,
which proves a four-accounts lower bound. Making one of those four inputs long
produces one accounts plus two computations; the other three inputs produce
one of each, hence nine documents. A prototype observer recorded 227
fact/context, branch, representation-class and topology obligations; a
deterministic four-input set covered all 227, and all nine passed the same
plain Arelle mode used by `src/docs/ixbrl.test.ts`.

Implement that analysis rather than retaining a magic number: give every
conditional emission site a stable ID, commit the four exact inputs and a
certificate mapping all obligations to witnesses, and fail CI unless it still
reports `uncovered: []`. Mutations cover wrong concepts, contexts, dimensions,
mandatory facts and duplicates. A calculation/Formula mutation becomes
required only if a loaded DTS introduces that relationship. If emitter or
taxonomy changes alter the obligation universe, regenerate and allow the
four-input/nine-document count to grow.

This is exhaustive for the finite output shapes Arelle can distinguish, not
for tax arithmetic. For example, enumeration found six capital-allowance
state vectors and 17 loss-relief state vectors, but the loaded DTS does not
turn their Cartesian product into distinct validation paths. Engine property
tests, reconciliation and Corpus A own those numeric combinations. Random
numeric exploration remains necessary for Corpus A, not Corpus B.

The qualification runner now enables Arelle's `validate/UK` plug-in and passes
`type=accounts` or `type=computation` explicitly. The override matters: the
plug-in auto-detects computations using an obsolete namespace and otherwise
misclassifies the 2024 computation taxonomy as accounts, causing a spurious
JFCVC 3312. With explicit classification, the accounts and profitable
computations passed; HMRC.5.3 on the loss documents exposed a real emitter
defect, a negative intermediate tagged as the company-level trading-profit
concept. That tagging is now corrected and all nine documents are the CI gate.
The plug-in still implements older JFCVC 4.0 metadata, so it supplements rather
than replaces TPVS/ChRIS.

The iXBRL ledger records input-state pairs, concepts emitted, context and
dimension signatures, conditional blocks, document counts by type, and
Arelle result. Filing regressions remain additive. A new iXBRL validity failure
instead proves the exhaustive model incomplete: add the obligation and
regenerate its qualification witnesses. Keep a focused emitter or
reconciliation regression for provenance where useful, but do not let Arelle
documents accumulate outside the exhaustive manifest.

Three enabling steps, cheapest first:

- **Cache the taxonomy in CI.** Each document currently refetches the FRC
  and HMRC schemas over the network, which is most of the ~10s per document
  and the reason these tests carry 300s timeouts. Cache Arelle's directory,
  keyed on the taxonomy versions in `docs/computations.ts` and
  `docs/accounts.ts`.
- **Vendor the taxonomies and validate offline.** Package the FRC and HMRC
  taxonomies for Arelle (`--packages`). Plan §5 already requires them to ship
  with the release, and offline validation removes network availability from
  the test result.
- **Batch the validation**, mirroring `scripts/schematron-batch.py`: reuse
  one Arelle controller, model manager and loaded taxonomy across the whole
  selected set.

Corpus B is now mandatory: `ARELLE_PYTHON` only selects a non-default Python
interpreter, and the suite fails if Arelle or the UK plug-in is unavailable.
Keep the filing and iXBRL corpora as separate jobs so their runtimes, failures
and coverage claims remain visible; caching, vendoring and controller reuse
are performance work, not conditions for whether validation runs.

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
