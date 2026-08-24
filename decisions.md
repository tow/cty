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

## D5 (2026-08-24) — Q2 resolved: property income is matched to CATO exactly, and no further

**Decision.** CTY supports property income in precisely the shape CATO
supported it, and in no larger shape: **gross income from a UK property
business up to £5,200, with expenses never exceeding that income, and
only for a company that also has a single UK trade.** Everything past
that line stays refused by name — the company whose only activity is
letting, property losses in any form, overseas property, non-resident
landlord companies. This fixes the target; it schedules nothing.

**Why this line.** Because it is the line, exactly. HMRC's eligibility
guidance for the service — *"Check if you can use the HMRC Corporation
Tax online filing service"*, last updated 1 April 2022 and verified
unchanged to 9 March 2026, three weeks before closure — says the service
could report *"gross income from property up to £5,200 (expenses should
not be greater than income)"*, and that a filer *"must have income from
the profits of a single UK trade"*. Investment companies and commercial
property management companies were excluded by type. The sourcing and its
provenance are in `cato-comparison.md` under [ELIG].

So the landlord company was never a CATO user: no trade, and excluded by
type. Q2 had been arguing about a debt that does not exist. Under D3's
test — *did CATO do this for a micro-entity?* — £5,200-alongside-a-trade
is a **yes** and everything beyond it is a **no**, and D1 answers the rest:
a case CATO never served has no claim on the free tier's founding promise.

**What the line buys.** The three expensive things all fall away:

- **No property loss stream.** Expenses cannot exceed income by
  construction, so a property loss cannot arise. No s62/s63 relief, no
  carried-forward property losses, no box 250, no losses-arising pair.
- **No loan relationship work.** The £5,200 company is a trading company
  with incidental rent — not a mortgaged landlord. CATO refused *"complex
  loan-relationship entries"* and *"non-trading income (except interest
  received)"* outright, so nothing here obliges CTY to model a non-trading
  debit. This is the half of `plan-property-income.md` §4 that disappears.
- **No second capital allowances pool.** No property business to hang one
  on that the trade does not already have.

What remains is small: a receipts-and-expenses pair in the input model,
CT600 box 190, the UK property hypercube section in the computations
document (whose dimensions are already worked out in
`plan-property-income.md` §1), a form section, and the refusals that hold
the £5,200 and expenses-not-exceeding-income lines — which are the
load-bearing part, because silently computing a case past the line is
exactly the failure `cty-project-plan.md` §1 exists to prevent.

**What it deliberately does not buy.** The incorporated landlord — the
growth market, and the people most likely to search for a free CT600
tool — is refused, clearly and by name. That is the trade accepted here:
CTY's promise stays "CATO for micro-entities", kept literally, rather
than becoming "CATO plus a property product" on the strength of a parity
argument that turned out to be false. `plan-property-income.md` keeps the
full costing of the larger build; if that decision is ever revisited it
will be as a deliberate expansion, priced as new-market work, not as a
debt being paid.

**Deliberately left open.**

- *When.* Nothing is scheduled. The gap is named in
  `cato-comparison.md` until it is built.
- *Whether the £5,200 test is gross-per-period or annual*, and how it
  prorates for a short period — the guidance says "gross income from
  property up to £5,200" without qualifying it. To pin down before
  implementing; the refusal message depends on it.
- *The residual parity items* the same sourcing surfaced, now Q3.

---

## D6 (2026-08-24) — Cars get their own section, and the special rate pool is refused by name

**Decision.** Cars leave the Annual Investment Allowance box and get a
card of their own with three answers, which between them cover every car
a micro-company can buy:

- **A new, unused zero-emission car** takes a 100% first-year allowance
  (s45DA CAA 2001). The whole cost is relieved in the year and nothing
  enters the pool.
- **Any other car CTY can handle** — 50g/km or less, or a second-hand
  electric one — joins the main pool at the ordinary writing-down rate,
  with no first-year relief.
- **A car over 50g/km** is **refused**. It belongs in the special rate
  pool at 6%, which CTY does not model, and the main pool would relieve
  it three times too fast.

**Why now, and why all three.** This closes Q3's first bullet, which was
the only item in that question that could produce a **wrong return rather
than a refusal**: cars are outside the AIA by s38B CAA 2001 whatever their
emissions, and nothing in the app so much as mentioned a car. A director
who bought one and entered it as equipment got 100% in year one instead of
18%.

Naming cars on the AIA box alone would not have fixed it, because there
was no correct box to send them to instead: CTY had no first-year
allowance at all, and no route into the main pool that did not go through
the AIA box first. Fixing the label without building both routes would
have turned a wrong return into a dead end. Hence all three answers
together — and hence the refusal, which is the honest third case rather
than an omission.

**The sunset date came from HMRC's own rules, not from us.** The
first-year allowance is refused outright once the return period starts on
or after 1 April 2026, because HMRC rejects the claim then: the
`CapitalAllowances` component of boxes 726/727 must not be submitted for
such a period (assertion `a_F252.0` in `vendor/hmrc/CT-2014-v1-994.sch`,
rule 9388 in `rejection-map.json`). The same pair of files supplied the
box numbers, which is worth recording because the spec document that
`src/docs/boxes.ts` was otherwise transcribed from is not in this repo:
box 726 is the allowance, 727 the balancing charge. A period that merely
*straddles* 31 March 2026 gets a warning instead — CTY does not capture
the date each car was bought, and HMRC accepts the return.

**Deliberately left open.**

- *The computations document tags every other allowance and not this
  one.* The taxonomy concept was never confirmed, because Arelle needs
  network access to the HMRC and FRC schema hosts. TODO item 9.
- *Box 760.* Whether a first-year-allowance car belongs in the qualifying
  expenditure memorandum is unsettled without the spec document. TODO
  item 10.
- *Disposing of a car that took the allowance* raises a balancing charge
  CTY has nowhere to put. TODO item 11.
- *The special rate pool itself.* Refusing is the answer for now, not a
  promise to build it. If it is ever built, the >50g/km question becomes
  a figure rather than a refusal.
- *The other two bullets of Q3* — CT600E/CT600J and the non-limited
  organisation types — are untouched and stay open.

---

## D7 (2026-08-24) — ATED is asked about, because it cannot be derived

**Decision.** The balance sheet step asks one yes/no question — *does the
company own residential property?* — and a **yes** produces a warning that
names the Annual Tax on Enveloped Dwellings, its 30 April deadline, and the
fact that the relief has to be claimed on the ATED return. It stays a
warning: the CT600 CTY produces is not wrong, it is silent about a
different return.

**Why ask rather than derive.** There is no derivable trigger. ATED
attaches to **holding** a UK dwelling worth over £500,000, not to letting
one, so a trading company CTY already serves today — a flat on the balance
sheet, no rent at all — is inside it. And a fixed-assets threshold cannot
find that company: FRS 105 carries property at **cost**, so a dwelling
bought for £150,000 and now worth £600,000 shows as £150,000. The question
is the only honest mechanism, and it is independent of D5 — this applies to
the current product, not a future property one. Background:
`plan-property-income.md` §6.

**Deliberately left open.** CTY files neither the ATED return nor the
relief claim, and the warning says so. Whether it ever should is not
raised here.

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

**Resolved by D5 (2026-08-24).** Original text kept for the record:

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

---

### Q3 (2026-08-24) — Three parity items the CATO eligibility page surfaced

**Low emission cars — the first bullet — resolved by D6 (2026-08-24). The
other two are still open, so the question stands with its original text:**

Sourcing [ELIG] for Q2 produced a definitive list of what CATO could
report, and three items on it are not answered anywhere in CTY's scope:

- **Low emission cars.** CATO could report them; its exclusion list
  refuses "capital allowances (except for specific plant and machinery,
  AIA and low emission cars)", so they were explicitly in. CTY has no
  first-year allowance at all — a zero-emission car entitled to a 100%
  FYA has nowhere correct to go, and worse, nothing stops a user putting
  it in the AIA box, where cars do not belong. This is the only item of
  the three that can currently produce a **wrong return rather than a
  refusal**, so it needs at minimum a refusal, and probably the
  allowance.
- **CT600E and CT600J.** CATO filed both alongside CT600A. E is the
  charity and CASC claim page — largely moot given D3 put charities out
  of scope, but CASCs and members' clubs were CATO users. J is the
  tax-avoidance-scheme disclosure page, vanishingly rare at micro scale.
- **Organisation types.** CATO served community amateur sports clubs,
  members' clubs and other unincorporated organisations, and community
  interest companies, not only limited companies. CTY assumes an FRS 105
  limited company throughout.

None of these is decided. The first is the one that matters, and it has a
concrete code item in `TODO.md` (items 1 and 2) because it can produce a
wrong return today, not merely a refused one.

*Since written: the first was decided by D6 and the code items closed with
it. CT600E/CT600J and the organisation types remain undecided.*

---

### Q4 (2026-08-24) — The document corpus contains no documents

The corpus (rung 5 of the test ladder, plan §3.9) is named for documents
but validates submissions. Extending it to the two attachments is item 7
in `TODO.md`, which prices the enabling work. What is *not* settled — and
what should be, before that work starts — is what shape the extension
takes, because the obvious answer looks wrong.

**What is already true.** `prepare()` builds the accounts and the
computations for every case it prepares (`prepare.ts:138,152`) — one set
of accounts per case, one computations per return within it — so a CI run
at `CORPUS_SIZE=2000` already produces several thousand documents a
build. They travel inside
`submissionXml` as base64, where the CT600 schema sees an opaque string
and the business rules never reach. `corpus.test.ts` writes out the
CT600, the submission and the input, and drops the rest. So the documents
are not missing; they are unlooked-at, and the whole cost of a document
corpus is validation, not generation. Meanwhile Arelle — the only oracle
that reads inside an attachment — sees seven hand-written fixtures.

**Why "the same thing, but for documents" is probably the wrong answer.**
The CT600 corpus needs mass because it hunts arithmetic: every defect it
was built for was a *value* defect (whole-pound subtraction, apportionment
rounding, a relief window off by a day), and values are dense, so more
samples genuinely buy more evidence. Arelle judges something else —
dimensional validity against the definition linkbase, mandatory items,
units, context integrity. That is *structure*, and the structure of these
two documents varies over a small, enumerable inventory:

- The computations document has some thirty optional lines, each gated by
  a predicate of its own in `computations.ts`, plus a disallowable row per
  expense category that carries one, plus a few context-shaping axes: one
  financial year or two, trade-level versus company-level facts, the long
  period's two documents against a single period's one.
- The accounts document is smaller still — the prior-year column, the
  unpaid-share-capital row, and whichever facts come out negative are
  nearly the whole of it.

Random sampling hits the common predicates within a few dozen cases and
then spends the remaining nineteen hundred and fifty revalidating
structures it has already seen; the rare combinations it reaches by luck
or not at all, which is item 8's independent-draws problem turning up in
a second place. Ten thousand random documents would not find a taxonomy
violation in a fact none of them emits, and two thousand are no better
than fifty at emitting the ordinary ones. Mass is the right instrument
for the CT600 and the wrong one here.

**So the likely shape is: cover the inventory deliberately, sample only to
find it.** Three parts, which can be built independently:

- **A shape key per document.** The unit of coverage is not the case but
  the fact: `(concept, context shape, unit, sign)`, collected into a set
  per document. Concept and context are what Arelle judges; sign belongs
  in the key because it is value-dependent (`ixbrl.ts:96` sets `@sign`
  from the number itself), and is therefore the one place where the
  arithmetic reaches into the structure the taxonomy polices.
- **Generate cheaply, validate rarely.** Run the full corpus as now, key
  every document, and send to Arelle only the documents whose key set has
  never been seen. The rotating CI seed then becomes a converging search
  rather than a fresh two thousand each run, and it feeds the same
  coverage ledger item 8 wants for the Schematron contexts — with one
  difference that matters: the document inventory is finite and small, so
  it can be driven to *complete* coverage rather than estimated with a
  3/n bound. For the rule set a bound is the honest instrument; here it
  would be settling for less than the evidence allows.
- **A cheap structural check over everything else.** Every `contextRef`
  and `unitRef` resolves; every concept exists; the dimension combination
  appears in a table extracted once from the definition linkbase; the
  mandatory report metadata is present. Milliseconds per document, so it
  can run over all two thousand. But it is *our* reading of the taxonomy —
  a fixture we wrote, and §3.9's lesson applies to it exactly — so it can
  only ever decide what to send to Arelle, never stand in for it.

**What the corpus cannot currently vary.** The generator pins the company
name, the principal activity and the director (`corpus.ts`: "Corpus
Testing Ltd", "Software development", "Jane Doe"). Those are precisely the
values that land inside fact content rather than in an attribute, so the
escaping path that the fixtures test with one `&` is never exercised by
volume. Independent of everything above, and cheap.

**What none of this would prove.** Arelle judges conformance to the
taxonomy; ChRIS judges acceptance, and the two are not the same set. Both
rejections the generators carry scar tissue for — 3312 for missing report
metadata, 3321 for a stale taxonomy vintage — were learned on TPVS, from
a validator we cannot run locally. A green document corpus lowers the
probability of a submission-time rejection; rung 6 remains the only oracle
for that class. Part of the value of building this is making TPVS rounds
rarer, not making them unnecessary.

**A corpus of *other people's* documents is a different thing, worth
naming so the two don't get conflated.** Every document CTY has ever
validated, CTY wrote; Arelle keeps that from being circular, but only
about conformance. Real accepted micro-entity iXBRL accounts are public
at Companies House, and they would answer a question nothing in this repo
currently answers: what accepted filings actually contain — including
whether the FRS-102 entry point for FRS 105 accounts is really what
practice does, which `accounts.ts:23` justifies with "as accepted filings
in the wild do" and no cited example. What such a corpus would *not*
reach: the computations, which nobody publishes, and the CT600 itself.
And CTY has no reader, so these would be reference material for a human,
not test inputs — which also means fetching them on demand rather than
vendoring third-party filings into the repo.

**Undecided, and in this order.**

1. Whether the document corpus is a fixed enumerated set committed as
   golden files (diffable — a taxonomy bump shows up as a reviewable
   diff — but churning on every template change), a coverage-driven set
   derived from the random corpus at run time (no churn, no diff), or a
   small golden set beside a derived one.
2. Whether the shape key above is the right key. It is a guess, and the
   cheapest way to test it is to build it: keying two thousand corpus
   documents needs no Arelle, no network and no vendored taxonomy, and
   the resulting count of distinct shapes settles most of this question.
   Nobody has measured it. Until someone does, the sizing argument here
   rests on reading the generators, not on a number.
3. Item 7's three enabling steps (cache, vendor, batch) are prerequisites
   for validating documents in bulk, but not for the measurement — which
   is the argument for doing the measurement first.
