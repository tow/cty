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
| 1.1 | **Complete the 595,642-structure oracle pass.** `npm run filing:oracles:local` over the current universe; on `595642/595642`, rewrite `src/testing/filing-universe-validation.json`, and correct the `159178/159178` job name in `filing-universe.yml`. Running as of 2026-09-14. | machine time |
| 1.2 | **SDST recognition scenarios** and the UTF-8 test passwords through TPVS (the eleven feature fixtures already pass). | — |
| 1.3 | **Test-in-Live** with the pilot company's real figures. | 1.2 |
| 1.4 | **The pilot filing**, supervised. Calibrate the WebFiling co-pilot's label wording against the real walkthrough at the same time (`design/companies-house.md`). | 1.3 |
| 1.5 | **HMRC recognition listing** (GOV.UK commercial-software list) — optional, but it is the launch in the meaningful sense (§4). | 1.4 |
| 1.6 | **Release hardening the threat model assumes** (`architecture.md` §5): publish SHA-256 checksums with every release and add CI artifact attestations so a binary is traceable to a public build. Before anything public. | — |

## 2. Test-system debts

These are the parts of the testing design (`testing.md`) that are described
but not built. None blocks a filing; each closes a way the suite could
quietly decay.

- 2.1 **Drift check in CI.** `filing:universe:check` runs only by hand, so a
  PR that changes refusal reachability and forgets to regenerate passes
  green. Add it as a required job, path-filtered to the engine, emitters,
  refusals and `src/testing/filingUniverse.ts`; it needs ~15 minutes.
- 2.2 **Permanent regressions.** A `src/testing/corpus/regressions/` directory
  discovered by the suite, one exact `ReturnInput` per defect with its
  oracle and failure signature; a replay command taking only the case file;
  a bounded minimiser. Seed it with the five 2026-08-24 defects even where a
  unit test exists, so the complete prepared document stays protected by the
  external oracle. Gate: deleting a fix makes the suite fail.
- 2.3 **Deterministic PR corpus.** Replace the rotating-seed 2,000-case step
  with a fixed structure subset plus every regression, reporting its exact
  `tested / 595,642`; rerunning a commit runs byte-identical inputs.
- 2.4 **Exploration moves to nightly/manual.** Walk structures in a seeded
  permutation without replacement, vary values within each, bounded by a
  time budget; upload a failure bundle (case, metadata, coverage, oracle
  output, documents); open a deduplicated `corpus-regression/<id>` PR that
  starts red and cannot pass until the captured case passes its oracle.
- 2.5 **Schematron fired-rule coverage.** `store_report=True` in
  `schematron-batch.py`, difference `svrl:fired-rule` contexts against the
  620 rule contexts, and commit the reviewed list of contexts unreachable
  within scope. Today: 60 of 620 fired by a 150-case run, unmeasured since.
- 2.6 **Valued layer over structures.** The 3,573,852 six-profile witnesses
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
