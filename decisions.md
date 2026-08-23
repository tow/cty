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

- *Mechanism and price.* **Still open.** A candidate mechanism is
  sketched in D4 (the agent as sole paid surface, per-tax-year signed
  key, merchant-of-record checkout) but D4 is marked undecided; nothing
  here is resolved. Original text:
  per-filing fits the annual rhythm better than a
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

## D3 (2026-08-23) — Q1 resolved: the promise is "CATO for micro-entities", and the micro-entity tax gaps close

**Decision.** The parity gap Q1 surfaced splits into two kinds of
missing, and each gets a different answer:

- **Tax cases that hit real micro-entities** — CT600A loans to
  participators, trading-loss carry-back, charitable donations and
  grassroots sports relief. These are genuine parity debts: a
  micro-entity CATO would have served gets refused by CTY. **They are
  implemented**, in that order of how often they bite (an overdrawn
  director's loan account is the single most common complication in a
  one-person company).
- **Scope that defines a different product** — FRS 102 small-company
  accounts, charities to £6.5m. These are not features CTY lacks but
  companies CTY isn't for: serving them means building a substantially
  different accounts product. They are **declared out of scope**, a
  product boundary rather than a debt.

**The D1 test is amended accordingly:** *did CATO do this for a
micro-entity?* That is the classification question for the free tier
from now on. "CATO for micro-entities, free" is still one sentence,
still true, and the founding story survives: ex-CATO users in the
second bucket need a different product, not a crippled version of this
one.

**Property income** stays refused for now: it was in CATO's flow, but a
micro-entity whose income is rent is a different computation path
(property business, not trade) with its own loss rules. It remains an
honest, named gap in `cato-comparison.md` — neither promised nor
declared out of scope. **Q2 raises that non-decision as an open
question.**

**Constraint carried forward.** Public copy still never claims full
CATO parity: the comparison doc's honesty section lists what remains
(property income, FRS 102, charities, joint CH filing).

---

## D4 (2026-08-24) — The agent is the paid tier; everything else is free

**Status: UNDECIDED (2026-08-24).** Recorded, then walked back the same
day: this whole construct — the agent as the sole paid tier, the
charging mechanics, the accountant-in-a-box scope — needs much more
thought before it counts as decided. Everything below is a candidate
line of thinking, kept so the reasoning isn't lost, binding on nothing.

**Decision (candidate).** The paid tier is the agent interface (D2) grown into the
accountant-in-a-box, and nothing else. D1's "above the line is fair
paid territory" narrows accordingly: the Companies House register
cross-checks, the plausibility layer, the derived P&L reserve, the
WebFiling co-pilot, year-2 prefill and deadline reminders all ride
free. The public sentence is: **"The filing is free. The accountant
is paid."**

**Why this line.** Three candidate paid surfaces were priced against
each other:

- *Everything above the D1 line* (D1's original framing) — collides
  with correctness: "pay us or we won't tell you your dividend was
  unlawful" is the optics D1 tried to escape.
- *The assistance cluster only* (co-pilot, prefill, reminders) — clean
  but thin: convenience features priced against a few pounds, not a
  product.
- *The agent only* — unambiguous under the D1 test (CATO never
  interviewed anyone), and the one feature priced against what the
  buyer actually pays today: an accountant's £300–800, because the
  expensive problem was never typing figures into boxes but "I have a
  bank export and a shoebox and I don't know what goes where."

A side effect strengthens the founding story: the free tier becomes
not just CATO parity but strictly better than CATO — every check and
derivation included — with no asterisks anywhere.

**What the paid product is.** The D2 MCP server grown from
transcription to the accountant's pre-work: bank-export
categorisation into the form's bookkeeping categories with per-line
provenance, the allowability interview (capital vs revenue, use of
home, the disallowables), director's-loan-account reconstruction
(feeding the CT600A logic), dividends checked against reserves as
declared. Output is where CTY begins: the guided form filled in,
engine-validated, human-reviewed, human-filed. D2's three rules are
unchanged — no submit tool, no credentials, the engine is the
authority. Scope extension is plan work in `plan-mcp.md`.

**Charging mechanics.** Chosen to preserve the working principle (no
server of ours, no accounts, no user data):

- **Merchant-of-record checkout** on the static site — Paddle or
  Lemon Squeezy, not raw Stripe: the MoR is legally the seller and
  handles UK/EU VAT on digital goods; the site stays static.
- **A signed licence key**, issued automatically at purchase. The key
  is a signed payload (tax year + expiry); the MCP server verifies
  the signature offline against an embedded public key. No
  activation server, no phone-home, nothing of ours to switch off —
  the same permanence promise as the filings.
- **Entered at `.mcpb` install time** via the bundle manifest's
  `user_config`, stored in the OS keychain by the host.
- **Per-tax-year, not per-filing, not subscription.** Per-filing
  needs metering, metering needs state, state needs a server —
  rejected. A "tax year 2026–27" key is one purchase per annual
  ritual; next year's key is a new purchase, not a renewal to manage.
  This supersedes D1's per-filing sketch.
- **Bring your own Claude.** The intelligence is the user's own
  Claude subscription, billed by Anthropic; our price is a pure
  software licence with zero marginal cost, and the copy says so.

**GPL position.** Everything stays GPL-3.0 in the open repo,
including the agent layer; what is sold is the signed, packaged,
supported bundle plus the key. A determined person can clone, strip
the key check, and build their own — that person was never a
customer, and their ability to do it is the openness claim made
credible. **Constraint:** we are sole copyright holders, which keeps
dual-licensing available later — but only while it stays that way.
Outside contributions to the agent layer are accepted under a CLA or
not at all; merging third-party code without one forecloses
relicensing permanently.

**Deliberately left open.**

- *Price.* The comparable is now "a fraction of an accountant", not
  an assisted-filing fee; £50–100 per tax year is the band to test.
  Nothing is committed.
- *Support boundary.* Paid users expect support, and "the AI
  misunderstood my shoebox" is open-ended. The engine-validates-
  everything architecture is the structural defence; a stated support
  boundary goes in the paid tier's terms when they are written.
- *ChatGPT / remote connectors.* Unchanged from D2: hosting an
  endpoint breaks the working principle and remains a separate future
  decision.

---

## Open questions

### Q1 (2026-08-21) — We don't have full CATO parity even on the CT side

**Resolved by D3 (2026-08-23).** Original text kept for the record:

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

---

### Q2 (2026-08-24) — Micro-entities with property income are not covered

CTY refuses property income (D3, and the honesty section of
`cato-comparison.md`). CATO handled it; a micro-entity landlord company
is not exotic — a one-person company holding a let flat is a common
shape, and it is precisely the kind of filer left stranded when CATO
closed. The refusal is currently a *deferral*, not a boundary: D3 put
FRS 102 and charities firmly out of scope, but left property income
"neither promised nor declared out of scope". That is the thing to
settle.

What makes it non-trivial: a property business is a separate
computation path from the trade — income and expenses computed under
their own rules, its own loss stream (property losses carry forward
against future property profits, not against trading profits), and its
own CT600 boxes (190/195 rather than the trading boxes), plus the
question of what a company with *both* a trade and a rental looks like
in a form built around one trade.

The options, roughly:

- **Implement it** as a second computation path, on the D3 grounds that
  it hits real micro-entities. Cost: engine work comparable to the D3
  batch, plus form and accounts surface for a second income stream.
- **Declare it out of scope**, moving it into D3's second bucket
  alongside FRS 102 — "a different product, not a missing feature" —
  and say so plainly in the refusal and the public copy.
- **Cover the simple case only** — rental as the company's sole
  activity, no mixed trade-and-property, no property losses brought
  forward — and refuse the rest by name.

**Costed (2026-08-24): `plan-property-income.md`.** Two things came out
of the costing.

*The unit of work is bigger than it looks.* It is really **property
income plus non-trading loan relationships**: a company's mortgage
interest is a loan-relationship debit, not a property expense, and CTY
models no such thing. Property income without it would refuse the
mortgaged landlord — nearly every incorporated landlord there is. Roughly
half the estimated 1,200–1,600 lines is that half.

*The parity premise is now sourced, and it does not hold.* HMRC's own
eligibility page — "Check if you can use the HMRC Corporation Tax online
filing service", last updated 1 April 2022 and unchanged to closure, now
recorded as [ELIG] in `cato-comparison.md` — says the service could
report **"gross income from property up to £5,200 (expenses should not be
greater than income)"**, and only for a company that **"must have income
from the profits of a single UK trade"**. Investment companies and
commercial property management companies were excluded by type outright.

So a landlord company was never a CATO user: no trade, and excluded by
type. CATO's property pages served a *trading* company with incidental
rent, capped at £5,200 gross, and structurally incapable of showing a
property loss. Under D3's test — *did CATO do this for a micro-entity?* —
the answer for the case Q2 is really about is **no**.

**That settles the framing, not the decision.** Serving landlord
companies is a product decision about a new market, not a parity debt, so
it no longer inherits D1's "everything HMRC took away, free" argument and
has to justify itself on its own. Three options remain, re-stated in
light of the sourcing:

- **Out of scope**, with property income moved into D3's second bucket
  beside FRS 102 and charities — the option the sourcing most supports,
  and the cheapest honest answer.
- **Build it as a deliberate expansion**, priced as new-market work in
  `plan-property-income.md`, with no claim that it restores anything.
- **Match CATO exactly** — gross rent to £5,200, expenses never exceeding
  income, alongside a trade — which is genuine parity, needs no loss
  stream and no loan-relationship work, and is a small fraction of the
  full cost. It closes the parity gap completely while leaving the
  landlord company refused by name.

Until this is decided, the refusal stands and the gap stays named.
