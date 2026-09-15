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
| 1.2 | **SDST recognition scenarios** and the UTF-8 test passwords through TPVS (the eleven feature fixtures already pass). | — |
| 1.3 | **Test-in-Live** with the pilot company's real figures. | 1.2 |
| 1.4 | **The pilot filing**, supervised. Calibrate the WebFiling co-pilot's label wording against the real walkthrough at the same time (`design/companies-house.md`). | 1.3 |
| 1.5 | **HMRC recognition listing** (GOV.UK commercial-software list) — optional, but it is the launch in the meaningful sense (§4). | 1.4 |
| 1.6 | **Release hardening the threat model assumes** (`architecture.md` §5): publish SHA-256 checksums with every release and add CI artifact attestations so a binary is traceable to a public build. Before anything public. | — |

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
- 2.3 done 2026-09-15: `deterministicCorpus.test.ts` in CI, 2,000
  assignments topped up to every factor value, plus the regressions; the log
  line states the structures covered against the denominator.
- 2.4 **Exploration: the second half.** `explore.yml` now runs the rotating
  corpus weekly and on demand and keeps a failure's documents and inputs as
  an artifact. Still wanted: a bounded minimiser, and the deduplicated
  `corpus-regression/<id>` PR that starts red with the captured case and
  cannot pass until it passes its oracle.
- 2.5 done 2026-09-15: every HMRC rule context is a plain element path, so
  reachability is decided by element presence over the universe; the report
  carries it (65 of 620 reachable) and `schematronReachability.ts` holds a
  reviewed reason for each of the 555 others. It found 2.11.
- 2.6 **Valued layer over structures.** The 3,573,900 six-profile witnesses
  as a reported, non-exhaustive layer; named money/date boundaries (s455
  window, AIA and donation caps, apportionment at a pound, exact donation
  exhaustion) as explicit obligations.
- 2.7 **Widen the question grid, or bound the document side.** The grid
  proves rules 2–3 over the validator's declared dependencies but samples
  the documents (`testing.md`). Either add factors for the tax features the
  grid lacks (donations, capital allowances, cars, brought-forward losses,
  CT600J rows, first period, FY straddle — each doubles the ~1 minute run)
  or extend the static locality analysis to `validate()` and the emitters.
  Add the exhaustive per-cell certificate (the deferred 2026-09-07 design)
  only if the four rules are shown to miss a real defect.
- 2.8 **A population model under the question cost function.** The model
  (`src/testing/questionPlacement.ts`, D14) places each fact independently
  with flat prevalences and a linear list cost. Replace the flat parameters
  with sampled synthetic owners (joint prevalences: an owner with equipment
  meets the car *and* pool questions), a superlinear list cost, and gating
  chains, then minimise expected roadbumps over the whole assignment — the
  search is small (~20 facts, ≤4 placements, coupling only through list
  membership and reveal triggers). Until then the per-fact argmin is exact
  for the model as written, and its judgments are the author's.
- 2.9 **Question copy review.** Every contract now names its fact; add the
  label and help text to the contract so the ledger prints them, and review
  the wording once against the D14 standard.

- 2.11 **Property income is not a filing-universe factor.** Incidental UK
  property income (D5) is accepted and fills box 190, yet the universe has
  no property state and the random corpus never generates one, so the CT600
  path for it has only ever met HMRC's rules through hand fixtures. This
  breaks the repo's own rule (a field that changes the CT600 is a factor).
  Add `property: none | incidental` — coupled with the profit path and rate
  band only, so under 2.10 it need not multiply everything — recount, and
  the reachability GAP reason goes. Do this before the pilot filing if the
  pilot company has any rent.
- 2.10 **Multiply only the coupled factors.** The filing universe multiplies
  every declared CT600 factor through every other, whether or not any HMRC
  rule couples them. Repayment bank details (×2) interact only with a
  carry-back claim; associated companies (×2) only with the rate thresholds;
  CT600J rows (×4) only with boxes 65/140 and their own rows. Add the
  intermediate class between "multiplied factor" and "composition
  equivalence": a factor that changes the CT600 but is coupled to at most
  one named factor, tested once per position alongside a representative of
  each coupled state. The denominator falls from ~595k to roughly 40k with
  no interaction lost, and the methodology gains the argument for why each
  factor is where it is. A recount and a report diff, with the coupling
  claims recorded per factor.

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

Each filing season: check HMRC's accepted taxonomy list and the CT600
schema/business-rule release; re-verify the scope sources dated 2026-09-07 in
`architecture.md` and D10–D12; rerun the complete filing-universe pass after
any schema adoption (`testing.md`, change discipline).
