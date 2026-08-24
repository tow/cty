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

### 1. Cars in the AIA box get relief they are not entitled to

**[verified]** `src/ui/main.ts` asks for "Equipment bought this period
qualifying for AIA" and `src/engine/refusals.ts` validates only that the
figure is non-negative. Cars are excluded from the Annual Investment
Allowance (CAA 2001 s38B), so a director who buys a car and enters it
there gets 100% relief in year one instead of an 18% writing-down
allowance. Nothing in the app mentions cars: `grep -riE '\bcars?\b'` over
`src/` returns nothing outside unrelated matches.

This is the only path found so far that yields a **wrong return rather
than a refusal**, which puts it ahead of everything else in this file.

Minimum fix: name cars on the AIA field and refuse or warn when the user
indicates one. Real fix: item 2.

### 2. No first-year allowance route for zero-emission cars

**[sourced]** CATO could report low emission cars — its exclusion list
refuses "capital allowances (except for specific plant and machinery, AIA
and low emission cars)", so they were explicitly in scope ([ELIG] in
`cato-comparison.md`). CTY has no first-year allowance at all, so a
zero-emission car entitled to a 100% FYA has nowhere correct to go even
for a user who knows the rules — the honest answers today are the main
pool at 18% or the AIA box, and the second one is wrong.

Tracked as a parity item in `decisions.md` Q3. Fixing this fixes item 1
properly rather than papering over it.

---

## Checks the product should make and doesn't

### 3. ATED goes unmentioned to companies that owe it

**[verified — applies to the current product, not a future one]** A
company holding a UK dwelling worth over £500,000 is inside the Annual
Tax on Enveloped Dwellings and must file an ATED return every year. The
property rental business relief must be *claimed on that return*, and a
dwelling occupied by a director or connected person gets no relief at all
and real tax is due.

The trap is that ATED attaches to **holding** a dwelling, not to letting
one — so a trading company CTY serves today, with a flat on its balance
sheet and no rental income whatsoever, is inside ATED and will never hear
of it from a CT600.

There is no derivable trigger: FRS 105 carries property at **cost**, so a
dwelling bought for £150,000 and now worth £600,000 is inside ATED while
the balance sheet shows £150,000. The mechanism has to be a question —
one yes/no on the company or balance sheet step ("does the company own
residential property?") — with the warning on yes. Independent of D5;
worth doing whenever.

Background: `plan-property-income.md` §6.

---

## Robustness

### 4. The main-pool WDA rate is taken from the first FY slice only

**[verified]** `src/engine/compute.ts:304` —
`fyParams(slices[0]!.fy).mainPoolWdaRate`. Two lines above, the AIA cap
*is* weighted across FY slices specifically so a future cap change lands
correctly (`compute.ts:296–299`). The WDA rate is not, so a period
straddling a rate change would use the earlier rate throughout.

Latent: the rate has been 18% for the whole supported range, so nothing
is wrong today. Worth aligning with the AIA treatment while the reason is
still in view rather than discovering the asymmetry later.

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
`part.submissionXml` (lines 79–80) — the accounts and computations
documents are never generated there at all. So the iXBRL sits today
exactly where the CT600 sat before the corpus existed, and that is the
layer the one dimensional defect came from (`LossesCarriedBack` tagged in
the company context when the taxonomy puts it in the UK trade hypercube).

Arelle is the only oracle that looks inside the two attachments, because
the CT600 schema sees them as base64 and the business rules never reach
them. Three enabling steps, cheapest first:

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

Only then extend the corpus to emit and validate the accounts and
computations per case. The iXBRL varies along axes the CT600 does not, so
the generator needs to reach them deliberately: prior-year comparatives
present and absent, nil facts, the long-period split (one accounts
document, two sets of computations), every concept D3 added, and hostile
free text — the company name and principal activity land inside fact
content, not attributes.

### 8. The corpus samples naively, and we cannot yet say what a size proves

**[verified]** `src/testing/corpus.ts` draws every factor independently,
so combinations appear only by chance. Measured: 150 corpus submissions
fired 60 of the 620 `sch:rule` contexts in
`vendor/hmrc/CT-2014-v1-994.sch`.

Two separate problems behind that.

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
contexts have ever fired, cumulative n across the rotating CI seeds (the
seed is `github.run_number`, so evidence compounds instead of repeating),
and an explicit list of contexts classified unreachable-given-scope. An
unfired context that is not on that list is then a visible gap rather than
a silence. Stratifying the corpus on the conditions that actually carry
risk — pence present, period straddling 1 April, loss claimed, loans
outstanding — and reporting the bound per stratum would say far more than
one aggregate number over an unstratified sample.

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
