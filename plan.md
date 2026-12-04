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
| 1.2 | **HMRC recognition.** SDST's pack asks software for small companies to pick the most suitable of its three scenarios; for CTY that is Scenario 1 (Small Company), which passed TPVS on 2026-12-04 with the data_request (`testing.md` rung 7). Email its recorded messages from `dev/recognition/` (`1-small-*`, `data_*`) to sdsteam@hmrc.gov.uk as plain XML attachments (a zip is blocked), naming CTY, the version and the vendor ID; decision within about two weeks. Regenerate with `scripts/gen-recognition.ts` and the `recognition` test if SDST asks for changes. Recognition is needed only for the listing (1.5), not to file. | — |
| 1.3 | **Test-in-Live** with the pilot company's real figures. | — |
| 1.4 | **The pilot filing**, supervised. Calibrate the WebFiling co-pilot's label wording against the real walkthrough at the same time (`design/companies-house.md`). | 1.3 |
| 1.5 | **HMRC recognition listing** (GOV.UK commercial-software list) — optional, but it is the launch in the meaningful sense (§4). | 1.2, 1.4 |
| 1.6 | **Confirm provenance on the first public release.** The attest step is gated on the repo being public (`architecture.md` §5); on the first release after it goes public, check the step ran and `gh attestation verify` passes on each downloaded binary. | repo public |
| 1.7 | **Adopt CT600 V1.995** (RIM artefacts on GOV.UK's CT RIM page; SDST's changes document, 2026-10-16). LTS 2026-11-30, TPVS 2026-12-21, live 2027-04-06. In scope: new 40% first-year allowance boxes 696/739 (main-rate expenditure from 2026-01-01; a micro company's spend sits inside the £1m AIA, so likely a refusal or never reached); car and charge-point FYA rules 8006/9388/8010/9391 removed, after which a 2026-27 car claim can go back to box 726; s455 at 35.75% for loans made from 6 April 2026, if the dividend upper rate rise was enacted (s455(2) follows it): the engine charges 33.75% throughout (`S455_RATE`) and does not record when a loan was made, so this needs a loan-date input, a D entry and the CT600A contract. Until V1.995 is live, HMRC's rule 9466 accepts only 33.75%; the only returns caught in between are periods ending April 2026–March 2027 with a still-unpaid loan from after 5 April 2026, filed before 6 April 2027 — refuse those rather than build for them. Out of scope: the CT600E/L/P rule changes. Feedback on the draft April 2027 forms and guide goes to softwaredevelopersupport@service.hmrc.gov.uk by 2026-11-30. Then the §7 schema-adoption reruns. | TPVS 2026-12-21 |
| 1.8 | **Filing-screen polish left from the 0.5.0 screen tour** (`scripts/demo-video/tour.mjs`): build the documents on arriving at Review & file instead of a *Generate documents* click; show the Companies House checks again on a reopened return without retyping the number; show CT600 box 4 as its meaning, not HMRC's code `0`. | — |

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

## 2. Test-system debts

These are the parts of the testing design (`testing.md`) that are described
but not built. None blocks a filing; each closes a way the suite could
quietly decay.

- 2.1 done 2026-09-15: `filing-universe-drift.yml`, path-filtered. **Still
  to do by hand:** make it a required check in the branch protection.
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
  The per-rule count now exists alongside the structures: 378 rule-input
  class combinations over the 139 reachable asserts, with every single-state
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

## 4. Launch

Nothing public until 1.4–1.5: the story venues get used once. The crunch is
December (31 March year-ends) into the January–March wave; being listed and
rankable before it matters more than a launch-day splash.

- **The surface everything points at:** the download page, written against
  the searches — "CATO replacement", "file CT600 for free", "corporation tax
  filing without an accountant" — with the single-official-source warning and
  checksums.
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

- **The tip page (D17).** In Datamediate Oy's Stripe account: Payment
  Links → New → *Customers choose what to pay*, currency GBP, preset £20,
  minimum £1; product "A tip for CTY"; collect no address or phone. Where
  Stripe asks what the business sells, say tips from users of CTY, free
  open-source software it publishes, never "donations". Set the link as the
  repository variable `CTY_TIP_URL`
  (`gh variable set CTY_TIP_URL -R tow/cty --body <link>`); the release
  workflow bakes it in, and until then release builds show no ask. Tell the
  accountant the receipts are tips outside the scope of UK VAT (D17).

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

- **CT600E and the non-company organisation types** (decisions Q3): CASCs
  and members' clubs were CATO users and are refused by name. Serving them
  means CT600E and a different tax path.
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

## 7. Standing maintenance

Each year once listed: renew Corporation Tax recognition (request the checklist link from SDST). Each filing season: check HMRC's accepted taxonomy list and the CT600
schema/business-rule release; re-verify the scope sources dated 2026-09-07 in
`architecture.md` and D10–D12; rerun the complete filing-universe pass after
any schema adoption (`testing.md`, change discipline).
