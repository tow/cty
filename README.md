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

## The name

CTY is short for
[Cato the Younger](https://en.wikipedia.org/wiki/Cato_the_Younger):
HMRC's service was CATO, and a successor to Cato should be Cato the
Younger — great-grandson of Cato the Elder, and remembered above all for
stubborn incorruptibility in defence of institutions that were being taken
away. A fitting patron for a tool that restores a public service after its
withdrawal. The app itself goes only by CTY.

## What it does

- **A guided form** collects your figures in plain bookkeeping terms — the
  same categories CATO asked for, so nothing requires an accountant to
  translate.
- **The app computes your Corporation Tax** — marginal relief, capital
  allowances, losses — and shows its working: every intermediate figure is
  visible, nothing is a black box.
- **You review exactly what HMRC will receive**: every CT600 box by number,
  plus the generated accounts and computations documents, before anything is
  sent.
- **A rehearsal is one click.** "Test in Live" runs your actual return
  through HMRC's full validation without filing it — use it before every
  real submission.
- **Filing is direct**: your Government Gateway credentials go from the form
  in front of you to HMRC and nowhere else. They are never written to disk.
- **Everything worth keeping stays on your machine**: your inputs and
  computed figures (including the carried-forward balances next year's
  return will need), the byte-exact submission, and HMRC's response.

## Who it's for — and honesty about limits

Micro-entities under FRS 105: single trade, 12-month accounting period, the
straightforward cases CATO used to cover. If your situation falls outside
what the app can compute correctly, it refuses clearly and tells you why,
rather than filing wrong numbers. The scope is documented in
`cato-the-younger-project-plan.md`.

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
(Copyright © 2020-2026 Cyberapocalypse Limited, GPL-3.0), which proved this
filing route works for a real company. Its source was the primary protocol
reference for our GovTalk and IRmark modules (which carry attribution
notices), and it runs as an independent test oracle in CI. This project
shares its licence so their work and ours stay part of the same commons.

## Development

```sh
npm install && npm test   # engine, IRmark, schema tests
npx tauri dev             # run the app
```

Architecture, protocol notes, test ladder and threat model live in
`cato-the-younger-project-plan.md`. `vendor/hmrc/` carries the CT600 schema
and business rules from HMRC's
[technical pack](https://www.gov.uk/government/publications/corporation-tax-technical-specifications-ct600-rim-artefacts)
(Crown copyright).

## Licence

GPL-3.0. Provided "AS IS", without warranty of any kind.
