# CASCs: community amateur sports clubs

CATO served CASCs; CTY refuses them by name (`scope.status.casc`, decisions
Q3). This is the plan for serving them. Nothing is built. Sources: GOV.UK
"Work out taxable income for a CASC" (updated 23 Oct 2025), "Running a CASC:
paying tax", the CASC detailed guidance Annex 1 (updated 16 Nov 2026), the
CT600E guidance (updated 6 Apr 2026), and the `CTE` structure in
`vendor/hmrc/CT-2014-v1-994.xsd`.

## Who they are, and when they file

- A CASC is an unincorporated association or a company (often limited by
  guarantee), registered with HMRC, and treated as a company for tax.
- It is not normally asked for a return. It must file when HMRC sends a
  notice to deliver one (even if no tax is due), or when it has tax to pay.
- Exempt, with no limit, if applied to qualifying purposes: Gift Aid,
  interest, and gains (on a claim; "the whole of the gain" means the whole
  proceeds). Membership subscriptions are not trading income at all.
- Exempt up to a limit on gross receipts, with no marginal relief (over the
  limit the whole profit is taxable): trading with non-members, £50,000
  (from £30,000, October 2025); property income, £30,000. Both are pro-rated
  for a club registered part-way through the period.
- Spending on non-qualifying purposes loses some or all relief.
- An incorporated CASC also files accounts at Companies House; an
  unincorporated one may attach its accounts to the return as PDF (HMRC
  COM60040), though computations must still be iXBRL.

So the common case is a club whose income is all exempt, filing a nil return
because HMRC sent a notice. That is the first milestone.

## Milestone 1: the all-exempt CASC (CT600E box E20)

A notice arrives; the club's income is subscriptions, bar and events below
£50,000, rent below £30,000, interest and Gift Aid, all spent on the club.

- **Who.** Both forms. A company is read from the register as now. An
  unincorporated club has no registration number: its name and the
  treasurer are typed, and the Companies House step does not apply.
- **What is asked.** CASC confirmation (HMRC CASC registration), the period
  (12 months at most; a long period stays refused), income by CT600E line:
  trading turnover, property, interest, Gift Aid, gifts of shares or
  property, other; expenditure by CT600E line; asset disposals and
  additions; one confirmation that all income and gains were spent on
  qualifying purposes and the limits were not passed. Anything else is the
  milestone-2 path, refused until built.
- **What is filed.** CT600 with no tax (as the dormant path files a nil
  return, D15), CT600E with E15 and E20 ticked, the income, expenditure and
  asset boxes, and the treasurer as signatory (E35). Accounts: a company's
  micro-entity accounts as now (FRS 105 suits a small guarantee company);
  an unincorporated club's own accounts attached as PDF, which is a new
  attachment route.
- **Checked (6 Dec 2026).** HMRC's Schematron has few rules on the
  `CTE` page: E90 equals the sum of the income boxes, E125 the sum of the
  expenditure boxes, and trading turnover (E50) and property income (E60)
  must exceed 0 where their costs are given. Box 4 has no CASC code: a CASC
  company is 0; code 6 is "Members' club or voluntary association", the
  likely code for an unincorporated club. Box 90 is where a return explains
  why accounts or computations are not attached.
- **Still to confirm.** Whether an all-exempt E20 return needs a
  computation or a box 90 explanation suffices; whether HMRC's live service
  accepts PDF accounts from third-party software (COM60040 says clubs may
  file them) and that box 4 = 6 is what unlocks it; a TPVS run settles both.

## Milestone 2: the partly taxable CASC (box E25)

Trading with non-members over £50,000 or property over £30,000. The whole
non-member trading profit becomes taxable: non-member income less only the
costs of earning it, with shared costs apportioned between members and
non-members. That needs member and non-member figures, an apportionment
input, CT600 computations in iXBRL, and the exempt remainder on CT600E.
Non-qualifying expenditure and chargeable gains stay refused here.

## Testing and decisions

- A decision entry (D24) moves CASCs from refused to served, citing this
  file; Q3 narrows to members' clubs and other organisation types.
- CT600E is a side section related to the rest of the return only through
  totals, so it should enter the filing universe as plan 2.10's side
  sections did, once per position; prove that before relying on it.
- New question contracts for the CASC path; the `scope.status.casc`
  refusal and its witness change in the same commit.
- PDF accounts change the attachment topology: the iXBRL universe gains a
  "no accounts document" branch for unincorporated clubs.
- A TPVS run with a CASC return before release.

## Size

Around 8,000 clubs are registered as CASCs (press reports when HMRC opened
online filing to them), and most file only when asked, so the market is
small. The case for it is CATO parity. Against it: WeFile
files CASC returns for £25 (reported by The Scotsman, 2026), identifying a
club by its HMRC reference, so a working cheap option already exists. Build
only if clubs ask. Milestone 1 is roughly a week, including the
universe work; milestone 2 roughly another.
