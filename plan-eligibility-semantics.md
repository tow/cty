# Eligibility locality and question semantics — verification plan

## Purpose

This plan closes `TODO.md` item 15. It defines how CTY will prove, for the
release scope gate, that:

1. every finding depends on only a small, completely inventoried set of input
   facts;
2. every locally relevant combination of those facts has an executable
   witness;
3. every question shown to a user is applicable, required and meaningful in
   every context where it appears;
4. the UI, saved model and canonical validator agree; and
5. none of these input-semantics counts is confused with, or multiplied into,
   the accepted HMRC submission-document universe.

The immediate motivation is the schema-v9 CIC defect: a required
`hasOwnerDistributions` answer was shown to share CICs even though changing
that answer had no effect there. A supported fixture with the answer fixed at
`false` exercised the field without proving that the question meant anything.
Document validation could not detect the defect because eligibility answers
are not emitted to HMRC.

This is therefore not just a coverage-count exercise. It is a proof obligation
about the relationship between questions, contexts, persisted facts and
observable product behaviour.

## Scope-model audit findings (2026-09-07)

The schema-v9 implementation has a broad, fail-closed refusal inventory, but
that must not be mistaken for a completed question-design review. Its 55
valid-but-out-of-product witnesses comprise nine legal-entity cases, nine
accounts cases, six organisation/status cases, eight activity/regime cases,
ten return/general-tax cases, eight property cases, four CT600A/long-period
cases and one CIC-specific tax/accounts refusal. The visible implementation
diff nevertheless looked CIC-heavy because correcting D10 required removing
old CIC questions and rewriting the same boundary in UI copy, fixtures and
several scope documents. Refusal breadth and diff volume are different facts.

The audit identified the following design problems to resolve before the
question certificate can be a release gate:

1. **The current `specialStatus` enum is too exclusive.** Separating legal
   entity, shares/guarantee form, special status and accounting regime was the
   right direction, and it correctly represents an incorporated CASC limited
   by guarantee. But `ordinary | cic | registered-charity | casc |
   members-club-or-voluntary-association | mutual-concern | ...` still places
   facts with different meanings in one mutually exclusive bucket. In
   particular, mutual-trading income is a tax characteristic that can coexist
   with a legal or regulatory status such as CIC. Members' club/association
   character, incorporation and mutual income may also need to be represented
   independently. The model must preserve every materially possible
   combination instead of relying on one flat status answer.
2. **The accounts interaction is over-specified for users.** Asking separately
   for an accounting standard, statutory micro-entity entitlement and an
   audited/group/dormant accounts path gives the validator precise fields, but
   makes a supported user answer three overlapping questions containing
   accounting jargon. Start with a plain-language positive question describing
   CTY's actual accounts product, then reveal factual or reason-specific
   follow-ups when the answer is not a clean “yes”. Persist enough independent
   state to name the refusal; do not require three synonymous confirmations.
3. **Supplementary-page questions currently delegate tax classification to the
   user.** “Does the return require CT600E?” and “Does it require another
   supplementary page?” are useful fail-safe questions, but they cannot be the
   principal plain-language detection mechanism. Known causes such as charity
   or CASC status should be detected from facts already collected. Any residual
   catch-all should be phrased as an instruction/adviser/HMRC classification
   (“Have HMRC or your adviser said extra Company Tax Return pages are needed?”)
   and should explain the form name only after the answer, rather than assuming
   the user recognises it.
4. **Requiredness needs a relevance decision, not merely a witness.** Property
   follow-ups, CT600A Part 3 and CIC dividend classification are already
   conditional on facts that make their subject exist. Other detailed tax-path
   questions are global because omitting them could otherwise let an unsupported
   case through. The contract must distinguish an unavoidable whole-return
   screening question from a question that should follow an entered amount or
   earlier answer. A globally required Boolean is not justified solely because
   `true` has a refusal branch.
5. **Mirrored fields need an explicit authority rule.** `company.status` is an
   emitter-facing ordinary/CIC value while `eligibility.specialStatus` currently
   carries the user's answer. The validator detects disagreement, which is safer
   than silently choosing one, but the question contract must decide whether to
   derive the former, retain a documented reconciliation, or replace both with
   a normalized model. The same rule applies to the new tax-path car answers and
   their legacy capital-allowance flags.

The resulting distinction is important: the refusal matrix currently provides
good evidence that every *configured exclusion* produces a named block. It does
not yet prove that the configuration asks the right independent questions, that
all real combinations are representable, or that supported users are not asked
redundant or expert-only questions. Phase 0 below fixes the model and wording
before later phases certify them.

**Phase 0 completed 2026-09-13 (schema 10, `decisions.md` D12).** All five
findings above are resolved without moving the product boundary. The static
report now has 33 field-level behaviours (24 question behaviours plus nine
removed-schema-9-field refusals), maximum arity six. The analyser also stopped
silently skipping two constructs that Phase 1 lists: an unresolvable finding
field and an `as const` table with a non-literal cell now fail the audit, with
synthetic negative controls. The 1,464/468 figures below were computed for
schema 9 and are superseded until Phase 2 derives the schema-10 count.

## Claims and non-claims

The completed work will support these claims:

- **Static locality:** for the accepted subset of TypeScript used by the scope
  validator, the dependency report is a conservative upper bound. Any source
  construct the analyser cannot account for stops the check instead of
  producing a falsely small report.
- **Finite local exhaustiveness:** every cell in the reviewed finite partition
  of every validator behaviour has been executed.
- **Question relevance:** every answer state of every applicable product
  question has a declared and observed role, or the control is explicitly
  classified as a non-factual notice or acknowledgement.
- **Cross-layer agreement:** the question contract, rendered UI, persisted
  model and validator agree on applicability, requiredness, routing and stable
  finding codes.
- **Known denominator:** reports distinguish obligations from deduplicated
  executable inputs and give both exact counts.

It will not, by itself, prove that the product boundary is legally or
commercially correct. That remains a reviewed policy decision, recorded in
`decisions.md` and the refusal inventory. Nor does source-derived locality
prove the correctness of the implementation's tax meaning: the question
contract is the independent product oracle for that meaning.

## Three universes that must remain separate

### 1. Validator-local behaviour universe

A **behaviour** is an observable output slot of `validateEligibility()`: the
presence or absence, severity, field, stable code and message class of a scope
finding. Its local dependency set is every input path that can affect that
output.

A **behaviour cell** is one combination of the finite semantic partitions of
those dependencies. The denominator is the sum of the local Cartesian-product
sizes, not the Cartesian product of every eligibility input in the model.

The current source audit reports 26 field-level behaviours with a maximum
static arity of six. Using the presently reviewed partitions gives a
**provisional conservative bound of 1,464 behaviour cells**. Of these, 1,296
come from four property-question outputs, each currently attributed the same
six-input, 324-state property-presence predicate. Shared inputs mean one test
document can discharge several behaviour obligations; the current rough
deduplicated execution estimate is **468 inputs**.

Those two numbers are not yet certificates. They remain provisional until the
analyser derives the domains, emits the count and generates the witnesses
itself. Hardening may increase or decrease them, but every change must be
explained in the committed report.

### 2. Question-semantics universe

A **question cell** is:

```text
question × applicable semantic context × answer state
```

This is the right universe for detecting an inert or wrongly applicable
question. It is related to, but not identical with, validator behaviour cells:

- it includes UI visibility, requiredness, setters and persistence;
- it can include derived-state or artefact effects outside
  `validateEligibility()`;
- it excludes internal validator warnings that are not product questions; and
- it distinguishes the same question in contexts where its meaning changes.

The earlier estimate of 158 cells was a hand-built estimate of this universe.
It is not a release denominator. The implementation will calculate the exact
question-cell count from the reviewed question contracts and publish it in a
certificate.

### 3. Accepted filing-document universe

The **595,642 accepted individual submission structures** are the normalized
CT600 IRenvelope structures described in
[`filing-universe-methodology.md`](filing-universe-methodology.md). Eligibility
questions and refusal-only source states do not multiply this denominator.

The source-state/refusal certificate, locality certificate and question
certificate explain why inputs are accepted, refused or incomplete before
submission. The filing corpus proves the structure of documents that are
actually accepted. Their coverage is reported side by side, never as a single
product.

## Terminology and semantic classes

Every user-facing control that can affect saved state must have one of these
classes:

- **Fact question:** asks for a company or return fact not reliably derivable
  from existing inputs. Each answer has declared semantics.
- **Classification question:** asks the user to select among mutually
  exclusive product/tax/accounting paths. Each option maps to a declared
  acceptance, refusal or follow-up context.
- **Reconciliation question:** asks for an independently known fact that can
  also be inferred imperfectly. It must define which source is authoritative
  and what happens when the two disagree.
- **Acknowledgement:** records that the user has seen or accepted a warning. It
  is not represented as a company fact and its only valid semantic effect is
  the documented continuation gate.
- **Informational notice:** displays guidance but saves no answer and is never
  described as required.
- **Derived fact:** calculated from existing data. It is not asked as a second
  Boolean merely for convenience.

The default is to derive a fact when CTY already has authoritative inputs for
it. For example, a guarantee CIC owner distribution is derived from the legal
form, CIC status and entered distribution amount. Asking an additional
`hasOwnerDistributions` question would create a disagreement state without
adding information.

## Architecture

### A. A reviewed question-contract inventory

Add `src/testing/eligibilityQuestionContracts.ts` as an executable product
specification. It is an oracle used by tests and report generation, not a copy
of the validator implementation. Each contract will contain data equivalent
to:

```ts
interface EligibilityQuestionContract {
  id: string;
  modelPath: string;
  section: string;
  semanticClass: "fact" | "classification" | "reconciliation";
  answerDomain: readonly AnswerClass[];
  contextDomain: readonly ContextFactor[];
  applicableWhen: PredicateSpec;
  requiredWhen: PredicateSpec;
  answers: readonly {
    value: unknown;
    expected: readonly ObservableSpec[];
  }[];
  independence: IndependenceSpec;
  policyReference: string;
}
```

Predicates use a small declarative language—path equality, presence, Boolean
composition and named numeric/date boundary classes—not arbitrary callbacks.
That lets the generator enumerate and print them, and prevents hidden reads in
the specification itself.

Each answer's expected observations can include:

- accepted with no eligibility finding;
- an unanswered finding while absent;
- a precise error or warning field and stable code;
- a newly applicable follow-up question;
- a documented derived-state change;
- an emitted artefact or submission-route change; or
- an explicit acknowledgement effect.

“No observable difference” is not a valid fact-question answer specification.
If neither changing nor removing an answer can affect any declared observable,
the contract is invalid and the UI must instead use an informational notice.

The contract is independently reviewed product policy. Initially, production
UI applicability and validator logic should remain separate implementations
that are checked against it. Presentation metadata such as labels may later be
generated from the contract, but the same executable predicate must not serve
simultaneously as specification, production decision and test oracle.

### B. Independent implementation observations

The certificate compares the contract with observations from four independent
surfaces:

1. **Model inventory.** Use the TypeScript checker to verify that every
   `modelPath` exists, that its answer domain covers its declared type, and that
   optionality agrees with the missing-answer state. Unknown or unregistered
   eligibility declaration fields fail the inventory.
2. **Rendered UI.** Render every applicability context and inspect actual form
   controls by their field path. Record visibility, control type, available
   answers and error-routing target. This is runtime DOM observation, not a
   second list hand-copied from `main.ts`.
3. **Persistence.** Set each answer through the real control, serialize the
   return, reload/migrate it, and verify that the same answer and applicability
   state survive. Stale hidden answers must be cleared or explicitly declared
   harmless and ignored.
4. **Canonical validation/output.** Run `validate()`, not just
   `validateEligibility()`, and observe the exact finding multiset. Where a
   contract claims a derived-state or artefact effect, also run the relevant
   computation, preparation or route observer.

The UI inventory must also report any rendered persisted control that has no
question contract. This closes the easy loophole where a new question is added
only to the UI and therefore never enters a registry-driven test.

### C. A fail-closed static locality analyser

Harden `scripts/analyze-eligibility-locality.mjs`. Its accepted source language
must be documented in the script and tested. It must account for:

- direct and aliased property access from `input`;
- transitive local initialisers, including supported destructuring;
- finding arguments and every control predicate governing whether the finding
  is reached;
- `if`/`else`, ternaries, logical short-circuiting, `switch`, loops, `continue`
  and earlier `return`/`throw` control transfers;
- statically resolvable tuple-driven question tables; and
- supported local helper calls through interprocedural analysis, where useful.

It must throw, rather than omit or approximate downward, when it encounters:

- a dynamic finding field/code it cannot resolve;
- an unresolved computed input path;
- an input-derived object passed to an opaque helper;
- a callback, mutation or control-flow construct whose reads it cannot see;
- a tuple loop it cannot unroll; or
- an input path that the TypeScript checker cannot resolve in `ReturnInput`.

Approximation upward is allowed and identified in the report. Approximation
downward is never allowed.

Behaviour identity must be stable and preserve the possible output variants
for a field: kind, field, code/message class and absence. Grouping branches is
allowed only when their combined truth table still contains every distinct
observable result.

### D. Finite semantic domains

Add a checked domain manifest, preferably generated from TypeScript types and
source predicates with a small reviewed override table:

- optional Boolean: `undefined`, `false`, `true`;
- finite union/enum: every literal plus `undefined` when optional;
- object: absent/present, followed by the relevant member partitions;
- numeric comparison: intervals and boundary points induced by every
  comparison used by the behaviour;
- equality/nonzero check: equality and non-equality classes, retaining sign
  separately only where another predicate distinguishes it;
- date comparison: invalid/missing plus the exact boundary and open intervals
  induced by the relevant rules; and
- strings: literal/format partitions actually distinguished by the rule.

For the current eligibility validator, `grossReceipts !== 0` needs zero and
nonzero for that predicate, while performance-related interest `> 0` needs
positive and non-positive. A new predicate such as `< 0` would automatically
split the affected domain. Named representatives are stored in the report so
every abstract cell can be materialized.

If a dependency has no finite reviewed partition, generation fails. The tool
does not silently substitute a convenient sample and still call the result
exhaustive.

### E. Local cell enumeration and witness generation

For each behaviour:

1. take its statically reported dependency paths;
2. obtain the finite partition for each path;
3. enumerate their local Cartesian product;
4. materialize each cell over a canonical supported `ReturnInput` baseline;
5. run the validator and record the complete observed output for that
   behaviour; and
6. retain a many-to-many map from the concrete input to every obligation it
   covers.

Identical concrete inputs are deduplicated only after the obligation ledger is
built. Thus approximately 468 executions may cover 1,464 obligations without
changing the denominator.

Cells that conflict with the runtime schema or an explicit model invariant are
not casually dropped. They are reported as one of:

- **reachable:** a witness was generated and executed;
- **invalid-source:** deliberately malformed but accepted by the load boundary,
  therefore still an input-validation obligation;
- **unrepresentable:** impossible to construct even at the raw input boundary,
  with a machine-checked constraint and reason; or
- **unknown:** generation could not decide, which fails the certificate.

The accepted certificate requires `uncovered: []` and `unknown: []`.
Unrepresentable cells remain counted and explained unless the reviewed domain
model is changed.

No randomness is used for this exhaustive local suite. Property-based or
mutation-driven random cases may explore malformed JavaScript values and
future interactions, but they are supplemental robustness tests and never
part of the finite-coverage claim.

## Question-semantic obligations

For every question contract, generate and enforce the following obligations.

### Applicability and requiredness

- In every applicable context the control is visible and routed to the
  declared model path.
- Removing its answer produces the declared unanswered finding unless the
  contract explicitly says another blocking condition takes precedence.
- In every inapplicable context the control is absent and its missing answer
  creates no unanswered finding.
- A stale persisted answer in an inapplicable context is cleared, ignored or
  reconciled exactly as specified; it cannot silently affect preparation.

### Answer semantics

- Every answer class has at least one reachable witness.
- The observed result matches the declared findings, derived state, artefact
  effect or continuation rule.
- Every blocking question has at least one supported answer and a precise
  refused answer. Classification questions may have several different refusal
  codes.
- If context changes meaning, the full answer domain is exercised separately
  in every such context.
- For each applicable fact question, at least two answer states are
  observably distinguishable. If not, the certificate reports the question as
  **inert** even when both branches execute.

The CIC defect would fail the final rule in the share-CIC context: `true` and
`false` produced the same findings, derived state, output and route.

### Independence and reconciliation

For every persisted question, search the locality inventory and model for facts
from which its answer may already be derived. The contract must choose one of:

- **independent:** no existing source determines the answer;
- **derived:** remove the question and calculate it;
- **reconciled:** retain both sources, name the authoritative one, and emit a
  stable mismatch finding; or
- **advisory classification:** the user supplies professional judgement that
  CTY cannot derive, with copy saying so explicitly.

Generated disagreement cases test every reconciled pair. Merely writing the
same answer into two fields from one UI setter is not reconciliation; raw JSON,
migration and stale-save tests must still detect disagreement.

### UI, validation and persistence agreement

- Every contract path is rendered somewhere when applicable.
- Every rendered persisted question has exactly one contract.
- Every required contract can route its finding to a visible control or
  section.
- Every stable refusal/completeness code appears in the independent refusal
  inventory, and every question-owned refusal code is reachable from its
  declared answer.
- UI setters write the intended path and no unrelated question path.
- Save/load round trips preserve applicable answers and apply an explicit rule
  to stale inapplicable answers.

## Proving the proof machinery

The analyser and certificate generator need permanent negative controls. Add
small synthetic TypeScript fixtures or in-memory sources that make one change
at a time and assert the following:

- a dependency added directly to a finding is reported;
- a dependency introduced through multiple aliases is reported;
- a dependency in a branch, ternary, short circuit, loop or preceding early
  return is reported;
- supported tuple-question loops are unrolled exactly;
- a dynamic field, unresolved computed access or opaque helper causes a hard
  failure;
- adding a new input predicate splits the relevant finite domain;
- changing an enum type makes the domain/report stale;
- adding an unregistered UI question fails the UI inventory;
- disconnecting a UI setter fails persistence;
- deleting a validator branch creates an inert or expectation mismatch;
- changing a refusal code fails the contract/refusal-inventory comparison;
- making a question visible in one extra context fails applicability; and
- replacing an answer read with a constant fails semantic-effect testing.

These controls test the detector, not the current product examples. At least
one fixed control for every supported analyser construct runs with the ordinary
test suite. Broader mutation testing can run as a deliberate local maintenance
command, but a release does not depend on probabilistic mutation scores.

## Committed artefacts and commands

The intended end state is:

```text
scripts/
  analyze-eligibility-locality.mjs       fail-closed static analysis
  build-eligibility-certificate.mjs      domains, cells, witnesses and report

src/testing/
  eligibilityQuestionContracts.ts        reviewed independent product oracle
  eligibilityDomains.ts                  generated/reviewed finite partitions
  eligibility-locality.json              static dependency report
  eligibility-certificate.json           combined obligation certificate

src/engine/
  eligibility.locality.test.ts            report drift + analyser controls
  eligibility.exhaustive.test.ts          all local behaviour cells
  eligibility.questions.test.ts           question semantic contracts

src/ui/
  eligibility.questions.test.ts           runtime DOM and persistence inventory
```

The combined certificate should include at least:

- source and schema versions/hashes;
- accepted analyser-language version;
- every behaviour and dependency set;
- every dependency domain and representative;
- behaviour-cell denominator;
- question, context and question-cell denominators;
- concrete witness count after deduplication;
- obligation-to-witness mappings;
- finding/refusal-code inventory comparison;
- `uncovered`, `unknown`, `inert`, `unregistered` and
  `unrepresentable-without-proof` lists; and
- count changes with a machine-readable reason field.

Suggested commands:

```text
npm run eligibility:locality             regenerate static report
npm run eligibility:locality:check       fail on unsupported source or drift
npm run eligibility:certificate          regenerate domains/witness ledger
npm run eligibility:certificate:check    fail on drift or incomplete coverage
npm run eligibility:test                 execute exhaustive local + question suite
```

Generated JSON is committed; generated bulk witness inputs need not be if they
are deterministically reproducible from the certificate and canonical
baseline. Exact failure witnesses are printed and can be promoted to permanent
human-readable regressions.

## Implementation sequence and gates

### Phase 0 — normalize the eligibility dimensions and user questions (completed 2026-09-13)

1. Replace the flat `specialStatus` classification with independently
   combinable legal/regulatory status and tax-characteristic facts, including a
   distinct mutual-trading-income fact.
2. Enumerate and test the real cross-combinations required by the product
   boundary: legal entity × shares/guarantee form × relevant statuses ×
   accounting regime, without multiplying accepted document structures.
3. Redesign the accounts interaction as one plain-language positive path with
   conditional reason follow-ups, while retaining specific persisted refusal
   evidence.
4. Replace form-name-first CT600E/other-schedule wording with factual detection
   and an explicitly classified residual adviser/HMRC catch-all.
5. Review every global tax-path Boolean and document why it is a whole-return
   screen or make it conditional on the fact that gives its subject meaning.
6. Decide and document derivation/reconciliation rules for mirrored persisted
   fields, then add raw-JSON mismatch tests.

**Gate:** every independently combinable fact has a representable model state;
no supported path depends on answering synonymous confirmations; no ordinary
user must recognise a tax form or accounting acronym to understand the primary
question; and the refusal inventory still has an explicit witness for every
excluded class.

### Phase 1 — harden the static bound

1. Replace every silent “could not resolve” path with an explicit failure.
2. Add TypeScript type/path validation.
3. account for the complete accepted control-flow subset;
4. give output variants stable identities; and
5. add the synthetic analyser controls.

**Gate:** all current findings are inventoried, every unsupported synthetic
construct fails, every supported dependency mutation expands the report, and
the committed report is current.

### Phase 2 — derive finite domains and the exact locality count

1. Extract optional Boolean and union domains from `ReturnInput`;
2. derive predicate partitions from comparisons;
3. add reviewed representatives and overrides;
4. calculate every local product and the exact total; and
5. explain the difference from the provisional 1,464/468 figures.

**Gate:** the command itself prints a finite denominator, every dependency has
a domain, and no manual spreadsheet or mental arithmetic is needed.

### Phase 3 — build the question contract

1. Inventory every eligibility, tax-path and conditional property question;
2. classify each control using the semantic classes above;
3. specify applicability, requiredness, every answer and its expected effect;
4. document independence/reconciliation decisions; and
5. link each policy-bearing question to `decisions.md`, HMRC guidance or the
   product boundary record.

**Gate:** the contract has no unknown question, answer, context or policy
reference, and informational notices are not persisted as facts.

### Phase 4 — observe UI, persistence and validation independently

1. Enumerate contract contexts;
2. render the actual UI and inventory controls;
3. exercise actual setters and save/load migration;
4. run the canonical `validate()` and relevant output observers; and
5. compare all four surfaces to the contract.

**Gate:** there are no missing, extra, misrouted, stale or semantically inert
questions.

### Phase 5 — generate exhaustive witnesses and the certificate

1. Enumerate validator behaviour cells and question cells;
2. materialize from the canonical supported baseline;
3. classify reachability explicitly;
4. deduplicate executions without deduplicating obligations;
5. execute and write the certificate; and
6. add readable diagnostics that identify a failed cell by factors and exact
   input patch.

**Gate:** `uncovered`, `unknown`, `inert` and `unregistered` are empty, and
every allowed unrepresentable cell has a reviewed machine-checked reason.

### Phase 6 — integrate with release evidence

1. Cross-check question-owned codes against the source-state/refusal
   certificate;
2. document the final denominators and their non-multiplication in
   `filing-universe-methodology.md`;
3. record the final architecture and semantic classifications in
   `decisions.md`;
4. add the fast checks to the ordinary test command; and
5. add the full eligibility certificate command to the local release checklist.

**Gate:** a release report can state independently:

```text
eligibility behaviour cells: covered / denominator
question-semantic cells: covered / denominator
source/refusal obligations: covered / denominator
accepted submission structures: externally validated / 595642
valued submission witnesses: validated / planned profile count
```

No line is inferred from another.

## Execution policy

The following should run on ordinary commits if benchmarking confirms they
remain cheap:

- fail-closed AST analysis and committed-report drift;
- analyser negative controls;
- question-contract/schema inventory;
- fixed UI/validator/persistence agreement tests; and
- the deduplicated local eligibility witnesses (currently expected to be only
  hundreds of inputs).

The exact threshold is set from a measured run, not assumed. If the exhaustive
eligibility suite becomes materially expensive, its complete run remains a
local release gate while a fixed deterministic subset runs normally.

The 595,642-document external filing-oracle pass and the multi-million-document
valued filing layer remain deliberate **local** release work. They are not
added to automatic GitHub Actions. No random seed is used as a substitute for
either eligibility exhaustiveness or document-structure exhaustiveness.

## Change discipline

Regenerate and review the locality and question certificates whenever any of
the following changes:

- `ReturnInput` or its schema version/migration;
- a scope, refusal or warning rule;
- a question, option, applicability condition or UI route;
- a supported/refused product boundary;
- a derived fact used instead of a question;
- an emitted artefact or filing route claimed as a question effect; or
- the canonical supported baseline.

Normal checks must fail on stale reports. A count change is neither inherently
good nor bad, but it requires a reviewable explanation: new policy state, a
newly discovered dependency, a refined semantic partition, removed redundant
question, or proved factorization. Counts must never be edited directly to
make a gate pass.

## Completion criteria

This TODO item is complete only when:

- the static analyser is fail-closed for its documented source language;
- its soundness controls pass;
- the exact finite locality denominator is generated rather than estimated;
- every question has a reviewed contract and independent UI/model/validator
  observations;
- every independently combinable eligibility fact can coexist in the model,
  with mutual-trading income separated from legal/regulatory status;
- the primary UI questions are plain-language and neither duplicate one another
  nor require the user to recognise CT600 supplementary-page names;
- all applicable answer/context cells have witnesses;
- the certificate reports no unknown, uncovered, inert or unregistered item;
- refusal codes reconcile with the source-state/refusal certificate;
- the ordinary and local-release commands are documented and timed; and
- the final counts, decisions and relationship to the filing corpus are
  recorded in the repository.
