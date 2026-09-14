# Property income — the un-chosen full build, costed

**Status.** Property income is built as `decisions.md` D5 specifies: CATO's
own line — gross UK property income up to £5,200, expenses never exceeding
income, only alongside a single UK trade — with everything past it refused
by name (overseas property, non-resident landlords, furnished holiday
lettings, property with borrowing interest, the sole-activity landlord). The
ATED question is built too (D7). This file is the **costed alternative that
was not chosen**: the full landlord-company build — a property business as a
second computation path with its own loss stream, plus non-trading loan
relationships. It is kept because it is the priced option if the £5,200 line
is ever moved, and because §1's schema and taxonomy research holds for both.
D5 records why the line was drawn where it was: HMRC's own eligibility page
shows a landlord company was never a CATO user, so this build would be
new-market work, not a parity debt. Nothing here is scheduled; `plan.md`
lists it as shelved.

---

## 1. What "property income" actually is here

A company that lets UK land or buildings carries on a **UK property
business** (CTA 2009 Part 4). Its profits are computed *as if* it were a
trade (s210) — receipts less revenue expenses on the accruals basis — but
it is not a trade, and that distinction runs through everything:

- **Its own income box.** Property profits go to CT600 box 190
  (`CompanyTaxCalculation/Income/PropertyBusinessIncome`), not to the
  trading boxes 155/165 and not to box 170 where CTY puts other
  non-trading income.
- **Its own loss stream.** A UK property business loss is set against
  the company's **total** profits of the same period, and the excess is
  carried forward and used the same way in the next period (CTA 2010
  ss62–63). Both current-period and brought-forward property losses used
  land in the single CT600 box 250,
  `DeductionsAndReliefs/UKpropertyBusinessLosses`. Property losses never
  go into the trading-loss boxes and are not interchangeable with them.
- **Its own capital allowances position.** Plant and machinery in a
  *dwelling-house* gets no allowances at all (CAA 2001 s35). A
  residential landlord company therefore has depreciation added back with
  no allowance to replace it — a permanent difference, not a timing one.
  Commercial lettings do get allowances, computed against the property
  business rather than the trade.

The CT600 side is well provided for and undemanding. Verified against the
vendored schema and business rules (`vendor/hmrc/CT-2014-v1-994.xsd`,
`.sch`): box 190 requires only that box 235 is present; box 250 sits in
the ordinary deductions ordering chain; the losses section already has
`AmountArising/UKpropertyBusinessLosses` as an arising/maximum pair with
the same rules as the trading pair CTY already emits at 780/785. No
supplementary page is involved — property income is on the core CT600.

The iXBRL computations side is also solved, and better than expected.
HMRC's CT computational taxonomy (2024) has a **UK property hypercube**
whose dimensions are `BusinessTypeDimension`, `TerritoryDimension`,
`LossReformDimension`, `LandlordDimension` and
`DetailedAnalysisDimension` — with `PropertyBusiness` as the
business-type member, and the last two defaulting (`UKResidentDefault`,
`TotalDefault`) so they can be omitted. Crucially it has **no typed
`BusinessNameDimension`**, unlike the trade hypercube, so property
contexts are simpler than the trade contexts `computations.ts` builds.
The concepts exist and are named: `IncomeFromAPropertyBusiness`,
`AdjustmentsPropertyReceiptsPerAccounts`,
`AdjustmentsPropertyExpensesPerAccounts`, `AdjustedProfitForThePeriod`,
`AdjustedLossOfPeriod`, `LossesUsedAgainstTotalProfits`,
`BalanceOfLossesBroughtForwardCarriedForward`,
`UKPropertyBusinessLossesSetAgainstTotalProfits`. (Verified by fetching
and reading `ct-comp-2024.xsd` and its definition linkbase.) The D5 build
uses this hypercube for the incidental case.

## 2. Two findings that shape the costing

### 2.1 Property income drags loan relationships in with it

This is the big one. A company's interest on a mortgage over a let
property is **not** a property business expense. It falls under the loan
relationship rules (CTA 2009 Part 5), and because the property business
is not a trade it is a **non-trading** debit: netted against non-trading
credits (the bank interest CTY calls "other income"), with a net deficit
relieved as a *non-trading deficit* — set against total profits of the
period on a claim (s459), or carried forward. CT600 boxes 230, 260 and
263, none of which CTY models.

CTY has no concept of a non-trading debit at all. `otherIncome` is a
one-way credit and `bankChargesAndInterest` is a trading deduction —
correct for a trading company, wrong for a landlord company. (Under D5
this is why property income together with any `bankChargesAndInterest`
is refused rather than computed.)

So the honest unit of work is **"property income *and* non-trading loan
relationships"**, not property income alone. Shipping property income
without loan relationships produces a feature that refuses the most
common instance of itself: the incorporated buy-to-let landlord, who is
incorporated precisely *because* of how mortgage interest is treated, and
is therefore mortgaged almost by definition. About half the estimated
work in §4 is the loan relationship half.

### 2.2 The accounts barely change — and that is the cheap part

An FRS 105 micro-entity P&L has Turnover / Other income / Raw materials /
Staff costs / Depreciation / Other charges / Tax. Rent from the company's
ordinary activity is **turnover**; property running costs land in the
existing expense categories. So `accounts.ts` needs essentially no
structural change: the accounts aggregate exactly as they do now and the
tax computation splits underneath — which is the same division of labour
the expense categories already use.

Two consequences worth having: FRS 105 measures investment property at
**cost less depreciation** with no fair-value option, so nothing new is
needed on the balance sheet; and a landlord company usually still passes
micro-entity eligibility even with a £600k property, because it fails
only the balance-sheet limit and the test needs two of three.

## 3. Scope of the full build (the road not taken)

**In:**

- A UK property business: rent from UK land and buildings, residential or
  commercial, computed on the accruals basis from receipts and expenses
  entered in categories.
- **Both** the sole-activity case (rent is the whole company) and the
  mixed case (an existing trade plus a let property). Refusing the mixed
  case would strand the trading company that also lets a flat, which is
  the cheaper case to serve once the second stream exists at all.
- Property losses: arising, set against total profits, carried forward,
  brought forward and used.
- Non-trading loan relationships: interest payable on non-trade
  borrowing, netted with non-trading credits; deficit relief against
  total profits of the period; deficit carried forward.
- The interaction of the two loss streams with what already exists
  (trading losses b/f, s37 same-period and carry-back claims, donations).

**Out, refused by name:**

- Overseas property business (`TerritoryDimension` = Overseas); non-UK
  resident landlord companies (`LandlordDimension` = NonUKResident).
- Chargeable gains on disposal of property — already out of scope and
  the most likely thing a landlord company hits.
- Lease premiums, rent-a-room, non-commercial and connected-party lets.
- Property *dealing or development* — that is a trade, and the guidance
  has to say so rather than let someone file rent as turnover.
- Structures and Buildings Allowance, and special-rate pool assets
  (already refused, and integral features in a commercial let are exactly
  where they turn up).
- Property income in a long period of account, at least initially — same
  reasoning as the existing CT600A refusal.

Two traps that belong to this build and not to the D5 product:
depreciation with no allowances (a residential landlord's permanent
difference — under D5 the let property sits inside a trading company's
ordinary fixed assets and the existing add-back is already right), and
property dealing versus letting (a company building and selling houses has
a trade, not a property business; the guidance would need to say so).

## 4. Component breakdown (the road not taken)

Estimated against the code as it stood in August 2026; the D5 build has
since added `PropertyInput` (two figures), box 190 and the property
hypercube section, so parts of the document and UI rows are partly done.

| Area | File | Work |
|---|---|---|
| Input model | `src/model/types.ts` | Extend `PropertyInput` to expense categories with allowable/disallowable split, losses brought forward, residential/commercial flag; add `LoanRelationshipsInput` (non-trade interest payable, deficit brought forward). New schema version with older loads defaulting the groups empty. |
| Engine | new `src/engine/propertyBusiness.ts` | Pure module in the shape of `participatorLoans.ts`: receipts − allowable expenses → adjusted profit or loss; loss set against total profits; carry-forward chain. ~150 lines. |
| Engine | new `src/engine/loanRelationships.ts` | Netting of non-trading credits and debits; deficit, s459 relief against total profits, carry-forward. ~100 lines. |
| Engine | `src/engine/compute.ts` | The real integration cost. `nonTradingProfits` becomes the sum of a netted loan-relationship result and property profits, with property losses and deficits as separate deductions before donations. Every ordering interaction with the existing trading-loss reliefs has to be pinned down and tested. |
| Refusals | `src/engine/refusals.ts` | The new refusals in §3, replacing the D5 refusals for property-only activity, borrowing interest and the £5,200 line. |
| CT600 | `src/docs/ct600.ts` | Emit box 250, the property losses arising pair, and the non-trade deficit boxes; extend `ProfitsBeforeOtherDeductions` and the deductions `Total`. Small — the schema already has every element. |
| Boxes | `src/docs/boxes.ts` | ~7 new `BOX_MAP` entries. The parity test asserts the map covers everything the generator emits, so this is forced, not optional. |
| Computations | `src/docs/computations.ts` | Extend the property hypercube section with the loss and adjustment concepts (§1). |
| Accounts | `src/docs/accounts.ts` | Little or nothing structural (§2.2); wording and the principal-activity guidance. |
| UI | `src/ui/main.ts` | Expand the property card to categories, the loan-interest input, `stepOfField` routing for the new field prefixes, and help text explaining why mortgage interest is entered separately from other interest. ~200 lines. |
| Long period | `src/engine/longPeriod.ts` | Every new `Computation` field needs a `combine()` rule, and property receipts/expenses time-apportion while the loss chain does not. Cheapest resolution is the CT600A precedent: refuse property income in a long period for now. |

**Test burden**, following the D3 batch's own shape (`participatorLoans.test.ts`,
`lossReliefAndDonations.test.ts`): a worked-example table per
loss-interaction case, property-based tests for the invariants (losses used
never exceed losses available; total profits never negative; the two streams
sum to box 235), property fixtures through the CT600 XSD **and** the
Schematron rules, Arelle validation of the extended computations section,
and — because every accepted CT600 branch is a factor in the filing
universe — a repartition of `src/testing/filingUniverse.ts` with the count
diff explained (`testing.md`).

**Rough size:** 1,200–1,600 lines including tests, of which roughly half is
the loan-relationship half. That makes it comparable to the entire D3 batch
(CT600A + carry-back + donations) in one piece — the largest single tax-scope
addition since v1's core.

## 5. Milestones (if the line is ever moved)

1. **Rule** (no code). Reopen D5 as a deliberate new-market expansion,
   priced as such; settle the open questions in §6.
2. **Property engine**, sole activity, no borrowing. Worked examples and
   property-based tests green before anything else moves.
3. **Loan relationships** and deficit relief; the mixed trade-and-property
   case; the full loss-interaction test table.
4. **Documents**: CT600 boxes, the computations hypercube extension,
   accounts wording. XSD + Schematron + Arelle green; filing universe
   repartitioned.
5. **UI and refusals.**
6. **End-to-end**: TPVS, then a Test-in-Live rehearsal on a property
   fixture before it goes anywhere near a real filing.

## 6. Open questions to settle before starting

1. **The exact route for carried-forward property losses**, and whether
   the pre- / post-1 April 2017 distinction can still bite a period CTY
   supports. The single box 250 suggests it does not matter for
   presentation; it may still matter for what is legitimately claimable.
2. **Whether the s459 deficit claim needs an explicit claim statement**
   in the computations, as the s37 claims do.
3. **The box numbers for the property losses arising/maximum pair.**
   `LossesOfTradesUK` is 780/785 and `LossesOfTradesOutsideUK` is 790
   (both confirmed in the Schematron diagnostics); the property pair is
   believed to be 805/810 but is not named there and must be transcribed
   from the v1.994 spec document, the same source `BOX_MAP` came from.
4. **Capital allowances for a property business** — whether phase 1
   denies them entirely (simple, correct for residential, wrong for a
   commercial let and for a van the landlord company owns) or gives the
   property business its own pool.
