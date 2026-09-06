# Property income — what it would take

The costing `decisions.md` Q2 asked for.

**Superseded in part by D5 (2026-08-24); §8 built 2026-09-06.** Q2 is decided: CTY matches
CATO's property line exactly — gross property income up to £5,200,
expenses never exceeding income, only alongside a single UK trade — and
refuses everything past it. §2.2 is why. What that build actually needs
is in §8, added after the decision; **§3 and §4 describe the larger
landlord-company build that was NOT chosen**, kept because it is the
priced alternative if the line is ever moved, and because §1's schema and
taxonomy research holds for both.

Three things came out of the original investigation, and they are in §2
rather than at the end.

---

## 1. What "property income" actually is here

A company that lets UK land or buildings carries on a **UK property
business** (CTA 2009 Part 4). Its profits are computed *as if* it were a
trade (s210) — receipts less revenue expenses on the accruals basis — but
it is not a trade, and that distinction runs through everything:

- **Its own income box.** Property profits go to CT600 box 190
  (`CompanyTaxCalculation/Income/PropertyBusinessIncome`), not to the
  trading boxes 155/165 and not to box 170 where CTY currently puts all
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
contexts are simpler than the trade contexts `computations.ts` already
builds. The concepts exist and are named: `IncomeFromAPropertyBusiness`,
`AdjustmentsPropertyReceiptsPerAccounts`,
`AdjustmentsPropertyExpensesPerAccounts`, `AdjustedProfitForThePeriod`,
`AdjustedLossOfPeriod`, `LossesUsedAgainstTotalProfits`,
`BalanceOfLossesBroughtForwardCarriedForward`,
`UKPropertyBusinessLossesSetAgainstTotalProfits`. (Verified by fetching
and reading `ct-comp-2024.xsd` and its definition linkbase.)

## 2. Three findings that change the decision

### 2.1 Property income drags loan relationships in with it

This is the big one. A company's interest on a mortgage over a let
property is **not** a property business expense. It falls under the loan
relationship rules (CTA 2009 Part 5), and because the property business
is not a trade it is a **non-trading** debit: netted against non-trading
credits (the bank interest CTY currently calls "other income"), with a
net deficit relieved as a *non-trading deficit* — set against total
profits of the period on a claim (s459), or carried forward. CT600 boxes
230, 260 and 263, none of which CTY models.

CTY has no concept of a non-trading debit at all today. `otherIncome` is
a one-way credit and `bankChargesAndInterest` is a trading deduction —
correct for a trading company, wrong for a landlord company.

So the honest unit of work is **"property income *and* non-trading loan
relationships"**, not property income alone. Shipping property income
without loan relationships produces a feature that refuses the most
common instance of itself: the incorporated buy-to-let landlord, who is
incorporated precisely *because* of how mortgage interest is treated, and
is therefore mortgaged almost by definition. About half the estimated
work in §4 is the loan relationship half.

### 2.2 The parity claim was sourced, and it does not hold — RESOLVED

*Settled 24 Aug 2026 against HMRC's own eligibility page, now [ELIG] in
`cato-comparison.md`. This section originally said the premise was
unsourced and had to be checked before any code; it has been.*

HMRC's "Check if you can use the HMRC Corporation Tax online filing
service" — last updated 1 April 2022, unchanged to 9 March 2026, three
weeks before closure — states that the service could report **"gross
income from property up to £5,200 (expenses should not be greater than
income)"**, and that to file a return at all a company **"must have
income from the profits of a single UK trade"**. Investment companies and
commercial property management companies were excluded by type outright.

The provenance is clean: HMRC's older downloadable-PDF filing refused
"income or losses from property" outright, and the page announcing its
replacement says the new online service "also lets you report Income from
Property and Ancillary Income … within certain limits" [ELIG-2017]. The
limits were written out as the £5,200 test by 2019 and never changed.

**A landlord company was never a CATO user** — no trade, and excluded by
type. CATO's `income-from-property` and `expenses/property-costs` pages
[MAP] existed for a *trading* company with incidental rent, capped, and
structurally unable to show a property loss.

Consequences for this plan:

- Everything in §3 and §4 below is **new-market work**, not a parity
  debt. It cannot lean on D1's "everything HMRC took away, free"
  argument and has to justify itself on its own.
- There is now a fourth option Q2 did not have: **match CATO exactly** —
  gross rent to £5,200, expenses never exceeding income, only alongside a
  trade. That is real parity, it needs no property loss stream and no
  loan-relationship work at all, and it is a small fraction of §4's cost.
  It closes the parity gap completely while leaving the landlord company
  refused by name.

### 2.3 The accounts barely change — and that is the cheap part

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

## 3. Proposed scope, if it is built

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

## 4. Component breakdown

| Area | File | Work |
|---|---|---|
| Input model | `src/model/types.ts` | `PropertyInput` (receipts, expense categories with allowable/disallowable split, losses brought forward, residential/commercial flag); `LoanRelationshipsInput` (non-trade interest payable, deficit brought forward). Schema v3, with v1/v2 loads defaulting the groups empty. |
| Engine | new `src/engine/propertyBusiness.ts` | Pure module in the shape of `participatorLoans.ts`: receipts − allowable expenses → adjusted profit or loss; loss set against total profits; carry-forward chain. ~150 lines. |
| Engine | new `src/engine/loanRelationships.ts` | Netting of non-trading credits and debits; deficit, s459 relief against total profits, carry-forward. ~100 lines. |
| Engine | `src/engine/compute.ts` | The real integration cost. `nonTradingProfits` currently *is* `otherIncome`; it becomes the sum of a netted loan-relationship result and property profits, with property losses and deficits as separate deductions before donations. Every ordering interaction with the existing trading-loss reliefs has to be pinned down and tested. |
| Refusals | `src/engine/refusals.ts` | The new refusals in §3, plus the replacement of the current catch-all warning at `income.otherIncome` ("if it is anything else — rent, grants, capital gains — this tool cannot file this return correctly"), which is today's entire property story. Plus the warnings in §6. |
| CT600 | `src/docs/ct600.ts` | Emit box 190, box 250, the property losses arising pair, and the non-trade deficit boxes; extend `ProfitsBeforeOtherDeductions` and the deductions `Total`. Small — the schema already has every element. |
| Boxes | `src/docs/boxes.ts` | ~8 new `BOX_MAP` entries. The parity test asserts the map covers everything the generator emits, so this is forced, not optional. |
| Computations | `src/docs/computations.ts` | A new UK-property hypercube section with its own contexts and dimension set (§1). Mechanically the largest document change, but the pattern is the existing trade section minus the typed business-name dimension. |
| Accounts | `src/docs/accounts.ts` | Little or nothing structural (§2.3); wording and the principal-activity guidance. |
| UI | `src/ui/main.ts` | A property section on the Income & expenses step (or a step of its own — six steps is already the ceiling), the loan-interest input, `stepOfField` routing for the new field prefixes, and help text explaining why mortgage interest is entered separately from other interest. ~200 lines. |
| Long period | `src/engine/longPeriod.ts` | Every new `Computation` field needs a `combine()` rule, and property receipts/expenses time-apportion while the loss chain does not. Cheapest resolution is the CT600A precedent: refuse property income in a long period for now. |

**Test burden**, following the D3 batch's own shape (`participatorLoans.test.ts`
277 lines, `lossReliefAndDonations.test.ts` 294): a worked-example table per
loss-interaction case, property-based tests for the invariants (losses used
never exceed losses available; total profits never negative; the two streams
sum to box 235), extension of `ct600.parity.test.ts` with property fixtures
through xmllint **and** the Schematron rules, and Arelle validation of the new
computations section — all of which CI already runs.

**Rough size:** 1,200–1,600 lines including tests, of which roughly half is
the loan-relationship half. That makes it comparable to the entire D3 batch
(CT600A + carry-back + donations) in one piece — the largest single tax-scope
addition since v1's core.

## 5. Milestones

1. **Rule** (no code). §2.2 is now settled — and it came back "CATO
   excluded these companies", so the milestone it gated is a decision,
   not a task: Q2 chooses between out-of-scope, new-market build, and
   the £5,200 CATO-exact option. Settle the remaining open questions in
   §7 only if the build option is chosen.
2. **Property engine**, sole activity, no borrowing. Worked examples and
   property-based tests green before anything else moves.
3. **Loan relationships** and deficit relief; the mixed trade-and-property
   case; the full loss-interaction test table.
4. **Documents**: CT600 boxes, the computations hypercube section,
   accounts wording. xmllint + Schematron + Arelle green.
5. **UI and refusals**, including the warnings in §6.
6. **End-to-end**: TPVS, then a Test-in-Live rehearsal on a property
   fixture before it goes anywhere near a real filing.

## 6. Traps worth a warning, not a refusal

*Re-checked against D5 (2026-08-24). Both of the first two survive the
narrowing — one of them gets sharper, and the ATED one turns out not to
depend on property income at all.*

- **ATED — still live, and D5 does not touch it.** A company holding a UK
  dwelling worth over £500,000 is within the Annual Tax on Enveloped
  Dwellings and must file an ATED return **every year**; the property
  rental business relief exists but has to be *claimed on that return*,
  and a dwelling occupied by a director or a connected person gets no
  relief at all and real tax is due. The trap is that this attaches to
  **holding** a dwelling, not to letting one: a trading company CTY
  already serves today, with a flat on its balance sheet and no rental
  income whatsoever, is inside ATED and will never hear of it from a
  CT600. So this is not a property-income feature — it applies to the
  current product.

  The catch is the trigger. There isn't a derivable one: a fixed-assets
  threshold fails because FRS 105 carries property at **cost**, and a
  dwelling bought for £150,000 and now worth £600,000 is inside ATED
  while the balance sheet shows £150,000. The honest mechanism is to
  **ask** — one yes/no on the company or balance sheet step ("does the
  company own residential property?") — and warn on yes. Worth doing
  independently of D5.

  **Built (2026-08-24, D7).** The question sits on the balance sheet step
  as `balanceSheet.ownsResidentialProperty`; the warning lives in
  `src/engine/refusals.ts`. Nothing below this line was affected.

- **Interest entered in the wrong place — still live, and it becomes a
  refusal.** Under D5 this narrows usefully. For a purely trading
  company there is no problem: interest on borrowing for the trade *is*
  a trading debit, which is where `bankChargesAndInterest` puts it. The
  wrong answer arises only when the borrowing relates to the let
  property, and then the interest is a **non-trading** loan relationship
  debit that CTY does not model at all. Since D5 declines to build loan
  relationships, the right response is not a warning but a **refusal**,
  triggered on property income > 0 **and** `bankChargesAndInterest` > 0:
  *"if any of that interest is on borrowing to buy or improve the let
  property, this tool cannot file this return correctly."* Cheap, and it
  closes the one silent-wrong-answer path D5's scope leaves open.

- **Depreciation with no allowances.** Applies to the landlord build
  only — under D5 the let property sits inside a trading company's
  ordinary fixed assets and the existing depreciation add-back is
  already right.
- **Furnished holiday lettings** were abolished for companies from
  1 April 2025. Periods starting before that are inside CTY's supported
  range (FY2023 onward), so an FHL period is still reachable and should
  be refused by name rather than quietly computed as an ordinary let.
  Survives D5 unchanged.
- **Property dealing vs letting** — a company building and selling
  houses has a trade, not a property business. Survives D5 unchanged.

## 7. Open questions to settle before starting

1. ~~**§2.2 — did CATO serve property-only companies?**~~ **Answered: no.**
   See §2.2.
2. **The exact route for carried-forward property losses**, and whether
   the pre- / post-1 April 2017 distinction can still bite a period CTY
   supports. The single box 250 suggests it does not matter for
   presentation; it may still matter for what is legitimately claimable.
3. **Whether the s459 deficit claim needs an explicit claim statement**
   in the computations, as the s37 claims do.
4. **The box numbers for the property losses arising/maximum pair.**
   `LossesOfTradesUK` is 780/785 and `LossesOfTradesOutsideUK` is 790
   (both confirmed in the Schematron diagnostics); the property pair is
   believed to be 805/810 but is not named there and must be transcribed
   from the v1.994 spec document, the same source `BOX_MAP` came from.
5. **Capital allowances for a property business** — whether phase 1
   denies them entirely (simple, correct for residential, wrong for a
   commercial let and for a van the landlord company owns) or gives the
   property business its own pool.

## 8. What D5 actually requires

Added after the decision. This is the whole of the chosen build; §3 and
§4 are the road not taken.

| Area | Work |
|---|---|
| Input model | A property group: gross receipts, and expenses. Two figures, not a category grid — CATO's own page treats it as one income line and one cost line. Schema v4 (v3 was subsequently consumed by the car/ATED work before this was built). |
| Engine | Property profit = receipts − expenses, added to profits as its own component. No loss stream: expenses cannot exceed receipts. |
| Refusals | The load-bearing part. Receipts > £5,200 → refuse. Expenses > receipts → refuse. Property income with no trade → refuse. Property income **and** interest payable → refuse (§6). Overseas property, non-resident landlord, FHL periods → refuse by name. Each message says what the company should do instead. |
| CT600 | Box 190 only. One `BOX_MAP` entry. Box 235 already aggregates. |
| Computations | The UK property hypercube section (§1) — `PropertyBusiness` / `UK` / `Post-lossReform`, the other two dimensions defaulting. The largest single piece, and fully specified already. |
| Accounts | Nothing (§2.3). |
| UI | A property card on the Income & expenses step, two inputs, with the £5,200 line stated on the form rather than discovered at review. |

No property loss stream, no loan relationships, no second capital
allowances pool, no `longPeriod.ts` combine rules beyond one added field.
The test burden is a worked example either side of each refusal boundary,
plus the parity fixture through xmllint, Schematron and Arelle.
