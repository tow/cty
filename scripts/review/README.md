# Review harness

Headless walks of a built CTY, for reviewing the owner's journey. Nothing
reaches Companies House or HMRC: `lib.mjs` stubs both.

```sh
(cd scripts/review && npm i && npx playwright install chromium)   # once
scripts/review/serve.sh /tmp/cty-review/dist 5211                  # build, serve, prove it's this build
REVIEW_OUT=/tmp/cty-review/shots node scripts/review/tour.mjs      # every step of each journey
```

`serve.sh` refuses when the port serves another folder or an older build.
`tour.mjs` writes `<journey>-<step>.png` and `.txt` (the screen's text with
each control annotated). For a walk at an owner's pace, write a script on
`lib.mjs`: `session()`, `step()`, `capture()`, `chPage()` for a register
page, and `outcomes` for HMRC's answers.
