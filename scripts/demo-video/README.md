# Demo video

Records `CTY-how-to.mp4`: a fictional company (LARKSPINDLE DESIGN LTD, a stand-in
Companies House record) walked from its company number to an accepted filing,
with captions. The Companies House pages and HMRC's answer are stubbed in
`harness.mjs`; nothing reaches either. Recorded from a release build, so no
developer-only controls appear.

```sh
cd scripts/demo-video
npm init -y >/dev/null && npm i playwright@1 && npx playwright install chromium
(cd ../.. && npx vite build --outDir scripts/demo-video/dist --emptyOutDir)
npx vite preview --outDir dist --port 5198 --strictPort &
node record.mjs
ffmpeg -ss 0.35 -i raw/*.webm -c:v libx264 -crf 16 -preset slow \
  -pix_fmt yuv420p -movflags +faststart CTY-how-to.mp4
```

The `-ss 0.35` trims the blank frames before the title card. To hand the video over, copy it to a new name and `mv` it into place: copying over a file a player has open freezes that player on one frame. When a screen's
fields or buttons change, update the steps in `record.mjs`; the balance sheet's
cash figure is the one that makes it balance (the reserve is calculated).

The published copy is on YouTube (https://youtu.be/CKsS761bCyU), embedded on
datamediate.com/cty by that ID; the video file is not committed to either
repo. A re-recording goes up as a new YouTube upload and the ID in the
`datamediate` repo's `cty/index.html` changes with it.

## Screen tour

`node tour.mjs` (after `record.mjs`, which leaves the filled return in
`filled.json`) screenshots every screen in every state into `tour/`: first
run, each step, filing, accepted, rejected, a sign-in failure, a send that
never left, a send HMRC never answered, the reopened app with a reply
outstanding, and that reply fetched. Read them through after any change to
the filing flow: the states are hard to reach by hand.

## Microsoft Store screenshots

`node store.mjs` (after `record.mjs`, with the preview server up) writes the
four listing screenshots into `store/` at 2732×1536: the eligibility check,
a figures screen, the review and the filed return. Retake them when those
screens change; `design/microsoft-store.md` says where they go.
`node store-art.mjs` writes the 1:1 box art and 2:3 poster art beside them,
from the icon's lettermark.
