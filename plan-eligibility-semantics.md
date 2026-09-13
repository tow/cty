# Eligibility locality and question semantics — verification plan

## Purpose

This plan closes `TODO.md` item 15. It defines how CTY proves, in the
ordinary test command, that:

1. every question shown to a user is applicable, required and meaningful in
   every context where it appears, and has no effect where it does not;
2. the UI, saved model and canonical validator agree; and
3. those properties stay true as questions, answers and scope rules change —
   a new or altered question cannot escape the check, and the check itself is
   proved to still detect the failures it exists for.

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
redundant or expert-only questions. Phase 0 fixed the model and wording before
anything was certified.

**Phase 0 completed 2026-09-13 (schema 10, `decisions.md` D12).** All five
findings above are resolved without moving the product boundary. The static
report now has 33 field-level behaviours (24 question behaviours plus nine
removed-schema-9-field refusals), maximum arity six. The analyser also stopped
silently skipping two constructs that Phase 1 lists: an unresolvable finding
field and an `as const` table with a non-literal cell now fail the audit, with
synthetic negative controls. The 1,464/468 figures below were computed for
schema 9 and no longer apply; the chosen implementation below does not
depend on them.

## Chosen implementation (decided 2026-09-13)

The 2026-09-07 draft of this plan specified exhaustive machinery: finite
domain derivation for every validator dependency, a generated witness for
every local behaviour cell, and a combined certificate with exact
denominators. After Phase 0 the eligibility surface is small (24 question
behaviours, mostly unary or binary), and that machinery would add a
completeness number without catching any failure class the checks below miss,
at roughly three times the build cost and a recurring regeneration cost on
every scope change. It is deferred, not rejected: add it only if the checks
below are shown to miss a real defect. `decisions.md` D13 records the choice.

The defect this plan exists for is a **question whose answer does not do what
the product claims** — required but inert, shown where it does not apply, or
still acting after it has been hidden. The method is deliberately simple: flip
each answer and look at what changes.

### What is a question

A **question** is any control on the return-input steps (Eligibility to
Balance sheet) that stores a finite answer in `ReturnInput`: every select and
every checkbox, including section toggles such as "the company lent money to a
director". Figures (money, dates, text) are not questions; they are covered by
the engine, filing and iXBRL corpora. Controls that never write to
`ReturnInput` — submission declarations, the Test-in-Live toggle, Companies
House walk ticks — are declared as non-return controls, and the test proves
toggling them leaves the return unchanged.

### The question contract

`src/testing/questionContracts.ts` is the reviewed product oracle. Each
contract states, for one question: its model path (also the control's
`data-field-control` key), step and control kind; `shownWhen`, a declarative
predicate (path equality, presence, non-zero, Boolean composition and a few
named derived facts such as "long period" or "trading loss"); whether it is
required when shown; every answer with its UI value, the model write it makes
and its declared effect (accepted, refuses a named code, warns, reveals named
follow-ups, opens its section, or changes the filed documents); and the
`decisions.md` entry that justifies it. A section toggle is simply a question
whose stored answer is the presence of its section.

### The context grid

`src/testing/questionContexts.ts` is the full product of the dimensions along
which a question's meaning can change: legal entity supported or refused,
shares or guarantee, ordinary or CIC, ordinary or long period, property income
zero or present, loans to participators absent or present, profit, loss, loss
with other income or loss carried back, and simple micro-entity accounts or
not — 768 contexts. Add a dimension when the product gains one.

### The four rules

Everything is judged on **what a user can observe**: the findings, the
questions and sections on screen, and the documents that would be filed.

1. **Shown.** In every grid context, the rendered form shows exactly the
   questions whose `shownWhen` holds, with exactly the contracted options, and
   opening a section shows its inputs.
2. **Meaning.** Wherever a question is shown and the return could otherwise be
   filed (its only errors are on that question or the facts that bring it on
   screen), any two answers change something observable, in the way the
   contract declares; a required question left unanswered is refused; and the
   refusal codes observed on the question are exactly those declared.
3. **No hidden effect.** Wherever a question is not shown, a stored answer
   changes nothing observable and nothing is required of it. (Filed documents
   are compared only where the return is fileable.)
4. **Honest controls.** Written through the real control, each answer stores
   exactly its contracted value (figures the form recalculates, such as the
   derived reserve, are not answers) and survives save and load; and in every
   grid context each stored state behaves like the answer its control
   displays.

Rules 2 and 3 run on the model (`src/testing/questionContracts.test.ts`);
rules 1 and 4 need the rendered form (`src/ui/questions.test.ts`). Together
they take about half a minute.

### Why they cannot be bypassed

- **Closed inventory.** The question set is discovered, not listed by hand:
  every control rendered on the return-input steps across the grid, every
  select or checkbox creation site in `main.ts` (a static scan, which also
  proves the declared non-return controls never touch the return), every
  finite-answer field of `ReturnInput` (TypeScript checker), and every finding
  in the eligibility locality report. Each must map to exactly one contract or
  a declared non-question with a reason. Answer sets must equal the field's
  type, and every policy reference must exist in `decisions.md`.
- **Planted defects.** For each rule a mutant reproduces its failure — an
  answer read replaced by a constant, an undeclared refusal, an unanswered
  question not refused, a hidden answer that still changes findings, a
  question required where hidden, a question rendered where it should not be,
  a disconnected setter, a stored state unlike its display — plus a keyed
  control with no contract, a type member with no answer and a missing policy
  reference. If a change weakens a rule, its mutant stops being detected.
- **Fail-closed static analysis.** `scripts/analyze-eligibility-locality.mjs`
  fails on any construct it cannot account for (dynamic finding fields,
  non-literal question tables, opaque helpers, `switch`, early exits,
  non-table loops, callbacks, writes to input, paths not in `ReturnInput`),
  each with a synthetic negative control; its committed report must be current.

**Residual risk.** Changing a question and its contract together in the same
wrong direction passes every rule: that is a policy error, not drift. The
guard is the policy reference — a product-meaning change leaves a reviewable
written decision.

### Committed artefacts

```text
scripts/analyze-eligibility-locality.mjs   fail-closed static analysis + controls
src/testing/eligibility-locality.json      committed static report
src/testing/questionContracts.ts           per-question product oracle
src/testing/questionContexts.ts            the context grid
src/testing/questionChecks.ts              the four rules as pure functions
src/testing/questionInventory.ts           discovered inventory and non-questions
src/testing/questionContracts.test.ts      rules 2 and 3, domains, policy
src/testing/questionMutations.test.ts      planted defects for rules 2 and 3
src/ui/questions.test.ts                   rules 1 and 4, inventory, their planted defects
```

### Change discipline

Adding, removing or changing a question, an answer, where it is shown or a
refusal code requires the contract change in the same commit — the inventory
makes that unavoidable. A change of product meaning also needs its
`decisions.md` entry. A failure is fixed in the product or the contract, never
by adding an exception to the four rules; a case that genuinely does not fit
them is a decision to raise, not a patch.

### Relationship to the filing universe

Question checks are input semantics. They never multiply the 595,642 accepted
submission structures: eligibility answers do not change accepted documents,
and the refusal certificate in `filing-universe-report.json` remains the
separate record of refused classes.

## Completion criteria

Completed 2026-09-13: the four rules and their guards run in `npm test`, every
planted defect is detected, the checks report no violations, and the defects
they found are fixed and recorded in `decisions.md` D13.
