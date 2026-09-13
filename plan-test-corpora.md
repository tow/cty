# Test corpora — implementation plan

This is the implementation plan for the two document corpora described in
`TODO.md` §7. It replaces the current single rotating random run with stable
qualification suites, permanent regression inputs and a separate exploration
loop.

## Current implementation status (5 September 2026)

The iXBRL qualification work is complete:

- `src/testing/ixbrl-qualification.json` commits the analysed four exact
  inputs;
- `src/docs/ixbrl.test.ts` generates exactly four accounts and five
  computations documents, including the long-period topology, and asserts
  the four accounts branch combinations;
- all nine are mandatory in the ordinary test command and run through
  Arelle 2.37.75 with `validate/UK`, explicit `type=accounts` or
  `type=computation`, and warning-and-higher structured logging;
- the emitters own an independent inventory of 51 accounts and 67 computation
  fact sites, plus 12 accounts and seven computation context sites. Each fact
  definition fixes its concept, context, kind/attributes and always/conditional
  presence rule; schema references are emitter-owned too;
- `src/testing/ixbrl-coverage-certificate.json` commits the resulting 226
  required fact-site, context-site, representation, schema, branch and
  topology obligations, maps every obligation to witnesses and asserts both
  `uncovered: []` and `unknown: []`; `npm run ixbrl:certificate` regenerates it;
- temporary wrong-concept, wrong-context, wrong-dimension, missing-mandatory-
  fact and inconsistent-duplicate mutations prove that the oracle rejects
  every applicable invalidity class. They are controls, not corpus documents;
- facts are parsed back from the generated documents and reconciled to engine
  results, balance-sheet inputs and whole-period/long-period-part identities;
- the HMRC.5.3 defect found by the plug-in is fixed: a negative intermediate
  is no longer tagged as company-level adjusted trading profit;
- `scripts/arelle-batch.py` warms once and validates the remaining independent
  documents concurrently; the full valid and mutation suite takes about 73
  seconds on the development machine;
- CI has a separate mandatory `ixbrl-corpus` job, caches Arelle's taxonomy
  directory, seeds it from the reviewed 3.1 MB vendored closure and validates
  offline. Arelle 2.37.75 and `tinycss2` 1.4.0 remain pinned.

No iXBRL corpus implementation remains open.

The filing work now has separately counted source, package and submission
models. Their definitions and executable methodology are in
[`filing-universe-methodology.md`](filing-universe-methodology.md):

- the symbolic source-state model contains **1,943,728 legal assignments**;
  this inventories input/computation interactions and is not a document count;
- materialising those assignments produces **2,146,528 document instances**, with
  duplicates;
- the old case-level observer finds **745,990 ordered one- or two-document
  package shapes**; this is a long-period assembly diagnostic, not an
  individual-submission denominator;
- complete IRenvelope normalization finds **595,642 distinct individual
  submission structures**: 581,952 ordinary, 7,286 long first-return and 6,404
  long second-return structures;
- six deterministic pence profiles over the individual submission structures
  give **3,573,852 valued document witnesses**. This remains non-exhaustive over
  values; named money/date boundaries and seeded exploration are separate.

The committed measurement is `src/testing/filing-universe-report.json` and is
marked `modelStatus: audited`. Its 109-entry audit certificate separates fourteen
accepted structural obligations, fifteen accepted value-boundary obligations
and eighty explicit refusals, with zero unknown obligations. The refusals
are 51 valid-but-out-of-product cases and 29 invalid/incomplete inputs. The
schema-9 eligibility additions and their schema-10 normalization (D12) do not change any accepted assignment,
document or submission-shape count. Alongside the
previous repayment-bank, carry-back and CT600A work, it includes CT600J
absence/one/many/maximum states, the SRN/PRN semantics, the linked box chain,
invalid inputs and the long-period refusal. It also records the guarantee-
company accounts and Companies House obligations without multiplying the CT600
denominator: legal form is an accounts-only composition equivalence, proved by
the iXBRL corpus and a CT600/tax invariance test. CIC status is a second
accounts-only composition: the audit records tax/CT600 identity, the CIC
taxonomy/form cross, dividend-cap values, scope refusals and the
Companies House subtype/CIC34 route without relabelling them as CT600 shapes.

`npm run filing:universe:check` recomputes every count and detects drift. Its
enumeration is streaming and its retained structure keys are compact SHA-256
identifiers, avoiding the hosted runner's former 2 GiB heap failure. `npm run
filing:manifest` contains exactly one deterministic source-state/part witness
for each of the 595,642 submission structures. The pre-CT600J runtime and size
measurements are not reused as estimates for the larger universe.

The external-oracle runner consumes that manifest rather than emitting
2,146,528 duplicate-inclusive documents. `npm run filing:oracles:local` processes
64 resumable, disjoint local batches through XSD, independent IRmark and
Schematron; a final aggregation step gates on `595642/595642`. Successful batch
documents are removed to keep scratch use near one batch, while failures retain
their documents and identities. The prior batch-size, scratch-space and runtime
measurements belong to the pre-CT600J universe and must be re-benchmarked.
The GitHub workflow has no automatic trigger and remains only as a deliberate
manual fallback. The complete local pass on 5 September 2026 covered the prior
159,178-shape, pre-CT600J universe at commit `183c8ee`. Its generated certificate
remains in `src/testing/filing-universe-validation.json` as history and is not a
certificate for the new 595,642-shape baseline. It must not be rewritten until
a complete new local oracle run passes. Permanent regression capture,
Schematron fired-context classification, the new full oracle pass and the
3,573,852-document valued layer remain open.

## 1. Final state

The filing corpus has one universe with two layers, plus permanent regressions:

1. **Filing submission-structure universe:** one canonical document for every
   complete normalized CT600 IRenvelope structure. The audited model currently
   counts 595,642 individual submission structures; its target is 100% through
   XSD, Schematron and IRmark.
2. **Source-state obligation model:** 1,943,728 legal symbolic assignments used
   to inventory input, refusal and computation interactions. It is decoupled
   from the external document-oracle denominator.
3. **Filing valued layer:** concrete amounts and dates over each submission
   structure. Deterministic boundaries are permanent; seeded exploration varies
   interior values. Every valued input recomputes its observed structure;
   transitions at named rounding boundaries are recorded rather than silently
   treated as stable-cell witnesses. Coverage is reported as
   submission structures visited over the audited denominator, plus the boundary
   classes exercised; a run count alone is not a coverage claim.
4. **iXBRL exhaustive qualification:** **four committed accepted inputs,
   producing nine documents**: four accounts documents and five computations
   documents. This is `N_ixbrl = 4 inputs / 9 documents` for the current
   emitters and taxonomy entry points. It exhausts the finite Arelle-observable
   model described below, including the complete ordinary/CIC ×
   shares/guarantee cross:
   emission sites, concepts, their actual contexts and
   dimensions, value/text representation classes and document topologies.
   Every PR validates all nine documents with Arelle's UK plug-in. An iXBRL
   validity failure means this supposedly exhaustive model was incomplete: add
   the missing obligation and regenerate the qualification set. Do not grow a
   second, unbounded pile of Arelle documents alongside it.
5. **Permanent regressions:** exact, human-readable filing inputs for every
   filing defect, additive because that corpus is not exhaustive. An iXBRL
   failure may also retain a small focused emitter or reconciliation test for
   provenance, but its Arelle coverage belongs in the regenerated exhaustive
   qualification manifest rather than an additional validity corpus.

There is no separate “random universe”. Fixed PR cases and scheduled explored
cases use canonical representatives of the audited submission structures.
Source-state, package and input/refusal coverage are reported separately.
Concrete values within a submission structure are not exhaustive.

## 2. What runs where

### Pull requests and pushes

Run these jobs in parallel:

- `test`: the existing unit, fixture and property tests;
- `filing-structure`: verify the independent count proof and run a fixed
  1,000-cell in-process materialisation/structural subset;
- `filing-oracles`: a deterministic submission-structure subset plus every permanent regression
  through XSD, independent IRmark and Schematron, reporting its exact
  submission-structure fraction rather than implying completeness;
- `ixbrl-corpus`: every case in the committed iXBRL qualification manifest,
  plus focused semantic/reconciliation regressions that do not duplicate the
  Arelle document set;
- the existing Rust and application builds.

No PR job receives a rotating seed. Re-running a commit runs the same case IDs.
All 1,943,728 source assignments can be materialised and observed locally.
The external-oracle target is the canonical 595,642
individual submission structures, run as explicitly batched local work. Full
external-oracle exhaustiveness is therefore a local release gate rather than a
PR job. Once audited, the PR subset must publish `tested / N_submission`;
path or pair coverage
must never be presented as complete-combination coverage.

### What “exhaustive iXBRL” means

The count is based on the code and taxonomies in this repository, not a round
target:

- accounts define 54 emission sites using eleven current-period context variants
  plus three prior-period contexts; the ordinary shares, ordinary guarantee and
  CIC legal-form contexts are mutually exclusive, as are their legal-form facts,
  and the guarantee note is conditional;
- computations emit 66 concepts (23 unconditional and 43 conditional) using
  seven fixed context signatures;
- both loaded DTSes expose dimensional relationships, but Arelle reports no
  calculation relationships and no XBRL Formula relationships for either
  entry point;
- therefore unrelated expense, loss, donation and tax-engine value
  combinations are not distinct Arelle validation paths. Each emitted concept
  is tested in every context/dimension signature in which the templates can
  actually place it, and each conditional emission is also observed absent;
- the accounts template has four retained combinations of prior comparatives
  absent/present and the called-up-capital-not-paid row absent/present. Its row
  condition reads both current and prior state, so these are one component and
  force at least four accounts witnesses. Those same four witnesses are
  assigned to the complete ordinary/CIC × shares/guarantee cross, so status
  adds no redundant fifth input;
- one of those four inputs must be long. It produces one accounts document and
  two computations documents; the three ordinary inputs each produce one of
  each. The lower bound is consequently four inputs and nine documents.

The emitter-owned inventory produces 260 obligations across stable fact sites,
context sites, optional present/absent states, value/text classes, schema
references, four accounts branch combinations and ordinary/long topologies.
The observer only supplies witnesses and reports any unregistered output as
`unknown`; it cannot manufacture the required universe. The four-input witness
has `uncovered: []` and `unknown: []`, matching the lower bound. The first
run used plain Arelle; the qualification runner now enables `validate/UK` and
supplies `type=accounts` or `type=computation` explicitly. This override is
required because the plug-in's automatic computation detection recognises an
obsolete namespace and otherwise misclassifies current computations as
accounts, producing a spurious JFCVC 3312.

The plug-in also exposed a real HMRC.5.3 defect: the emitter tagged a negative
pre-capital-allowance intermediate as the company-level “Adjusted trading
profit of this period” (CT600 box 155). The emitter now uses trade-level
profit/loss concepts for the final trade result and emits the company profit
concept only for a profit. CI pins Arelle and `tinycss2`, validates all nine
documents in the explicit modes, ignores debug/info output structurally via
the warning log level, and retains a deliberately invalid concept as a
negative control. The plug-in is a useful additional oracle, but its metadata
still targets JFCVC 4.0 rather than the current 4.4a rules, so it does not
replace HMRC TPVS/ChRIS qualification.

This is exhaustive for **iXBRL generation and Arelle taxonomy validity**, not
for tax arithmetic. The engine's six capital-allowance state vectors and 17
observed loss-relief state vectors remain engine/reconciliation obligations;
they must not be multiplied into the Arelle corpus merely because their
numbers differ. The filing corpus and property tests own those combinations.
If a taxonomy upgrade introduces a calculation or Formula relationship, or a
new emitter adds a concept/context/branch/topology, regenerate the ledger and
allow the count to increase. A failure showing a previously unknown validator
interaction adds an edge to the model and regenerates the qualification set;
only its focused semantic/provenance test is independently permanent.

### Nightly and manual exploration

Add `.github/workflows/corpus-exploration.yml` with `schedule` and
`workflow_dispatch` triggers. It:

1. walks a seeded permutation of all current structural IDs without replacement,
   applies a seeded value profile within each cell, and validates bounded
   batches until the time budget expires;
2. runs the filing XSD, independent IRmark and Schematron checks for each
   completed batch;
3. retains the seed, generator revision and every exact input used;
4. uploads a complete failure bundle and opens a regression PR if any oracle
   fails.

The report records `visited / N_submission` for the run and the cumulative union of
visited submission-structure keys. Ten minutes may remain an initial operational ceiling,
but it is not a corpus size and carries no statistical interpretation. Check
the deadline between batches and leave time for artifact upload and PR capture.

## 3. Case and coverage data

Refactor `src/testing/corpus.ts` into:

```text
src/testing/corpus/
  case.ts                    shared CaseRecord schema and canonical hashing
  factors.ts                 named factor states, constraints and boundaries
  generate.ts                deterministic candidates and rotating exploration
  qualification.json         committed full inputs and suite membership
  regressions/
    <failure-id>.json        permanent exact inputs, one file per defect
  coverage.ts                obligations, observation and report comparison
  select.ts                  deterministic qualification-set selection
```

Keep generated documents out of git. Commit the normalized inputs from which
they are built. A `CaseRecord` contains:

```ts
interface CaseRecord {
  id: string;
  source: "qualification" | "regression" | "exploration";
  suites: ("filing" | "ixbrl")[];
  tags: string[];
  inputSha256: string;
  input: ReturnInput;
  regression?: {
    failureId: string;
    discoveredBy: string;
    oracle: "xsd" | "schematron" | "irmark" | "arelle" | "reconciliation";
    failureSignature: string;
    addedOn: string;
  };
}
```

`inputSha256` is computed from canonical JSON and checked when loading. It
makes accidental edits visible; the readable `id` is what test failures show.
Qualification entries live in one committed JSON file so their exact inputs
do not drift when generator code changes. Regression cases stay as individual
files because they are reviewed and discussed one defect at a time.

## 4. Coverage contracts

Create two reviewed obligation files:

```text
src/testing/corpus/filing-obligations.json
src/testing/corpus/ixbrl-obligations.json
```

Each obligation is `required`, `out-of-scope` with a reason, or temporarily
`blocked` with a linked plan item. CI rejects an unclassified obligation and
rejects a qualification change that silently removes previously observed
coverage.

### Filing obligations

Record and gate:

- every path in `BOX_MAP` that the product can emit;
- every generated CT600 leaf path, including structural paths without paper
  box numbers;
- every in-scope `sch:rule` context fired in the HMRC rule set;
- presence and absence of every conditional CT600 block;
- the account-attachment topology for ordinary and both long-period returns;
- every named money and date boundary;
- every declared high-risk pair of feature states;
- risk strata counts: pence present, one/two financial years, profit/loss/nil,
  tax-rate region, loss route, donations, capital allowances, CT600A and long
  period.

Extend `scripts/schematron-batch.py` with a machine-readable report option.
For each document it emits failed assertions and `svrl:fired-rule` contexts;
the aggregate includes the union and per-case mapping. Preserve the existing
negative control so an empty list or broken validator cannot pass.

Add a batch independent IRmark check. It must recompute the digest with lxml
C14N from each prepared GovTalk body and compare it with the submitted mark.
The existing `scripts/c14n-oracle.py` establishes the oracle; batch it rather
than spawning Python once per case.

### iXBRL obligations

Record and gate separately for accounts and computations:

- every named template emission site in both its present and absent state when
  both states are reachable;
- every emitted concept;
- every context signature: period or instant plus explicit and typed
  dimensions;
- presence and absence of every conditional fact block;
- prior comparatives absent and present;
- positive, zero and negative account totals;
- each expense and disallowable-adjustment concept;
- profit, loss and nil computations; every fact-producing capital-allowance,
  loss, donation, tax-rate and s455 branch present and absent. Joint numeric
  engine states are reconciliation/property-test coverage unless they change
  the emitted concept, context, dimensions or representation;
- hostile and boundary text;
- every reachable ordinary- and long-period document topology;
- every declared value equivalence class that affects XBRL representation:
  absent, zero, positive, negative, rounded boundary and text/escaping class;
- every definition/dimension relationship used by emitted facts, with a
  witness at the exact context signature. Record that the current accounts and
  computations DTSes have no calculation or Formula relationships; this
  becomes a new obligation if a taxonomy upgrade adds either.

Add mutation controls for the coverage harness: wrong concept, wrong context,
wrong dimension, missing mandatory fact and inconsistent duplicate. Each
mutation must be rejected by at least one witness case. Add a broken-
calculation or Formula mutation only when the loaded DTS contains that kind of
relationship. This proves the corpus exercises the relevant Arelle checks
rather than merely emitting the right-looking tags.

Arelle proves taxonomy validity, not the intended value of a fact. Add
reconciliation checks that parse the generated facts and compare them with
`ReturnInput` and `Computation`, including company identity, period identity,
accounts balance, tax payable and the long-period whole/part relationship.

## 5. Building the finite universes

Do not choose a case count first. Define the structural model, enumerate it,
and let its legal combinations determine the count. Keep exact iXBRL witnesses
committed; regenerate deterministic filing witnesses from their structural IDs.

The filing source-state universe is generated from reviewed factor definitions
and legality constraints on every run. Every emitted accounting-period return
is then normalized and deduplicated into the individual submission-structure
universe. Both counts and their breakdowns are committed as a drift-detected
certificate; canonical inputs need not be committed because materialisation
and first-witness selection are deterministic.

For iXBRL:

1. Give every conditional template block a stable emission-site ID and make the
   fact/context helpers report concept, context, dimensions and value class in
   test mode. This makes the obligation universe come from the emitters rather
   than a hand-maintained guess.
2. Define named factor states and legal constraints in `factors.ts`. Include
   the currently hard-coded-zero expense categories so every supported iXBRL
   branch can be selected.
3. Partition unbounded inputs into reviewed equivalence classes that can change
   document structure or validator behaviour. The partition is finite and
   explicit; changing it is a coverage-contract change.
4. Keep filing boundaries in the valued layer: pence endings 0/1/49/50/51/99,
   month ends, leap days, either side of 1 April, apportionments around x.5 and
   the nine-month repayment boundary ±1 day. For iXBRL, include only boundary
   classes that change its lexical
   representation or document topology and pack them into the four witnesses;
   arithmetic-only boundaries belong to filing and engine coverage.
5. Build the iXBRL dependency graph from emission conditions, context builders
   and loaded taxonomy relationships. Assert the current zero calculation and
   zero Formula relationship counts so a taxonomy change cannot silently alter
   the model. Review the graph as part of the coverage contract.
6. Exhaustively enumerate every legal **Arelle-observable** state combination
   within each connected iXBRL dependency component. Do not treat engine state
   vectors as connected merely because they contribute to the same computed
   amount: without a taxonomy calculation/Formula relationship they are
   reconciliation concerns, not new Arelle paths. Use constraints to prune
   refused inputs before invoking Arelle. A random pool is not a substitute
   for this enumeration.
7. Create at least one witness for every component state. Use deterministic set
   cover only to pack states from *independent* components into fewer complete
   documents; never use it to omit a state inside a component. For the current
   code the result must reproduce **`N_ixbrl = 4 inputs / 9 documents`** and
   `uncovered: []`; a different result requires a reviewed emitter, taxonomy or
   obligation-ledger diff.
8. Run the iXBRL mutation controls against those witnesses. A state is not
   covered unless the applicable deliberate validator error is observed.
9. For filing, enumerate every legal source-state assignment, emit every part,
   normalize complete individual IRenvelopes, and select the first stable source
   witness for each distinct submission key. If a smaller PR oracle subset is
   needed, record its exact numerator over the complete submission denominator
   and separately report its path/rule coverage.
10. A structural assignment may be classified unreachable only
   with a reviewed constraint or refusal reason. Failure to find it by random
   generation is not evidence of unreachability.
11. Run the complete filing submission-structure universe in the scheduled/release gate
    and the exhaustive iXBRL witnesses through their real external oracles.
12. Commit the filing universe count/histogram certificate separately from the
    full normalized iXBRL witnesses in `qualification.json`. The iXBRL
    certificate maps every required dependency-component state to case IDs and
    asserts `uncovered: []`; the filing certificate reports the exact complete-
    combination denominator and every oracle run reports its numerator.

The current audited source model produces 1,943,728 assignments / 2,146,528
duplicate-inclusive document instances, while the submission model contains
595,642 individual structures. A factor, constraint or emitter change must regenerate the report
and explain the count diff. The iXBRL analysis has established
`N_ixbrl = 4 inputs / 9 documents` for
the current code. The iXBRL set may be minimized only by packing independent
component states; none may be omitted. If a component cannot be exhaustively
enumerated, report that honestly and do not call the iXBRL result exhaustive.
If either model grows, regenerate the manifest and allow its count to grow.

Universe/certificate regeneration is an explicit maintenance operation. Its
diff must show factor, constraint or witness changes and before/after coverage;
normal test runs verify the committed measurement.

## 6. Permanent regression capture

### Failure bundle

Every corpus runner writes a bundle before reporting failure:

```text
corpus-failure/
  case.json                  exact CaseRecord and ReturnInput
  metadata.json              commit, seed, index, generator and command
  coverage.json              observed tags and obligations
  oracle.txt                 normalized validator output
  documents/                 CT600/submission or accounts/computations
```

The failure signature is stable data, not the whole error string: suite,
oracle, validator error/rule code, and normalized failing concept or path.
Random temp paths and input values are excluded. The workflow groups failures
with the same signature and chooses the least-complex input from the group.

### Automatic regression PR

The nightly workflow always uploads the bundle. On failure it then:

1. derives `failure-id` from the normalized failure signature;
2. checks whether that ID already exists in `regressions/` or an open
   `corpus-regression/<failure-id>` branch;
3. if new, creates that branch from the failing commit;
4. adds the exact unminimized case to
   `src/testing/corpus/regressions/<failure-id>.json`;
5. opens a PR titled `test: capture corpus failure <failure-id>` containing
   the oracle output, source run and reproduction command;
6. explicitly dispatches CI for the new branch, because events created with
   the repository `GITHUB_TOKEN` do not themselves trigger another workflow.

Use the GitHub REST API or `gh` already present on runners; do not add a
third-party write-capable action. Give only this workflow `contents: write`
`pull-requests: write` and `actions: write`; ordinary PR workflows remain
read-only. Add `workflow_dispatch` to CI so the capture workflow can request
that first run. If branch, PR or dispatch creation fails, the exploration
workflow remains failed and the uploaded bundle is the recovery path.

The new regression test expects the oracle to pass, so the capture PR starts
red. The fix is made on that PR, or the regression commit is cherry-picked
into the fix PR. CI discovers every JSON file under `regressions/`, so the fix
cannot make that branch green by forgetting to register the case.

### Minimize, then fix

Provide a replay command that accepts a case file and runs only its declared
oracle. Provide a bounded minimizer that removes optional groups, zeroes or
shrinks amounts, shortens lists and strings, and keeps a change only while the
same failure signature remains. The required workflow is:

1. reproduce the exact captured input;
2. minimize it when that can be done without obscuring the defect;
3. replace the unminimized JSON in the capture PR, preserving `failureId` and
   provenance;
4. implement the fix;
5. show the case failing before and passing after the fix;
6. merge the fix and regression together.

Minimization is desirable but capture is mandatory. A large exact input is
better than losing the regression while trying to make it elegant.

Seed all already-recorded document-generation defects into `regressions/`
during migration, even where a hand-written unit test also exists. This proves
that the complete prepared document remains protected by the external oracle.

## 7. Arelle performance work (completed)

The qualification manifest is a mandatory PR gate. CI caches the taxonomy
directory using an entry-point/version key and also seeds the exact reviewed
taxonomy closure from `vendor/arelle/taxonomy-cache.tgz`, permitting a cold
offline run. `scripts/arelle-batch.py` warms the cache once and then validates
the independent documents concurrently. It intentionally does not pass a
pipe-separated document list to one controller: Arelle interprets that list as
one inline document set rather than unrelated filings. The job fails if the
interpreter, UK plug-in or any taxonomy resource is unavailable.

Five mutation controls cover bad concepts, contexts and dimensions, a missing
FRS mandatory fact, and inconsistent duplicate facts. The complete suite is
below the two-minute target locally and the five-minute CI hard ceiling; shard
only if future taxonomy growth breaks that ceiling.

Do not reduce structural coverage to meet the runtime budget. Optimize or
parallelize the oracle first.

## 8. Delivery sequence

### Phase 1 — provisional structural model and baseline measurement (completed 31 August 2026)

- Define the structural dimensions and legality constraints explicitly.
- Enumerate all combinations declared by the provisional model with stable IDs.
- Materialise an accepted canonical `ReturnInput` for every combination.
- Observe box paths, value signs and tax-rate branches for each part.
- Commit the exact counts in `filing-universe-report.json` and add a drift
  check/regeneration command.
- Define deterministic pence profiles and signature-preserving seeded interior
  variation; prove the s455 last-day boundary stays in its intended cell.

Gate: every modeled structural cell materialises; the report is reproducible;
all declared value profiles preserve their observed structure.

### Phase 1b — structural model audit (completed 1 September 2026)

- Inventory every CT600 emitter branch, mutually exclusive outcome and repeated
  row shape independently of the candidate generator.
- Add the missing period, loss/donation and CT600A states found in the first
  review and search for further omissions.
- Prove every enumerated state has a canonical witness and every emitter-owned
  structural branch has at least one state.
- Recompute the denominator and mark the report `audited` only after the branch
  inventory has zero uncovered and zero unknown states.

Gate: the denominator is backed by an emitter-owned branch inventory rather
than only by the generator's factor list; `modelStatus` is `audited`.

### Phase 2 — permanent regressions

- Add the regression directory and discovery test.
- Add replay and minimization paths.
- Convert every known corpus-found document defect into a regression case.
- Test malformed metadata, duplicate IDs and hash mismatches.

Gate: adding a regression JSON file automatically runs the correct oracle,
and deleting its fix makes the suite fail.

### Phase 3 — filing external-oracle execution

- Extend the Schematron batch report and classify reachable/out-of-scope rules.
- Add batch XSD, IRmark and Schematron validation plus coverage gates.
- Select and persist one canonical source witness per individual submission
  structure, then benchmark and shard all 595,642 documents.
- If it cannot meet the PR ceiling, create a deterministic PR subset and report
  both its exact `tested / N_submission` structure coverage and its obligation
  coverage; run the full universe as a release/scheduled gate.

Gate: every audited submission structure has passed the real external oracles in the release
workflow; PR CI states its exact submission fraction; negative controls fail.

### Phase 4 — fixed iXBRL qualification (completed 26 August 2026)

- commit the four exact inputs and generate the four-account/five-computation
  qualification set deterministically;
- assert all four accounts branch combinations and ordinary/long topology;
- make all nine documents mandatory under Arelle `validate/UK`, with explicit
  document classification and pinned dependencies;
- add the wrong-concept negative control and fix the HMRC.5.3 profit/loss
  tagging defect it helped expose;
- define the obligation universe in the emitters and commit the resulting
  226-obligation zero-uncovered/zero-unknown certificate, with a deterministic
  regeneration command and witness mapping;
- reconcile parsed facts to engine/input values and long-period identities;
- add wrong-context, wrong-dimension, missing-mandatory-fact and inconsistent-
  duplicate mutation controls;
- vendor and cache the taxonomy closure, validate offline, batch/parallelize
  independent documents and move the gate to its own `ixbrl-corpus` PR job.

Gate: every reachable Arelle-observable state of every iXBRL dependency
component has a PR witness, every applicable mutation control is detected, all
nine generated documents pass, and Arelle cannot silently skip. Target two
minutes and keep the hard ceiling below five through batching or sharding;
never drop component states to meet the time target.

### Phase 5 — valued exploration and automatic capture

- Visit submission structures in a seeded permutation without replacement,
  then vary concrete values within each representative.
- Add the nightly/manual workflow and time/accepted-case budgets.
- Add failure bundles, normalized signatures and artifact upload.
- Add deduplication and automatic regression-PR creation.
- Exercise the entire path with an intentionally bad generated document, then
  close the test PR without merging it.

Gate: the workflow reports fixed, per-run and cumulative structural coverage
over the audited denominator; an exploration-only failure leaves an exact durable input and an
open regression PR even after the workflow runner is gone.

### Phase 6 — cutover and maintenance rules

- Remove the old rotating-seed corpus step from `.github/workflows/ci.yml`.
- Document local commands for qualification, replay, regeneration and
  exploration.
- Record runtime and coverage baselines.
- Require a coverage-ledger diff whenever supported filing features or iXBRL
  concepts change.

Gate: PR CI contains no random selection; scheduled exploration is the only
rotating run; all existing regression cases are permanent inputs.

## 9. Completion criteria

This work is complete when:

- the filing report is marked `audited`, with zero uncovered/unknown emitter
  branches;
- every audited filing structural cell materialises and is counted;
- the complete audited submission-structure set passes XSD, independent IRmark
  and Schematron in the release/scheduled gate;
- every PR reports the exact fraction of submission structures run through those
  external oracles, plus all filing regressions;
- every input in the iXBRL qualification manifest plus focused iXBRL
  semantic/reconciliation regressions runs on every PR, with no parallel
  additive Arelle corpus;
- the iXBRL certificate maps every reachable dependency-component state to a
  PR witness and every mutation control is detected;
- the fixed suites meet their obligation ledgers and fail on coverage loss;
- rerunning a commit runs byte-identical permanent inputs;
- valued exploration runs only nightly or manually, visits submission structures
  without replacement and reports cumulative coverage over the audited denominator;
- every exploration failure uploads its exact bundle and automatically opens
  a deduplicated regression PR;
- the regression PR cannot pass until the captured case passes its real
  external oracle;
- Arelle, Schematron and IRmark oracles each have a negative control and
  cannot silently skip;
- local replay requires only the saved case file, not the original seed or CI
  runner.
