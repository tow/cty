# CTY — architecture

A free, open-source desktop app that lets a UK micro-company prepare and submit its Corporation Tax return (CT600) with iXBRL accounts and computations directly to HMRC, using the user's own Government Gateway credentials. No server ever sees the user's figures or credentials.

**Working principle:** CTY is distributed software, not an operated filing service. Everything runs on the user's machine; the only server-side asset is a static download page.

Decision numbers (D1, D14 …) refer to the maintainers' decision record, kept with the planning documents outside this repository.

---

## 1. Scope

Deliberately narrow — what CATO covered for a micro-entity, and what keeps the tax logic tractable.

**The positive boundary** (D11, D12, D16): a UK-resident private company limited by shares or guarantee, ordinary or CIC, that qualifies for the Companies Act micro-entity regime, prepares FRS 105 accounts and is taxed under the ordinary-company rules on one UK trade, with only the ancillary paths CTY explicitly implements. Schema 11 settles those dimensions with as little asking as the cost model allows (D14): identity from the Companies House register with its provenance; everything the register cannot know stated as a signpost — "CTY can't prepare the return if any of these apply" — with one stored confirmation that none does, on the company step, beside the property and equipment figures once there is something to confirm, in the loans section, and at filing for the first-return confirmation. CTY never asks which situation applies. A missing declaration in a new or migrated save blocks preparation in the TypeScript validator; a valid case outside the boundary is refused by name as outside CTY's current scope, never described as invalid.

**In scope:**
- UK-registered private companies limited by shares or guarantee, including CICs, that qualify for and choose the micro-entity regime and report under FRS 105 (2 of: turnover ≤ £1m, balance sheet ≤ £500k, ≤ 10 employees; the turnover limit adjusted by days for a period that is not a year; nothing is asked about earlier years: the opening list of companies CTY doesn't serve includes one over two of the limits last year, so a company within them this year is micro; a company over two of them this year is served only in its first year over, when the Companies House filing history shows micro company accounts as its latest accounts made up to a date before the period, with no more than one financial year (18 months at most) between them and the period, and is otherwise refused, a first year included: Companies Act 2006 s384A(1), (3)-(5), D35)
- A single trade and a 12-month accounting period; a long first period of account is handled as the two returns HMRC expects
- A dormant company — no trade and no income of any kind (D15): the CT600 alone, with HMRC's "Company dormant" reason in place of accounts and computations, confirmed at review once nothing is entered
- An exempt Community Amateur Sports Club (D24): a CASC registered with HMRC, incorporated as a private company, period of at most 12 months, all its income and gains exempt. It files a nil CT600 with box 115, a CT600E claiming exemption on everything (E15, E20) with the income, expenditure and tangible-asset boxes, its micro-entity accounts, and in place of a computation HMRC's reason "Other - PDF attached with explanation" with a one-page PDF citing COM60040 (`src/docs/pdf.ts`, `src/engine/casc.ts`). Its tax-only figures are refused, its tax-only sections off screen and inert; property income over £30,000 pro rata is refused from the figure, and the other cases that make income taxable (non-member trading over £50,000, non-qualifying spending, gains not kept for the club) are signposted with one confirmation. A partly taxed CASC (E25) is `design/casc.md` milestone 2
- Core CT600 (version 3) boxes: trading profits, capital allowances (AIA, main-pool WDA, the zero-emission-car first-year allowance and main-pool cars), losses brought forward and used, marginal relief for the 19%/25% bands, standard payment computation
- **The CATO-parity cases** (D3, D5, D8): close-company loans to participators (CT600A / s455), trading-loss relief against the same period and carried back to the previous one (s37), qualifying charitable and grassroots sport donations, gross UK property income up to £5,200 with expenses no greater than income alongside the trade, and CT600J disclosure of 1–10 eight-digit Scheme Reference Numbers (SRNs) or Promoter Reference Numbers (PRNs)
- iXBRL micro-entity accounts (the full members' set: P&L, balance sheet, minimal notes) and iXBRL computations
- Submission to HMRC's live endpoint; Test-in-Live only in developer builds (D18)
- A **WebFiling co-pilot** for the Companies House accounts filing: the reviewed figures laid out in WebFiling's screen order, the user files with their own sign-in. CICs are routed to the CIC accounts/package service with the CIC34 reminder, because WebFiling does not accept CIC accounts. Direct software submission to Companies House is future work: `design/companies-house.md`

**Refused, with a named message:**
- Unsupported legal forms and specially taxed bodies: charities/SORP, unincorporated or partly taxed CASCs, members' clubs with mutual income, mutual concerns, investment companies, commercial-property management companies, insurers, credit unions and other specialist regimes
- FRS 102, audited, group/consolidated and other accounts paths; groups, associated companies beyond a simple count, R&D claims, chargeable gains, property income businesses, multiple trades, non-standard periods beyond the split-period case
- **Property income beyond CATO's own line** (D5): a company whose only activity is letting, property losses, overseas property, and interest on property borrowing. The in-scope case is the one built; the larger landlord-company build was costed and not chosen (`design/property-income.md`)
- A company told by HMRC or another country's tax authority that it is tax-resident outside the UK (D16)
- Loans to participators in a long (>12 month) period of account — the loans would need allocating between the two returns
- A loss carry-back claim in a long period — the single whole-period claim cannot express the per-return allocation
- CT600J in a long period of account — the whole-period rows do not establish which of the two returns each reference belongs on; CTY refuses instead of duplicating or inferring an allocation
- CT600A Part 3 relief for a repayment belonging to an earlier return — a separate claim CTY does not prepare
- The disposal of a zero-emission car previously relieved in full refuses rather than compute wrongly. The special rate pool (6%) is served (D6): cars over 50g/km have their own figure, and things built into a building (integral features, insulation, solar panels, long-life assets past the s99 de minimis) are a figure within the equipment, whose AIA goes to box 695 and box 770
- An accounting period whose taxable profits pass the quarterly-instalment line (£1.5m, by days for a short period, divided by one plus the other companies controlled by the same people) with tax over £10,000 (D35): such a company may pay by instalments, and the due date CTY gives (nine months and a day) would be wrong. A company in its first year over the line, which pays on the ordinary date, is refused too
- Amended returns — CTY files originals only, with a message pointing at HMRC's amendment routes
- Owner distributions by a guarantee CIC; a share CIC's dividends must be classified against the 35% aggregate cap (D10)

The refusal messages are load-bearing: the tool knows what it cannot do and says so, rather than letting an unusual case through with wrong numbers.

**Scope sources checked 7 September 2026:** [HMRC's Company Tax Return guide](https://www.gov.uk/guidance/the-company-tax-return-guide) and [supplementary-page inventory](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm93140); [Companies House accounts, micro-entity and CIC guidance](https://www.gov.uk/government/publications/life-of-a-company-annual-requirements/life-of-a-company-part-1-accounts); [FRC FRS 105](https://www.frc.org.uk/library/standards-codes-policy/accounting-and-reporting/uk-accounting-standards/frs-105/); [HMRC's CIC tax treatment](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm40145); and the [CIC Regulator's guidance](https://www.gov.uk/government/publications/community-interest-companies-how-to-form-a-cic/community-interest-companies-guidance-chapters). Decision rationale and the artefact-based CIC correction are D10–D12.

## 2. Architecture

One deliverable: a **desktop app**, built with [Tauri](https://tauri.app) — the Rust equivalent of Electron, producing small native binaries. The UI is ordinary web tech (TypeScript/HTML) rendered in the OS's built-in webview; the app core is a compiled Rust binary. One codebase, one download; CI builds macOS and Windows.

```
┌───────────────────────────────────────────────────┐
│ Desktop app (Tauri)                               │
│                                                   │
│  UI layer (TypeScript — all logic lives here)     │
│   Guided form → Tax engine → Review screen        │
│        ↓             ↓            ↓               │
│   iXBRL accounts  iXBRL comps  CT600 XML          │
│        └──────────────┴────────────┘              │
│                     ↓                             │
│          GovTalk envelope + IRmark                │
│                     ↓                             │
│  Rust core (thin: network + files only)           │
│   credentials prompt → inject into header →       │
│   POST to HMRC Transaction Engine → poll loop     │
│                     ↓                             │
│  Exported: return.cty, ct600/accounts/            │
│   computations.html, submission.xml, response.xml │
└───────────────────────────────────────────────────┘
```

**The layering rule: everything that thinks lives in the TypeScript UI layer** — tax engine, document generation, GovTalk packaging, IRmark. The IRmark hashes only the GovTalk `Body`; credentials sit in `Header/SenderDetails`, outside the hash, so the UI layer produces the byte-final submission before credentials exist. The Rust core stays thin and auditable: prompt for Gateway credentials at submit time, inject them into the envelope header, run the HTTPS submit/poll cycle, write files. Credentials live in memory only, for seconds, and are never written anywhere. The UI-layer logic has zero Tauri dependencies, so the entire preparation pipeline — engine, documents, envelope — runs headless under test and in plain Node.

**Outputs are saved faithfully.** The app is one-shot (no year-2 prefill), so the exported folder is the contract with the future: `return.cty` (the return itself, which Open reads back: all inputs, the filing record, and every computed figure, including closing pool balances and losses carried forward — everything needed to prepare next year by hand), `submission.xml` (the byte-final signed file, independently verifiable), `response.xml` (HMRC's acceptance), and the readable `ct600.html`, `accounts.html` and `computations.html` (a long period numbers the per-return files `-1`, `-2`). `ct600.html` (`src/docs/ct600Readable.ts`) lays HMRC's boxes out in the paper form's sections with box numbers, under the owner's line of what the company owes and by when (`src/engine/payment.ts`: nine months and a day after the period ends, every accepted company being below the quarterly-instalment line (D35), a month end giving the first of the tenth month after; or that nothing is due); the review screen shows the same page, and the line also heads the Review step and the filed screen, one per return in a long period. An exempt CASC's export adds `note-in-place-of-computation.txt` (D24). When HMRC accepts every return, the bundle's files are kept at once in the return's `hmrcFiling` record (D21), so a restart cannot lose the acknowledgment, and the filed return reopens locked, with no File button. There is one way out of the app, **Export** (File menu, ⌘/Ctrl-E, and on Review & file): a new folder named in words for the company and period ("… — CT600, period to 31 March 2026", with "(draft)" until filed), in Documents by default, then a card saying where with *Show the folder* (the Rust core's `show_folder` reveals it in Finder or Explorer). It always holds `return.cty`; once the return is complete, the three readable documents ("Draft — not filed" until filed); once HMRC has accepted, the files as filed, with the submission and HMRC's reply. There is no Save: the return is kept as it is typed (D19), and Open and New ask before replacing it, saying when a filed return has not been exported. A return filed before the record existed can be recorded by the owner with its filing date; its export is rebuilt from the figures and carries no acknowledgment.

**Alternatives rejected:** a hosted filing service or relay proxy — credentials and figures would transit our infrastructure, the exact liability this design exists to avoid (and a browser cannot POST to the Transaction Engine anyway: no CORS headers). A website plus a separate CLI submitter — the strongest credential isolation, but a two-artifact workflow is too hostile for the non-technical directors this is for.

## 3. Components

### 3.0 Input model

The canonical input document — one versioned JSON schema (`src/model/types.ts`, schema 2) that drives the guided form, the tax engine's signature, both iXBRL templates and the refusal logic. It is also the file format (`return.cty`; Open also reads the earlier `.json`). From 1.0 the loader (`src/model/migrate.ts`) brings a save at any earlier `schemaVersion` forward one migration step at a time and refuses only a save from a newer CTY; a format change adds a step (1 to 2 added the stock line, 0 in each column a save has), and each release's save in `src/model/saves/` must open and validate (`migrate.test.ts`). The categories are the ones CATO asked for, battle-tested against exactly this audience:

- **Company and scope:** name, registration number, UTR, accounting-period dates, associated-company count, director name, average employees, legal form (shares/guarantee) and ordinary/CIC status with their provenance (register, answered or unavailable; register-sourced facts are refused if they disagree with the registration number and type strings they were read from, D14), the legal entity, and the six confirmations — company situations, property income, equipment and cars, CT600A Part 3, first return (D14), and for an exempt CASC its exclusions (D24). An exempt CASC is a tick, `company.casc`, with its CT600E figures in `casc` (D24). Whether the accounts carry a prior-year column is settled from the register's stored incorporation and accounts dates where they decide it, and asked otherwise (D14). A guarantee company records its maximum per-member guarantee. A share CIC classifies the dividend amount subject to the cap; a guarantee CIC distribution is derived from `dividendsPaid`
- **Income:** turnover; other income (e.g. bank interest received); incidental property receipts and expenses
- **Expenses, by CATO's categories** — each category asks for its total from the accounts, then a list asks how much of them went on each cost that can't be claimed: entertaining clients, fines and penalties, donations to charities and CASCs, grassroots sport payments through a governing body and made directly, fees for buying a building or land, pay unpaid nine months after the period end (or on the day the return is filed, if that is sooner: CTA 2009 s1289(3)), the lease or hire of a car over 50g/km (15% added back), and anything else (D30, amended 2026-12-07, 2026-12-08 and 2026-12-11). The donations are within the expense totals like the rest: added back, then relieved after losses (box 305). A save from before the list keeps its per-row disallowable column, still added back. The categories: cost of sales / raw materials; staff costs; premises costs; repairs and maintenance; general administrative expenses; motor and travel; advertising and promotion; legal and professional fees; bank charges and interest payable; depreciation and losses on disposal (disallowable by definition — added back automatically); other expenses
- **Capital allowances:** main-pool written-down value brought forward; additions qualifying for AIA; zero-emission and main-pool car additions; disposals; second-period splits for a long period
- **Losses and donations:** trading losses brought forward; the same-period and carry-back claims; charitable, grassroots-body and direct grassroots donations
- **CT600A:** loans to participators, repayments/releases after the period end, earlier-period balances; **CT600J:** 1–10 rows, each preserving an eight-digit SRN or PRN as text and the real ISO last day of the earliest accounting period in which the expected advantage arises
- **Balance sheet:** fixed assets; stock; debtors; cash; creditors within and after one year; the profit and loss reserve (derived, never typed); prior-year comparatives (absent for a first year). Share companies also enter called-up and unpaid share capital; guarantee companies have neither and reconcile net assets to reserves/members' funds alone

The input categories aggregate onto the FRS 105 statutory P&L lines (turnover / other income / raw materials & consumables / staff costs / depreciation & write-offs / other charges / tax) — the user answers in bookkeeping terms, the statutory format falls out.

### 3.1 Tax engine

Pure functions: `(inputs) → (computation)` in `src/engine/`. Marginal relief, AIA, the main-pool WDA (one hybrid rate, rounded up to 2dp, for a period spanning a change of rate: FA 2026 s28, D26), the special rate pool at 6% for cars over 50g/km and things built into a building (D6), the car allowances, loss-offset ordering, donations relief, s455, CT due. The marginal relief thresholds (£50k/£250k) are divided by (1 + associated companies) and prorated for short periods — the "simple count" from the form feeds the engine, not just the display. Rates and thresholds live in per-financial-year parameter tables, and an accounting period straddling 1 April is apportioned between the two FYs — the CT600 has two financial-year columns, so the form structure demands this even while rates are stable. Every intermediate figure is exposed so the computations document and the CT600 boxes derive from one source of truth — the accounts and the return cannot disagree. All money is integer pence.

**Statutory figures.** Every statutory rate, limit, cap and date the engine relies on, with the HMRC or GOV.UK page it is checked against and the legislation behind it. HMRC's business rules hard-code only some of these, and CTY's own tests derive their expectations from these same constants, so nothing but this table catches a figure Parliament has changed; re-checking it is a release step (`testing.md`, "Statutory figures"). The figures, their sources and check dates live in one file, `src/engine/statutoryFigures.json`: the engine reads them from it, and the table below is generated from it (`npm run statutory:table`; `statutory:table:check` and `statutoryFigures.test.ts` fail when the two differ). A financial year is 1 April to 31 March, named for the year it starts in.

Not statutory, so not re-checked against the Budget: `CATO_PROPERTY_RECEIPTS_LIMIT` (£5,200, what CATO accepted; D5) and `EARLIEST_SUPPORTED_FY` (2023) are product limits; `ZERO_EMISSION_CAR_OTHER_ALLOWANCES_FROM` and `CT600E_ASSETS_ADDED_FROM` (both 2026-04-01) follow HMRC's form and online service (D24, `decisions.md` on box 725), and move with a schema adoption (`plan.md` 1.7).

<!-- statutory-figures:begin (generated from src/engine/statutoryFigures.json by `npm run statutory:table`; do not edit) -->

| Constant | Value | Source (legislation) | Checked |
|---|---|---|---|
| `fyParams().smallProfitsRate` | 19%, FY2023–FY2028 | [CT rates], [OOTLAR] (CTA 2010 Part 3A) | 2026-12-07 |
| `fyParams().mainRate` | 25%, FY2023–FY2028 | [CT rates], [OOTLAR] (CTA 2010 Part 3A) | 2026-12-07 |
| `fyParams().lowerLimit`, `.upperLimit` | £50,000 / £250,000, FY2023–FY2028; divided by 1 + associated companies; a short period reduces them by days over the days in the 12 months from its start (D27) | [CT rates], [OOTLAR] (CTA 2010 Part 3A) | 2026-12-07 |
| `fyParams().marginalReliefFraction` | 3/200, FY2023–FY2028 | [CT rates], [OOTLAR] (CTA 2010 Part 3A) | 2026-12-07 |
| `fyParams().aiaCap` | £1,000,000, FY2023–FY2027; a short period reduces it by days (D27) | [OOTLAR] (CAA 2001 s51A(5), F(No.2)A 2023 s8) | 2026-12-07 |
| `fyParams().mainPoolWdaRate` | 18% to 31 March 2026; 14% FY2026; a period spanning the change takes one hybrid rate, day-weighted and rounded up to 2dp (D26). 12% from FY2027 is announced (Budget 2026), not tabled: a period ending after 31 March 2027 is refused (`LAST_SUPPORTED_PERIOD_END`, plan 1.8) | [Rates and pools], [OOTLAR] (CAA 2001 s56(1), FA 2026 s28) | 2026-12-07 |
| short-period WDA (`compute.ts`) | the year's allowance × the period's days over the days in the 12 months from its start (365, or 366 with a 29 February) for a period under 12 months (D27), kept in pence and not rounded up: the reduced figure is the most a claim may be. HMRC's GOV.UK example rounds £143.45 up to £144 | [Short periods] (CAA 2001 s56(3), (5)), [CTM03955] | 2026-12-07 |
| `ZERO_EMISSION_CAR_FYA_LAST_DAY` | 2027-03-31: 100% FYA on new zero-emission cars | [ZEC FYA] (CAA 2001 s45D(1B)(a), FA 2026 s30) | 2026-12-07 |
| `fyParams().specialPoolWdaRate` | 6%, FY2023–FY2026, unchanged by FA 2026 | [Rates and pools] (CAA 2001 s104D) | 2026-12-07 |
| cars over 50g/km to the special rate pool (D6) | above 50g/km CO2 a car bought from April 2021 is special-rate | [Business cars] (CAA 2001 s104AA(4)) | 2026-12-07 |
| double cab pick-ups are cars (D6) | from 1 April 2025, unless contracted before then and incurred before 1 October 2025 | [CA23510] | 2026-12-07 |
| fixtures to the special rate pool (D6) | integral features (electrical and lighting, cold water, heating and hot water, air conditioning, lifts, external solar shading), thermal insulation, solar panels; long-life assets only past £100,000 a year | [Rates and pools] (CAA 2001 ss33A, 28, 104A, 99) | 2026-12-07 |
| `CAR_HIRE_DISALLOWED_FRACTION` | 15% of the lease or hire payments for a car emitting more than 50g/km of CO2 (110g/km for a hire begun before April 2021), unless hired for 45 consecutive days or less (D30) | [Car hire] (CTA 2009 ss56, 58A) | 2026-12-07 |
| `S455_RATE` | 33.75% for loans made 6 April 2022–5 April 2026; 35.75% from 6 April 2026 (refused, `loanFromApril2026`, D23) | [CTM61505], [OOTLAR] dividend upper rate (CTA 2010 s455(2), ITA 2007 s8(2)) | 2026-12-07 |
| s455 relief window, `paymentDueDate()` | nine months and one day after the period end | (CTA 2010 ss455(3), 458; TMA 1970 s59D(1)) | 2026-12-07 |
| s455 bed-and-breakfasting warning | repayments of £5,000 or more re-borrowed within 30 days | [CTM61630] (CTA 2010 s464ZA(1), FA 2025, replacing s464C) | 2026-12-07 |
| `GRASSROOTS_DIRECT_CAP` | £2,500 a year on direct payments, reduced by days for a short period (D27) | (CTA 2010 s217A(9)) | 2026-12-07 |
| `CASC_TRADING_LIMIT` | £50,000 gross trading receipts a year, prorated by days (D27), since 1 April 2015 | [CASC income] (CTA 2010 s662(5), SI 2014/3327) | 2026-12-07 |
| `CASC_PROPERTY_LIMIT` | £30,000 gross property income a year, prorated by days (D27) | [CASC income] (CTA 2010 s663(5), SI 2014/3327) | 2026-12-07 |
| micro-entity limits (`refusals.ts`) | turnover £632,000 / balance sheet £316,000 before 6 April 2025, then £1m / £500,000; 10 employees; two of three; turnover adjusted by days for a year that is not 12 months (D27); over them one year only, still micro; back within them, micro again only after two years within (D35) | (Companies Act 2006 s384A(3)-(5), SI 2024/1303 regs 3, 9(3)) | 2026-12-08 |
| quarterly instalments (`refusals.ts`) | profits over £1.5m divided by 1 + associated companies (for periods beginning on or after 1 April 2023), with tax over £10,000, which is not divided; both prorated by days for a short period (D27) | (SI 1998/3175 reg 3(1), (4), (6)-(8), (10), as amended by FA 2021 Sch 1 para 13), [CTM92520] | 2026-12-09 |
| CIC dividend cap (`refusals.ts`) | 35% of distributable profits, aggregate | (CIC Regulations 2005 reg 22(1)(b), SI 2014/2483) | 2026-12-07 |
| long periods (`longPeriod.ts`) | an accounting period is at most 12 months | (CTA 2009 s10(1)(a)) | 2026-12-07 |

[CT rates]: https://www.gov.uk/government/publications/rates-and-allowances-corporation-tax/rates-and-allowances-corporation-tax
[OOTLAR]: https://www.gov.uk/government/publications/budget-2026-overview-of-tax-legislation-and-rates-ootlar/annex-a-rates-and-allowances
[Rates and pools]: https://www.gov.uk/work-out-capital-allowances/rates-and-pools
[Short periods]: https://www.gov.uk/guidance/capital-allowances-accounting-periods-which-are-more-or-less-than-a-year
[CTM03955]: https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm03955
[CTM92520]: https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm92520
[Business cars]: https://www.gov.uk/capital-allowances/business-cars
[CA23510]: https://www.gov.uk/hmrc-internal-manuals/capital-allowances-manual/ca23510
[ZEC FYA]: https://www.gov.uk/government/publications/first-year-allowances-for-zero-emission-cars-and-electric-vehicle-chargepoints/capital-allowances-extension-of-first-year-allowances-for-zero-emission-cars-and-chargepoints
[CTM61505]: https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm61505
[CTM61630]: https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm61630
[CASC income]: https://www.gov.uk/work-out-taxable-income-for-a-casc
[Car hire]: https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim47714

<!-- statutory-figures:end -->

### 3.2 iXBRL accounts generator (FRS 105)

- Taxonomy: the FRC UK GAAP set HMRC's service accepts (FRS 102/105 2023 entry point, pinned; HMRC lags the FRC's newest release)
- **Full members' accounts, not the filleted set.** HMRC requires the accounts as prepared for members — for FRS 105 that includes the micro-entity profit & loss format, not the balance-sheet-only version Companies House accepts
- A hand-built HTML template with inline `ix:nonFraction` / `ix:nonNumeric` tags for the concepts the full micro-entity accounts need — balance sheet, P&L, notes (average employees, director approval statement with the approval date the owner gives (D32), company number, period dates). The legal-form context uses the FRC CIC member for a CIC and otherwise the shares/guarantee member; the underlying form independently controls share capital versus guarantee/members' funds. CIC accounts show the statutory asset-lock status; guarantee accounts include the tagged no-share-capital/per-member-guarantee note
- Contexts: instant (balance-sheet dates, current + prior year) and duration (the period); units GBP and pure. The template renders with prior-year contexts absent — a first-year company has no comparatives
- Figures are whole pounds. A negative figure is printed in brackets around its tag, which carries the sign. The balance sheet rounds each line the owner entered and adds every subtotal from the rounded lines (`engine/balanceSheet.ts`), so it adds up on the page; the Companies House guide gives the same figures. The computation gives every figure that is also a CT600 box as the box's own figure: turnover, income, profits, the annual investment allowance and balancing charges in whole pounds rounded down as the return rounds them, and the tax lines in pounds and pence. Its profit per accounts is rounded down as well; the two writing down allowances, which are not boxes on their own, are to the nearest pound. The accounts' income statement rounds turnover and other income down, each cost and the tax to the nearest pound, and adds the profit from the rounded lines (`engine/incomeStatement.ts`). The CT600 view shows boxes 50 and 85A, and gives the reason in box 90A or 90B in words where HMRC's wording is a code. The approval date is printed in words and tagged with `ixt:datedaymonthyearen`, which reads it back as the date
- Stock is printed as Stocks inside current assets, only when either column holds any, and tagged `uk-core:TotalInventories` (the FRC 2025 taxonomy's stocks line; it has no `uk-core:Stocks`). WebFiling's one Current assets box includes it, and the micro-entity balance sheet total counts it (Companies Act 2006 s382(5), applied by s384A)
- Not a general tagging engine: a fixed template with slots is auditable and sufficient for FRS 105

### 3.3 iXBRL computations generator

- Taxonomy: HMRC's Corporation Tax computational taxonomy (2025, pinned), with the FRC 2025 DPL and FRS 102 entry points; the accounts use FRC 2025
- The same template approach: profit per accounts → add-backs → capital allowances → trading profit → losses → profits chargeable → tax calculation, mirroring the tax engine's intermediate values one-to-one, plus the UK property hypercube section for incidental property income and the trade-level profit/loss concepts for the final trade result

### 3.4 CT600 XML

- Schema: HMRC's CT600 v1.994 XML schema and business rules from the Corporation Tax technical pack, vendored in `vendor/hmrc/` (Crown copyright)
- Boxes are populated from the tax engine through `src/docs/boxes.ts` (`BOX_MAP`), whole-pounded at the box layer. Every generated document is validated against the XSD and HMRC's Schematron rules in CI (browsers have no native XSD support, and shipping a WASM validator is not worth it for a fixed generator); the in-app validator (`validate()`) catches the input and consistency failures behind most real rejections at the review screen; HMRC's Schematron rules themselves run in CI, not in the app, and a rejection that reaches HMRC is mapped back to its field (§3.8)
- Attachments: both iXBRL files ride inside the CT600 body as plain base64 (`AttachedFiles/XBRLsubmission/…/EncodedInlineXBRLDocument` — no gzip; the schema type is `xsd:base64Binary`). A long period files two returns: the accounts with the first, the second marked as accompanying it

### 3.5 GovTalk envelope and protocol

Per the Transaction Engine Document Submission Protocol (`src/govtalk/`):
- `GovTalkMessage` with `Class = HMRC-CT-CT600` (or `HMRC-CT-CT600-TIL` for Test-in-Live), `Qualifier/Function = request/submit`
- `SenderDetails`: the user's Gateway ID and password, inserted only by the Rust core at submit time
- `Keys`: the company UTR
- Lifecycle: submit → acknowledgement with poll interval and correlation ID → poll (`request/poll`) until `response` or `error` → `request/delete` to close. The Rust core automates this loop and saves the response as `response.xml` in the evidence bundle. If the app closes or the connection drops while HMRC is still processing, the answer is not lost: CTY notes each return as it goes out and clears the note when HMRC's answer arrives, so a note still there when the app opens means a reply is outstanding. Every screen then says so, tells the owner not to send the return again, and offers one action, "Get HMRC's reply": a `data_request` (`request/list`, authenticated like a submission), a poll for each submission HMRC has finished with, and a delete to close it. The answer lands on the filing screen as if the app had never closed: accepted (the one save, with the submissions actually sent) or rejected (fix and file again), while the File button stays disabled as long as a reply is outstanding. A send counts as never made, and clears the note, only when no connection to HMRC was made ("could not reach HMRC"). A timeout or dropped connection after that ("no answer from HMRC") means HMRC may have the return: CTY keeps asking for its answer in place, with the sign-in the owner just gave, for about four minutes, and the filing screen says it is waiting. HMRC's answer then lands as above; a return HMRC lists nowhere after a minute or more was never received; still unanswered after that, the reply card takes over. Nobody who was not cut off ever sees the option

### 3.6 IRmark

The integrity signature HMRC requires inside the IRheader (`src/govtalk/irmark.ts`):
1. Take the `Body` element, with the IRmark element present but empty
2. Canonicalize (XML C14N, inclusive, with the GovTalk namespace handling per HMRC's IRmark spec — the step where everyone loses a day; the spec's worked example is followed byte-for-byte)
3. SHA-1 hash → base64 → insert into `<IRmark>`

The implementation reproduces HMRC's published test vectors and is cross-checked against an independent lxml C14N recomputation. Because credentials sit in the Header and the hash covers only the Body, the UI layer computes the final IRmark before credentials exist; the Rust core never needs this code.

### 3.7 Review screen

Every box, every figure, both documents rendered human-readably, with a required "I have checked this return and confirm it is correct" step. This is both good UX and the load-bearing wall of the liability position: the user reviews and submits their own return; the tool is a calculator and formatter.

### 3.8 Rejection handling

The worst UX moment is a rejected return, so it gets a designed path, not just a saved file. Errors arrive in the GovTalk response as structured `Error` elements (`Number`, `Type`, `Text`, `Location`) and split into two classes:

- **Transport and auth errors** (bad credentials, wrong UTR enrolment, service unavailable) are shown at the submit screen with plain-language guidance — "check your Government Gateway user ID", "HMRC's service is down, try later". Nothing about the return itself is wrong; nothing navigates away.
- **Validation and business-rule errors** are mapped back to the form. A lookup table keyed on error `Number` + `Location` (an XPath into the CT600 body), generated from the technical pack's business rules (`src/govtalk/rejection-map.json`, `scripts/gen-rejection-map.py`), resolves each error to the input field or review-screen box it concerns and renders it in context. Unmapped errors are shown verbatim with the raw XML one click away — never swallowed.

Every response, success or failure, lands in the evidence bundle. Resubmission after a fix is simply a fresh submission (new correlation ID) — safe, because a rejected return was never accepted. The submit/poll state machine is submitting → acknowledged (poll) → accepted | rejected(errors) | gateway-error, and the UI shows which state it is in at all times — no spinner that could mean anything.

## 4. HMRC developer process

1. Software-developer registration with HMRC is free, via the "Basic guide for XML software developers" page on GOV.UK → SDST (SDSTeam@hmrc.gov.uk), who issue a 4-digit vendor ID and test credentials. CTY holds a registration; the vendor ID lives in an untracked `.env.local` as `VITE_HMRC_VENDOR_ID` and is never committed — it identifies one registration, so forks register for their own
2. The CT technical pack — CT600 schemas, business rules, IRmark spec, taxonomy lists, Transaction Engine protocol — is vendored under `vendor/hmrc/`; the business rules feed the in-app validation (§3.4), not just the shelf
3. Development runs against the Third Party Validation Service (TPVS), a distinct build (`npx tauri dev --features tpvs`): the endpoint is a compile-time constant, never a runtime switch
4. Test-in-Live (`HMRC-CT-CT600-TIL`) is full validation against production, with real credentials, without filing. Owners are not offered it (D18): a rejected live submission files nothing, so it would add a step without adding safety. Developer builds keep it, for the pilot dress rehearsal (plan 1.3)
5. Live submissions need no further approval. Formal "HMRC recognition" (the public software list) is an optional extra: a developer requests an applicant's pack from SDST (quoting the vendor ID), SDST review the application and aim to decide within two weeks, and recognition is renewed yearly via a checklist ([recognition instructions](https://www.gov.uk/government/publications/corporation-tax-generic-technical-specifications/corporation-tax-recognition-instructions-10)). Being on the government's own list is the best possible advertisement for a free tool (`plan.md`)

## 5. Legal and trust wrapper

- Licence: GPL-3.0 — matches the prior art it builds on (`cybermaggedon/ct600`, GPL-3.0), so its code can be adapted directly rather than clean-roomed around, and honours the spirit of that project's licence choice. Copyleft costs an end-user app nothing: it binds forks, not users, and carries the same "AS IS, no warranty" disclaimer. (An earlier revision said MIT — reversed once the prior art's licence was discovered)
- No accounts and no server-side storage of anything the owner enters. Anonymous product statistics (D25) are on by default, said in the opening notice and switched off in About: `src/ui/telemetry.ts` sends listed events (steps left and time spent, refusal and finding codes, Review reached with no errors, submitted with the return's shape in bands, HMRC's outcome and error numbers, how the owner filed last year) with a random install ID made on the computer, and the Rust core (`reports.rs`, `EVENTS`) refuses any event or property off the list before posting to PostHog's EU cloud with the key compiled in from `CTY_POSTHOG_KEY`; GeoIP is off twice: per event, and in the project, whose GeoIP transformation (on by default in a new PostHog project, and run before IP addresses are discarded) is switched off; the project also discards IP addresses. Bundles are not minified, so a report's function names and lines read straight off the release. Test-in-live filings send none. Error reports are asked about once, in a pop-up over the form after the notice, and sent only if the owner chose to send them; About changes the choice (D22). Each fault sends once per session: the webview builds it from the error alone (`src/ui/errorReport.ts`: the message reduced to its plain lower-case words, with every number, quoted text, path, link and name gone, and blanked entirely if it holds any word of the company's names, references or the Gateway sign-in; code locations, screen, version, macOS or Windows) and the Rust core refuses any field beyond that set, then posts it to the same PostHog project as an `$exception` event with the install ID. A build without a key sends nothing and asks nothing. The About, and the screens after a real filing HMRC accepted, offer "Updates by email": a button that opens the signup on CTY's website through the Rust core (`open_updates_page`, a fixed address carrying nothing about the install; D39). CTY never asks for or sends an email address, and opening the page is not counted. A release build reads the update manifest at `datamediate.com/cty/latest.json` as it opens, with its window hidden (`"visible": false`); a newer version is offered in a native pop-up, Update or Skip, with the release notes, before the window shows (`offer_update_then_open` in `lib.rs`, six-second limit). Update shows the window on a download screen and restarts; every start shows and focuses the window, which is what brings a restarted CTY to the front on macOS, where Tauri relaunches the binary directly. It installs only an update signed by the release key compiled into `tauri.conf.json` (D20). Everything the user needs to keep is the local evidence bundle (§2). The return in progress is also kept in the webview's own storage (on disk, in the app's data folder) as it is typed, with the current step, and restored when the app opens; *New…* clears it after asking (D19). While a reply is outstanding the exact submissions sent are kept with that note, so a recovered reply is saved beside what HMRC actually received. The password is never part of either
- Positioning in README and UI: "This software prepares and transmits the return you construct. You are responsible for its accuracy. It is not tax advice."
- Distribution: CI builds the macOS and Windows binaries (macOS as one universal app for Apple silicon and Intel; the update manifest points both `darwin-aarch64` and `darwin-x86_64` at its bundle); the release workflow signs and notarizes the macOS app and dmg and signs the Windows build when the signing secrets exist, and builds unsigned otherwise. Unsigned builds hit Gatekeeper/SmartScreen warnings this audience will not click through, so signing is the primary trust anchor. The release build also signs the update bundles (`tauri.release.conf.json`; the key is the `TAURI_SIGNING_PRIVATE_KEY` secret, made once by `scripts/setup-updater-key.sh`) and the publish job writes `latest.json` naming them; publishing a release means copying that manifest to the site. A single publish job gathers every platform's binaries, writes `SHA256SUMS` beside them, attests each file's build provenance (`actions/attest-build-provenance`: a Sigstore-signed statement, in the public transparency log, binding the file's digest to the workflow run, commit and repository) and uploads them all to the draft release; the README shows the attestation check. GitHub issues attestations for private repos only under Enterprise Cloud, so the attest step is gated on the repo being public: releases cut while it was private carry checksums only. 0.5.0 (2026-12-04) was the first release cut public, and `gh attestation verify` passes on each of its binaries

### Threat model

**Assets:** Gateway credentials; the company's figures; integrity of the submitted return; integrity of the distributed binaries. **Trust boundaries:** webview ↔ Rust core (IPC), app ↔ HMRC (TLS), build pipeline → user's machine.

**Non-goals, stated so the security story does not overclaim:** malware on the user's machine defeats everything (true of every filing route, including HMRC's own portal); SHA-1 in the IRmark is HMRC-mandated integrity, not security, and not ours to fix.

**Controls:**

- **Supply chain (the dominant risk — the attack is shipping a credential stealer to every user, not attacking one return):** dependency minimalism as a principle — the tax engine and document generation are vanilla TypeScript with zero runtime dependencies, no framework in the logic layer; lockfiles committed, every bump reviewed. Every release binary carries a CI build-provenance attestation tracing it to a public build, and the release publishes its SHA-256 checksums (§5, Distribution); hardware-key 2FA on the GitHub account is account policy the repo cannot show
- **Injection:** free-text inputs (company name, director name) are interpolated into three generated documents — all XML/HTML is built via a serializer (`src/xml/builder.ts`), never string concatenation (a company named `Smith & Jones Ltd` just works); document previews render in a sandboxed iframe without `allow-scripts`, so script in a generated document never runs and cannot reach the Rust core (the frame keeps the window's origin only so CTY can size it to the whole document)
- **Endpoint:** the Transaction Engine URL is a compile-time constant — never a config value, environment variable or saved-state field (an overridable endpoint is a ready-made credential-harvesting primitive); live vs TPVS vs Test-in-Live are build flavours or loud UI states. One deliberate exception to "the app talks only to HMRC": a user-initiated, advisory Companies House check fetches the company's public web pages: the company page, its officers and its filing history (compile-time host constant, no credential of any kind, only the registration number leaves the machine, results never feed into the return). The HMRC vendor ID is never committed (§4)
- **Credentials:** the credential-bearing envelope is never written to disk, in any mode; `SenderDetails` is scrubbed from responses before `response.xml` is saved (HMRC is not trusted not to echo it); no logging of envelope contents ever — debug output redacts; masked password field; the credential buffer is zeroized in Rust after use
- **Updates:** Tauri's signed updater with an offline key (D20), installing only on the owner's choice. Taxonomy versions and business rules ship bundled in the release — never fetched at runtime (a remote rules feed is remote code injection with extra steps)
- **Tauri hardening:** capabilities locked to the minimum (HTTPS to the one HMRC host, file dialogs, nothing else — no shell, no arbitrary filesystem); webview CSP `default-src 'self'`, so the app can never load remote content; devtools disabled in release builds. The app reaches the browser for the tip page (D17) and for HMRC's guidance pages on GOV.UK (D36), and nothing else: the tip page's address is a compile-time constant (`CTY_TIP_URL`) and the guidance pages are a fixed list, both held by the Rust core, which opens them on request; the webview passes a page's name at most, never a URL, so a compromised page cannot open an address of its choosing
- **Lookalikes:** the licence permits forks, and a free credential-handling tax tool is a phishing template — the README and UI name the single official distribution point

Publishing open-source software is a well-trodden, low-liability activity, unlike operating a service.

## 6. Standing risks

- **Taxonomy churn:** HMRC accepts each taxonomy version only for a window of accounting periods, and enforces it only in its own services (errors 3318/3320): no schema, business rule or Arelle check sees it. Versions are pinned; `src/engine/taxonomyWindows.ts` holds HMRC's windows for them and the validator refuses a period outside one, and a test holds the windows to the versions the documents reference. The FRC 2023 and computational 2024 taxonomies, accepted only to 31 March 2026, reached a live user on 2026-12-05 and were rejected; both moved to 2025, whose windows are open-ended. HMRC hosts the 2025 computational taxonomy only as a package, vendored under `vendor/taxonomies/` for Arelle. The CT service taxonomy list is checked each filing season
- **Schema updates:** CT600 boxes change with Finance Acts; scope discipline keeps the delta small
- **Tax-logic bugs:** the reason for the narrow scope, the exposed computation, the review screen and the test system
- **Policy shift:** if HMRC ever restricts developer registration or the XML channel (a Making Tax Digital-style API migration is plausible long-term), the Rust core and GovTalk packaging need rework; the form, tax engine and document generation survive any such change

## 7. Prior art

`cybermaggedon/ct600` (Copyright © 2020–2026 Cyberapocalypse Limited, GPL-3.0) is the open-source implementation of the same gateway protocol that the GovTalk and IRmark modules were adapted from (they carry attribution notices), and it runs as an independent test oracle in CI. Roughly 3–4 weeks of evenings for one competent developer leaning on it; from scratch, the iXBRL templates and tax edge cases push the estimate to 6–8.
