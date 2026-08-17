# Cato the Younger v1.1 — Companies House filing

Extends the app to file the statutory accounts to Companies House from the
same data entry: one form, two filings — the CATO experience, resurrected.
This plan is for later execution, sequenced **after the HMRC path is proven
live** (TPVS, Test-in-Live, pilot filing).

**Why now-ish:** re-keying the same balance sheet into WebFiling is the chore
this tool exists to kill; and when the paused ECCTA software-only mandate
lands, WebFiling for accounts closes and this feature stops being convenience
and becomes access.

---

## 1. Scope

**In:**
- Micro-entity (FRS 105) statutory accounts for the company already in the
  return — no new data entry beyond a full/filleted choice and CH credentials
- Filleted option (balance sheet + notes, no P&L) while the law still allows
  it; full accounts otherwise. Both derive from the existing accounts
  generator
- Submission to the CH XML Gateway with status polling, mirrored by a local
  mock sandbox for development

**Out (reject or omit, with clear messages):**
- Any other CH form (confirmation statements, officer changes, etc.)
- Fee-bearing filings (presenter accounts cannot pay fees — accounts are free)
- Amended accounts, CICs, charities, audited accounts
- Joint atomic filing: HMRC and CH are two independent submissions from one
  dataset; either can succeed or fail alone, and the UI must say so plainly

## 2. Facts established during scoping (verify against the spec pack at build time)

- The gateway is alive at `xmlgw.companieshouse.gov.uk`; schemas are public,
  no registration needed to develop: `v1-1/schema/Egov_ch-v2-0.xsd`
  (GovTalk-derived envelope), `v2-1/schema/forms/FormSubmission-v2-11.xsd`,
  plus the accounts document schemas and the error-codes reference
  (`Companies_House_TIS` document)
- **No software approval gate exists.** Live submissions need only the user's
  presenter ID + presenter authentication code (free 5-minute application at
  gov.uk — credentials arrive as two separate letters by post) and the
  company authentication code. The software itself is anonymous to the
  gateway
- **Test access is the only thing requiring CH contact**, and it has no
  documented process: CH staff say test presenter credentials are "obtained
  by emailing Companies House"; the published contact is
  xml@companieshouse.gov.uk (on the gateway's iface.shtml). Email AND post on
  xmlforum.companieshouse.gov.uk in parallel; reported turnaround is slow.
  Send at v1.1 kick-off — it queues like SDST did
- The ECCTA reforms hover over all of this: software-only mandate paused,
  filleting to be abolished when reforms land, gateway may eventually be
  replaced by an API. Only the transport layer (a few hundred lines, ~a day
  of work to redo — measured, not guessed) is exposed to that risk

## 3. Component breakdown

### 3.1 Filleted accounts variant
- Derive from `buildAccounts`: drop the income statement, keep balance sheet
  + statements + notes; add the s.444 delivery statement ("prepared in
  accordance with the micro-entity provisions and delivered under
  s.444(1) of the Companies Act")
- Same FRC taxonomy, same Arelle validation in CI, same first-year
  no-comparatives handling
- A `variant: "full" | "filleted"` parameter, chosen in the UI at the CH
  filing step; default filleted while lawful (least public disclosure)

### 3.2 CH envelope builder (TypeScript, alongside the GovTalk one)
- `Egov_ch` GovTalkMessage: class per the spec (accounts submission +
  status-poll classes), FormSubmission carrying company number, package/
  submission identifiers, and the base64 iXBRL document
- **Credential placeholders exactly as on the HMRC side**: presenter ID,
  presenter auth code, and company authentication code are left empty by the
  UI layer and injected by the Rust core. Note: the CH spec historically
  requires credential values as MD5 digests — confirm in the spec and do the
  digesting in Rust at injection time, so plaintext credentials never leave
  the injection function
- No IRmark equivalent — simpler than HMRC's side
- Tests: generated envelopes validate against the vendored Egov_ch and
  FormSubmission XSDs (xmllint, as for the CT600)

### 3.3 Rust transport
- Second compile-time endpoint trio: live gateway / CH test service / local
  mock (feature flags exactly like `tpvs` and `mock`; never configurable at
  runtime)
- Cycle: submit → acknowledgement with submission number → poll
  GetSubmissionStatus until accepted/rejected → surface examiner reject
  reasons
- Same credential rules: memory only, zeroized, responses scrubbed before
  the evidence bundle

### 3.4 Mock CH gateway (`dev/mock-ch/`) — **built first**
- Same pattern as `dev/mock-hmrc`: aiohttp server, validates the envelope
  and FormSubmission against the vendored schemas, checks the iXBRL payload
  decodes and its company number matches the form, rejects malformed
  credentials, delays then accepts on poll, writes received documents for
  inspection; rejection paths driven by the published error-code list
- **Known limitation, by design:** unlike the HMRC mock (adapted from an
  implementation proven against production), this encodes our own reading of
  the CH spec. It validates documents independently (their schemas) but
  cannot catch us misreading protocol behaviour. The real CH sandbox is the
  confirmation pass, not the development environment
- Also becomes the CI e2e target, like the HMRC mock

### 3.5 UI
- A "Companies House" section on the file step, visibly separate from the
  HMRC submission: its own declaration (approval of the accounts for
  delivery), full/filleted choice, credentials entry (presenter ID, presenter
  auth code, company auth code — masked, never stored), its own explicit
  state machine, and its own outcome display with examiner reject reasons
  mapped back to the form where possible
- Evidence bundle grows `ch-submission.xml` and `ch-response.xml`
- Refusal logic: if the accounts were already submitted to HMRC with
  different figures in this session, warn loudly — the two filings should
  come from the same reviewed dataset

## 4. Credentials & onboarding (docs work, not code)

- Each user needs their own presenter account: gov.uk application, ~5
  minutes, free, two letters by post, up to 5 days processing before postage.
  This is real onboarding friction the HMRC side doesn't have — the README
  and UI must tell users to apply **weeks before their deadline**
- The company authentication code is the same one WebFiling users already
  have; otherwise requested to the registered office
- The tool holds no credentials of its own on the CH side (no vendor-ID
  equivalent exists)

## 5. Milestones

| # | Milestone | Est. effort |
|---|-----------|-------------|
| 1 | Kick-off: email xml@companieshouse.gov.uk + forum post for test credentials (queue item); vendor CH schemas; study spec pack, pin the envelope/auth/class details flagged above | 0.5 day |
| 2 | Mock CH gateway with schema validation + error-code rejections | 1 day |
| 3 | Filleted accounts variant, Arelle-validated | 0.5–1 day |
| 4 | Envelope builder + XSD validation tests | 1 day |
| 5 | Rust transport vs mock, e2e test in CI | 1 day |
| 6 | UI: CH filing section, declarations, rejection display, evidence bundle | 1–2 days |
| 7 | Confirmation pass against the real CH sandbox (when credentials arrive) | 0.5 day |
| 8 | Live pilot: file the pilot company's real accounts when next due | — |

Nothing before milestone 7 depends on Companies House responding; the mock
carries development exactly as the HMRC mock did.

## 6. Risks

- **ECCTA timing:** if the reforms land mid-build, filleting may vanish
  (keep the variant switch trivial to flip to full-only) and the gateway's
  lifespan shortens — which raises, not lowers, the feature's value
- **Sandbox access never arrives:** mock-driven development still completes
  everything but milestone 7; the first live filing then carries the
  confirmation burden — acceptable only with the pilot company's genuinely
  due accounts, never a test filing (CH filings are public record and not
  retractable)
- **Auth details wrong (MD5-vs-plaintext, envelope quirks):** exactly the
  class of error the HMRC mock caught for us via an independent
  implementation, and here we have none. Budget an extra iteration loop at
  milestone 7
- **Protocol misreading baked into the mock:** mitigated by building the
  mock strictly from CH schemas and published examples, and treating every
  mock-only success as provisional until milestone 7
