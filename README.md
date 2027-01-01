# CTY

Free, open-source Corporation Tax filing for UK micro-companies. CTY prepares
the CT600, the accounts and the tax computation on your own computer, shows
you every figure, and files them with HMRC using the company's own Government
Gateway sign-in. No subscription, no account with anyone but HMRC.

> **Status: 0.9.1, pre-release.** CTY passes HMRC's published schema and
> business rules over every return shape it can produce. It is still new: check every figure on
> the review screen before you file, as you would with any new tool. Download it from
> [datamediate.com/cty](https://www.datamediate.com/cty/), which links to
> this repository's releases, and from nowhere else.

## Why it exists

For over a decade HMRC ran a free online service — Company Accounts and Tax
Online, CATO — where a small company typed in its figures and filed its
return and accounts. HMRC switched it off on 31 March 2026. Since then every
company must file through commercial software, and the official guidance is
to buy some.

For a company with an accountant that changes nothing. CATO existed for the
companies without one: hundreds of thousands of micro-entities with one
trade, simple accounts and a filing that takes an afternoon a year. For them
the change means paying a subscription and sending their figures through
somebody else's servers to meet a legal duty.

The protocol HMRC accepts is published. CTY speaks it, from your desk, for
free — the guided, one-form experience CATO offered, as software you can
inspect and keep.

## Is it for your company?

CTY is for a **UK private company limited by shares or by guarantee** —
including a community interest company that trades — that prepares its own
**micro-entity accounts**, has **one business** and a **12-month accounting
period**. A long first period is handled as the two returns HMRC expects.

The ordinary things that happen to such a company are covered:

- a loss, carried forward, set against the year's other income, or carried
  back to last year for a repayment
- money a director or shareholder owed the company at the year end
- donations to charity or grassroots sport
- equipment bought and sold, including things built into a building such
  as heating or air conditioning, and cars
- a little rent, up to £5,200 a year alongside the trade
- a tax-avoidance scheme reference HMRC has told the company to disclose
- a dormant year: no trade and no income, filed as the nil return HMRC wants
- a Community Amateur Sports Club (CASC) registered with HMRC, set up as a
  company, whose income is all exempt: the club's CT600E and accounts

CTY can't prepare the return for a company that:

- is a parent or subsidiary — owns more than half of another company, or is
  more than half owned by another company
- is a registered charity
- is an investment, insurance or financial company, or manages a building
  for its owners or leaseholders
- is a members' club, other than a CASC, whose money comes from its own members
- has fuller accounts prepared by an accountant (FRS 102), or audited accounts
- runs two separate businesses, each with its own books
- sold property, shares or another investment this period for more than it
  paid
- is claiming Research and Development tax relief
- paid any of this period's Corporation Tax before the period ended: CTY
  counts all of it as still owed
- has been told by HMRC or an accountant that the return needs
  supplementary pages, other than for a director's loan

Nor for a PLC, an LLP, a partnership, a sole trader, a registered society or
an unincorporated association, which CTY reads from the Companies House
register. Where the company is outside that line, CTY says so and says why,
rather than filing wrong numbers. Loans or a carry-back in a long first
period, the sale of an electric car bought new, and amended returns are
also refused by name. The full boundary is in `architecture.md`.

## What you do

Have ready: the company's registration number, its 10-digit UTR from an HMRC
letter, the Government Gateway sign-in enrolled for Corporation Tax, the
year's figures, and last year's tax computation if the company has filed
before.

1. **Your company.** Type the registration number. CTY reads the public
   Companies House page and fills in the name, what kind of company it is,
   its nature of business, its accounting period and, where there is one,
   its director. Confirm that none of the situations above describes the
   company.
2. **Company details.** Check the period, the UTR and the director who
   approves the accounts, and give the date the directors approved them.
   A period longer than 12 months is said here: HMRC needs two returns,
   and CTY prepares both.
3. **Income & expenses.** Each expense category's total from the accounts,
   leaving out Corporation Tax, then how much of it went on costs that can't be claimed against tax,
   donations among them. Rent has its own section.
4. **Allowances & losses.** Equipment bought and sold, cars, losses, and any
   money a director or shareholder owed the company. The step ends with the
   Corporation Tax for the period and how it is worked out.
5. **Balance sheet.** The year-end figures. Leave this period's Corporation
   Tax out of what the company owes: CTY adds it. The profit and loss
   reserve is worked out for you.
6. **Review & file.** Every CT600 box by number, the accounts and the
   computation CTY has produced, and the working behind the tax. Check
   every figure, then file.
7. **Companies House.** The accounts also need filing there. CTY lays your
   figures out in WebFiling's order to copy from, once the balance sheet
   balances, last year's column included, and the date the directors approved
   the accounts is given, with your usual sign-in.
   A community interest company files through the CIC service instead, with
   form CIC34, which CTY does not prepare.

CTY keeps your return as you type, so closing the app loses nothing: it
reopens where you were. Errors sit beside the field they concern. Nothing
is sent until you tick the declarations and press **File the return**. Once
HMRC accepts it, the return is kept as filed. **Export** puts it in a folder
for the company's records: the CT600, accounts and computations as pages
anyone can open or print, HMRC's acknowledgment, and the return itself,
which CTY can open again.

## What it checks

- **The company against the register**: that the number exists, the name
  matches, the company is active, the kind of company is one CTY serves, the
  period agrees with the accounts date Companies House expects, and the
  approving director is on the officers list.
- **The accounts**: that the balance sheet balances (the message gives the
  difference and what to check, in order), that dividends do not exceed
  distributable profits, that depreciation implies fixed assets, and that
  negative cash is entered as an overdraft.
- **The tax**: the UTR check digit, the micro-entity size limits, periods
  that have not ended or run over 18 months, and costs that can't be claimed
  that come to more than the expenses.

Errors block filing. Checks ask you to look again. If HMRC still rejects
the return, nothing is filed: CTY shows each error against the box and step
to fix, and you file again.

## Where your data goes

Nowhere but HMRC. The one exception is error reports, which CTY asks
about once, when you start: if you choose to send them, CTY sends a
report when something goes wrong. A report holds the error and where in
CTY it happened, never the return. You can change the choice in About. The Government Gateway sign-in goes from the form in front
of you to HMRC and is never written to disk. The HMRC address is fixed when
CTY is built and cannot be redirected by any setting. Companies House is read
from its public pages, with no account or key. Your figures and documents are
exported where you choose, on your machine; until you start a new return,
CTY also keeps the current one in its own storage there. The threat model is in
`architecture.md`.

Download CTY from [datamediate.com/cty](https://www.datamediate.com/cty/) or
this repository's releases. Each file is built by GitHub Actions from this
repository, with a build attestation that ties it to the run and commit that
produced it. To check one yourself, with the GitHub CLI:

```sh
gh attestation verify CTY_0.9.1_universal.dmg --repo tow/cty
```

This software prepares and transmits the return **you** construct. You are
responsible for its accuracy. It is not tax advice.

## Tipping CTY

We don't think anyone should have to pay to file their own company's
taxes, so CTY is free and will stay free. If it has helped you and you'd
like to say thank you, you can leave a tip: £20 is suggested, and you
choose the amount. The app offers this in two places: on its About page,
and once HMRC has accepted your return. Tipping opens a payment page in
your browser. CTY sends nothing about you, records nothing, and works
exactly the same whether you tip or not.

## For developers

```sh
npm install
npm run setup:oracles     # once per checkout: lxml + Arelle into ./.venv
npm test                  # ~5 minutes; includes the Arelle iXBRL qualification
npx tauri dev             # run the app
```

The tests find `./.venv` on their own. Three testing universes back the
product: every CT600 submission structure the model can produce (32,026,
through HMRC's schema, business rules and IRmark), every iXBRL obligation
the emitters own (256, through Arelle), and every question on the form (held
to a contract and a cost model).

To submit against HMRC's developer test service (TPVS) rather than live,
build with the `tpvs` cargo feature — a distinct binary, never a runtime
switch:

```sh
npx tauri dev --features tpvs
```

Your SDST-issued vendor ID goes in an untracked `.env.local` as
`VITE_HMRC_VENDOR_ID=<id>`. It is never committed: it identifies one
registration, so forks register for their own.

The tip page is set at build time with `CTY_TIP_URL=https://…`; a build
without it asks for no tip.

Scope and architecture are in `architecture.md`; `CLAUDE.md` is the
working guide. `vendor/hmrc/` carries the CT600
schema and business rules from HMRC's [technical
pack](https://www.gov.uk/government/publications/corporation-tax-technical-specifications-ct600-rim-artefacts)
(Crown copyright).

## Prior art

CTY builds on [`cybermaggedon/ct600`](https://github.com/cybermaggedon/ct600)
(© 2020–2026 Cyberapocalypse Limited, GPL-3.0): its source was the protocol
reference for CTY's GovTalk and IRmark modules, which carry attribution
notices, and it runs as an independent oracle in CI. CTY shares its licence so
that their work and ours stay part of the same commons.

## Licence

Copyright © 2026 Datamediate Oy. GPL-3.0. Provided "AS IS", without warranty
of any kind.
