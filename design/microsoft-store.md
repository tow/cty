# CTY in the Microsoft Store

The Store takes the Windows installer CTY already builds, so this is a
listing, not a new build. What it buys: a Store install skips the SmartScreen
"unrecognised app" warning, and the listing carries a privacy declaration
reviewed by Microsoft. The Mac App Store is a separate, later decision (it
needs a sandboxed build without the updater and App Review each release).

## What the Store requires, and where CTY stands

| Requirement (MSI/EXE submission) | CTY |
|---|---|
| Versioned HTTPS URL to the installer, unchanged after submission | The release asset: `https://github.com/tow/cty/releases/download/v<version>/CTY_<version>_x64-setup.exe` |
| Authenticode-signed, chaining to the Microsoft Trusted Root Program; the Store does not re-sign | Signed in CI by Azure Artifact Signing (`AZURE_SIGNING_*`) |
| Standalone offline installer, no downloads during setup | The NSIS installer is self-contained (WebView2 is present on Windows 10/11) |
| Silent install switch | NSIS: `/S` |
| The app updates itself; the Store does not update EXE/MSI apps | The D20 updater does this |
| Privacy policy URL | https://www.datamediate.com/cty/privacy.html |

Publisher: Datamediate Oy, as on the certificate. The sign-up asks for the
D-U-N-S number: it and the other company details are in the private
`datamediate-context` repo's `company.md`. The company developer
account was created on 2026-12-07.

## Listing

Partner Center's limits (Microsoft Learn, checked 2026-12-07): description
10,000 characters with no URLs or HTML; short description 1,000, of which
some views show only the first 270; up to 20 features of 200 characters;
up to 7 keywords. Required: a description, one screenshot, the 1:1 box art,
a category and the license terms.

**Name:** CTY (reserved in Partner Center first)

**Short description:** Free Corporation Tax filing for UK micro-companies:
prepare the CT600, the accounts and the tax computation on your own
computer, and file them with HMRC.

**Description:**

CTY prepares a UK micro-company's Corporation Tax return (the CT600, the
micro-entity accounts and the tax computation) on your own computer, shows
you every figure, and files them with HMRC using the company's own
Government Gateway sign-in.

It is for a UK private company limited by shares or by guarantee, including
a community interest company that trades, that prepares micro-entity
accounts and has one business. It covers the ordinary things that happen to
such a company: a loss carried forward or back, money a director owed the
company, donations, equipment and cars, a little rent alongside the trade,
a long first period filed as the two returns HMRC expects, a dormant year,
and a Community Amateur Sports Club whose income is all exempt. CTY asks
whether your company fits before you start, and if it doesn't, it says so
and says why, rather than filing wrong numbers.

Your figures stay on your computer and go only to HMRC. There is no account
to create and no subscription. CTY sends anonymous usage statistics, which
hold nothing from your return and can be switched off in About; error
reports are sent only if you choose to.

CTY is free and open source.

**Features:**
- Plain-English questions, one at a time
- Reads your company's details from Companies House
- Builds the CT600, accounts and tax computation in the formats HMRC requires
- Checks the return against HMRC's published rules before you file
- Shows the tax to pay and when it is due
- Files directly with HMRC using the company's Government Gateway sign-in
- Keeps the filed return and HMRC's acknowledgement on your computer
- Free and open source, with no subscription

**Keywords:** corporation tax; CT600; HMRC; tax return; micro company;
company accounts; CATO

**Category:** Business (subcategory Accounting & finance where offered).

**Developed by:** Datamediate Oy. **Copyright:** Copyright © 2026
Datamediate Oy.

**License terms:** CTY is free software, licensed under the GNU General
Public License version 3. The full licence is in the program's source
repository, github.com/tow/cty.

**Website:** https://www.datamediate.com/cty/ **Support:**
https://github.com/tow/cty/issues

**Age rating:** the questionnaire answers "no" throughout (no user content,
no purchases, no location); expect 3+.

**Pricing:** Free. No in-app purchases (the tip link opens the browser).

**Art:** `scripts/demo-video/store-art.mjs` renders the 1:1 box art
(2160×2160, required) and the 2:3 poster art (1440×2160) full-bleed from
the icon's lettermark; `scripts/demo-video/store.mjs` makes the four
screenshots from the fictional sample company (LARKSPINDLE DESIGN LTD),
never a real return: the eligibility check, a figures screen, the review,
the filed return, at 2732×1536 (1366×768 doubled). Both write to
`scripts/demo-video/store/`, which is not committed; regenerate before
submitting.

## Privacy answers

- *Does the product access, collect or transmit personal information?* Yes:
  it transmits the return and the Government Gateway sign-in to HMRC, at
  the owner's request. Privacy policy:
  https://www.datamediate.com/cty/privacy.html. The live page must already
  name PostHog for statistics and error reports (the held-back `datamediate`
  commit, §4 of `plan.md`) when the submission goes in.
- *Usage statistics (D25):* on by default, said in the opening notice and
  switched off in About: listed events with a random install ID, nothing
  from the return, no IP address or location kept. Declare as anonymous
  product analytics, not linked to the person, not used for advertising or
  tracking across apps.
- *Error reports (D22):* off until the owner chooses to send them; scrubbed
  of every number, name, path and quoted text. Declare as diagnostics, not
  linked to the person.
- No advertising and no account.

## Each release, once listed

After the release is published: in Partner Center, open the CTY submission,
replace the installer URL with the new version's, and submit. Certification
takes up to a few days; until it clears, the Store installs the previous
version, which then updates itself.

## When the listing goes live

- README's status note says to download from datamediate.com/cty "and from
  nowhere else": add the Store listing as the second place.
- The download page links the Store badge beside the Windows installer.
- `architecture.md` gains the Store as a distribution channel; this file and
  its plan item go.
