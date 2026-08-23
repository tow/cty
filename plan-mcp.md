# CTY — MCP server and `.mcpb` bundle (work sketch)

The agent interface decided in `decisions.md` D2, possibly grown into
the paid tier sketched in D4 (D4 is undecided): an MCP server over the
preparation pipeline,
distributed as a `.mcpb` bundle that a Claude Desktop user installs by
double-clicking. The agent interviews, transcribes and proposes; the
engine validates; the human reviews and files in the app.

Two layers, one server. **Part 1** is the transcription server from D2 —
figures the user already has, into the validated draft. **Part 2** is the
accountant-in-a-box from D4 — the pre-work that produces those figures
from a bank export and a pile of questions. Part 1 is a prerequisite of
Part 2 and its tools remain the only route into the draft.

**Status (2026-08-24): Part 1 carries an implementation plan for the
infra milestone only — the `.mcpb` pipeline end-to-end with a bare
minimum of tools; the full tool surface remains a sketch. Part 2 is
undecided — see its banner.**

## The constraint that shapes Part 2: we ship no intelligence

Everything CTY provides arrives over MCP primitives — **tools, prompts,
resources, elicitation** — and is deterministic code or authored text.
The model is the user's own, supplied by the host (D4: bring your own
Claude). We never bundle, call, or depend on a model of ours; the server
must be fully functional against any MCP host, with quality degrading
only in the conversation, never in the figures. Concretely, the split
is:

- **The host's model does:** reading (a receipt photo or invoice PDF
  pasted in-chat is read by the host's own multimodality — we ship
  nothing for it), judgment proposals (what category, capital or
  revenue), and the conversation itself.
- **Our tools do:** parsing, grouping, arithmetic, state, validation,
  provenance. Anything that must be *right* is code.
- **Our prompts do:** the methodology. The interview script — what to
  ask, in what order, what never to guess — is authored, versioned text
  shipped as MCP prompts. This is the accountant's skill made product;
  it is copy, not weights.
- **Elicitation does:** the facts the model must not even mediate. An
  elicitation request goes server → host UI → user and the answer comes
  back verbatim, untouched by the model. Reserved for load-bearing
  source facts (see the figures rule below).
- **Sampling we do not use.** MCP sampling (server borrows the host's
  model) is unevenly supported and nothing in the design may depend on
  the server initiating inference.

---

# Part 1 — the transcription server (D2)

## Why this is cheap

The layering rule already did the hard part. `src/prepare.ts` and
everything under it — engine, refusals, iXBRL generators, CT600, GovTalk
envelope, IRmark — imports zero Tauri, zero DOM, zero network: the whole
pipeline runs in plain Node today (it's how the tests run). Even the
Companies House lookup (`src/ch/lookup.ts`) is pure — it evaluates a page
someone else fetched. And `return.json` is already the app's save format,
which makes it the natural handoff artifact: the MCP server's output *is*
a file the app opens.

So the new work is a thin server over an existing pure core, plus
packaging, plus a small piece of app-side UX.

## Implementation plan — the infra milestone

Goal: prove the whole `.mcpb` pipeline — TypeScript server → single-file
bundle → packed, signed `.mcpb` → double-click install in Claude
Desktop → working tool call against the real engine — with the smallest
tool surface that exercises it. Ergonomics, draft lifecycle, and the
full surface below are explicitly not this milestone.

**Grounding (verified against the code, 2026-08-24):** `prepare()`
(`src/prepare.ts`), `validate()` (`src/engine/refusals.ts`), `compute()`
(`src/engine/compute.ts`) and `evaluateChPage()` (`src/ch/lookup.ts`)
are all pure exports with no Tauri/DOM/network imports; the package is
ESM (`"type": "module"`) with zero runtime deps outside `@tauri-apps/*`
(which the server never touches); the app already has an "Open…" path
reading schema-versioned `return.json` (`loadReturn()` in
`src/ui/main.ts`), so nothing app-side blocks this milestone.

### Minimal tool surface (this milestone only)

Two tools, both stateless and in-process — no files, no network, no
draft lifecycle:

| Tool | Does | Exercises |
|---|---|---|
| `describe_inputs` | Serves the input-model schema with the CATO category descriptions, as interviewing guidance | Static content shipping; the model can start a real interview |
| `check_return` | Takes a complete `ReturnInput` inline; runs `validate()` and `compute()`; returns findings verbatim plus the computation with every intermediate figure | The engine inside the bundle — the actual infra risk |

Tool descriptions carry the D2 guardrails from day one (never estimate —
ask; report every finding). `check_return` is genuinely useful on its
own: "here are my figures, what's wrong and what's the tax" is a real
question, answered by the real engine, with nothing written anywhere.

### Work items

1. **Server skeleton.** `src/mcp/server.ts` on
   `@modelcontextprotocol/sdk` (new devDep, plus `zod` for tool input
   schemas), stdio transport, the two tools above. `describe_inputs`
   content lives in `src/mcp/guidance.ts` with a parity test asserting
   it mentions every `ReturnInput` field, so it can't drift from
   `src/model/types.ts`.
2. **Bundle build.** `esbuild` (new devDep) → single
   `dist/mcpb/server.js`, platform node, ESM. Verify the Node version
   Claude Desktop's bundled runtime provides and set the esbuild target
   to match — do this first, it's the one unknown that could bite.
3. **Manifest and pack.** `mcpb/manifest.json` — name, version,
   description, `server.type: node`, entry point. No `user_config` yet
   (nothing to configure with no file state). `build:mcpb` npm script:
   esbuild, then `npx @anthropic-ai/mcpb pack`.
4. **Signing.** `mcpb sign` accepts only a local PEM certificate and
   key with the Code Signing EKU — no hardware tokens, no cloud KMS,
   no timestamping. That rules out every publicly trusted route: Azure
   Artifact Signing's keys never leave Microsoft's HSM (and its ~3-day
   certs would need the timestamping mcpb lacks), and since the 2023
   CA/B Forum rules, traditional CAs (Certum, Sectigo, …) may not ship
   exportable keys either. Sign with **our own long-lived key**
   (`--self-signed`, or a leaf off a private CA), fingerprint published
   on the download page — but know what it currently buys
   (surveyed 2026-08-24): almost nobody signs (Microsoft signs their
   bundles by bypassing the CLI entirely via ESRP's generic PKCS#7
   signing), **`mcpb verify` is broken upstream** (node-forge's
   `p7.verify` is unimplemented; signed bundles report as unsigned —
   StackQL greps for the `MCPB_SIG_END` trailer instead), and Claude
   Desktop neither shows nor requires signatures on manual installs.
   So signing is cheap forward-compatibility for when the tooling
   matures, not a trust anchor a user can act on today. **The working
   anchor is SHA-256 checksums on the single official download page**;
   the stronger channel later is Anthropic's curated extension
   directory (a submission decision, not a certificate). Independent
   of the Windows app-signing choice (Azure remains fine there). Ship
   the `.mcpb` from the same GitHub releases page as the app, under
   the same "download only from here" warning.
5. **Test ladder.** In-process tool tests against the existing engine
   fixtures (vitest, like everything else); a manual pass in MCP
   Inspector; then the acceptance test — clean machine, double-click
   install, ask Claude to check the TPVS fixture figures, and the
   findings that come back are the engine's, verbatim.

Sequencing: 2's runtime-version check first (an afternoon), then 1, then
3–5 in order. No Rust changes, no app changes, no schema changes.

### Deferred — the rest of Part 1, unplanned

Everything else in the sketch below waits for a later milestone: the
draft-file lifecycle (`start_return`/`set_inputs`/`save_for_filing` and
its merge semantics), `check_company` (network from the server, CH
fetch), `preview_return`, the app-side provenance marker and review
banner, and `user_config` for a drafts directory. The handoff story is
the point of that milestone; this one is the pipe.

## Eventual tool surface (sketch — not this milestone)

Stateless server over a draft file on disk; every mutating tool returns
the engine's current findings so the model can't outrun validation.

| Tool | Does | Returns |
|---|---|---|
| `start_return` | Creates a draft in the drafts directory | Draft path, input checklist |
| `describe_inputs` | Serves the input-model schema with the CATO category descriptions (including the per-category disallowable split), so the model interviews in the right vocabulary | Schema + guidance |
| `set_inputs` | Partial update of the draft, validated against the schema | Accepted values + validation findings |
| `check_company` | Runs the Companies House public-register cross-checks (server fetches the public page, `src/ch/lookup.ts` evaluates it) | Register findings |
| `run_checks` | Full refusals/plausibility pass over the draft | Errors and warnings, verbatim |
| `get_computation` | The tax computation with every intermediate figure | The working |
| `preview_return` | Human-readable rendering of boxes and accounts | Text summary for the user to eyeball in-chat |
| `save_for_filing` | Writes final `return.json`, instructs the human to open it in CTY, review, and file | Path + handoff instructions |

**Deliberately absent:** any submit tool, anything touching credentials,
anything that talks to HMRC. That boundary is D2's rule 1 and is not a
v-next candidate — it's permanent.

Tool descriptions carry the guardrails (D2 rule 3): never estimate or
invent figures — ask the user for the source number; report every check
finding; the user, not the model, decides disallowable splits.

## Full Part 1 work items (sketch — the follow-on milestone)

The original sketch breakdown, kept for the milestone that follows the
infra one. The infra milestone above carves out its slice of items 2, 4
and 5; what remains here is dominated by items 1 and 3 — the draft
lifecycle and the app handoff.

1. **Headless core entry point.** A `src/mcp/core.ts` that wraps the
   existing pipeline behind the draft-file lifecycle: load/validate/
   compute/render/save. Mostly re-exporting what tests already use.
   Smallest item.
2. **The server.** `src/mcp/server.ts` on `@modelcontextprotocol/sdk`,
   stdio transport, the tools above. The interesting work is ergonomics,
   not plumbing: findings phrased so a model relays them faithfully, the
   schema tool written as an interviewing guide. This is where the time
   goes.
3. **App-side handoff.** CTY opens a `return.json` the server saved (the
   format already exists; confirm the app has an open/import path and add
   one if it's save-only). Plus a provenance marker in the draft and a
   review-screen banner — "prepared with assistance; check every figure" —
   so an agent-prepared return gets, if anything, *more* scrutiny at
   review.
4. **Bundle.** esbuild the server to a single `dist/mcpb/server.js`
   (the core has zero runtime deps, so the bundle stays tiny; SDK gets
   bundled in). `mcpb/manifest.json` — name, version, `server.type: node`
   with the entry point (Claude Desktop supplies its own Node runtime),
   `user_config` for the drafts directory (defaulting sensibly). Pack via
   `npx @anthropic-ai/mcpb pack`; a `build:mcpb` npm script; ship the
   `.mcpb` from the same GitHub releases page as the app, with the same
   "download only from here" warning — the phishing-template concern
   applies to the bundle too.
5. **Test ladder.** Unit tests calling tools in-process against the
   existing engine fixtures; a golden path test — scripted tool sequence →
   `return.json` → byte-identical prepared output to the same figures
   entered directly; manual pass in MCP Inspector; then a live session in
   Claude Desktop against the TPVS fixture data.
6. **Docs.** A short user-facing page: what the assistant can and cannot
   do (it cannot file), install steps, and the handoff ("when it says
   open CTY, that's where you take over").

Sequencing: 1–2 stand alone and are testable without the app; 3 is
independent; 4–6 close it out. No Rust changes anywhere.

---

# Part 2 — the accountant-in-a-box layer (D4)

**Status: UNDECIDED — needs much more thought.** D4 itself is marked
undecided in `decisions.md`; this whole layer is a candidate shape
written down so the design questions are visible, not a plan of record.
Do not build from this section. Part 1 is unaffected.

The pre-work an accountant does before anyone types figures into a
form: sort the year's bank activity into the form's bookkeeping
categories, ask the questions that need a human answer, reconstruct
the awkward ledgers, and hand over totals with their working attached.
It ends where Part 1 begins — `derive_inputs` feeds the same
`set_inputs` surface, so nothing reaches the draft except through the
engine's validation.

*(An earlier revision of this plan put document ingestion out of scope;
D4 reverses that for bank exports. Receipts and invoices stay out — the
host model reads those in-chat natively, and our surface accepts only
the resulting facts through tools.)*

## State: the working papers file

Part 2's state is `workpapers.json`, a working file next to the draft —
the transaction ledger with stable line IDs, every categorisation with
its provenance (which lines, proposed by whom, confirmed how), every
elicited answer, every open flag. It is saved to disk on the user's
machine like everything else, and it is the audit trail: when the
review screen shows "Repairs and maintenance £1,431", the working
papers say which eleven transactions made it and who decided. It also
makes the interview resumable — a shoebox is rarely finished in one
sitting.

## The figures rule

Every fact that changes the return arrives by exactly one of two
routes, both recorded in the working papers:

1. **A validated tool call** — for the model's judgment *proposals*
   (this group of lines is "office costs"). The engine validates the
   category and the arithmetic; the proposal is marked model-proposed
   and surfaces for scrutiny at the app's review wall.
2. **Elicitation** — for source facts the model must not mediate:
   opening balances (bank, DLA, P&L reserve), dividends declared and
   their dates, cash and non-bank items, the director's identity,
   allowability decisions on flagged lines, CSV column mapping when
   detection is ambiguous. The answer travels host UI → server
   verbatim.

Elicitation is deliberately rationed — a dialog per bank line would be
unusable. The budget: bulk categorisation flows through route 1 and is
caught by the review wall; elicitation is reserved for the short list
above, where a transcription error by the model would be invisible
until it's a wrong return.

## Tool surface (sketch)

| Tool | Does | Returns |
|---|---|---|
| `import_statement` | Parses a bank CSV (OFX later): stable line IDs, dedup across re-imports and accounts; elicits column mapping when detection is ambiguous; refuses unparseable files with a clear message | Line count, period covered, anomalies (gaps, duplicates) |
| `list_groups` | Deterministic clustering — by counterparty and direction — so the interview runs per-merchant, not per-line | Groups with samples and totals |
| `categorise` | Records the model's proposal (group or lines → category, with its stated rationale), validated against the schema | Acceptance + any findings |
| `list_unresolved` | The completion driver: uncategorised lines, unanswered flags, missing elicited facts. The interview is not done until this is empty — nothing is silently dropped | The worklist |
| `raise_flags` | Runs the deterministic tripwires (below); each flag becomes a question routed per the figures rule | Open flags |
| `answer_flag` | Records the resolution of a flag — via elicitation where the figures rule requires it | Updated flag state |
| `build_dla` | Reconstructs the director's loan account from tagged lines plus the elicited opening balance; computes the overdrawn profile across the period | DLA ledger, s455 exposure → feeds the CT600A logic |
| `derive_inputs` | Category totals + adjustments (AIA items, use-of-home, mileage, disallowables) → Part 1's `set_inputs`, through full validation | Engine findings, verbatim |
| `get_workpapers` | The provenance report: every derived figure → the lines and answers that made it | The working, human-readable |

**The tripwires** (deterministic rules, no inference): transfers
matching the director's name or marked as transfers; round-sum
payments out; purchases above a capital threshold; payments to HMRC
and Companies House (never expenses of the trade in the wrong place);
dividend-sized regular payments; negative running cash; counterparties
suggesting mixed use (phone, travel, subsistence). Each is a question,
not a verdict — the rule flags, a human answers.

**Deliberately absent, unchanged from Part 1:** submission, credentials,
anything that talks to HMRC.

## Prompts: the methodology as shipped copy

An MCP prompt is a user-invocable template — in Claude Desktop, the
user picks it and the interview starts. This is where the product's
actual substance lives, as authored text:

- **`prepare-return`** — the master script: establish the company and
  period (Part 1's `check_company` early), import statements, sweep the
  groups largest-first, raise and clear the flags, elicit the source
  facts, drive `list_unresolved` to empty, derive, then hand off to the
  app. Carries the D2 guardrails verbatim: never estimate — ask; report
  every finding; the user decides disallowables.
- Possibly one or two narrower entries (`categorise-statement` for a
  mid-year tidy-up) — resist more; each prompt is copy to maintain.

Prompt text is versioned product surface and gets the same review as
user-facing copy elsewhere.

## Licensing (D4 mechanics)

The bundle's `user_config` includes the licence key field (host stores
it in the OS keychain). At startup the server verifies the signed
payload — tax year + expiry — offline against an embedded public key.
No key or expired key: Part 2 tools return one clear message with the
purchase link; nothing phones home, nothing of ours is a dependency at
runtime. Part 1 tools and their free-tier status are unaffected by
licence state only insofar as D4 defines the whole agent as the paid
tier — the split, if any, is a build/packaging decision to make when
the tier ships, not logic to design now.

## Work items

1. **Spike: elicitation support in Claude Desktop.** The figures rule
   leans on elicitation; host support varies and must be verified
   first, in a live session against a toy server. If absent or poor:
   the fallback is route-1-with-echo (`answer_flag` requires the
   user's literal words, the prompt instructs the model to relay
   questions verbatim), which is weaker — the model mediates — but the
   review wall still holds. Both channels write the same working-papers
   fact store, so the upgrade path is clean. **This spike gates the
   design; do it before anything else in Part 2.**
2. **Working papers store.** `src/mcp/workpapers.ts` — ledger, groups,
   facts, flags, provenance; pure, tested like the engine.
3. **Statement import.** CSV parser + column detection + dedup;
   fixture files from the real banks the audience uses (Starling,
   Monzo, Tide, the big four's CSV exports). Refusal messages for the
   unparseable.
4. **Tripwires and flags.** The rule set, as data where possible;
   every rule carries its question text.
5. **DLA reconstruction.** The ledger arithmetic feeding CT600A; test
   table from the s455 cases already in the engine.
6. **`derive_inputs` and the adjustments.** AIA, use-of-home flat
   rate, mileage, per-category disallowables — each deterministic once
   its facts are elicited; all through Part 1's validation.
7. **The prompts.** The `prepare-return` methodology — drafted, then
   rehearsed against the golden sessions until a competent model
   completes the interview without inventing anything.
8. **Licence check.** Key verification, `user_config` field, the
   unlicensed message. Small.
9. **Golden sessions.** Synthetic year fixtures — a bank CSV plus a
   scripted set of elicited answers → working papers → inputs →
   `return.json` byte-identical to the same figures entered directly.
   One clean year; one with an overdrawn DLA; one with a capital
   purchase and mixed-use lines. These are Part 2's equivalent of the
   engine's fixture suite and double as the rehearsal ground for item 7.

Sequencing: 1 first and alone. 2–5 are pure-code and parallelizable;
6 needs 2; 7 and 9 grow together; 8 anywhere. Part 1 must exist first
(its tools are the only route into the draft).

---

## Out of scope (both parts)

- A hosted/remote MCP connector (the ChatGPT route) — separate decision,
  recorded in D2 as such.
- Receipt and invoice reading — the host model does this natively
  in-chat; our surface accepts the resulting facts through tools, and we
  ship no OCR and no document pipeline.
- Year-round bookkeeping — this is the annual ritual, backward-looking
  by design; FreeAgent's territory is not ours.
- MCP sampling, or any server-initiated inference.
- Exposing submission in any form.
