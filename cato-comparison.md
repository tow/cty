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
- **[ELIG]** Eligibility and exclusion lists as reproduced by
  contemporary third-party summaries (DataTracks, "Can I use CATO?");
  ATT, "Online company accounts and tax filing service to close".
  Secondary sources — prefer replacing with an archived HMRC page if one
  surfaces.

## What CATO was

A joint HMRC / Companies House service (2011 – 31 March 2026) where an
eligible company filed its CT600 with HMRC, its accounts with Companies
House, or both at once, free, with automatic conversion of the accounts
to iXBRL [GOV-1]. It was restricted to small, *unrepresented* companies
— agents could not use it — with turnover up to £632,000 (£6.5m for
charities), no audit requirement, not in a group, UK-registered, not in
liquidation, and excluding several company types (insurance, investment,
credit unions, commercial property management) [ELIG]. It closed because,
in HMRC's words, it "does not meet modern digital standards, or recent
changes to UK company law" [GOV-2].

## What CATO did that CTY gives back, free

The D1 free tier: everything below is CATO parity and stays free.

| CATO | CTY |
|---|---|
| Guided entry in bookkeeping categories — per-category expense pages, trading account details, detailed P&L [MAP] | The same categories, deliberately (`cty-project-plan.md` §3.0) |
| Computed the tax and built the computations from your figures [MAP: computations sections, machinery-and-plant calculations] | The tax engine, with every intermediate figure shown |
| Automatic conversion of accounts to iXBRL [GOV-1] | Generated iXBRL accounts and computations |
| CT600 (v3) filing direct to HMRC with your own Government Gateway login [GOV-1] | The same — credentials go from the form to HMRC and nowhere else |
| FRS 105 micro-entity accounts with footnotes (employee information, off-balance-sheet arrangements) [MAP] | FRS 105 full members' set: P&L, balance sheet, notes |

## Where CTY is better

The D1 above-the-line set, plus improvements that ride free because they
are inseparable from the product.

**Your figures against the public register.** Enter a company number and
CTY reads the public Companies House page: confirms the number, fills the
registered name, checks the company is Active, compares your period end
with the accounts date the register expects, catches periods before
incorporation, flags brought-forward amounts in a first period, and
checks the approving director against the live officers list. Nothing in
CATO's captured structure suggests any register cross-checking; its
GOV.UK page asked only for your credentials [GOV-1, MAP].

**The balance sheet balances itself.** CATO's own start page told you to
arrive with accounts that "must be 'balanced', so your total assets
should match what you owe" [GOV-1] — the balancing was *your* problem,
done elsewhere, before you started. CTY derives the profit and loss
reserve (opening reserve + profit after tax − dividends), so the balance
sheet is transcription of facts you know, with the arithmetic done for
you — and when it doesn't balance, the message shows both sides and the
difference.

**Checks that catch what DIY filings actually get wrong.** Dividends
beyond distributable profits (an unlawful dividend), corporation tax
missing from creditors, depreciation without fixed assets, staff costs
without employees, negative cash that belongs in creditors as an
overdraft, unpaid share capital exceeding the capital, UTR check-digit
validation, micro-entity size limits, implausible periods. CATO's job
ended at accepting schema-valid figures; there is no trace of a
plausibility layer in its structure [MAP].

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

**The new micro-entity thresholds.** CATO's ceiling was £632,000
turnover [ELIG]. CTY covers FRS 105 micro-entities at the current limits
(two of: turnover ≤ £1m, balance sheet ≤ £500k, ≤ 10 employees) — a band
of micro-entities CATO already excluded.

**Planned, above the line:** the Companies House WebFiling co-pilot
(below), year-2 prefill from the evidence bundle, and the agent interface
(`decisions.md` D2, `plan-mcp.md`).

## Where CATO did more — and what CTY does about it

Honesty section. The captured service structure showed CATO handled tax
cases CTY v1 refused [MAP]. Following `decisions.md` D3, those split
into gaps that were closed and scope that is deliberately someone else's
product.

**Closed — the micro-entity tax cases CATO covered:**

| CATO | CTY |
|---|---|
| CT600A close-company loans to participators [MAP] | The CT600A schedule: the s455 charge at 33.75%, relief for repayments within nine months and a day, and the later-repayment case named rather than silently dropped |
| Trading loss carry-back (the captured flow has previous-against-current and current-against-previous pages) [MAP] | s37 claims: the loss against this period's other income, and the remainder carried back to the previous period, with the repayment estimated at that period's own rates |
| Charitable donations relief and grassroots sports relief [MAP] | Qualifying donations at box 305, with the £2,500 direct-grassroots cap and the rule that donations cannot create a loss |

**Still refused, and named as such:**

- **Property income.** In CATO's flow, but a micro-entity whose income
  is rent is a different computation path — a property business, not a
  trade, with its own loss rules. An honest gap, neither promised nor
  declared out of scope.
- **FRS 102 small-company accounts** with a directors' report and
  dormancy statements, and **charity accounts to £6.5m turnover**
  [MAP, ELIG]. These are not features CTY lacks but companies CTY is
  not for: serving them means a substantially different accounts
  product. Out of scope by decision (D3), not by backlog.

CTY's position is stated in `cty-project-plan.md` §1: refuse clearly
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
That distinction is stated plainly wherever the co-pilot is described:
anyone expecting CATO's one-click joint submission must learn the
difference *before* they rely on it, not after. (Direct CH filing waits
on Companies House opening its API to software — `plan-v1.1-companies-house.md`.)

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
