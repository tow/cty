# CTY — project plan

A free, open-source desktop app that lets a UK micro-company prepare and submit its Corporation Tax return (CT600) with iXBRL accounts and computations directly to HMRC, using the user's own Government Gateway credentials. No server ever sees the user's figures or credentials.

**Working principle:** you are distributing software, not operating a filing service. Everything runs on the user's machine; your only server-side asset is a static download page.

---

## 1. Scope (v1)

Deliberately narrow — this is what CATO covered and what keeps the tax logic tractable.

**In scope:**
- UK-registered private companies limited by shares or guarantee, including
  CICs, that qualify for and choose the Companies Act micro-entity regime and
  report under FRS 105 (2 of: turnover ≤ £1m, balance sheet ≤ £500k, ≤ 10 employees)
- Single trade, 12-month accounting period (plus the long-first-period case as a stretch goal, since nearly every new company hits it)
- Core CT600 (version 3) boxes: trading profits, capital allowances (AIA / main pool WDA), losses brought forward and used, marginal relief for the 19%/25% bands, standard payment computation
- **The CATO-parity cases** (added per `decisions.md` D3/D5/D8): close-company loans to participators (CT600A / s455), trading-loss relief against the same period and carried back to the previous one (s37), qualifying charitable and grassroots sport donations, gross UK property income up to £5,200 with expenses no greater than income alongside the trade, and CT600J disclosure of 1–10 eight-digit Scheme Reference Numbers (SRNs) or Promoter Reference Numbers (PRNs)
- iXBRL micro-entity accounts (full members' set: P&L, balance sheet, minimal notes) and iXBRL computations
- Submission to HMRC live endpoint, with Test-in-Live rehearsal

**Out of scope for v1 (reject with a clear message):**
- Unsupported legal forms and specially taxed bodies; charities/SORP, CASCs,
  members' clubs, mutual concerns, investment companies, commercial-property
  management companies, insurers, credit unions and other specialist regimes
- FRS 102, audited, group/consolidated, dormant and other accounts paths; groups,
  associated companies beyond a simple count, R&D claims, capital gains,
  property income businesses, multiple trades, non-standard periods beyond the split-period case
- **Property income beyond CATO's own line** (added per `decisions.md` D5): a company whose only activity is letting is out of scope permanently, as are property losses, overseas property and non-resident landlords. The in-scope case is implemented as specified in `plan-property-income.md` §8
- Loans to participators in a long (>12 month) period of account — the loans would need allocating between the two returns
- CT600J in a long (>12 month) period of account — the whole-period rows do not establish which of the two returns each reference belongs on; CTY refuses instead of duplicating or inferring an allocation
- Special-rate-pool (6%) assets — integral features turn up even in micro companies and AIA doesn't always cover history; refuse rather than compute wrongly
- Amended returns — v1 files originals only; refuse with a message pointing at HMRC's amendment routes
- ~~Companies House filing~~ **Pulled into scope as v1.1** — one data entry, two filings; re-keying the same accounts into WebFiling is the chore CATO existed to kill. CICs are routed to the separate CIC accounts/package service and must add CIC34 because WebFiling cannot accept CIC accounts. Ships after the HMRC path is proven live. Full plan: `plan-v1.1-companies-house.md` (route decision: CH's package-accounts service, not the legacy XML Gateway — the user files a software-prepared iXBRL package with credentials they already have; no presenter account, no CH transport in the app until CH's API opens to software)

The refusal messages matter: the tool must know what it can't do and say so, rather than let an unusual case through with wrong numbers.

The canonical boundary is positive: a UK private shares/guarantee company,
FRS 105 micro-entity accounts, ordinary-company tax rules, one UK trade and only
the ancillary paths CTY explicitly implements. Schema v10 asks those dimensions
orthogonally at the start and persists the answers. Missing declarations in new
or migrated saves block preparation in the TypeScript validator; valid excluded
cases are named as outside CTY's current scope, never described as invalid.

**Changeable scope sources checked 7 September 2026:** [HMRC's Company Tax
Return guide](https://www.gov.uk/guidance/the-company-tax-return-guide) and
[supplementary-page inventory](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm93140);
[Companies House accounts, micro-entity and CIC guidance](https://www.gov.uk/government/publications/life-of-a-company-annual-requirements/life-of-a-company-part-1-accounts);
[FRC FRS 105](https://www.frc.org.uk/library/standards-codes-policy/accounting-and-reporting/uk-accounting-standards/frs-105/);
[HMRC's CIC tax treatment](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm40145);
and the [CIC Regulator's guidance](https://www.gov.uk/government/publications/community-interest-companies-how-to-form-a-cic/community-interest-companies-guidance-chapters).
Decision rationale and the artefact-based CIC correction are D10–D11.

## 2. Architecture

One deliverable: a **desktop app**, built with [Tauri](https://tauri.app) — the Rust equivalent of Electron, but producing small native binaries: the UI is ordinary web tech (TypeScript/HTML) rendered in the OS's built-in webview, and the app core is a compiled Rust binary. One codebase, one download, builds for **macOS and Windows at minimum** (Linux comes nearly free).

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
│  Saved to disk: return.json, submission.xml,      │
│                 response.xml (evidence bundle)    │
└───────────────────────────────────────────────────┘
```

The layering rule: **everything that thinks lives in the TypeScript UI layer** — tax engine, document generation, GovTalk packaging, IRmark (the IRmark hashes only the GovTalk `Body`; credentials sit in `Header/SenderDetails`, outside the hash, so the UI layer can produce the byte-final submission before credentials exist). The Rust core stays thin and auditable: prompt for Gateway credentials at submit time, inject them into the envelope header, do the HTTPS submit/poll cycle, write files. Credentials live in memory only, for seconds, and are never written anywhere. The UI-layer logic keeps zero Tauri dependencies, so the entire preparation pipeline — engine, documents, envelope — runs headless under test.

**Outputs are saved faithfully** — v1 is one-shot (no year-2 prefill), so the evidence bundle on disk is the contract with the future: `return.json` (all inputs and every computed figure, including closing pool balances and losses carried forward — everything needed to prepare next year by hand), `submission.xml` (the byte-final signed file, independently verifiable), and `response.xml` (HMRC's acceptance or rejection).

**Alternatives rejected:** a hosted filing service or relay proxy — credentials and figures would transit your infrastructure, which is the exact liability this design exists to avoid (and the browser can't POST to the Transaction Engine anyway: no CORS headers). A website + separate CLI submitter — strongest possible credential isolation, but a two-artifact workflow is too hostile for the non-technical directors this is for.

## 3. Component breakdown

### 3.0 Input model

The canonical input document — one versioned JSON schema that drives the guided form, the tax engine's signature, both iXBRL templates, and the refusal logic. It is also the save format (`return.json`). The categories borrow directly from what CATO asked for, which is battle-tested against exactly this audience:

- **Company and scope (schema v10):** name, registration number, UTR,
  accounting-period dates, associated-company count, director name, average
  employees, legal form and ordinary/CIC status, plus explicit legal-entity,
  special-tax-status, mutual-trading, micro-entity-accounts, activity,
  return-type and tax-path declarations (D12). A guarantee company records its maximum per-member guarantee.
  A share CIC classifies the dividend amount subject to the cap; a guarantee
  CIC distribution is derived from `dividendsPaid`. Schema 1–8 saves load
  without fabricated scope answers and must complete the new declaration
- **Income:** turnover; other income (e.g. bank interest received)
- **Expenses, by CATO's categories** — each category asks for the total *and* the disallowable portion (this per-category split is what makes the tax add-backs computable rather than a question the user can't answer): cost of sales / raw materials; staff costs (wages, employer NIC, pensions, subcontractors); premises costs (rent, rates, utilities, insurance); repairs and maintenance; general administrative expenses; motor and travel; advertising and promotion; legal and professional fees; bank charges and interest payable; depreciation and losses on disposal (disallowable by definition — added back automatically); other expenses
- **Capital allowances:** main pool written-down value brought forward; additions qualifying for AIA; disposals
- **Losses:** trading losses brought forward
- **CT600J (optional, schema v6):** 1–10 rows, each preserving an eight-digit SRN or PRN as text and the real ISO last day of the earliest accounting period in which the expected advantage arises. The UI is gated and explicitly says CTY does not determine reportability
- **Balance sheet:** fixed assets; debtors; cash at bank and in hand; creditors due within one year; creditors due after one year; profit and loss reserve — current year, with prior-year comparatives (absent for a first year). Share companies also enter called-up and unpaid share capital; guarantee companies have neither and reconcile net assets to reserves/members' funds alone

The input categories aggregate onto the FRS 105 statutory P&L lines (turnover / other income / raw materials & consumables / staff costs / depreciation & write-offs / other charges / tax) — the user answers in bookkeeping terms, the statutory format falls out.

### 3.1 Tax engine
Pure functions: `(inputs) → (computation)`. Marginal relief, AIA, WDA 18%, loss offset ordering, CT due. The marginal relief thresholds (£50k/£250k) are divided by (1 + associated companies) and prorated for short periods — the "simple count" from the form must feed the engine, not just display. Rates and thresholds live in per-financial-year parameter tables, and an accounting period straddling 1 April is apportioned between the two FYs — the CT600 itself has two financial-year columns, so the form structure demands this even while rates happen to be stable. Every intermediate figure exposed so the computations document and the CT600 boxes are derived from one source of truth — no chance of the accounts and the return disagreeing. This is the most test-heavy module: property-based tests plus worked examples cross-checked against HMRC's published marginal relief calculator.

### 3.2 iXBRL accounts generator (FRS 105)
- Taxonomy: FRC's current UK GAAP taxonomy set (use the version HMRC's service currently accepts — check the CT service taxonomy list at build time; HMRC lags the FRC's newest release)
- **Full members' accounts, not the filleted set.** HMRC requires the accounts as prepared for members — for FRS 105 that includes the micro-entity profit & loss format, not the balance-sheet-only version Companies House accepts
- Approach: hand-built HTML template with inline `ix:nonFraction` / `ix:nonNumeric` tags for the concepts the full micro-entity accounts need — balance sheet (fixed assets, debtors, cash, creditors ≤1yr, net assets, equity), P&L (turnover, other income, cost lines, tax, profit/loss), notes (average employees, director approval statement, company number, period dates). The legal-form context uses the FRC CIC member for a CIC and otherwise the shares/guarantee member; the underlying form independently controls share capital versus guarantee/members' funds. CIC accounts also show the statutory asset-lock status, while guarantee accounts include the no-share-capital/per-member-guarantee note
- Contexts: instant (balance sheet dates, current + prior year) and duration (the period); units: GBP, pure. The template must render cleanly with prior-year contexts absent — a first-year company has no comparatives
- Do **not** build a general tagging engine. A fixed template with slots is auditable and sufficient for FRS 105.

### 3.3 iXBRL computations generator
- Taxonomy: HMRC's Corporation Tax computational taxonomy (CT comps)
- Same template approach: profit per accounts → add-backs → capital allowances → trading profit → losses → profits chargeable → tax calculation. Mirrors the tax engine's intermediate values one-to-one.
- Check whether a detailed profit & loss is expected: the CT comps taxonomy has a DPL section and HMRC generally wants one — the §3.0 expense categories map onto it directly, so including it should be cheap.

### 3.4 CT600 XML
- Schema: CT600 (2023) XML schema from HMRC's Corporation Tax technical pack (the "CT600 appendices" on GOV.UK)
- Populate boxes from the tax engine; validate against the XSD in CI (exhaustively, over generated cases — browsers have no native XSD support and shipping a WASM validator isn't worth it for a fixed generator). In the browser, check HMRC's published business validation rules instead — those cause most real rejections, and catching them at the review screen beats decoding a cryptic poll response after submission
- Attachments: both iXBRL files ride inside the CT600 body as plain base64 (`AttachedFiles/XBRLsubmission/…/EncodedInlineXBRLDocument` — no gzip; the schema type is `xsd:base64Binary`)

### 3.5 GovTalk envelope + protocol
Per the Transaction Engine Document Submission Protocol:
- `GovTalkMessage` with `Class = HMRC-CT-CT600` (or `HMRC-CT-CT600-TIL` for test-in-live), `Qualifier/Function = request/submit`
- `SenderDetails`: user's Gateway ID + password (inserted only by the Rust core, at submit time)
- `Keys`: company UTR
- Lifecycle: submit → receive acknowledgement with poll interval and correlation ID → poll (`request/poll`) until `response` or `error` → send `request/delete` to close. The Rust core automates this loop and saves the response as `response.xml` in the evidence bundle.

### 3.6 IRmark
The integrity signature HMRC requires inside the IRheader:
1. Take the `Body` element, with the IRmark element present but empty
2. Canonicalize (XML C14N, inclusive, with the GovTalk namespace handling per HMRC's IRmark spec — this is where everyone loses a day; follow the spec's worked example byte-for-byte)
3. SHA-1 hash → base64 → insert into `<IRmark>`
HMRC publishes reference implementations and test vectors in the technical pack. Port one and verify against the vectors before writing anything else — a wrong IRmark fails every submission with an unhelpful error. Because credentials sit in the Header and the hash covers only the Body, the UI layer computes the final IRmark before credentials exist; the Rust core never needs this code (at most a re-verify).

### 3.7 Review screen
Every box, every figure, both documents rendered human-readably, with a required "I have checked this return and confirm it is correct" step. This is both good UX and the load-bearing wall of the liability position: the user reviews and submits their own return; the tool is a calculator and formatter.

### 3.8 Rejection handling

The worst UX moment is a rejected return; it gets a designed path, not just a saved file. Errors arrive in the GovTalk response as structured `Error` elements (`Number`, `Type`, `Text`, `Location`), and split into two classes:

- **Transport and auth errors** (bad credentials, wrong UTR enrolment, service unavailable) are shown at the submit screen with plain-language guidance — "check your Government Gateway user ID", "HMRC's service is down, try later". Nothing about the return itself is wrong; nothing navigates away.
- **Validation and business-rule errors** are mapped back to the form. A lookup table keyed on error `Number` + `Location` (an XPath into the CT600 body) resolves each error to the input field or review-screen box it concerns; each mapped error renders in context with a "go to field" link. Unmapped errors are shown verbatim with the raw XML one click away — never swallowed. Seed the table from the business rules document in the technical pack; grow it empirically from real rejections.

Every response, success or failure, lands in the evidence bundle. Resubmission after a fix is simply a fresh submission (new correlation ID) — safe, because a rejected return was never accepted. The full submit/poll state machine is: submitting → acknowledged (poll) → accepted | rejected(errors) | gateway-error, and the UI shows which state it's in at all times — no spinner that could mean anything.

### 3.9 Test strategy

A ladder, cheapest first, each rung gating the next:

1. **IRmark vectors** — the ported implementation reproduces HMRC's published test vectors byte-for-byte
2. **Eligibility and refusal gate** — data-driven named witnesses for every
   valid-but-out-of-product class and every required unanswered state; direct
   JSON, migration and preparation-bypass tests; supported composition and
   byte-invariance tests
3. **Tax engine** — property-based tests plus worked examples cross-checked against HMRC's marginal relief calculator
4. **iXBRL qualification in CI** — four committed inputs generate four accounts and five computations documents, covering the four accounts branch states, the complete ordinary/CIC × shares/guarantee cross, and ordinary/long topology. The emitters independently define 127 stable fact sites and 22 context sites; a committed certificate maps the resulting 260 structural/value obligations to witnesses and requires both `uncovered: []` and `unknown: []`. Parsed core facts reconcile to engine/input values and long-period identities. All nine validate offline in Arelle 2.37.75 with `validate/UK` and explicit accounts/computation classification. Temporary wrong-concept, wrong-context, wrong-dimension, missing-mandatory-fact and inconsistent-duplicate mutations prove the oracle rejects applicable invalidity classes; they are controls, not extra corpus documents. This set is exhaustive for the reviewed finite Arelle-observable model, not for tax arithmetic.
5. **Business rules** — the in-app rule checks agree with the technical pack's rule set
6. **The filing document corpus** — keep this separate from iXBRL qualification. The target PR gate is a committed coverage-derived filing set plus permanent exact regressions, run through the CT600 XSD, independent IRmark check and HMRC Schematron rules. Rotating random exploration moves to nightly/manual execution (5,000 accepted inputs or ten minutes) and promotes failures into permanent regressions. The current 2,000-case rotating PR run is an interim runtime choice, not a coverage guarantee (`src/testing/corpus.ts`, `src/docs/corpus.test.ts`, `plan-test-corpora.md`).
7. **TPVS** — full submissions accepted by the test service, including SDST's recognition scenarios. *2026-09-13: all eleven feature fixtures from `scripts/gen-tpvs-fixture.ts` accepted (baseline, guarantee, CIC shares and guarantee, property, loss carry-back with bank details, CT600A, CT600J, cars, and both returns of a long period). SDST's recognition scenarios and the UTF-8 test passwords are not yet run.*
8. **Test-in-Live** — real credentials, production validation, no filing
9. **A real filing** — the pilot user

**Why rung 6 exists.** Rungs 3 and 4 were both green while five real defects sat in
the code, because they test different things than they appear to. The engine's
property tests prove the *pence* arithmetic; the schema proves the XML *shape*.
Neither can see the layer between them — the translation into whole-pound boxes —
and that is where all five lived: subtractions between boxes broken by rounding
each box independently, financial-year apportionment rounded down where HMRC
rounds to nearest, a box omitted when its value was zero, and a relief window off
by one day. Four were found only when a generated document met a real validator,
and the fifth was actively asserted as correct by a hand-written unit test,
because the test and the code shared one misunderstanding.

**Why rungs 4 and 6 remain separate.** Arelle checks concepts, contexts,
dimensions and taxonomy relationships in the accounts/computations; it does
not prove CT600 filing logic or intended fact values. Conversely, XSD,
Schematron and IRmark validation of the submitted package do not inspect the
base64-encoded iXBRL facts. The two corpora therefore have different coverage
ledgers, regression rules and size arguments. See `plan-test-corpora.md` for
the implementation sequence and the four-input/nine-document proof.

The lesson generalises past this codebase: **a fixture you wrote cannot test an
assumption you did not know you were making.** Only an oracle you did not write
can. So the document layer gets randomised input and real validators, exactly as
the engine does, and the corpus is checked for a floor of feature coverage and a
ceiling on refusals so it cannot quietly decay into validating nothing. The
seed rotates per CI run, so the corpus keeps exploring; a failure names the seed
and case index and writes the offending input beside the document.

## 4. HMRC developer process

1. Register as a software developer with HMRC (free): the route is the "Basic guide for XML software developers" page on GOV.UK → SDST (SDSTeam@hmrc.gov.uk) registers you and issues a 4-digit vendor ID + test credentials. **Do this on day one — turnaround is days to weeks of wall clock; build the tax engine while waiting**
2. Download the CT technical pack: CT600 schemas, business rules, IRmark spec, taxonomy lists, Transaction Engine protocol. The business rules feed the in-browser validation (§3.4), not just the shelf
3. Develop against the Third Party Validation Service (test endpoint)
4. Test-in-Live (`HMRC-CT-CT600-TIL`): full validation against production, including real credentials, without filing — the dress rehearsal every user can also run before their real submission (make it a first-class button)
5. Live submissions need no further approval. Formal "HMRC recognition" (the public software list) is an optional extra: a set of SDST test scenarios to pass. Worth doing once stable — being on the government's own list is the best possible advertisement for a free tool.

## 5. Legal & trust wrapper

- Licence: GPL-3.0 — matches the prior art we build on (`cybermaggedon/ct600`, GPL-3.0), so we can adapt its code directly rather than clean-rooming around it, and honours the spirit of that project's licence choice. Copyleft costs an end-user app nothing: it binds forks, not users, and carries the same "AS IS, no warranty" disclaimer. (An earlier revision said MIT — that call predated discovering the prior art's licence and was reversed once the trade-off was actually visible)
- No telemetry, no accounts, no server-side storage. Everything the user needs to keep is the local evidence bundle (§2)
- Clear positioning in README and UI: "This software prepares and transmits the return you construct. You are responsible for its accuracy. It is not tax advice."
- Distribution: CI builds the macOS and Windows binaries; reproducible builds + published checksums (the app handles credentials, so provenance matters). Budget for code signing — Apple notarization and a Windows cert — or unsigned builds hit Gatekeeper/SmartScreen warnings that this audience won't click through; checksums are the fallback trust anchor, not the primary one

### Threat model

**Assets:** Gateway credentials; the company's figures; integrity of the submitted return; integrity of the distributed binaries. **Trust boundaries:** webview ↔ Rust core (IPC), app ↔ HMRC (TLS), build pipeline → user's machine.

**Non-goals, stated so the security story doesn't overclaim:** malware on the user's machine defeats everything (true of every filing route, including HMRC's own portal); SHA-1 in the IRmark is HMRC-mandated integrity, not security, and not ours to fix.

**Controls:**

- **Supply chain (the dominant risk — the attack is shipping a credential stealer to every user, not attacking one return):** dependency minimalism as a principle — the tax engine and document generation use vanilla TypeScript with essentially zero runtime deps, no framework in the logic layer; lockfiles committed, every bump reviewed; hardware-key 2FA on the GitHub org; CI artifact attestations so binaries are traceable to a public build (reproducible builds only help if there's an attested reference to compare against)
- **Injection:** free-text inputs (company name, director name) are interpolated into three generated documents — build all XML/HTML via a serializer, never string concatenation (a company named `Smith & Jones Ltd` must just work); render document previews in a sandboxed iframe with no IPC capability, so script in a generated document can't reach the Rust core
- **Endpoint:** the Transaction Engine URL is a compile-time constant — never a config value, environment variable, or saved-state field (an overridable endpoint is a ready-made credential-harvesting primitive); live vs TPVS vs Test-in-Live are build flavors or loud UI states. One deliberate exception to "the app talks only to HMRC": a user-initiated, advisory Companies House check fetches the company's public web page (compile-time host constant, no credential of any kind, only the registration number leaves the machine, results never feed into the return). The HMRC vendor ID is likewise never committed to the public source — it identifies our SDST registration, so official builds inject it at build time and forks must register for their own
- **Credentials:** the credential-bearing envelope is never written to disk, in any mode; `SenderDetails` is scrubbed from responses before `response.xml` is saved (don't trust HMRC not to echo it); no logging of envelope contents ever — debug output redacts; masked password field; credential buffer zeroized in Rust after use
- **Updates:** no auto-updater in v1 — users re-download against published checksums; if one is ever added, Tauri's signed updater with an offline key, nothing less. Taxonomy versions and business rules ship bundled in the release — never fetched at runtime (a remote rules feed is remote code injection with extra steps)
- **Tauri hardening:** capabilities locked to minimum (HTTPS to the one HMRC host, file dialogs, nothing else — no shell, no arbitrary filesystem); webview CSP `default-src 'self'`, so the app can never load remote content; devtools disabled in release builds
- **Lookalikes:** the licence permits forks, and a free credential-handling tax tool is a phishing template — the README and UI name the single official distribution point
- Run it through your own limited company or a personal GitHub — either way, publishing open-source software is a well-trodden, low-liability activity, unlike operating a service

## 6. Milestones

| # | Milestone | Est. effort |
|---|-----------|-------------|
| 1 | Dev registration (submit day one — SDST turnaround is days–weeks elapsed); obtain technical pack; IRmark ported and passing HMRC test vectors | 1–2 days effort |
| 2 | Tax engine + tests (marginal relief, AIA/WDA, losses) | 2–3 days |
| 3 | iXBRL accounts + computations templates, validated with Arelle | 3–4 days |
| 4 | CT600 XML + XSD validation + GovTalk packaging | 2 days |
| 5 | Rust core: submit/poll/delete cycle against test service; rejection handling (§3.8) | 2–3 days |
| 6 | App UI: guided form, review screen, save/load; Tauri shell, macOS + Windows builds | 4–6 days |
| 7 | End-to-end Test-in-Live with the pilot company's real figures | 1 day |
| 8 | Pilot user files her company's actual return (supervised first filing) | — |
| 9 | Polish, docs, signing, publish; optionally pursue HMRC recognition | ongoing |

Roughly 3–4 weeks of evenings for one competent developer *leaning on the prior art below*; from scratch, the iXBRL templates and tax edge cases push it closer to 6–8. Considerably less by adapting the existing open-source prior art (the `cybermaggedon/ct600` project on GitHub already implements the GovTalk/IRmark/submission layer in Python; study it or build on it with attribution).

## 7. Risks

- **Taxonomy churn:** HMRC updates accepted taxonomy versions periodically; pin versions and check the CT service taxonomy list each filing season
- **Schema updates:** CT600 boxes change with Finance Acts; scope discipline keeps the delta small
- **Tax-logic bugs:** the reason for the narrow scope, the exposed computation, the review screen, and test-in-live
- **Policy shift:** if HMRC ever restricts developer registration or the XML channel (a Making Tax Digital-style API migration is plausible long-term), the Rust core and GovTalk packaging need rework; the form, tax engine, and document generation survive any such change
