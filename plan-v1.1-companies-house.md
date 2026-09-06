# CTY v1.1 — Companies House filing

Extends the app to cover the Companies House accounts filing from the same
data entry: one form, two filings. This plan is for later execution,
sequenced **after the HMRC path is proven live** (TPVS, Test-in-Live, pilot
filing).

**Why now-ish:** re-keying the same balance sheet into WebFiling is the chore
this tool exists to kill; and when the ECCTA software-only mandate lands
(confirmed June 2026: accounts filed on or after **1 April 2028** must be
software-filed in iXBRL; web and paper routes close for accounts), WebFiling
for accounts closes and this feature stops being convenience and becomes
access. From the same date micro-entities must also file a P&L, with a
confirmed opt-out from public publication — which replaces filleting as the
least-disclosure option.

Community Interest Companies are the current exception to the WebFiling
interim: Companies House does not accept CIC accounts through WebFiling. CTY
therefore gives CICs a CIC-service/package handoff and names the mandatory
CIC34 report, but does not claim to prepare or file CIC34.

---

## 1. Route decision: package accounts, not the XML Gateway

Two routes exist. **v1.1 builds for the package-accounts route** and does not
build the XML Gateway transport.

**The XML Gateway (rejected):** the GovTalk-derived gateway at
`xmlgw.companieshouse.gov.uk` authenticates a *presenter* (presenter ID +
auth code, obtained by a separate application with credentials posted in two
letters) in addition to the company authentication code. Every user would
have to apply for presenter credentials they don't otherwise have — a
per-user onboarding hurdle the typical micro-entity director will simply not
clear — and the gateway itself is the legacy channel ECCTA's reforms are
retiring. Building its transport means presenter friction now and a rewrite
later. (Everything scoped for this route — envelope builder, MD5 credential
digesting, mock CH gateway — is preserved in git history if it's ever
needed.)

**Package accounts (chosen):** Companies House's
[File package accounts service](https://find-and-update.company-information.service.gov.uk/accounts-filing)
takes a **ZIP of software-prepared iXBRL accounts**, uploaded by the user,
authenticated with things every company already has: a normal Companies
House sign-in, the company number, and the standard **company
authentication code**. No presenter account, no new credentials, no
software approval gate. The software's job in this model is to *prepare and
validate* the package; the user files it. This is also the channel CH is
actively building out for the software-only era (its backing
[accounts-filing API](https://github.com/companieshouse/accounts-filing-api)
is public on GitHub).

**Automating WebFiling (also rejected):** driving the web forms with the
user's existing sign-in is technically feasible, but WebFiling has no test
environment — the first end-to-end run of any automation is a live,
irreversible, public filing — and form automation breaks silently on any
page redesign, in deadline season, against the service's intended use, on a
route that closes in April 2028 anyway. The acceptable version of "use the
credentials they already have" is the co-pilot (§3.4): the user drives,
the app makes it transcription.

**The gating fact:** as of August 2026 the package service supports CICs,
audit-exempt subsidiaries, dormant subsidiaries, limited partnerships and
UKSEF filers — **plain micro-entity accounts are not yet in the list**. The
software-only mandate forces CH to extend it (or the API) to ordinary micro
and small companies; v1.1 builds the package so we're ready the day they do,
and asks CH for the timeline at kick-off.

## 2. Scope

**In:**
- Micro-entity (FRS 105) statutory accounts for the company already in the
  return — no new data entry beyond a full/filleted choice
- Filleted option (balance sheet + notes, no P&L) while the law still allows
  it; full accounts otherwise. Both derive from the existing accounts
  generator
- A **CH-ready package**: the accounts as iXBRL in the ZIP structure the
  package service specifies, validated before it leaves the app
- A **guided handoff** in the UI: produce the package, link the upload
  service, tell the user exactly what they'll need (CH sign-in, company
  number, authentication code)
- A **WebFiling co-pilot** for the pre-2028 interim: the same figures
  presented in WebFiling's screen order under WebFiling's field labels, so
  filing with the user's existing sign-in and company authentication code
  becomes transcription, not re-derivation. This route is for ordinary
  companies; CICs use the separate guided handoff above
- **Direct submission the moment CH allows it**: when the package service
  covers micro-entities via an API open to third-party software, add the
  in-app upload (user authorises with their own CH account)

**Out (reject or omit, with clear messages):**
- The XML Gateway and presenter accounts (§1)
- Any other CH form (confirmation statements, officer changes, etc.)
- Amended accounts, charities, audited accounts, and preparation or filing of
  the separate CIC34 report
- Joint atomic filing: HMRC and CH remain two independent filings from one
  dataset; either can succeed or fail alone, and the UI must say so plainly

## 3. Component breakdown

### 3.1 Filleted accounts variant
- Derive from `buildAccounts`: drop the income statement, keep balance sheet
  + statements + notes; add the s.444 delivery statement ("prepared in
  accordance with the micro-entity provisions and delivered under
  s.444(1) of the Companies Act")
- Same FRC taxonomy, same Arelle validation in CI, same first-year
  no-comparatives handling
- A `variant: "full" | "filleted"` parameter, chosen at the CH step;
  default filleted while lawful (least public disclosure)

### 3.2 Package builder
- Study the package-accounts technical guidance at kick-off and pin: ZIP
  internal structure, file naming, accepted taxonomy entry points, any
  manifest/metadata file
- Build the ZIP in the UI layer (same serializer discipline; no new
  dependencies unless the spec forces one)
- Validate before handoff: Arelle in CI as today, plus CH's own
  **iXBRL accounts test service** (linked from the package service) as the
  independent confirmation rung — their validator, not our reading of it

### 3.3 UI: the Companies House step
- Visibly separate from the HMRC submission, appearing after a successful
  HMRC filing (or standalone): full/filleted choice, "Save Companies House
  package…" producing the ZIP, then the guided checklist — the upload link,
  what to have ready, and the reminder that the company authentication code
  arrives by post if they don't have one
- Refusal logic: if the figures changed since the HMRC submission in this
  session, warn loudly — both filings should come from the same reviewed
  dataset
- Evidence bundle grows `ch-package.zip`

### 3.4 WebFiling co-pilot (the pre-2028 interim) — **shipped early, in v1**

Built August 2026 as the app's step 6 (src/ch/webfiling.ts + the
Companies House step): walk-along mode (one WebFiling screen at a time,
per-line ticks, click-to-copy), a keep-on-top compact window mode for
filing side-by-side with the browser, due-date and already-filed
intelligence from the public register, and a mark-as-filed record saved
with the return. Label wording remains to be calibrated against a real
WebFiling walkthrough at the pilot filing. CIC status instead inserts a
separate route card explaining that WebFiling cannot accept CIC accounts and
that CIC34 must accompany them.

- A "File at Companies House" view that walks WebFiling's micro-accounts
  screens in order: for each screen, the field labels WebFiling shows and
  the figure to type, from the reviewed dataset — plus the sign-in
  checklist (CH account, company number, authentication code)
- No automation, no embedded browser, no credentials: the user drives
  WebFiling themselves; the app removes the re-derivation and cross-mapping
  that makes re-keying painful. Worst case after a CH redesign is stale
  labels next to still-correct figures — never a wrong filing
- Screen order transcribed from a real WebFiling walkthrough at build time
  (the pilot company's own filing is the natural calibration run)
- CICs retain the reviewed figures but are directed to the CIC accounts or
  package service; CTY does not mark CIC34 as prepared or validated

### 3.5 Watch-and-integrate (no fixed milestone)
- Track: micro-entity support in the package service; the accounts-filing
  API opening to third-party software; the authentication model it exposes
  (expected: the user's own CH account via OAuth + company auth code)
- When live: in-app upload with the user's own credentials, same
  memory-only handling as the HMRC side. Until then the handoff is the
  feature, and it already kills the re-keying

## 4. Credentials & onboarding (docs work, not code)

- Users need only what WebFiling users already have: a Companies House
  sign-in and the company authentication code (requested to the registered
  office, up to 10 working days — the README and UI must say "get this
  weeks before your deadline")
- The tool holds no credentials of its own on the CH side, and in the
  handoff model never touches the user's CH credentials at all

## 5. Milestones

| # | Milestone | Est. effort |
|---|-----------|-------------|
| 1 | Kick-off: pin the package spec (ZIP structure, taxonomies, validation service); email CH asking when micro-entity accounts join the package service and how vendors should prepare | 0.5 day |
| 2 | Filleted accounts variant, Arelle-validated | 0.5–1 day |
| 3 | Package builder + validation against CH's test service | 1 day |
| 4 | UI: CH step, package handoff, checklist, evidence bundle | 1 day |
| 5 | WebFiling co-pilot: screen-ordered transcription view, calibrated against a real WebFiling walkthrough | 0.5–1 day |
| 6 | Pilot: file the pilot company's real accounts via WebFiling with the co-pilot; keep the package as the on-disk record | 0.5 day |
| 7 | When micro support lands in the package service / API opens to software: in-app upload with the user's own CH account | 1–2 days |

Nothing depends on Companies House responding; the package and handoff are
useful (as WebFiling's source of truth) even before micro support lands.

## 6. Risks

- **Micro-entity support timing:** the package service may not accept micro
  accounts until close to the mandate. Mitigation: the handoff still
  delivers "one data entry" value meanwhile, and milestone 1's question to
  CH prices the wait
- **Package spec details:** the ZIP/manifest specifics may hold surprises;
  they're pinned at milestone 1 before any building
- **Filleting abolition:** filleting stays lawful until April 2028, then
  the publication opt-out replaces it — keep the variant switch trivial to
  flip, and plan the P&L-with-opt-out variant nearer the date
- **ECCTA timeline slip:** dates have moved before; nothing here bets on a
  date, only on the direction
