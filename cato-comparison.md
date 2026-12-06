# CTY and CATO — what came back, and what's better

This document does three jobs at once: it is the honest comparison for
users deciding whether CTY replaces what they lost; it enumerates the
delta over CATO, which is exactly the "above the line" set in
`decisions.md` D1; and it is the internal record that makes the D1
classification test — *did CATO do this?* — answerable from sources
rather than memory.

**Sourcing rule:** every claim about CATO cites a source. Claims we
believe but cannot yet source are collected at the end under *Unverified*,
and do not appear in user-facing copy until sourced. CATO is gone;
nobody can check our claims against the live service, which is precisely
why someone will check them against the archive.

## Sources

- **[GOV-1]** The service's GOV.UK start page, archived 5 Jan 2026:
  `web.archive.org/web/20260105202215/https://www.gov.uk/file-your-company-accounts-and-tax-return`
- **[GOV-2]** Closure guidance (live): "Filing company accounts and tax
  returns if you previously used the HMRC online service" —
  `gov.uk/guidance/closure-of-the-service-to-file-your-company-accounts-and-tax-return`
- **[MAP]** The Wayback Machine's crawl of the CATO service itself
  (`tax.service.gov.uk/cato/...`, captures 2022–2025). The pages are
  login-walled (303s), but the captured URL structure documents the
  service's actual sections: FRS 105 and FRS 102 accounts flows,
  footnotes, per-category expense pages, machinery-and-plant
  calculations, trading-loss pages including carry-back variants,
  property income, charitable donations, CT600A close-company loans,
  CT600 v3 sections, approval and submission steps.
- **[ELIG]** HMRC's own eligibility guidance, "Check if you can use the
  HMRC Corporation Tax online filing service"
  (`gov.uk/guidance/corporation-tax-use-hmrcs-free-filing-software`),
  last updated 1 April 2022 and unchanged to closure. Archived
  9 Mar 2026:
  `web.archive.org/web/20260309070425/https://www.gov.uk/guidance/corporation-tax-use-hmrcs-free-filing-software`
  — the live page was stripped back to a closure notice, so the archive
  is now the only copy. This **supersedes** the third-party summaries
  (DataTracks, "Can I use CATO?"; ATT, "Online company accounts and tax
  filing service to close") this document previously cited under this
  tag; they agree with it on the company-type exclusions and the
  £632,000 ceiling, and are no longer needed. Sourced 24 Aug 2026.
- **[ELIG-2017]** The predecessor of the same page, archived
  10 Feb 2017, covering the era when HMRC's free filing was a
  downloadable PDF and the online service was new:
  `web.archive.org/web/20170210210949/https://www.gov.uk/guidance/corporation-tax-use-hmrcs-free-filing-software`
- **[CT600J]** HMRC's current guidance, “Completing the CT600J page for
  disclosure of tax avoidance schemes”:
  `gov.uk/guidance/supplementary-pages-ct600j-disclosure-of-tax-avoidance-schemes`
  — defines the SRN and PRN cases, the repeat-reporting rule and the earliest
  expected-advantage accounting-period date.

## What CATO was

A joint HMRC / Companies House service (2011 – 31 March 2026) where an
eligible company filed its CT600 with HMRC, its accounts with Companies
House, or both at once, free, with automatic conversion of the accounts
to iXBRL [GOV-1]. It was restricted to small, *unrepresented* companies
— agents could not use it — with turnover up to £632,000 (£6.5m for
charities), no audit requirement, not in a group, UK-registered, not in
liquidation, no more than 12 directors at any one time, and excluding
several company types: insurance companies (not brokers), **investment
companies**, credit unions, **commercial property management
companies**, and mutual concerns [ELIG]. It closed because, in HMRC's
words, it "does not meet modern digital standards, or recent changes to
UK company law" [GOV-2].

**The condition that shaped everything else:** to file a Company Tax
Return through the service a company had to *"have income from the
profits of a single UK trade"*, with adjustments limited to a fixed list
— depreciation, disallowable entertaining, donations, legal and
professional fees, net losses on the sale of fixed assets, penalties and
fines, unpaid employees' remuneration — and reliefs limited to trading
losses brought forward, set against the same period, or carried back
[ELIG]. CATO was a *trading company's* service. That single sentence
decides most of the parity questions in this document, including
property income (below).

## What CATO did that CTY gives back, free

The D1 free tier: everything below is CATO parity and stays free.

| CATO | CTY |
|---|---|
| Guided entry in bookkeeping categories — per-category expense pages, trading account details, detailed P&L [MAP] | The same categories, deliberately (`architecture.md` §3.0) |
| Computed the tax and built the computations from your figures [MAP: computations sections, machinery-and-plant calculations] | The tax engine, with every intermediate figure shown |
| Automatic conversion of accounts to iXBRL [GOV-1] | Generated iXBRL accounts and computations |
| CT600 (v3) filing direct to HMRC with your own Government Gateway login [GOV-1] | The same — credentials go from the form to HMRC and nowhere else |
| FRS 105 micro-entity accounts with footnotes (employee information, off-balance-sheet arrangements) [MAP] | FRS 105 full members' set: P&L, balance sheet, notes |

## Where CTY is better

The D1 above-the-line set, plus improvements that ride free because they
are inseparable from the product.

**Your figures against the public register.** Enter a company number and
CTY reads the public Companies House page: confirms the number, fills the
registered name, checks the company is Active, verifies the selected shares-
or-guarantee legal form and ordinary-or-CIC status, compares your period end
with the accounts date the register expects, catches periods before
incorporation, flags brought-forward amounts in a first period, and
checks the approving director against the live officers list. Nothing in
CATO's captured structure suggests any register cross-checking; its
GOV.UK page asked only for your credentials [GOV-1, MAP].

**The balance sheet balances itself.** CATO's own start page told you to
arrive with accounts that "must be 'balanced', so your total assets
should match what you owe" [GOV-1] — the balancing was *your* problem,
done elsewhere, before you started. CTY derives the profit and loss
reserve (opening reserve + profit after tax − owner distributions), so the balance
sheet is transcription of facts you know, with the arithmetic done for
you — and when it doesn't balance, the message shows both sides and the
difference.

**Checks that catch what DIY filings actually get wrong.** Dividends or member
distributions beyond distributable profits, corporation tax
missing from creditors, depreciation without fixed assets, staff costs
without employees, negative cash that belongs in creditors as an
overdraft, unpaid share capital exceeding the capital, guarantee companies
incorrectly carrying share capital, CIC guarantee companies attempting owner
distributions, non-exempt CIC dividends above the 35% cap, UTR check-digit
validation, micro-entity size limits, implausible periods. CATO's job
ended at accepting schema-valid figures; there is no trace of a
plausibility layer in its structure [MAP].

**CIC without a parallel tax engine.** An ordinary-trading Community Interest
Company is taxed as a company, so CTY preserves the same computation and CT600
while branching the accounts status, asset-lock guidance, dividend safeguards
and Companies House route. Both share and guarantee CICs are supported. CTY
also makes the separate CIC34 filing explicit instead of implying that a CIC
can use ordinary WebFiling. Community-interest, political-activity and
performance-interest compliance belongs to CIC34 and Regulator guidance; CTY
does not misstate those separate regulatory questions as Corporation Tax
eligibility failures.

**A scope answer cannot disappear.** CTY starts with a compact positive
declaration covering legal entity/form, CIC and special tax status, FRS 105 micro-entity
accounts, one UK trade and original-return/tax-path limits. It persists every
answer and the canonical validator—not UI visibility—blocks unanswered and
out-of-product states before document generation. Multiple precise reasons are
shown together. Older saves must answer the new declaration rather than being
silently treated as eligible.

**A rehearsal before the real thing.** Test in Live runs your actual
return through HMRC's full validation without filing it, one click,
before every real submission. CATO exposed no user-facing rehearsal
[MAP — no such section in the captured flow; see *Unverified*].

**Your filings live on your disk, not in a service that can be switched
off.** When CATO closed, HMRC's guidance was to download your last three
years of returns before 31 March 2026, because after that date previously
submitted returns would no longer be accessible [GOV-2]. Every CTY filing
writes an evidence bundle to your machine as it happens: all inputs and
computed figures including the carried-forward balances next year needs,
the byte-exact submission, and HMRC's response. There is no service to
lose access to.

**You see exactly what HMRC receives.** Every CT600 box by number, the
generated accounts and computations rendered human-readably, and the
byte-final submission file — reviewable before anything is sent, and
yours afterwards.

**Rejections point back at the field.** Validation errors from HMRC are
mapped to the input they concern with a "go to field" link, instead of a
reference number to decode.

**Inspectable and permanent.** CTY is open source (GPL-3.0). The people
who found CATO's closure unacceptable can read, keep, build, and fork
this one. No dependency on a service owner's continued goodwill —
including ours.

**Ceilings CATO set that CTY doesn't.** HMRC's eligibility page states
four numeric limits, none of which CTY imposes [ELIG]:

- **Turnover £632,000.** CTY covers FRS 105 micro-entities at the current
  statutory limits (two of: turnover ≤ £1m, balance sheet ≤ £500k, ≤ 10
  employees) — a whole band of micro-entities CATO already excluded.
- **Annual Investment Allowance £200,000**, with the service refusing
  anyone who "spent more than £200,000 on assets on which you want to
  claim the annual investment allowance". CTY applies the statutory £1m
  cap.
- **Non-trade income £1,000** — "income up to £1,000 that does not come
  from your organisation's main trade", and no non-trading income at all
  "except interest received". CTY's other-income figure is uncapped.
- **12 directors.** CTY has no director count limit.

These matter to the D1 claim: on every one of them the free tier is
already wider than the service it restores, which is worth saying plainly
before anyone reads the honesty section below and concludes CTY is the
smaller product.

**Planned, above the line:** the Companies House WebFiling co-pilot
(below), year-2 prefill from the evidence bundle, and the agent interface
(`decisions.md` D2, `design/mcp.md`).

## Where CATO did more — and what CTY does about it

Honesty section. The captured service structure showed CATO handled tax
cases CTY v1 refused [MAP]. Following `decisions.md` D3, those split
into gaps that were closed and scope that is deliberately someone else's
product.

**Closed — the micro-entity tax cases CATO covered:**

| CATO | CTY |
|---|---|
| CT600A close-company loans to participators [MAP] | The CT600A schedule: the s455 charge at 33.75%, relief for repayments within nine months and a day, and the later-repayment case named rather than silently dropped — the same boundary CATO drew, which refused anyone needing to "claim a repayment of a loan to a participator … more than 9 months after the end of the accounting period" [ELIG] |
| Trading loss carry-back (the captured flow has previous-against-current and current-against-previous pages) [MAP] | s37 claims: the loss against this period's other income, and the remainder carried back to the previous period, with the repayment estimated at that period's own rates |
| Charitable donations relief and grassroots sports relief [MAP] | Qualifying donations at box 305, with the £2,500 direct-grassroots cap and the rule that donations cannot create a loss |
| CT600J disclosure of tax-avoidance references [ELIG] | A gated 1–10-row CT600J for either an eight-digit Scheme Reference Number (SRN) or Promoter Reference Number (PRN), with the earliest expected-advantage accounting-period end. CTY states that it does not decide reportability [CT600J] |
| CT600E for community amateur sports clubs (CATO served CASCs; `decisions.md` Q3) | The incorporated CASC whose income and gains are all exempt: a nil CT600 with box 115, the CT600E claiming exemption on everything (E15, E20), its accounts, and a PDF note in place of a computation (HMRC needs none then, COM60040). The partly taxed club (E25) and the unincorporated club remain refused (`decisions.md` D24, `design/casc.md`) |

**Still refused, and named as such:**

- **CT600J in a long period of account.** The long period creates two
  Corporation Tax returns, while HMRC's SRN and PRN duties attach to the
  relevant accounting periods. CTY's whole-period input cannot say whether a
  reference belongs on the first return, the second, or both, so it refuses
  instead of silently copying or guessing. Ordinary single-return CT600J is
  supported [CT600J; `decisions.md` D8].

- **Property income** — and this one turned out not to be the gap it
  looked like. CATO did have property pages: `income-from-property` and
  `expenses/property-costs` sit in the captured computations flow, with
  captures as late as July 2025 [MAP]. But HMRC's eligibility page sets
  out exactly what they were for: the service could report **"gross
  income from property up to £5,200 (expenses should not be greater than
  income)"**, and *only* for a company that "must have income from the
  profits of a single UK trade" [ELIG]. So the property pages served a
  **trading** company with a small amount of incidental rent, capped, and
  incapable of showing a property loss — while a company that is
  *only* a landlord was excluded twice over: it has no trade, and an
  investment or commercial property management company was excluded by
  type outright.

  The provenance is clean. HMRC's older free filing (the downloadable
  PDF) refused "income or losses from property" entirely; the page
  announcing its replacement says the new online service "also lets you
  report Income from Property and Ancillary Income in your Company Tax
  Return **within certain limits**" [ELIG-2017]. Those limits were
  written out as the £5,200 test by 2019 and stood unchanged to 9 March
  2026, three weeks before closure [ELIG].

  **What this means for the promise:** the landlord company was never a
  CATO user, so serving it is a new market rather than a parity debt.
  Under D3's test — *did CATO do this for a micro-entity?* — the honest
  answer is "only for a trading company, only up to £5,200 gross, and
  never at a loss".

  **Decided (D5, 2026-08-24):** CTY matches that line exactly — gross
  property income to £5,200, expenses never exceeding income, only
  alongside a single UK trade — and refuses everything past it, the
  landlord company included. This path is built and covered by the accepted
  corpus; its property loss, sole-activity, overseas, non-resident-landlord,
  furnished-holiday-letting and borrowing-interest edges are named in the
  refusal matrix. Decision: `decisions.md` D5; the costed larger build that
  was not chosen is `design/property-income.md`.
- **FRS 102 small-company accounts** with a directors' report and
  dormancy statements, and **charity accounts to £6.5m turnover**
  [MAP, ELIG]. These are not features CTY lacks but companies CTY is
  not for: serving them means a substantially different accounts
  product. Out of scope by decision (D3), not by backlog.

CTY's position is stated in `architecture.md` §1: refuse clearly
rather than compute wrongly. A company needing a refused case gets a
plain message saying so and why, not a wrong return. User-facing copy
must never claim CTY does "everything CATO did" — the promise is
"CATO for micro-entities", which was most of CATO's users, not all of
CATO's features.

**Joint filing is the other honest gap.** CATO filed your accounts with
Companies House inside the same flow, using your CH credentials [GOV-1].
CTY files your CT600 directly to HMRC, and for Companies House provides
a co-pilot that walks you through CH's own free WebFiling service with
your figures laid out for transcription — assistance, not an API filing.
For a CIC it instead names the separate CIC accounts/package route and the
mandatory CIC34 report, because Companies House does not accept CIC accounts
through WebFiling and CTY does not prepare CIC34.
That distinction is stated plainly wherever the co-pilot is described:
anyone expecting CATO's one-click joint submission must learn the
difference *before* they rely on it, not after. (Direct CH filing waits
on Companies House opening its API to software — `design/companies-house.md`.)

## Unverified — do not use in public copy until sourced

- CATO offered no Test-in-Live-style rehearsal. (Absent from the
  captured URL structure, and consistent with the service's design, but
  absence from a crawl is not proof.)
- CATO did not cross-check entered details against the live Companies
  House register (same caveat).
- Reported usability complaints — session timeouts, inability to revise
  earlier sections, unhelpful rejection messages. Believed from
  contemporary accountant-forum discussion; needs specific citations
  before any "CATO was painful" copy is written.
