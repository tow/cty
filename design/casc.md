# CASCs: community amateur sports clubs

CATO served CASCs. Milestone 1, the incorporated all-exempt club, is built
(`decisions.md` D24); the unincorporated club and milestone 2 are the plan. Sources: GOV.UK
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

## Milestone 1: the all-exempt CASC (CT600E box E20) — built for companies

A notice arrives; the club's income is subscriptions, bar and events below
£50,000, rent below £30,000, interest and Gift Aid, all spent on the club.
What was built, and how it settled the open questions (D24):

- **Who.** The incorporated club only, read from the register as any
  company. The unincorporated club stays refused as an unincorporated
  organisation: it has no registration number and would need PDF accounts,
  a new attachment route.
- **Computation.** None is attached. HMRC's reason "Other - PDF attached
  with explanation" with a one-page PDF (type "other") citing COM60040,
  which says no computation is required where the CT600E confirms all
  income and gains are exempt. A PDF of type "computations" would conflict
  with rule 9117.
- **Box 145** is nil: the club's turnover is exempt and goes in E50. The
  accounts keep their own figures; only the tax computation is nil.
- **Taxed-company inputs.** Allowances, losses, donations and property
  figures are refused beside the tick and taken out when it is ticked; loss
  claims, repayment details, loans and avoidance schemes are off screen and
  inert. The dormant box is off screen too: a CASC files its accounts.
- **E135** asks for assets held at the period end, or for a period starting
  on or after 1 April 2026, assets added in it (HMRC changed the box's
  meaning; the element is the same).
- **Filing universe.** The CASC is the trade factor's third value, not a
  side section: box 115 and box 145 couple it to the core return. 8
  assignments, 4 structures; rules 9125, 9309 and 9611–9615 reached.
- **TPVS accepted** the return, PDF note included, on 2026-12-07.

## Milestone 2: the partly taxable CASC (box E25)

Trading with non-members over £50,000 or property over £30,000. The whole
non-member trading profit becomes taxable: non-member income less only the
costs of earning it, with shared costs apportioned between members and
non-members. That needs member and non-member figures, an apportionment
input, CT600 computations in iXBRL, and the exempt remainder on CT600E.
Non-qualifying expenditure and chargeable gains stay refused here.

## For milestone 2 and the unincorporated club

- Member and non-member figures, an apportionment input and iXBRL
  computations for the taxable part; the exempt remainder on CT600E (E25).
- PDF accounts change the attachment topology: the iXBRL universe gains a
  "no accounts document" branch for unincorporated clubs, and box 4 = 6
  ("Members' club or voluntary association") is the likely code; a TPVS run
  settles whether live accepts it.

## Size

Around 8,000 clubs are registered as CASCs (press reports when HMRC opened
online filing to them), and most file only when asked, so the market is
small. The case for it is CATO parity. Against it: WeFile
files CASC returns for £25 (reported by The Scotsman, 2026), identifying a
club by its HMRC reference, so a working cheap option already exists. Build
only if clubs ask. Milestone 1 is roughly a week, including the
universe work; milestone 2 roughly another.
