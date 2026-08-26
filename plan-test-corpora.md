# Test corpora — implementation plan

This is the implementation plan for the two document corpora described in
`TODO.md` §7. It replaces the current single rotating random run with stable
qualification suites, permanent regression inputs and a separate exploration
loop.

## Current implementation status (26 August 2026)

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

No iXBRL corpus implementation remains open. The filing qualification,
regression and exploration restructuring is still open; the later phases
retain the completed iXBRL record so its maintenance contract is not lost.

## 1. Final state

Four collections exist, with one shared case format:

1. **Filing qualification:** a committed set of accepted `ReturnInput` cases
   selected to cover every filing obligation defined below. Every PR prepares
   them and validates every resulting CT600 and GovTalk submission against the
   HMRC XSD and Schematron rules. Long periods produce two submissions. The
   resulting manifest count, `N_filing`, is recorded after selection rather
   than chosen in advance.
2. **iXBRL exhaustive qualification:** **four committed accepted inputs,
   producing nine documents**: four accounts documents and five computations
   documents. This is `N_ixbrl = 4 inputs / 9 documents` for the current
   emitters and taxonomy entry points. It exhausts the finite Arelle-observable
   model described below: emission sites, concepts, their actual contexts and
   dimensions, value/text representation classes and document topologies.
   Every PR validates all nine documents with Arelle's UK plug-in. An iXBRL
   validity failure means this supposedly exhaustive model was incomplete: add
   the missing obligation and regenerate the qualification set. Do not grow a
   second, unbounded pile of Arelle documents alongside it.
3. **Permanent regressions:** exact, human-readable filing inputs for every
   filing defect, additive because that corpus is not exhaustive. An iXBRL
   failure may also retain a small focused emitter or reconciliation test for
   provenance, but its Arelle coverage belongs in the regenerated exhaustive
   qualification manifest rather than an additional validity corpus.
4. **Exploration:** newly generated inputs with a rotating seed. This runs on
   a nightly schedule and by manual dispatch, not on pull requests. The filing
   exploration budget is 5,000 accepted inputs or ten minutes, whichever comes
   first. A failure automatically creates a branch and pull request containing
   the exact failing input as a permanent regression case.

The qualification counts are outputs of the coverage construction. PR CI gates
on zero uncovered filing obligations and zero uncovered iXBRL dependency
states, not a round number of inputs. No finite test set proves correctness for
every possible `ReturnInput` outside the reviewed equivalence models.

## 2. What runs where

### Pull requests and pushes

Run these jobs in parallel:

- `test`: the existing unit, fixture and property tests;
- `filing-corpus`: every case in the committed filing qualification manifest
  plus all applicable permanent regressions;
- `ixbrl-corpus`: every case in the committed iXBRL qualification manifest,
  plus focused semantic/reconciliation regressions that do not duplicate the
  Arelle document set;
- the existing Rust and application builds.

No PR job receives a rotating seed. Re-running a commit runs the same case IDs.
Target wall-clock budgets after batching are two minutes for `filing-corpus`
and two minutes for the nine-document `ixbrl-corpus`; five minutes is the hard
ceiling, not the target. The jobs run in parallel, so the slower one controls
corpus latency.

### What “exhaustive iXBRL” means

The count is based on the code and taxonomies in this repository, not a round
target:

- accounts emit 38 concepts (37 unconditional and one conditional) using nine
  current-period contexts plus three prior-period contexts;
- computations emit 66 concepts (23 unconditional and 43 conditional) using
  seven fixed context signatures;
- both loaded DTSes expose dimensional relationships, but Arelle reports no
  calculation relationships and no XBRL Formula relationships for either
  entry point;
- therefore unrelated expense, loss, donation and tax-engine value
  combinations are not distinct Arelle validation paths. Each emitted concept
  is tested in every context/dimension signature in which the templates can
  actually place it, and each conditional emission is also observed absent;
- the accounts template has four reachable combinations of prior comparatives
  absent/present and the called-up-capital-not-paid row absent/present. Its row
  condition reads both current and prior state, so these are one component and
  force at least four accounts witnesses;
- one of those four inputs must be long. It produces one accounts document and
  two computations documents; the three ordinary inputs each produce one of
  each. The lower bound is consequently four inputs and nine documents.

The emitter-owned inventory produces 226 obligations across stable fact sites,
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

1. generates, prepares and validates cases in bounded batches until it reaches
   5,000 accepted inputs or the ten-minute overall deadline;
2. runs the filing XSD, independent IRmark and Schematron checks for each
   completed batch;
3. retains the seed, generator revision and every exact input used;
4. uploads a complete failure bundle and opens a regression PR if any oracle
   fails.

Ten minutes is a ceiling for the scheduled exploration workflow, not PR
latency. Check the deadline between batches and give the workflow a small hard
timeout above it for artifact upload and PR creation. If 5,000 accepted inputs
finish earlier, the job stops at 5,000.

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

## 5. Building the fixed qualification sets

Do not choose a case count first and do not generate qualification cases afresh
in CI. Build the manifests once through a reviewed coverage-construction
command:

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
4. Force all named regression-style boundaries into the **filing** candidate
   pool: pence endings 0/1/49/50/51/99, month ends, leap days, either side of
   1 April, apportionments around x.5 and the nine-month repayment boundary
   ±1 day. For iXBRL, include only boundary classes that change its lexical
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
9. For filing, generate a broad deterministic candidate pool, select forced
   boundary cases first, then use deterministic set
   cover over the exhaustively enumerated assignments to cover every required
   obligation and declared high-risk interaction. `N_filing` is the size of
   that resulting witness set.
10. An obligation or factor-class assignment may be classified unreachable only
   with a reviewed constraint or refusal reason. Failure to find it by random
   generation is not evidence of unreachability.
11. Run the selected filing and exhaustive iXBRL witnesses through their real
    external oracles.
12. Write the full normalized inputs, IDs, tags and hashes to
    `qualification.json`, plus a coverage certificate mapping every required
    filing obligation and every iXBRL dependency-component state to case IDs
    and asserting `uncovered: []`.

This process still derives `N_filing`; no filing count is asserted in advance.
The iXBRL analysis has now established `N_ixbrl = 4 inputs / 9 documents` for
the current code. The iXBRL set may be minimized only by packing independent
component states; none may be omitted. If a component cannot be exhaustively
enumerated, report that honestly and do not call the iXBRL result exhaustive.
If either model grows, regenerate the manifest and allow its count to grow.

Qualification regeneration is an explicit maintenance operation. Its diff
must show case additions/removals and before/after coverage; normal test runs
only consume the committed file.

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

### Phase 1 — case contract and baseline measurement

- Introduce `CaseRecord`, canonical hashing and stable IDs.
- Add filing and iXBRL observation code and obligation files.
- Extend the Schematron batch report.
- Run the current 2,000-case seed through the observer and commit a baseline
  report; classify reachable versus out-of-scope rules.
- Keep current CI behaviour during this phase.

Gate: the report accounts for every emitted CT600 path and every observed
Schematron context, and its results are deterministic for a fixed input set.

### Phase 2 — permanent regressions

- Add the regression directory and discovery test.
- Add replay and minimization paths.
- Convert every known corpus-found document defect into a regression case.
- Test malformed metadata, duplicate IDs and hash mismatches.

Gate: adding a regression JSON file automatically runs the correct oracle,
and deleting its fix makes the suite fail.

### Phase 3 — fixed filing qualification

- Split the generator into factors, candidates and selection.
- Build and review the filing qualification manifest and its zero-uncovered
  coverage certificate.
- Add batch XSD, IRmark and Schematron validation plus coverage gates.
- Change PR CI from the rotating 2,000 cases to this committed set plus filing
  regressions.

Gate: identical commits run identical case IDs; all required filing
obligations pass; the negative controls fail when expected; wall time is at
most two minutes.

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

### Phase 5 — exploration and automatic capture

- Add the nightly/manual workflow and time/accepted-case budgets.
- Add failure bundles, normalized signatures and artifact upload.
- Add deduplication and automatic regression-PR creation.
- Exercise the entire path with an intentionally bad generated document, then
  close the test PR without merging it.

Gate: an exploration-only failure leaves an exact durable input and an open
regression PR even after the workflow runner is gone.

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

- every input in the filing qualification manifest plus all filing regressions
  runs on every PR;
- every input in the iXBRL qualification manifest plus focused iXBRL
  semantic/reconciliation regressions runs on every PR, with no parallel
  additive Arelle corpus;
- the iXBRL certificate maps every reachable dependency-component state to a
  PR witness and every mutation control is detected;
- the fixed suites meet their obligation ledgers and fail on coverage loss;
- rerunning a commit runs byte-identical permanent inputs;
- rotating exploration runs only nightly or manually and stops at 5,000
  accepted inputs or ten minutes;
- every exploration failure uploads its exact bundle and automatically opens
  a deduplicated regression PR;
- the regression PR cannot pass until the captured case passes its real
  external oracle;
- Arelle, Schematron and IRmark oracles each have a negative control and
  cannot silently skip;
- local replay requires only the saved case file, not the original seed or CI
  runner.
