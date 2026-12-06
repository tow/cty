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

Publisher: Datamediate Oy, as on the certificate. D-U-N-S 369276150;
business ID 3581888-1. Enter the name and address exactly as D&B holds them
(the address is the one in the Finnish business register). A company developer
account is needed: free since May 2026 (sign up at
storedeveloper.microsoft.com with a work account; the legacy Partner Center
flow may still ask for $99).

## Listing

**Name:** CTY

**Short description:** Free Corporation Tax filing for UK micro-companies.
Prepare and file the CT600 with HMRC from your own computer.

**Description:**

CTY prepares a UK micro-company's Corporation Tax return — the CT600, the
micro-entity accounts and the tax computation — on your own computer, shows
you every figure, and files them with HMRC using the company's own Government
Gateway sign-in.

It is for a private company limited by shares or by guarantee, including a
trading community interest company, that prepares micro-entity accounts, has
one business and a 12-month accounting period. CTY asks whether your company
fits before you start, and tells you plainly if it does not.

Your figures stay on your computer. CTY sends the return to HMRC and nowhere
else; there is no account to create and no subscription.

CTY is open source: https://github.com/tow/cty

**Features:**
- Guided questions in plain English, one at a time
- Builds the CT600, accounts and tax computation in the formats HMRC requires
- Checks the return against HMRC's published rules before you file
- Files directly with HMRC using your Government Gateway sign-in
- Keeps a record of the filed return and HMRC's acknowledgement
- Free, with no subscription

**Category:** Business › Accounting & finance

**Age rating:** the questionnaire answers "no" throughout (no user content,
no purchases, no location); expect 3+.

**Pricing:** Free. No in-app purchases (the tip link opens the browser).

**Screenshots:** `scripts/demo-video/store.mjs` makes them from the
fictional sample company (LARKSPINDLE DESIGN LTD), never a real return: the
eligibility check, a figures screen, the review, the filed return, at
2732×1536 (1366×768 doubled).

## Privacy answers

- *Does the product access, collect or transmit personal information?* Yes:
  it transmits the return and the Government Gateway sign-in to HMRC, at the
  owner's request. Nothing goes to Datamediate.
- *Error reports:* optional, off until the owner chooses to send them;
  scrubbed of every number, name, path and quoted text (D22). Declare as
  diagnostics, not linked to the person, not used for tracking.
- No advertising, no analytics, no account.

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
