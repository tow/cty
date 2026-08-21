# CTY — decision log

Product-level decisions that shape scope and architecture. Each entry records
what was decided, why, and what was deliberately left open — so future work
argues with the reasoning, not a half-remembered conversation.

---

## D1 (2026-08-21) — The free/paid line is CATO parity

**Decision.** If CTY ever charges for anything, the line between free and
paid is drawn at what CATO did. Everything HMRC's free service provided,
CTY provides free, forever — HMRC shouldn't have taken it away, and giving
it back is the founding motivation. Everything *above* that line is logic we
built to make a genuinely nice product, and is fair territory for a paid
tier.

**The classification test.** For any feature, ask: *did CATO do this?*

- **Below the line (free):** the guided form in CATO's bookkeeping
  categories; form arithmetic — totals, the balancing check, the tax
  computation derived from the entered figures; validation to the level
  CATO enforced (schema-valid, boxes consistent); direct filing to HMRC
  with the user's own Gateway credentials; Test in Live.
- **Above the line (paid territory):** checks CATO never made —
  plausibility and cross-checks that catch what DIY filings actually get
  wrong (the Companies House register cross-checks, unlawful-dividend and
  consistency checks); derivations that need judgment or inputs the form
  never asked for (the derived P&L reserve, as opposed to mere totals);
  the Companies House WebFiling co-pilot; year-2 carry-forward prefill;
  deadline reminders; the agent interface (D2).

**Why this line and not another.** An earlier candidate was "correctness
free, convenience paid" — but the CATO line is cleaner: it's a principle a
user understands in one sentence ("everything HMRC took away, free"), it
makes the free tier self-justifying rather than a crippled teaser, and it
gives an instant answer for every future feature. The correctness worry
mostly dissolves under it too: the free tier validates at least as well as
the service it replaces.

**The one place the claim can be poked.** CATO was a *joint* filing
service — the accounts went to Companies House in the same free flow.
Strict parity would put CH filing in free. We hold the line because
WebFiling itself remains free and open to anyone: the public good isn't
withheld, and what we'd charge for is the co-pilot that transcribes it for
you — convenience, not access. Phrase public copy deliberately here; never
claim "everything CATO did, free" without this nuance.

**Deliberately left open.**

- *Mechanism and price.* Per-filing fits the annual rhythm better than a
  subscription, and comparables (£80–100 per CT600 elsewhere) leave room
  for an obviously-cheap £25–35 assisted filing — but no mechanism is
  decided, and nothing is built. A donation link may exist alongside; it
  is goodwill signalling, not a revenue plan.
- *GPL.* The repo is GPL-3.0 and the above-the-line features are in it. A
  paid tier therefore sells the maintained, signed, convenient
  distribution — not secret code. Whether that's a build flavour, a
  hosted convenience, or something else is undecided.
- *The README.* Current copy promises everything free with no
  qualification. That stays true until a paid tier actually ships; the
  copy is reconciled then, not preemptively.

---

## D2 (2026-08-21) — Agent interface: the agent proposes, the engine validates, the human files

**Decision.** CTY will expose its preparation pipeline as an MCP server,
so a micro-entity owner can sit in an AI assistant and say "fill in the
figures for me" — with the assistant doing the interviewing and
transcription, and CTY's deterministic engine doing everything that must
be right.

**The shape.** The dangerous version of this feature is an LLM free-typing
figures into a form. The safe version — the only one we build — is the
LLM calling tools on the engine, where every proposed figure passes
through exactly the validation and plausibility layers a human's typing
would. Three rules are load-bearing:

1. **The agent never gets a submit tool.** The MCP surface ends at a saved
   draft (`return.json`, the app's own save format). Filing happens in the
   desktop app, after the human reviews the rendered return and confirms —
   the same review screen that is the wall of the liability position.
   "The AI filed my accounts without asking" is the headline this rule
   exists to prevent.
2. **Credentials never enter the agent's world.** Gateway credentials stay
   where they are today: typed into the Rust core at submit time, in the
   app, in memory for seconds.
3. **The engine is the authority.** Tool results return the engine's
   findings verbatim; tool descriptions instruct the model to ask the user
   for source figures rather than estimate, and to surface every check
   failure rather than smooth it over.

**Distribution, by assistant.** Claude first, as a local `.mcpb` bundle —
a double-click install for Claude Desktop, within reach of a tech-savvy
non-developer, and fully local, so it inherits the "your figures never
leave your machine" story intact. ChatGPT's MCP support is oriented around
*remote* connectors, so reaching that audience means hosting an endpoint —
which breaks the working principle ("you distribute software, you don't
operate a service") and is therefore a separate future decision, not a
default next step. If it ever happens, it is unambiguously above the CATO
line (D1): HMRC never gave anyone an agent interface.

**Why this may matter more than it looks.** The micro-entity owner's real
problem isn't typing figures into boxes — it's "I have a bank export and a
shoebox of receipts and I don't know what goes where." A conversation that
ends in validated boxes is closer to what they need than any form. The
form UI remains the canonical product; the agent interface is a second
door into the same engine.

**Work sketch:** `plan-mcp.md`.

---

## Open questions

### Q1 (2026-08-21) — We don't have full CATO parity even on the CT side

Sourcing the CATO comparison (`cato-comparison.md`) surfaced that CATO's
captured flow handled tax cases CTY v1 deliberately refuses: CT600A
loans to participators, property income, trading-loss carry-back,
charitable donations and grassroots sports relief — plus FRS 102
small-company accounts and charities. So "everything CATO did, free"
(D1's founding framing) is not currently true: the free tier restores
the micro-entity *core* of CATO, not its full CT scope.

To resolve, some mix of:

- **Grow scope to true parity** — implement the missing CT cases
  (CT600A and carry-back are the likeliest to hit real micro-entities;
  a director's overdrawn loan account is not exotic). Cost: each case
  is tax-engine work with its own test burden.
- **Reframe the promise** — the free tier is "CATO for micro-entities,"
  stated as such everywhere; the comparison doc already has the honesty
  section. Cost: weakens the one-sentence pitch, and every refused
  ex-CATO user is a small betrayal of the founding story.
- **Something between** — parity as a roadmap commitment ("the gaps are
  listed, they're being closed, refusals name them"), with the D1 test
  amended to "did CATO do this *for a micro-entity*?" in the meantime.

Undecided. Whatever the resolution, the constraint from
`cato-comparison.md` stands now: public copy never claims full CATO
parity while the gap exists.
