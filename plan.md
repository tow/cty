# Plan — everything that remains

The one list of work not yet done. What *is* done is stated in
`architecture.md` and `testing.md`; why it was decided is in `decisions.md`.
An item leaves this file when it is built and its fact lands in one of those.
Design material for the larger items lives under `design/`.

Ordering is by what unblocks the product: a real filing first, then the
test-system debts that make the next filing safe, then growth.

## 1. To a real filing

| # | Item | Blocked on |
|---|---|---|
| 1.2 | **HMRC recognition** (sent, awaiting SDST). SDST's pack asks software for small companies to pick the most suitable of its three scenarios; for CTY that is Scenario 1 (Small Company), which passed TPVS on 2026-12-04 with the data_request (`testing.md` rung 7). Its recorded messages from `dev/recognition/` (`1-small-*`, `data_*`) went to sdsteam@hmrc.gov.uk on 2026-12-04, as plain XML attachments from Toby's Fastmail; SDST's decision is due in about two weeks. Regenerate with `scripts/gen-recognition.ts` and the `recognition` test if SDST asks for changes. Recognition is needed only for the listing (1.5), not to file. | — |
| 1.4 | **Calibrate the WebFiling co-pilot's label wording** against a real Companies House walkthrough (`design/companies-house.md`). The first live filing, a user's with 0.5.2, was accepted by HMRC in December 2026; owners file without a Test in Live rehearsal (D18). | — |
| 1.5 | **HMRC recognition listing** (GOV.UK commercial-software list) — optional, but it is the launch in the meaningful sense (§4). On a yes, "Recognised by HMRC" goes in the CTY page's opening lines. | 1.2 |
| 1.7 | **Adopt CT600 V1.995** (RIM artefacts on GOV.UK's CT RIM page; SDST's changes document, 2026-10-16). TPVS 2026-12-21, live 2027-04-06. In scope: new 40% first-year allowance boxes 696/739 (main-rate expenditure from 2026-01-01; a micro company's spend sits inside the £1m AIA, so likely a refusal or never reached); car and charge-point FYA rules 8006/9388/8010/9391 removed, after which a 2026-27 car claim can go back to box 726; s455 at 35.75% for loans made from 6 April 2026, if the dividend upper rate rise was enacted (s455(2) follows it): the engine charges 33.75% throughout (`S455_RATE`) and does not record when a loan was made, so this needs a loan-date input, a D entry and the CT600A contract. The rate rise was enacted (FA 2026). Until V1.995 is live, HMRC's rule 9466 accepts only 33.75%, so a still-unpaid loan made from 6 April 2026 is refused by the loan confirmation (D23); adopting V1.995 lifts that refusal. Out of scope: the CT600L/P rule changes. The CT600E changes are in scope now that an exempt CASC files one (D24). Then the §7 schema-adoption reruns. | TPVS 2026-12-21 |
| 1.9 | **Micro-entity test, as the Act states it.** `refusals.ts` compares a period's turnover with the £1m (or £632,000) limit unchanged; s384A Companies Act 2006 proportionately adjusts the turnover limit for a financial year that is not a year, and qualifies a company only when it meets the conditions in two consecutive years (s384A(3)), neither of which CTY applies. Found in the statutory-figures check of 2026-12-07 (`architecture.md` §3.1). Needs a decision entry if it changes who is refused. | — |
| 1.10 | **The CASC combined-income condition.** HMRC's CASC guidance also caps a club's combined non-member trading and property receipts at £100,000 in an accounting period; CTY checks the £50,000 and £30,000 limits separately and neither checks nor confirms the combined figure (D24, design/casc.md). Found 2026-12-07. | — |
| 1.11 | **Quarterly instalments and related 51% group companies.** `payment.ts` assumes no CTY company pays by instalments; the £1.5m threshold is divided by one plus the related 51% group companies, so a company with many could cross it on profits CTY accepts. Check whether the associated-company limits already rule this out, and if not refuse or confirm it. Found 2026-12-07. | — |
| 1.13 | **Main-pool WDA at 14% from 1 April 2026, with the hybrid rate.** HMRC's examples (CA23222; GOV.UK "Calculate your hybrid rate of writing down allowance"; "Work out what you can claim"; CA23230) give 14.99% and £1,499 for 1 January–31 December 2026 on a £10,000 pool, and 14% for a year in FY2026; `fyParams` still gives 18% for every year, and the weighted rate is not rounded up to 2dp. Built on branch `claude/cool-tereshkova-b12f2e` (D26); merging it turns four expected failures in `hmrcExamples.test.ts` into passes, so their `disagreement: "1.13"` markers come off with this row. Found 2026-12-07. | branch `claude/cool-tereshkova-b12f2e` |
| 1.14 | **Short-period WDA rounds up to the whole pound.** HMRC's example (GOV.UK "Capital allowances: accounting periods which are more or less than a year": 187 days, £2,000 pool, 187/365 × £280 = £143.45, "the writing down allowance you can claim is £144") claims the next pound up. CTY keeps £143.45 in pence and files `pounds()` of it, £143. Decide whether HMRC's rounding is the rule (CAA 2001 s56(3) says only "proportionately reduced"; a claim may be for less than the maximum, never more) or a presentation of the example; if the rule, the WDA box takes the ceiling and the trading result follows. `hmrcExamples.test.ts` holds it as an expected failure. Found 2026-12-07. | — |
| 1.15 | **Short-period proportion: months or days.** HMRC's AIA examples reduce the £1m cap by months (GOV.UK "Annual Investment Allowance": 9 months → £750,000; "Accounting periods which are more or less than a year": 6 months → £500,000); CTY reduces it by days (1 April–31 December 2026: 275/365 → £753,424.66; 1 April–30 September 2026 → £501,369.86). HMRC's own WDA example and every marginal-relief example reduce by days, and the CASC guidance's short-period examples (detailed guidance notes 2.15.2: £10,000 × 10/12) use months for limits CTY prorates by days (`proratedCascLimit`, the grassroots cap). Settle which basis each limit takes — CAA 2001 s51A(6) says "proportionately reduced" — and record it as a decision; `hmrcExamples.test.ts` holds the two AIA examples as expected failures. Found 2026-12-07. | — |
| 1.16 | **Marginal-relief limits in a leap financial year.** HMRC's CTM03955 (1 January–31 December 2023, two associates' limits divided by 3) prorates FY2023's limits by 275/366, the days in the financial year, giving £12,522 and £62,614; CTY prorates by 275/365, the days in the accounting period (`taxOnProfits`), giving £12,557 and £62,785. The example is not encodable (its FY2022 slice predates CTY's tables) and its profits exceed both limits, so its tax is unaffected; a straddling period with profits near a limit in FY2023 or FY2027 (each with a 29 February) would differ. Check against CTA 2010 s18D/s18N and HMRC's marginal relief calculator, and encode an example if HMRC has one. Found 2026-12-07. | — |
| 1.17 | **Building work deducted as a repair** (situations `building-alteration`, `doorway-for-machine`, `roof-insulation`). Knocking two rooms into one, typed under Repairs and maintenance, is deducted in full: box 155 £6,000 too low. An improvement is capital (BIM35445; s53 CTA 2009) and walls are not plant (CAA 2001 s21 List A). Alterations to install plant (s25) and thermal insulation (s28) are plant, so the same typing puts them in box 155 instead of 690: the same tax while the AIA covers them, misstated boxes. The expenses step needs a line or question separating an improvement from a repair, and saying where plant-related building work goes. Found by the situation catalogue, 2026-12-07. | — |
| 1.18 | **What is not plant takes the AIA** (situations `bought-workshop`, `bought-land`, `car-park`, `karaoke`, `director-laptop`). The Equipment card's "anything the company bought to keep and use" takes a building, land, a car park, an asset used only for entertaining clients and an asset the director gave the company, and box 690 relieves each in full. None is AIA expenditure: buildings and land (CAA 2001 s21–s22), structures (s22 List B), entertainment use (s269), assets owned before or given (GOV.UK 'Annual investment allowance'). The card must say what is not equipment (the line about things built into a building names fixtures, which a buyer of the building does not read as theirs). Found 2026-12-07. | — |
| 1.19 | **A grant filed as interest** (situation `grant`). A council grant typed under "Other income, e.g. bank interest received" lands in box 170, not trading profits (box 155). A revenue grant to a trade is a trading receipt. The tax is usually the same, but a same-period loss claim would be set against it and the return misstates the income. Found 2026-12-07. | — |
| 1.20 | **A donation counted twice** (situation `donation-in-accounts`). The expense grid asks for "the total per your accounts", so a donation booked in sundry expenses is in Other expenses; the donations card then relieves it again. Boxes 155 and 315 are each the donation too low. One of the two cards must say where the donation goes and not to enter it twice. Found 2026-12-07. | — |
| 1.21 | **A leased car's 15% disallowance** (situation `leased-petrol-car`). Lease payments for a car over 50g/km, typed under Motor and travel, are deducted in full; 15% is disallowed (s56 CTA 2009). Nothing on the form mentions it: box 155 is 15% of the payments too low. Needs a question or a line at the row, and a decision on whether to ask the car's emissions. Found 2026-12-07. | — |
| 1.22 | **Costs that can't be claimed, that the form doesn't name** (situations `home-to-work`, `everyday-clothing`, `nanny`, `legal-on-purchase`, `unpaid-bonus`). The expense grid's only examples of a cost not allowable are client entertaining and fines, so travel between home and work, everyday clothing, domestic help, legal fees on buying a capital asset, and a bonus not paid within nine months of the year end are all deducted in full: box 155 too low by each. HMRC's allowable-expenses guidance lists the first three as not claimable; legal fees on a capital asset are capital (BIM35000 onwards, and on CATO's adjustment list); unpaid remuneration is deductible only when paid (CTA 2009 s1288). The grid's note, or a question per row, must name them. Found 2026-12-07. | — |
| 1.23 | **Double cab pick-ups are cars.** The Equipment card tells the owner "vans, lorries and motorcycles" go there and cars go below; HMRC treats most double cab pick-ups as cars from 1 April 2025 whatever their payload (CA23510–CA23511; spending under a contract made before then and incurred before 1 October 2025 keeps the old treatment), and an owner reads one as a van, so it would take the AIA it is not due. Name pick-ups with the cars, in the owner's words, and its question contract with it (D6, D14). `src/testing/brightLines.ts` records the gap (`car.orVan`); situation `double-cab-pickup`. Found 2026-12-07. | — |
| 1.24 | **The fixtures line names only some of the special rate pool.** The equipment list refuses "anything built into a building — lifts, air conditioning, wiring or plumbing"; the special rate pool also takes heating and hot water systems, lighting (part of the electrical system), external solar shading (CAA 2001 s33A, CA22320), solar panels, thermal insulation and long-life assets (GOV.UK "Rates and pools"). An owner who bought a boiler or solar panels confirms the list and files them as main-pool equipment. Widen the line in `EQUIPMENT_EXCLUSIONS`, held to the cost model's placement (D6, D14). Gap `plant.integralFeature`. The cars and fixtures branch rewrites this line; its situations (`new-boiler`, `solar-panels`, …) are pending there. Found 2026-12-07. | — |
| 1.25 | **Who a loan to a participator is.** The loans toggle reads "A director, shareholder or one of their family owed the company money". s455 charges loans to a participator (anyone with a share or interest in the company's capital or income, CTM60107) or an associate (a relative or business partner of one, or trustees; CT600A guide), so a business partner is left out and a director with no shares is in; and s456 excepts some loans to full-time working directors or employees without a material interest, which CTY neither asks nor applies. Decide the wording and whether the s456 case is refused or confirmed (D3, D14). Gap `loan.participatorOrAssociate`; situation `loan-to-business-partner`. Found 2026-12-07. | — |
| 1.26 | **The s455 relief window's last day.** The repayment select's help says repayments "within nine months and a day" of the period end cancel the tax; HMRC's CT600A guide says "earlier than nine months and one day after", and the engine (`withinNineMonths`) excludes that day. State the last day the owner can repay, or the date itself, so the wording and the engine agree. Gap `loan.reliefWindow`. Found 2026-12-07. | — |
| 1.27 | **Associated companies that did no business.** The count's label asks for "other companies controlled by the same people"; HMRC disregards one that carried on no trade or business in the period (CTM03940), so an owner who counts a dormant sister company divides the marginal relief limits once too often and overpays. Say so in the label (D14). Gap `associated.control`; situation `dormant-sister-company` (£1,875 overpaid on £90,000). Found 2026-12-07. | — |
| 1.28 | **Network cabling read as built-in wiring** (situation `network-cabling`). The built-in-fixtures figure the WDA branch is adding ("Of that, things built into the building — wiring, lighting, heating, air conditioning, lifts") names wiring, and an owner who had computer and CCTV cabling put in types it there, so it is filed in the special rate pool (box 695). Cabling for computer, telecommunication and surveillance systems is List C item 8 (CAA 2001 s23), main-pool plant, not the integral feature "electrical systems" (s33A). The tax is the same while the AIA covers it; past the AIA it is written down at 6% instead of the main rate. The figure's words should say the electrical system, not computer or phone cabling. Found 2026-12-07, against the branch's announced wording. | WDA branch fixtures |

## 1b. The next release is 1.0

Decided 2026-12-07: the next release is 1.0, and it drops "pre-release". It
ships CASCs (D24) and the tax-owed line, and save compatibility, already
built: the loader brings any earlier schema forward through `migrate.ts`'s
chain, and every release's save in `src/model/saves/` must open and
validate. Cutting it:

- **The tax law checked against HMRC, not only against CTY (held back
  2026-12-07).** The engine still writes the main pool down at 18%
  for periods after 1 April 2026, where the law is 14%. Building the special
  rate pool lets CTY serve cars over 50g/km and building fixtures, which it
  refuses today. HMRC's worked examples and bright lines (testing.md, kinds
  3 and 4) and the situation catalogue (kind 6, item 1.12) must be in
  place too. There is no lawyer's review or insurance (decided 2026-12-07):
  the shown diligence is the testing in testing.md and the statutory-figures
  register.
- **The updater proven.** A 0.5.4 install on each platform takes 1.0.
  0.5.3 → 0.5.4 updated on a Mac on 2026-12-07, but the relaunched app
  stayed hidden until its Dock icon was clicked; from 1.0 the offer is a
  pop-up before the window opens and every start brings the window to the
  front (D20). An install that can't update never reaches 1.0 except by a
  fresh download.
- **Statistics and error reports live (D25).** The PostHog EU project
  exists and its key is the repo's `CTY_POSTHOG_KEY` Actions variable
  (2026-12-07; `CTY_SENTRY_DSN` removed), with "Discard client IP data"
  on. PostHog's EU MCP server is connected for checking it. A live check
  (`testing.md`) sent every event and an error report through the app's
  commands on 2026-12-07: all arrived with only their listed properties,
  no IP or location, and the report became an Error Tracking issue.
  Still to do: a 1.0 build's own first events seen arriving, and the
  Sentry project deleted.
- **"Pre-release" goes** from the README status line, the site's download
  section and `index.md`, with the version.
- **The release steps in §4,** including the four held-back `datamediate`
  commits and the Microsoft Store submission.

What this list asked before, and 1.0 no longer waits for: HMRC recognition
(1.2) and accepted live filings across a loss, a CT600A loan, a dormant year
and a CIC. Recognition still brings the listing (1.5).

## 1a. Next after the pilot filing: year two from last year's return

**Open last year's CTY return and start this year's from it.** `return.json`
already records every closing balance the next return needs — main-pool
written-down value, losses carried forward, the closing balance sheet — and
that is the only place they exist: HMRC gives nothing back, and Companies
House holds the accounting net book value, not the tax WDV. Prefill: pool
and losses brought forward, the prior-year balance sheet column, company
details, and the period dates moved on a year — so the Company and
Allowances steps become a check rather than an entry. Same rule as the
register (D14): fill what is not typed, never overwrite, show where each
figure came from. Second prize, separately: last year's *accounts* from the
Companies House filing history as a cross-check on the prior column for a
first-time CTY user.
The prefill also removes the commonest balance-sheet mistake, seen on
2026-12-04: a Prior year column left empty, so this year's reserve starts
from £0 and the sheet cannot balance.

## 2. Test-system debts

These are the parts of the testing design (`testing.md`) that are described
but not built. None blocks a filing; each closes a way the suite could
quietly decay.

- 2.2 done 2026-09-15 bar the minimiser: `src/testing/regressions/`, five
  cases, each with a liveness check and the oracle that found it; `npm run
  regression -- <case>`. A bounded minimiser for a failing corpus input is
  still wanted (with 2.4).
- 2.3 done 2026-09-15: `deterministicCorpus.test.ts` in CI prepares the
  covering set — the 50 structures the report chose so that every one of the
  378 rule-input class combinations and every factor value is reached
  (`src/testing/covering-set.json`) — plus the regressions; the claim is
  itself verified in every `npm test` by `ruleClassCoverage.test.ts`.
- 2.4 **Exploration: the second half.** `explore.yml` now runs the rotating
  corpus weekly and on demand and keeps a failure's documents and inputs as
  an artifact. Still wanted: a bounded minimiser, and the deduplicated
  `corpus-regression/<id>` PR that starts red with the captured case and
  cannot pass until it passes its oracle.
- 2.5 done 2026-09-15: every HMRC rule context is a plain element path, so
  reachability is decided by element presence over the universe; the report
  carries it (65 of 620 reachable) and `schematronReachability.ts` holds a
  reviewed reason for each of the 555 others. It found 2.11.
- 2.6 done 2026-09-15: the six pence profiles now run — the covering set
  under all six through HMRC's rules in CI and in the observer's stability
  check — where before the 107,646 were counted and run nowhere but a
  1,000-cell sample. Twelve named boundaries (`valueBoundaries.ts`: the
  rate thresholds with associated-company division and short-period
  proration, the AIA cap and its proration, disposals against the pool, the
  grassroots cap, donation exhaustion, the s455 window, CATO's property line,
  the half-pound FY apportionment of rule F032.4) are placed a pound or a day
  either side of the engine's constant and held at the box level in every
  `npm test`, and through HMRC's rules in the corpus.
- 2.7 done 2026-09-15 as the two inventories (`inventories.test.ts`):
  (a) every element `ct600.ts` can emit is emitted by some universe case, or
  is one of three named exceptions (the envelope root, the IRmark stamped at
  submission, and box 725's post-2026 branch); (b) every leaf of
  `ReturnInput` is varied by the universe or declared in
  `inputInventory.ts` as value-only (and the corpus must vary it),
  attachment-only, or constant. Building (b) showed the random corpus had
  never varied the company's name, number, UTR or director, six of the ten
  expense categories, property income or CT600J; it does now, and the first
  run found HMRC's form rejects accented letters Companies House allows —
  now refused at the field with the plain letters to use. Second half done
  2026-09-15: rules 2 and 3 (meaning, no hidden effect) now also run over
  the filing universe's covering set — every contracted answer flipped on
  every structure that reaches a rule-input combination or factor value
  (`questionContracts.test.ts`) — so the document side of the question rules
  is judged on the shapes the product files, not only the hand-built grid.
- 2.8 **A population model under the question cost function.** The model
  (`src/testing/questionPlacement.ts`, D14) places each fact independently
  with flat prevalences and a linear list cost. Replace the flat parameters
  with sampled synthetic owners (joint prevalences: an owner with equipment
  meets the car *and* pool questions), a superlinear list cost, and gating
  chains, then minimise expected roadbumps over the whole assignment — the
  search is small (~20 facts, ≤4 placements, coupling only through list
  membership and reveal triggers). Until then the per-fact argmin is exact
  for the model as written, and its judgments are the author's.
- 2.9 done 2026-10-12: every contract carries its label, help and option
  text, held to the form by test and printed by `npm run questions:ledger`;
  the D14 review changed the prior-year tick (it misread a first-year
  company that had already filed at Companies House), the loan, first-return,
  holiday-let, loss and electric-car wording (D6 amended), folded the CT600J
  section behind one line, and replaced the non-resident-landlord line with
  a company-wide residence line (D16).

- 2.11 done 2026-09-15: `property: none | incidental` is a core factor,
  legal alongside a trade on every path that taxes or absorbs the rent
  (10,365 → 17,941 structures; box 190's rule reachable). Its first
  materialisation found a whole-pound defect — interest and rent each
  rounded down summing to a pound less than the rounded loss that relieved
  them — fixed in `compute.ts` and kept as the `interest-and-rent-rounding`
  regression. The random corpus still never generates rent: 2.7(b) will
  make that visible.
- 2.10 done 2026-09-15: CT600A, CT600J and the bank details are side-section
  factors — each built from its own slice (the builders' signatures are the
  proof) and related to the rest of the return by HMRC only through sums
  and dates — enumerated once per position against two core baselines.
  595,650 → 10,365 structures with the reachable rule set and emitted paths
  identical; the report regenerates in 30 s; the local oracle gate is about
  an hour. Associated companies stayed in the core: one element's presence
  reads it together with the rate band. **Refinement done 2026-09-15, with
  a negative result:** the coupling is now derived from HMRC's rules over
  each factor's declared elements (`factorElements.ts`), with the emitter
  held to the declarations by observation (`factorCoupling.test.ts`). It
  shows the whole core coupled by HMRC's own sum rules on the tax totals —
  in a long period, apportionment lets every trade-fed factor move them — so
  property income's +7,576 structures are justified, not transitive slack.
  The per-rule count now exists alongside the structures: 394 rule-input
  class combinations over the 145 reachable asserts, with every single-state
  assert explained (`ruleClassCoverage.ts`). Replacing the structural
  denominator by it would need a definition of the reachable combinations
  HMRC would accept, which the rules alone do not give; left as the
  reported companion count.

- 2.12 done 2026-09-22: register-sourced facts that disagree with what the
  register said — its type strings, the registration number they were read
  for, or the prior-year column its dates settle — are refused
  (`input.identity-contradicts-register`,
  `input.prior-year-contradicts-register`, D14 amended).

## 3. Companies House — the package route

The WebFiling co-pilot ships. The rest (`design/companies-house.md`) waits on
Companies House accepting plain micro-entity accounts in the package-accounts
service or opening its API to software:

- 3.1 Ask CH for the timeline; pin the ZIP/manifest/taxonomy spec.
- 3.2 Filleted accounts variant, Arelle-validated, until filleting ends in
  April 2028; then the P&L-with-publication-opt-out variant.
- 3.3 Package builder, validated against CH's own iXBRL test service.
- 3.4 The CH step: package handoff, checklist, `ch-package.zip` in the
  evidence bundle, a loud warning if figures changed since the HMRC filing.
- 3.5 In-app upload with the user's own CH account the day the API allows it.

**In-app updates (D20): released in 0.5.3 (2026-12-05), not yet proven.**
0.5.4 has been offered to 0.5.3 installs since 2026-12-06; the install path is
unproven until a 0.5.3 install takes it: check both platforms (Mac: the app swaps in place;
Windows: the passive installer, no reinstall page). Each release: check the update
signatures (`scripts/verify-update-signatures.py`, run in the downloaded
release), then copy the release's `latest.json` to `datamediate.com/cty/`, with its notes line
filled in, when the release is published.

## 4. Launch

The download page is live (datamediate.com/cty, with the how-to video
embedded from YouTube), with `robots.txt` welcoming AI crawlers, a sitemap,
`llms.txt`, the page as Markdown (`cty/index.md`) and structured data; Bing
is told of changes by IndexNow (key file at the site root; POST the sitemap's
URLs to api.indexnow.org). Each release updates the site's download links (from the next release the Mac file is `CTY_<version>_universal.dmg` and its button reads just "macOS"),
notice, `softwareVersion` and `index.md` version, then pings IndexNow. The next release also pushes the four `datamediate` commits made and held back for it: CASCs covered (D24), the review saying what the company owes and by when, the privacy page naming PostHog for statistics and error reports in place of Sentry (D25), and the out-of-scope property-management companies named as those managing a building for its owners or leaseholders. The outreach below waits for 1.5 (recognition and the listing), because the
story venues get used once. The crunch is
December (31 March year-ends) into the January–March wave; being listed and
rankable before it matters more than a launch-day splash.

- **The surface everything points at:** the download page, rewritten against
  the searches — "CATO replacement", "file CT600 for free", "corporation tax
  filing without an accountant".
- **Microsoft Store: submit the next release.** List the signed Windows
  installer, so Store installs skip SmartScreen and carry a reviewed privacy
  declaration. The company developer account exists (2026-12-07). With the
  next release published, make the CTY submission from
  `design/microsoft-store.md`: the release's installer URL, the listing text,
  the privacy answers and screenshots from `scripts/demo-video/store.mjs`;
  then the README, download-page and `architecture.md` changes it lists for
  when the listing goes live. The Mac App Store waits
  for HMRC listing: the dmg is already notarised, so the Store adds reach,
  not trust; it needs a sandboxed build without the updater and App Review
  each release; and Apple's 5.1.1(ix) lets a reviewer ask what entitles
  Datamediate to file taxes, which HMRC recognition answers.
- **An email list.** An optional "Tell me about updates" signup on
  datamediate.com/cty, linked from the app's About and tip screens; the app
  itself sends nothing (the privacy promise). Needs a list service (MailerLite
  suggested: EU, free to 1,000) set up by Toby, then the form and a privacy
  policy section. The Stripe tip link already asks the same question
  (`datamediate-context` `company.md`); its "yes" answers join the list.
- **Official:** the GOV.UK commercial-software list via SDST; HMRC Community
  Forums threads asking "CATO has gone, how do I file?".
- **Existing CATO-closure threads** (answer, don't start): UK Business
  Forums, MoneySavingExpert Small Biz, ContractorUK, r/smallbusinessuk,
  r/ContractorUK, r/UKPersonalFinance.
- **Accountant-adjacent:** AccountingWEB (a story, not a listing); LITRG, who
  campaigned on exactly this.
- **Where new directors are formed, every year:** formation agents' "how to
  file" guides (1st Formations, Rapid Formations), business-bank content
  teams (Tide, Starling, Mettle), FSB/IPSE/Enterprise Nation newsletters,
  DIY-accounts YouTube walkthroughs.
- **Story venues, once:** The Register; Guardian/Times Money small-business
  desks; Show HN.

## 5. The agent interface (D2)

`design/mcp.md`. Nothing built. The first milestone is the infrastructure:
a two-tool stateless server (`describe_inputs`, `check_return`) over the
existing pure pipeline, bundled with esbuild, packed and self-signed as
`.mcpb`, installed by double-click in Claude Desktop, findings returned
verbatim. Sequencing: verify Claude Desktop's Node version first; then the
server skeleton, bundle, manifest/pack, signing, test ladder. The draft-file
lifecycle and the full tool surface are a later milestone. Part 2 — the
accountant-in-a-box and its paid tier — is D4, undecided; no work until it is.

## 6. Open product decisions

Not scheduled; recorded so they are not forgotten.

- **The rest of CT600E and the non-company organisation types** (decisions
  Q3): the incorporated all-exempt CASC is served (D24). The partly taxed
  CASC (E25), the unincorporated club with PDF accounts, and members' clubs
  remain undecided; `design/casc.md` has the plan for the first two.
- **Residents' management companies** (flat freehold and right-to-manage
  companies). Refused today by the "property-management company" line,
  a new market: CATO excluded commercial management companies and mutual
  concerns, and required a single UK trade. Service charges
  held on trust under s42 Landlord and Tenant Act 1987 are outside
  Corporation Tax, and HMRC normally treats a company whose only
  transactions are those charges as dormant (PIM1075); interest on the
  trust money is the trustee's, taxed outside the CT600. So most file the
  nil return CTY already makes (D15). Cheap: a line that lets such a company
  through to the dormant path, a decision entry, and its contract. Check
  PIM1075 and TSEM5730 first; competitors (Simple CompanyTax) already
  market to them.
- **The special rate pool** (D6): refused; if built, the over-50g/km question
  becomes a figure.
- **Long-period allocation** for loans to participators (D8/D9 territory),
  carry-back and CT600J rows: refused by name; per-return inputs would lift it.
- **CT600A Part 3** (later s458 relief): a separate claim CTY does not prepare.
- **Property beyond the CATO line** (D5): a deliberate new-market expansion
  if ever, costed in `design/property-income.md`, not a parity debt.
- **The paid tier** (D1/D4): mechanism, price and support boundary all open.
- **Non-charitable guarantee companies' distributions**: CTY does not assume
  what the articles permit; a positive distribution warns.
- **Usage analytics** (raised 2026-12-05). Not until there are enough users
  to learn from a funnel, and then opt-in; error reports are D22.

## 7. Standing maintenance

Each year once listed: renew Corporation Tax recognition (request the checklist link from SDST). After each Budget and Finance Act, and before each release: the statutory-figures check (`testing.md`, "Statutory figures"). Each filing season: check HMRC's accepted taxonomy list (an end date newly set on a version CTY uses goes into `src/engine/taxonomyWindows.ts` at once, and starts the move to the next version) and the CT600
schema/business-rule release; re-verify the scope sources dated 2026-09-07 in
`architecture.md` and D10–D12; rerun the complete filing-universe pass after
any schema adoption (`testing.md`, change discipline).
