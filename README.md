# CTY

Free, open-source Corporation Tax filing for UK micro-companies. Prepare your
CT600, iXBRL accounts and computations on your own computer, review every
figure, and file directly with HMRC using your company's own Government
Gateway login. No subscription, no third-party servers, no account with
anyone but HMRC.

## Why this exists

For over a decade HMRC ran a free online service — Company Accounts and Tax
Online, **CATO** — where a small company could type in its figures and file
its Corporation Tax return and accounts. On **31 March 2026** HMRC switched
it off. Since 1 April 2026 every UK company must file its CT600 through
commercial software, and the official guidance is simply to go and buy some.

For a company with an accountant, that changes nothing. But CATO existed
precisely for the companies *without* one: hundreds of thousands of
micro-entities — one trade, simple accounts, a filing that takes an afternoon
a year. For them, the change means paying an annual subscription and routing
their financial data through somebody else's servers in order to meet a
statutory obligation.

We think meeting a legal duty to the state shouldn't require paying a private
intermediary, and your company's figures shouldn't have to transit anyone
else's computers on the way to HMRC. The filing protocol HMRC accepts is
published and public. This app speaks it, from your desk, for free — the same
one-form, guided experience CATO offered, resurrected as software you can
inspect, keep, and own.


## What it does

- **A guided form** collects your figures in plain bookkeeping terms — the
  same categories CATO asked for, so nothing requires an accountant to
  translate.
- **Private companies limited by shares or by guarantee are supported.** For a
  guarantee company, CTY records the per-member guarantee, removes share-capital
  fields, presents reserves as members' funds and generates the required
  limited-by-guarantee accounts note. Registered charities still need charity
  accounts software.
- **Ordinary-trading Community Interest Companies are supported**, whether
  limited by shares or guarantee. CIC status leaves the tax calculation alone,
  but CTY tags it in the accounts, checks the Companies House subtype, applies
  the 35% aggregate cap to the user-classified non-exempt part of share
  dividends, and derives the guarantee-CIC owner-distribution refusal from the
  amount actually entered. Every CIC must still prepare and file
  form CIC34 with its Companies House accounts; CTY does not prepare CIC34.
- **The app computes your Corporation Tax** — marginal relief, capital
  allowances, losses — and shows its working: every intermediate figure is
  visible, nothing is a black box.
- **The awkward cases are handled, not refused.** A loss can be set against
  the period's other income and carried back to last year's profits (which
  produces a repayment); money a director or shareholder owed the company at
  the year end is charged and relieved properly on the CT600A; charitable
  and grassroots sport donations are relieved with their real limits; and an
  eight-digit Scheme Reference Number (SRN) or Promoter Reference Number
  (PRN) can be disclosed on CT600J with its earliest expected-advantage
  accounting-period end. CTY does not decide whether an arrangement is
  reportable.
- **You review exactly what HMRC will receive**: every CT600 box by number,
  plus the generated accounts and computations documents, before anything is
  sent.
- **A rehearsal is one click.** "Test in Live" runs your actual return
  through HMRC's full validation without filing it — use it before every
  real submission.
- **Filing is direct**: your Government Gateway credentials go from the form
  in front of you to HMRC and nowhere else. They are never written to disk.
- **Companies House filing is still a guided handoff, not a direct software
  submission.** CTY lays out the figures for WebFiling; CICs are instead sent
  to the CIC accounts/package route with the separate CIC34 reminder. This
  delivery limit does not block an otherwise supported HMRC return.
- **A dormant company files its nil return the same way.** Leave every
  figure at zero, confirm at review that the company did not trade and had no
  income, and CTY files the CT600 alone with HMRC's "Company dormant" reason
  in place of accounts and computations.
- **Everything worth keeping stays on your machine**: your inputs and
  computed figures (including the carried-forward balances next year's
  return will need), the byte-exact submission, and HMRC's response.

## What it checks for you

Beyond validating formats, CTY cross-checks the things DIY filings actually
get wrong:

- **Your company against the public register.** As soon as you enter a
  registration number, CTY reads the company's public Companies House page
  and confirms the number exists, fills in the registered name (or offers
  it if what you typed differs), checks the company is Active, verifies the
  selected ordinary-or-CIC status and shares-or-guarantee legal form, compares
  your period end with the accounts date Companies House expects, checks
  your period doesn't start before the company was incorporated, flags
  brought-forward losses or allowances in what the register shows is the
  company's first period — and checks the approving director against the
  live officers list, listing the active directors if the name doesn't
  match. This uses only public pages; no account or API key is involved,
  and nothing from it is filed.
- **Accounting consistency.** The profit and loss reserve is never typed:
  CTY derives it (opening reserve + profit after tax − owner distributions), so the
  balance sheet is transcription of facts you know, with the arithmetic
  done for you. The balance sheet must balance (the message shows both
  sides and the difference); the corporation tax computed from your
  figures should appear within creditors; dividends or member distributions
  beyond distributable profits are flagged; share companies' unpaid share
  capital has its own line and cannot exceed the capital, while guarantee
  companies reconcile equity to reserves alone; depreciation implies fixed
  assets; staff costs imply employees; negative cash means an overdraft
  that belongs in creditors.
- **CIC treatment.** CTY prevents owner distributions from guarantee CICs and
  checks the user-classified non-exempt part of share dividends against 35% of
  distributable profits. It does not decide whether a recipient is exempt,
  whether the company satisfies the community-interest test, or whether it
  complies with CIC regulation; those questions belong to the separate CIC34,
  which CTY does not prepare or validate. They do not by themselves make an
  otherwise ordinary Corporation Tax return ineligible.
- **Tax plausibility.** UTR check digit (HMRC's printed trailing "K" is
  accepted), micro-entity size limits, periods that haven't ended yet,
  periods over 18 months, disallowable amounts exceeding their category.

Errors block filing; checks ask you to look again. And the authoritative
rehearsal is always available: **Test in Live** runs the actual return
through HMRC's full validation without filing anything.

## Who it's for — and honesty about limits

Non-charitable private micro-entities limited by shares or guarantee under FRS
105, including ordinary-trading CICs whose affairs fit the safeguards above:
single trade, 12-month accounting period (a
long first period is handled as the two returns HMRC expects), plus loans
to participators, loss carry-back, qualifying donations, and CATO's
incidental-property case (gross UK property income up to £5,200, expenses no
greater than the income, alongside the trade), and the dormant company's nil
return. That is what CATO covered for
a company of this size — CTY is CATO for micro-entities, not everything CATO
did: a company needing FRS 102 small-company accounts, charity accounts, or a
property business beyond that narrow line needs different software. If
your situation falls outside what the app can compute correctly, it refuses
clearly and tells you why, rather than filing wrong numbers. The full scope,
and an honest comparison with CATO, are in `architecture.md` and
`cato-comparison.md`.

For v1, “outside” also includes multiple trades, chargeable gains, R&D or
supplementary-page regimes other than CT600A and CT600J, group relief,
special-rate-pool assets and amended returns. A long period can be filed only
when it has neither a
carry-back claim, loans to participators nor CT600J references, because those
need separate decisions or figures for its two Corporation Tax accounting
periods. CTY does not silently copy CT600J rows between the returns. CT600A Part
3 relief for a repayment from an earlier return is a separate claim and is
not prepared by CTY. These are valid tax cases, not invalid ones; the app
identifies them as product limits instead of implying that the tax treatment
does not exist.

CTY settles that boundary with as little asking as it can. What kind of
company this is — limited by shares or guarantee, a CIC or not, or something
CTY does not serve — is read from the public Companies House register as soon
as the registration number is typed, and stored with that provenance; only
when the register cannot be reached is it asked. Everything the register
cannot know, CTY states rather than asks: *CTY can't prepare the return if
any of these apply* — a short list of plain situations (a charity, a
members' club, audited accounts, part of a group, an R&D claim…) —
and one confirmation that none does. The same shape sits beside the property
and equipment figures, only once there is something to confirm, and at the
point of filing for the first-return confirmation. CTY never asks which
situation applies: the answer would be the same either way. Missing
confirmations—including in older saved returns—block document preparation
and submission; the TypeScript validator applies the same rule to JSON
constructed without the UI. Multiple out-of-scope reasons are shown together.

Scope rules were checked on **7 September 2026** against primary [HMRC return
guidance](https://www.gov.uk/guidance/the-company-tax-return-guide), [Companies
House accounts and micro-entity guidance](https://www.gov.uk/government/publications/life-of-a-company-annual-requirements/life-of-a-company-part-1-accounts),
[FRC FRS 105](https://www.frc.org.uk/library/standards-codes-policy/accounting-and-reporting/uk-accounting-standards/frs-105/),
[HMRC's CIC tax manual](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm40145)
and the [CIC Regulator's guidance](https://www.gov.uk/government/publications/community-interest-companies-how-to-form-a-cic/community-interest-companies-guidance-chapters).

This software prepares and transmits the return **you** construct. You are
responsible for its accuracy. It is not tax advice.

## Security

A tax filer handles credentials and financial data, so the design is
deliberately paranoid: credentials live in memory for seconds and are wiped;
the HMRC address is fixed at compile time and cannot be redirected by any
configuration; the tax logic has zero runtime dependencies. The full threat
model is in the project plan.

**Download this software only from this repository's releases.** Forks are
legitimate, but a credential-handling tax tool is a phishing template —
check you're getting the real one.

## Prior art

This project builds on [`cybermaggedon/ct600`](https://github.com/cybermaggedon/ct600)
(Copyright © 2020-2026 Cyberapocalypse Limited, GPL-3.0): its source was the
protocol reference for our GovTalk and IRmark modules (which carry attribution
notices), and it runs as an independent test oracle in CI. This project
shares its licence so their work and ours stay part of the same commons.

## Development

```sh
npm install
npm run setup:oracles     # once per checkout: lxml + Arelle into ./.venv
npm test                  # includes the mandatory nine-document Arelle UK qualification
npx tauri dev             # run the app
```

The tests find `./.venv` on their own; set `ARELLE_PYTHON` or `IRMARK_ORACLE`
only to point at a different interpreter.

The iXBRL gate validates nine committed qualification documents, checks the
committed 260-obligation zero-uncovered certificate and reconciles core facts
to engine results. The obligation universe comes from 127 stable fact-site
definitions and 22 context-site definitions owned by the emitters, not from
observing the qualification documents. It also checks that Arelle rejects temporary concept,
context, dimension, mandatory-fact and duplicate mutations. Those mutations
are runner controls, not additional corpus documents. CI seeds the reviewed
taxonomy closure from `vendor/arelle/taxonomy-cache.tgz` and runs offline.

To submit against HMRC's developer test service (TPVS) rather than live,
build with the `tpvs` cargo feature — the endpoint is a compile-time
constant, so this is a distinct binary, never a runtime switch:

```sh
npx tauri dev --features tpvs
```

Your SDST-issued vendor ID goes in an untracked `.env.local` as
`VITE_HMRC_VENDOR_ID=<id>`; the test Gateway credentials SDST sends you are
typed into the submission screen like real ones. The vendor ID is never
committed — it identifies one registration, so forks register for their own.

Architecture, protocol notes and the threat model live in `architecture.md`;
the test system in `testing.md`; remaining work in `plan.md`. `vendor/hmrc/` carries the CT600 schema
and business rules from HMRC's
[technical pack](https://www.gov.uk/government/publications/corporation-tax-technical-specifications-ct600-rim-artefacts)
(Crown copyright).

## Licence

Copyright © 2026 Datamediate Oy. GPL-3.0. Provided "AS IS", without warranty of
any kind.
