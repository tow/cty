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
