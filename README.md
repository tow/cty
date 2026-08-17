# OpenFile CT600

A free, open-source desktop app that lets a UK micro-company prepare and file
its Corporation Tax return (CT600) — with iXBRL accounts and computations —
directly with HMRC, using the company's own Government Gateway credentials.

**Everything runs on your computer.** Your figures and credentials never touch
anyone else's server; the only thing sent anywhere is the return itself, to
HMRC. This software prepares and transmits the return **you** construct. You
are responsible for its accuracy. It is not tax advice.

## Who it's for

Micro-entities under FRS 105: single trade, 12-month accounting period, the
straightforward cases the closed CATO service used to cover. The app knows
what it can't do and refuses clearly rather than filing wrong numbers — see
the scope section of `openfile-ct600-project-plan.md`.

## How it works

- A guided form collects your figures in bookkeeping terms (CATO's categories).
- A pure TypeScript tax engine computes the CT due — marginal relief, AIA,
  writing-down allowances, losses — with every intermediate figure exposed.
- Generators produce iXBRL accounts (FRS 105, full members' set), iXBRL
  computations (HMRC CT + DPL taxonomies), and the CT600 XML, all validated
  against HMRC's published schemas in CI.
- The review screen shows every box and both documents; you confirm, then the
  app's small Rust core injects your credentials, submits to HMRC's
  Transaction Engine, and polls for the result.
- Test in Live is a first-class button: full HMRC validation with nothing
  filed — run it before every real submission.
- Everything worth keeping is saved locally: `return.json` (all inputs and
  computed figures, including the carried-forward balances you'll need next
  year), the byte-final `submission.xml`, and HMRC's response.

## Development

```sh
npm install
npm test                 # engine, IRmark, CT600 schema tests
npx tauri dev            # run the app
cd src-tauri && cargo test --lib   # Rust transport tests
```

Full validation (needs network access to HMRC/FRC schema hosts and a Python
with lxml + arelle-release installed):

```sh
IRMARK_ORACLE=python3 ARELLE_PYTHON=python3 npm test
```

`vendor/hmrc/` carries the CT600 v1.994 schema and business rules from HMRC's
[technical pack](https://www.gov.uk/government/publications/corporation-tax-technical-specifications-ct600-rim-artefacts)
(Crown copyright).

## Security

See the threat model in `openfile-ct600-project-plan.md` §5. Highlights:
credentials live in memory for seconds and are zeroized; the HMRC endpoint is
a compile-time constant; all documents are built through an escaping
serializer; document previews render in sandboxed iframes; the dependency
policy is minimalism (the tax logic has zero runtime dependencies).

**Download this software only from this repository's releases.** MIT-licensed
forks are legitimate, but a credential-handling tax tool is a phishing
template — check you're getting the real one.

## Prior art

[`cybermaggedon/ct600`](https://github.com/cybermaggedon/ct600) (GPL-3.0)
proved this filing route works for a real company and served as a protocol
reference and independent test oracle for this project. No code was reused —
this codebase is a clean-room implementation under MIT.

## Licence

MIT. Provided "AS IS", without warranty of any kind.
