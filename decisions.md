# CTY — decision log

Product-level decisions that shape scope and architecture. Each entry records
what was decided, why, and what was deliberately left open — so future work
argues with the reasoning, not a half-remembered conversation.

A decision that leaves a case to the owner, unasked or unserved, because
it is rare cites evidence of how common it is. "Rare" without evidence is
not a reason. (D30 first called a leased car over 50g/km rare, and it is
ordinary.)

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

**Work sketch:** `design/mcp.md`.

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

**Historical position, superseded by D5.** Property income stayed refused at
this point: it was in CATO's flow, but a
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
authority. Scope extension is plan work in `design/mcp.md`.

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
  debit. This is the half of `design/property-income.md` §4 that disappears.
- **No second capital allowances pool.** No property business to hang one
  on that the trade does not already have.

What remains is small: a receipts-and-expenses pair in the input model,
CT600 box 190, the UK property hypercube section in the computations
document (whose dimensions are already worked out in
`design/property-income.md` §1), a form section, and the refusals that hold
the £5,200 and expenses-not-exceeding-income lines — which are the
load-bearing part, because silently computing a case past the line is
exactly the failure `architecture.md` §1 exists to prevent.

**What it deliberately does not buy.** The incorporated landlord — the
growth market, and the people most likely to search for a free CT600
tool — is refused, clearly and by name. That is the trade accepted here:
CTY's promise stays "CATO for micro-entities", kept literally, rather
than becoming "CATO plus a property product" on the strength of a parity
argument that turned out to be false. `design/property-income.md` keeps the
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

*Amended 2026-12-08.* Bank charges and interest in the trade's expenses no
longer refuse a return with property income
(`scope.property.borrowing-interest-ambiguous`, which told the owner to
move bank charges to other expenses). The property card's list already
names "interest on borrowing used to buy or improve the property", and the
owner confirms none of it applies before the return can be filed, so
interest left in the expenses is the trade's: a trading loan-relationship
debit, deducted with the trade (CTA 2009 s297). The refusal asked a question
the confirmation had answered. Found by the journey review of 2026-12-07.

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
  it three times too fast. *(Served since 2026-12-07: see the amendment
  below.)*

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

**Updated 2026-09-06.** HMRC extended the allowance to expenditure incurred
by 31 March 2027. Its current online service still rejects dedicated box 726
for periods beginning from 1 April 2026 (`a_F252.0` in the vendored
Schematron), so HMRC's transitional guidance directs an in-trade claim to
other-allowances box 725 until the service is updated. CTY follows that route
and continues to report the expenditure in box 760. A period that straddles
the final qualifying date gets a warning because CTY does not capture each
car's purchase date.

**The audit edges were closed 2026-09-06.** The computations use the exact
`MainPoolFYAForCarsWithLowCO2Emissions` taxonomy fact; box 760 reports the
zero-emission-car FYA expenditure and excludes AIA-only expenditure; and the
Cars card hard-refuses a disposal of a car previously relieved in full,
because the required separate disposal value and possible balancing charge
are not modelled.

*Amended 2026-10-12 (plan 2.9):* the owner-facing line asks whether the
company sold or scrapped an electric car *it bought new*, not one "whose
full cost was claimed in the year it was bought" — which is the
allowance's name for it, not something an owner can check. New is the
condition for the first-year allowance and claiming it is the default, so
the plainer line refuses the same cases plus the rare new car on which the
allowance was not taken.

**Deliberately left open.**

- *The special rate pool itself.* Built on 2026-12-07 for cars (below).
- *The remaining bullets of Q3* — CT600E and the non-limited organisation
  types — are untouched and stay open. CT600J was subsequently resolved by
  D8.

**Amended 2026-12-07: cars over 50g/km are served.** Almost every new
petrol or diesel car emits more than 50g/km, so the refusal turned away
nearly every company that bought one. A car over 50g/km now has its own
figure and goes to the special rate pool (s104A CAA 2001), written down at
6% (s104D; Finance Act 2026 changed only the main rate), with the same
short-period reduction and long-period split as the main pool. The pool's
brought-forward value is asked beside the main pool's, and money for a car
over 50g/km sold or scrapped is its own figure, shown once the pool exists:
proceeds must leave the pool the car is in, and one figure split by the
owner would ask a question about an allocation, where two figures ask only
what happened. A negative pool is a balancing charge. The CT600 carries
boxes 695 (allowance) and 700 (balancing charge); the computation shows
the pool's allowance, charge and carried-forward value. The car stays out
of the AIA, as s38B requires.

Still refused, under `carDisposal`: the sale of a new electric car whose
full cost was relieved. The carOverEmissions line leaves the equipment
list. CTY does not apply the small-pools write-off (s56A) to either pool,
a claim it never makes.

**Amended 2026-12-07: things built into a building are served.** An owner
who bought an air-conditioning unit or a boiler typed it into "Equipment
bought this period", and only the list below the cars refused it
(`specialRatePool`). For a micro company the refusal bought nothing: the
AIA relieves integral features in full, like any plant, and a micro
company's spending stays far below the £1m cap. What the special rate
pool changes is only where the AIA is reported, a brought-forward special
pool, and the sale of a fixture. So:

- *One figure, asked once there is equipment:* "Of that, things built
  into a building — its electrical system or lighting, cold-water pipes,
  heating or hot water, air conditioning, lifts, insulation, solar panels
  or shading". It names the integral features of s33A CAA 2001 an owner
  meets (electrical and lighting systems, a cold water system, heating and
  hot water, air conditioning, lifts, external solar shading), thermal
  insulation (s28) and solar panels (s104A). Cold water is named as
  "cold-water pipes", not "plumbing": drains and sewerage are part of the
  building (s21 List A) and take no allowance, and "plumbing" would pull
  them in. (Added 2026-12-07: the first wording left cold water out as
  something a micro company "rarely buys apart from a building", without
  evidence; a fit-out of a kitchen, toilet or salon basin runs cold-water
  pipes, so it is ordinary.) A note beside it says cabling for
  computers, phones or alarms is equipment: it is List C item 8 (s23),
  main-pool plant, and "electrical system" alone pulls it in. The same
  note asks for long-life assets (s91) only past the s99 de minimis of
  £100,000 a year, below which they are ordinary plant. It is a figure
  within the equipment, not a second list or a refusal: the cost model
  (D14) prices a conditional figure behind the equipment box below a
  list line everyone with equipment reads, and the split it carries
  cannot be derived from anything else entered.
- *Why it is asked, not derived.* The CT600 guide puts "any Annual
  Investment Allowance claimed" in box 695 for the special rate pool and
  box 705 for the main pool, and box 770 takes the expenditure on integral
  features and long-life assets "including any Annual Investment
  Allowance". Nothing else on the form tells CTY how much of the
  equipment was fixtures. The validator refuses a fixtures figure above
  the equipment figure.
- *The AIA goes to the fixtures first.* s51A leaves the allocation to the
  company; the AIA on fixtures saves 6% writing down rather than the main
  rate's, so any excess over the cap stays in the faster main pool.
  Fixtures past the cap join the special rate pool.
- *Sales and balances.* Money received for a fixture sold leaves the
  special rate pool, with cars over 50g/km: one figure, "Money received for
  cars over 50g/km or things built into a building, sold or scrapped",
  asked in the Equipment card once that pool exists, with the pool's
  brought-forward value beside the main pool's.
- *The car line becomes a sentence.* With fixtures gone, the equipment
  list held one line, the sale of an electric car bought new. One fact is
  confirmed as one sentence (D14), "The company has not sold or scrapped
  an electric car it bought new", shown once a car is bought or money is
  received for something sold, the figures that reveal it. Equipment
  bought, a pool's value and fixed assets no longer ask it.

Box 775 (other machinery and plant) now carries the equipment bought
outside boxes 760 and 770, and every car without a first-year allowance.

**Amended 2026-12-07: double cab pick-ups are named with the cars.** The
Equipment card sent "vans, lorries and motorcycles" there, and an owner
reads a double cab pick-up as a van, so it took the AIA. HMRC treats one
as a car from 1 April 2025 whatever its payload (CA23510–CA23511), except
under a contract made before then with the spending incurred before 1
October 2025. The equipment description now sends "pick-ups with a back
seat" to the cars, and the Cars card says when one is still a van, in
the owner's words ("ordered before then and paid for by 30 September
2025"). A pick-up is nearly always over 50g/km, so its own figure is the
special rate pool's. Found by the situation catalogue (plan 1.23,
situation `double-cab-pickup`).

*Amended 2026-12-08 by D34:* the Cars card's line on a pick-up ordered
before April 2025 moved to Help's tax gotchas; the Equipment card's
"pick-ups with a back seat" routing stays.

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
the current product, not a future property one. (The trap was first noted
in the property-income costing, now `design/property-income.md`.)

**Deliberately left open.** CTY files neither the ATED return nor the
relief claim, and the warning says so. Whether it ever should is not
raised here.

---

## D8 (2026-09-06) — CT600J is supported for one CT accounting period; long-period allocation is refused

**Decision.** Schema v6 adds an optional CT600J group containing one to ten
rows. Each row stores the eight-digit reference number and the last day of the
earliest accounting period in which the expected advantage arises. Presence
emits all three linked structures required by HMRC: box 65
`RegisteredAvoidanceScheme`, box 140 `SupplementaryPages/CT600J`, and the
repeatable `TaxAvoidanceSchemes/AvoidanceSchemes` rows. Absence emits none of
them.

The field deliberately says **SRN or PRN**. HMRC's current CT600J guidance
requires the page both for a Scheme Reference Number under DOTAS and for a
Promoter Reference Number from a monitored promoter when the relevant
advantage conditions apply. Both are eight digits and the v1.994 XML schema
provides one undifferentiated `ReferenceNumber` field, so CTY must preserve the
number as text (including a leading zero), not guess a kind or convert it to a
number. CTY validates a real ISO date, but does not determine whether an
arrangement is reportable; the gated form and help say so plainly.

**Long period.** A period of account over 12 months creates two Corporation
Tax accounting periods and therefore two returns. HMRC's SRN guidance requires
reporting by accounting period until the advantage ceases to apply; the PRN
rules likewise attach reporting to each accounting period in which an
advantage is expected. A single whole-period list containing only reference
and earliest-advantage date cannot prove whether each row belongs on the first
return, the second, or both. CTY therefore refuses CT600J with a long period
and strips the group inside the pure splitter as a second guard. It does not
silently duplicate the rows or infer an allocation from the earliest date.
Per-return CT600J inputs can replace this refusal in a later schema if the
long-period product needs it.

**Evidence.** `vendor/hmrc/CT-2014-v1-994.xsd` defines one to ten
`AvoidanceSchemes` rows, each with an eight-digit `ReferenceNumber` and an
`AccountingPeriod` date. The vendored Schematron rules N021.1, N039.1, N039.2
and N104.0 enforce the box-65/box-140/schedule chain. Focused tests exercise
both oracles and include negative controls.

---

## D9 (2026-09-06) — Non-charitable companies limited by guarantee use the same tax engine and a branched accounts template

**Decision.** Schema v7 records whether the private company is limited by
shares or by guarantee. Saves from schemas v1–v6 load as share companies. A
guarantee company also records the maximum amount each member has undertaken
to contribute on a winding-up. That contingent amount is disclosure, not an
asset, liability or component of equity.

The Corporation Tax engine and CT600 do not branch on legal form. The accounts
do: the legal-form context uses `uk-bus:CompanyLimitedByGuarantee`; called-up
and unpaid share-capital rows are forbidden and omitted; net assets reconcile
to the profit and loss reserve alone as members' funds; and a tagged note says
that the company is limited by guarantee, has no share capital and states the
per-member maximum. Share companies retain the existing
`uk-bus:PrivateLimitedCompanyLtd` path.

The historical `dividendsPaid` save field is retained for compatibility, but
the guarantee-company UI and findings call the amount a distribution to
members. A positive distribution triggers an articles check and remains
subject to the distributable-profits check; CTY does not assume that every
guarantee company's articles either permit or prohibit distributions.

**Companies House.** The public profile exposes “Private company limited by
guarantee without share capital”. CTY parses that field and compares it with
the selected legal form, while preserving the register lookup's advisory
nature. The WebFiling co-pilot removes share-capital lines, shows members'
funds and carries the guarantee note.

**Scope and proof.** This supports ordinary non-charitable FRS 105 companies
limited by guarantee. Registered charities still need charity/SORP accounts
and remain outside CTY. Legal form changes only the accounts attachment, so it
is not multiplied through the 595,642 CT600 structural shapes. The iXBRL
qualification corpus covers both legal-form members and Arelle validates the
guarantee branch; the seeded full-document corpus generates both forms; and a
composition test proves the computation and CT600 are invariant.

---

## D10 (2026-09-06, corrected 2026-09-07) — CIC is a status over legal form; regulatory compliance is a separate artefact

**Decision.** Schema v8 adds company status `ordinary | cic`, independently
of `shares | guarantee`; schemas v1–v7 load as ordinary. This matches the legal
shape: a private Community Interest Company can be limited by shares or by
guarantee, while CIC status adds the community-interest test and permanent
asset lock. CIC status does not create a parallel Corporation Tax engine or
change any CT600 field.

CTY supports a registered private CIC whose tax affairs and accounts otherwise
fit the ordinary-company scope. The governing test is artefact-based: a fact
blocks CTY only when it would make the CT600, tax computation or FRS 105
accounts incomplete or wrong. Political/excluded activities, serving only a
body's members or one employer's employees, the community-interest test and
the performance-related-interest cap are CIC regulatory matters recorded in
CIC34. They are not, merely by existing, a different Corporation Tax
calculation or FRS 105 accounts path, so CTY explains them but does not model
them as eligibility refusals. CTY does not decide regulatory compliance or
prepare or validate CIC34.

**Dividends and the asset lock.** A positive owner distribution by a guarantee
CIC is derived from the existing `dividendsPaid` amount and refused; CTY does
not ask a duplicate yes/no question that could contradict the accounts. A share
CIC records the portion of total dividends that is
subject to the maximum aggregate dividend cap. CTY checks that portion against
35% of distributable profits. The remainder is treated as user-classified
exempt dividends: current Regulator guidance exempts qualifying dividends to
CICs, charities or other permitted asset-locked bodies. CTY does not infer the
recipient or exemption from an amount; a positive dividend with no classified
amount blocks completion and tells the user to establish the treatment from the
articles, recipient status and any Regulator consent. The ordinary Companies Act
distributable-profits check still applies to total dividends.

**Accounts and Companies House.** The accounts use the FRC taxonomy member
`uk-bus:CommunityInterestCompanyCIC` on `LegalFormEntityDimension`; the
underlying form still controls share capital versus guarantee/members' funds.
The public Companies House page exposes CIC status separately as
`company_subtype`, so CTY checks status and legal form independently. CIC
accounts cannot be filed through WebFiling: the co-pilot instead directs the
user to the CIC accounts/package route and names the mandatory form CIC34.
CTY prepares neither CIC34 nor its community-benefit, stakeholder, remuneration,
asset-transfer, dividend and capped-interest disclosures.

**Proof.** CIC status changes the accounts attachment and Companies House path,
not the tax computation or CT600 IRenvelope. It is therefore an explicit
attachment-composition equivalence, not a multiplier on the 595,642 CT600-only
structural denominator. The four-input iXBRL qualification covers the complete
ordinary/CIC × shares/guarantee cross without adding a redundant input, the
seeded document corpus generates both CIC forms, and a representative
composition test proves computation and CT600 identity.

**Authority (checked 2026-09-07).** [HMRC CTM40145](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm40145)
states that a CIC is liable to Corporation Tax as a company and receives no
CIC-specific tax exemptions or reliefs. The [CIC Regulator's current
guidance](https://www.gov.uk/government/publications/community-interest-companies-how-to-form-a-cic/community-interest-companies-guidance-chapters)
locates the community-interest, dividend and performance-interest disclosures
in CIC34. [Companies House accounts guidance](https://www.gov.uk/government/publications/life-of-a-company-annual-requirements/life-of-a-company-part-1-accounts)
requires CIC34 with the accounts and says WebFiling cannot file CIC accounts.
The FRC taxonomy defines `CommunityInterestCompanyCIC`; live Companies House
profiles expose the CIC subtype separately from the company type.
HMRC's [loan-relationship computational
rules](https://www.gov.uk/hmrc-internal-manuals/corporate-finance-manual/cfm33070)
(checked 2026-09-07) generally follow amounts recognised in the accounts; the
audit found no CIC-specific Corporation Tax adjustment arising solely because
interest is performance-linked. The regulatory cap and disclosure therefore
remain a warning attached to an actual interest expense, not a scope question.

---

## D11 (2026-09-07) — A positive, orthogonal scope declaration is a release gate

*The questions and stored fields were normalized by D12 (schema 10); the
product boundary and release-gate rule below are unchanged.*

**Decision.** Schema v9 persists a compact declaration across independent
dimensions: legal entity and shares/guarantee form; special status; accounting
standard, micro-entity entitlement and accounts path; activity pattern; original
versus amended return; and a focused tax-path declaration. The positive product
boundary is:

> CTY supports UK private companies limited by shares or guarantee that qualify
> for the Companies Act micro-entity regime, prepare FRS 105 accounts and are
> taxed under the ordinary-company rules on one UK trade, with only CTY's
> explicitly supported ancillary income, reliefs and schedules. They may be
> ordinary companies or CICs.

Legal entity, legal form, special status and accounting regime remain
orthogonal: for example, an incorporated CASC may also be limited by guarantee,
but CASC status needs CT600E and a different tax path. Nearby detailed facts
(gains, R&D, supplementary pages, property edges, special-rate assets and
long-period allocations) remain with their natural form sections instead of
turning the opening screen into an inventory of the tax system.

**Why explicit negative answers.** A hidden or absent control is not evidence
that a condition is false. The canonical TypeScript validator therefore blocks
directly constructed JSON, migrated saves, document preparation and submission
when either declaration—or a conditionally required follow-up—is unanswered.
Schema 1–8 saves are migrated to v9 without inventing eligibility answers and
must complete the gate. The UI is an early explanation of the same validator,
not the enforcement boundary.

**Universe treatment.** Eligibility-only answers do not alter an accepted
CT600, computation or accounts document. Supported declarations are therefore
fixed on every accepted corpus witness, and a composition regression proves
byte identity; multiplying the accepted document universe by refusal-only
states would create no new accepted artefact. Every valid but unsupported state
instead has a stable named witness in the refusal universe. Unanswered and
malformed inputs are counted separately from valid out-of-product cases.

Direct Companies House transmission and CIC34 preparation are delivery limits,
not Corporation Tax eligibility limits. An otherwise supported HMRC return is
not blocked by either; CIC accounts remain routed away from WebFiling with the
separate CIC34 warning.

**Primary sources checked 2026-09-07.** [Companies House company-size and
micro-entity guidance](https://www.gov.uk/government/publications/life-of-a-company-annual-requirements/life-of-a-company-part-1-accounts)
defines the current thresholds and excluded accounts cases. [FRC FRS
105](https://www.frc.org.uk/library/standards-codes-policy/accounting-and-reporting/uk-accounting-standards/frs-105/)
confirms that qualifying entities choosing the micro-entities regime apply FRS
105. [HMRC CTM93140](https://www.gov.uk/hmrc-internal-manuals/company-taxation-manual/ctm93140)
lists the distinct supplementary pages, including CT600E for charities and
CASCs, while [HMRC's return guidance](https://www.gov.uk/guidance/the-company-tax-return-guide)
describes the CT600, accounts, computations and applicable supplementary pages
as the return. The CIC sources are recorded under D10.

---

## D12 (2026-09-13) — Each eligibility fact is asked once, in plain language, with one stored authority

**Decision.** Schema 10 replaces the schema-9 declaration with independent
facts and moves no case across the product boundary: every class refused
before is still refused and every supported return is still supported. It was
the model-normalisation phase that preceded the question contracts (D13; the
result is recorded in `testing.md`).

- **Status is three facts, not one list.** CIC status is `company.status`
  alone, which the accounts emitter already used; the eligibility copy and its
  mismatch finding are gone. `specialTaxStatus` (none, charity, CASC, other
  special rules) and `mutualTradingIncome` are separate answers, so a CIC or
  guarantee company with mutual-trading income is representable. A CASC's
  incorporation is the legal-entity answer, not a follow-up.
- **Members' clubs are identified by their facts.** An unincorporated club is
  refused as an unincorporated organisation. An incorporated club's tax
  distinction is its mutual income from members, which is now asked directly
  with concrete examples; it has no separate status. This is the only
  interpretive change: an incorporated association with no income from its
  members is an ordinary company for Corporation Tax.
- **Accounts are one positive question.** "Will the company prepare its own
  simple micro-entity accounts — not audited, not combined with other
  companies, not dormant-company accounts?" Only "no" reveals the reason,
  stored as `accountsExclusion` so the refusal stays named. The size limits
  remain derived from the entered figures.
- **CT600E is derived.** Charity and CASC status name the page in their
  refusal. The residual catch-all (`taxPath.extraReturnPages`) is an advisory
  classification — has HMRC or an adviser said extra pages are needed —
  followed by plain-language descriptions of every other HMRC supplementary
  page CTY does not prepare (CTM93140, checked 2026-09-13).
- **The car answers have one authority.** `taxPath` owns the over-50g/km and
  relieved zero-emission disposal answers; the duplicate capital-allowance
  flags are removed and the duplicate refusals with them. (The over-50g/km
  answer became a figure when D6 was amended on 2026-12-07.)

**Relevance.** Every eligibility question after the legal entity applies only
to a UK private company; any other entity is already refused, so its other
answers could not change the outcome and are neither shown nor required. The
tax-path questions remain whole-return screens: gains, R&D, group relief and
group payment arrangements, extra pages, special-rate assets and the two car
facts each concern transactions or relationships CTY's figures cannot reveal,
so no entered amount gives them a narrower applicability condition.
(`associatedCompanies` is not one: a passive holding company is excluded from
that count yet can be in a group-relief group.)

**Migration.** None: pre-release there are no saves to migrate (see D14).


---

## D13 (2026-09-13) — Question correctness is proved by flipping answers and looking at what changes

**Decision.** Every question on the return-input steps has a reviewed
contract, and four rules are checked across a 512-context grid of company
types, periods, income and schedules, judged on what a user can observe — the
findings, what is on screen and the documents that would be filed: a question
is shown exactly where its contract says; wherever shown on an otherwise
fileable return, its answers change something observable as declared;
wherever hidden, a stored answer changes nothing; and controls store what they
display. The question set is discovered from the form, the UI source, the
model types and the validator, and a planted defect per rule proves each rule
still bites. `testing.md` has the detail.

**Why not the exhaustive certificate.** The 2026-09-07 plan derived finite
domains and a witness for every validator behaviour cell. After D12 the
question surface is small; flipping answers catches the same failure class —
the share-CIC question that was required but inert — at about a third of the
build cost and without regenerating certificates on every scope change. It is
deferred until the rules are shown to miss a real defect.

**What the rules found, and the product changes that followed.**

- A property follow-up answer left behind after zeroing the property figures
  still blocked the return while hidden. Follow-ups now apply only while there
  are property figures, in the form, the eligibility gate and the refusals.
- A legal-form or CIC answer left from an earlier choice added findings for a
  partnership or other refused entity. Those checks now apply only to a UK
  private company.
- An existing carry-back claim was refused in a long period with no control to
  remove it; it now stays on screen.
- The same-period loss claim was offered when there was no non-trading profit
  for it to use, where ticking it changed nothing. It is now offered only when
  there is such profit, or a claim already exists.
- CT600A Part 3 is now asked whenever the loans section is open outside a long
  period, not only once a loan row exists, so the question on screen is always
  the question required.
- Repayment bank details were offered only under a carry-back claim, although
  the audited filing universe (TODO item 8) treats them as independent. They
  are now offered on their own; no accepted return shape changes.

---

## D14 (2026-09-14) — Questions are priced by the in-scope owner's roadbumps, and the register is authoritative for who the company is

**Decision.** The cost function for the question surface changes. D11 and D12
priced a question by whether its `true` had a refusal branch, and required a
positive answer from everyone because "a hidden control is not evidence that a
condition is false". That optimised the refusal certificate and transposed it
onto the user: sixteen mandatory gate questions before the first figure, for an
audience that is a micro-company owner with no accountant, most of which ask
about things they have never met (PLCs, credit unions, tonnage tax, the 6%
pool). From now on a question is priced by the roadbumps it puts in front of
an in-scope owner, subject to one constraint that does not move: **no
out-of-scope case reaches filing without a named refusal.** The refusal must
still happen before filing; it need not happen by a question, and not at the
start.

**The cost function.** Where each fact is settled is not decided here; it
is the output of a model (`src/testing/questionPlacement.ts`, printed by
`npm run questions:ledger`) over judgments recorded as data. For each fact the
model prices every way of settling it and takes the cheapest:

- *derive* — from the Companies House register (which is authoritative for
  who the company is: type string, CIC subtype, status), from the entered
  figures (a refusal that already fires from them), or from a step that needs
  the answer anyway (original-or-amended at submission). A register-derived
  fact costs only the chance the register is unreachable, times the fallback
  question it then has to ask; what the register said is stored with its
  provenance.
- *beside the figure that reveals it* — asked only when a figure makes the
  subject exist, costing a prompt times the share of owners who enter one.
  The figure supplies the context, so the jargon penalty is halved there;
  and a fact that belongs with a figure pays a *displacement* penalty
  anywhere else, because "did it buy a car?" before the equipment section is
  a non-sequitur and invites a wrong answer. This is the model's term for
  simplicity of understanding: questions about a thing sit with the thing.
- *a line in one "does any of this apply?" list* — the cost of scanning a
  line and leaving it unticked, plus half the jargon penalty; facts describing
  the same owner-facing situation share a line and pay once; the list has one
  stored confirmation.
- *a mandatory prompt up front* — a prompt plus the jargon penalty, which
  prices both the looking-up and the chance a wrong answer refuses an
  in-scope owner.

The judgments are: what each fact can be derived from, which figure reveals
it, how much its plainest wording needs looking up, and how many owners it
applies to. The constraint is that every fact has a placement (the list and
the up-front prompt are always available), so nothing is settled by silence.
A judgment changes by editing the data; the placement then changes visibly.
The set of refused *cases* is unchanged by this decision; where several old
classes described one owner-facing situation (group relief, group payment and
group accounts; dormant and no trade; the five specialist activity regimes)
the classes merged with the line, and the certificate was regenerated.

**Schema 11.** Identity facts carry their provenance
(`eligibility.identity.source`: register, answered, or unavailable — the
register was asked for this number and could not answer; the fallback
questions appear only in the last two states, never before a number is
entered or while the lookup runs — and the fallback itself is one
confirmation, "this is a private limited company", not a ten-way
classification); the separate status, accounts, activity and tax-path
answers become `eligibility.confirmedNoSituations`; the four property
follow-ups become `property.confirmedIncidental`; the three car and
equipment questions become `taxPath.confirmedNoExclusions`, required only
while a figure reveals them; the CT600A Part 3 question becomes
`participatorLoans.confirmedNoPart3Claim`; original-or-amended becomes
`returnType: "original"`, confirmed at the review step. A confirmation is
`true` or absent.

**No migration, and no schema history.** Nothing is released, so no save
exists that anyone holds; every "older save" was a test fixture. The
migration chain (schemas 1–10), the removed-field refusals and the deprecated
CIC fields were machinery serving an obligation that did not exist — the same
internal need leaking that this decision is about. The loader accepts exactly
the current `schemaVersion` (1) and rejects anything else; a format change
bumps the version and regenerates the fixtures. Compatibility becomes an
obligation on the first release, not before.

**Wording standard.** A question is written for someone who reads the
Companies House letter and the bank statement, not the Corporation Tax Acts:
one clause; the thing named by what the owner calls it; a statutory or form
name only after the answer, in the explanation; the expected answer for an
ordinary company obvious from the wording; no option offered as a live choice
that the audience would need to look up ("scientific research association").

**Confirmations, not verdicts.** A question fails this standard if it asks
the owner for a classification whose only consequence is that CTY cannot
help — "is it a charity?", "is the company a non-UK-resident landlord?",
"did it buy a car over 50g/km?", "is this an amended return?". Those are
verdicts the app should state itself: *CTY can't prepare the return if any
of these apply* — the list — and one stored confirmation that none does.
CTY never asks which applies, because the signposting is the same for all
of them; asking would be an internal need (one stored fact per refusal
class, for the contracts and the certificate) leaking into the owner's task.
The excluded situations live as data (`src/engine/exclusions.ts`) rendered
on the screen where their confirmation sits, and a test asserts each line
appears there. The refusal classes CTY keeps are the ones it can *detect*:
from the register (the entity) and from the figures.

**The wording standard is checked, not remembered.** A fifth rule
(`src/ui/copy.test.ts`) runs the standard's mechanical part over every label,
note and list line the form renders and every finding the validator can raise:
input jargon, implementer voice, vague pointers, over-long or over-chained
sentences, and a one-fact confirmation rendered as a list. Each failure found
by reading becomes a rule there, so the same class does not come back.

**Copy earns its place by changing what the owner enters next.** Text on
the form that explains CTY to the owner — how it works ("CTY reads this from
Companies House once…"), what it will do later, or why the form is shaped as
it is ("cars never qualify for AIA, so they belong here") — is the implementer
talking, and goes. What stays is instruction (what to enter, what counts, what
to leave at zero), a consequence the owner must act on, and a fact CTY has
established about their company. An explanation belongs after an answer, in
the refusal or a disclosure, never in front of a control. This applies to the
whole form, not only the scope questions.

**Say what to do, not why it is wise (2026-12-05).** Every screen, the filing
and filed screens included, says what to do and what happens. It adds no
aside, warning or reassurance the owner did not ask for: "Your computer is
not the only place it should be", "it's a good idea to", "don't forget to".
Such lines add nothing the instruction does not already carry, and they
leave this audience wondering what danger they have missed. A real risk the
owner must act on is stated as that consequence, once.

**One closing sentence, one set of names (2026-12-08).** Every refusal, in
the validator, on the form, in Help and in About, closes with the same
sentence, "Use other Corporation Tax software or an accountant."
(`OTHER_SOFTWARE` in `src/engine/exclusions.ts`), in place of the five
ways it had been said. Screens name the steps as the step list does (Your
company, Allowances & losses), the menu's New… and Open… as the buttons
do, and CTY as CTY, never "this tool". The Review computation uses the
form's words: costs that can't be claimed, equipment and cars, directors
and shareholders. The copy rules hold all of it: a variant of the closing
sentence or "this tool" anywhere fails, and every refusal witness must
close with the sentence.

**Mechanism.** Each question contract carries its exact label and help text
and names the fact in the model it settles; a test asserts the contract's
placement (where it is shown) is the model's placement for that fact, so the
form cannot drift from the priced outcome. The ledger is the wording review
artefact, and it reports one number: **prompts the baseline in-scope owner
answers before the first figure.** That number moves only by changing a
recorded judgment or a parameter, and either is a diff to review.

**Register facts are held to what the register said.** *Amended
2026-09-22 (plan 2.12):* the form adopts the register's entity, legal form
and CIC status and stores the type and subtype strings they were read from,
but the validator did not hold the stored facts to those strings, so a
hand-edited save could carry a register identity beside a contradicting form
or status and be filed on the edited facts. The register is authoritative;
the stored facts are only its reading. Facts that disagree with the stored
strings are now a contradiction, refused beside the register's statement
(`input.identity-contradicts-register`) and never believed either way — the
same rule as the dormant tick beside figures (D15). It is judged once the
entity is settled as a private company: any other entity is refused by name
whatever the register said, and an unanswered fact stays unanswered. The
form re-reads the register on the company step and overwrites the facts, so
in practice the refusal is met only by a save opened offline. Facts read
for another registration number are the same contradiction: the form drops
them when the number changes and the register cannot be reached, and asks.

The prior-year column is held the same way. The register's incorporation
and latest accounts dates are stored beside the facts, and one rule
(`registerPriorYear`) settles the column for the form and the validator
alike: accounts made up to a date before this period starts require it; a
period starting at incorporation, or a register listing no accounts yet,
rules it out; anything else — accounts already filed for this period after
an earlier one, or no dates — is asked. As first built the form read "any
accounts filed" as "not the first period", so a company that filed its
Companies House accounts before its return was made to enter a prior year it
never had. The form opens an empty column the register requires and drops
an untyped one it rules out; a stored column that disagrees is refused
beside the box (`input.prior-year-contradicts-register`), which comes back
on screen so it can be changed. The question grid gains both contradictions
as identity-factor values (3,456 contexts).

**Help is priced like a question (amended 2026-12-08; plan 1.12, journey
review 1.14).** A line of help costs every owner who reads it, so it is
shown where the owners it concerns read it, and only there. On the
Allowances & losses step: the sole-trader election shows once a figure is
entered for things brought in; the long-life line once the equipment bought
passes CAA 2001 s99's limit (£100,000 a year, reduced by days for a shorter
return, D27; a long period's second return has its own); the double-cab
pick-up line follows the car boxes as "Bought a double-cab pick-up?"; and a
long period's split of a figure is asked once that figure is entered, named
by the day the second return starts ("from 10 June 2026"), and stays while
it holds a figure of its own. The register settles more than the prior-year
column: a period it says starts at incorporation has nothing carried
forward, so the two pool values and the losses brought forward are not
asked (`periodStartsAtIncorporation`, the same reading `registerPriorYear`
makes); a figure already entered keeps its box so it can be cleared. Where
HMRC should pay a repayment (boxes 920–940) moves to Review & file, beside
the tax: open under a carry-back, which makes a repayment; otherwise folded
("Has the company paid HMRC more Corporation Tax than this return shows?"), because a
repayment then comes only from tax already paid, which CTY cannot see; open
once details are given. A dated rule names the owner's date, never an
example ("by 31 December 2026", not "31 December, for a 31 March year
end"), and nothing is capitalised for emphasis. A carried-forward box names
the line on CTY's own computation it comes from, quoted; the copy rules let
input jargon stand inside “…” for that, since the quote is how the owner
finds the figure, and hold it everywhere else.

**Deliberately left open.** The list-line cost is linear in the model; a
long list may cost more than the sum of its lines, and if the model keeps
choosing the list for a fact a conditional question would serve better, that
parameter is the first suspect. Whether the register should also settle
micro-entity entitlement (its filing history shows the accounts type last
filed; the overview page CTY reads does not).

*Amended 2026-12-08: a question is asked in full.* "Have you been
given…?", "Has the company paid…?", never the clipped "Been given…?" or
"Paid…?", which reads as a note to self rather than a question to the
owner. `copyRules.ts` fails any owner-facing sentence ending in a question
mark that does not open with an auxiliary or a question word.

*Amended 2026-12-08: the owner reads British English, in GOV.UK's style
for forms.* An instruction names what to do with the control: "Enter how
much…", "Choose whether…", "Tick…". "Say how much…" reads as American and
asks the owner to speak to a box; `copyRules.ts` fails an owner-facing
sentence that opens with "Say".

---

## D15 (2026-09-14) — A dormant company files its nil return; dormancy is confirmed once nothing is entered

**Decision.** A company that was dormant for Corporation Tax — no trade and
no income of any kind in the period — is in scope. It files the CT600 alone:
HMRC's own reason code "Company dormant" stands in for both the accounts and
the computation (CT600 boxes 90A and 90B, schema enumerations, business rules
N025/N028a), and no `AttachedFiles` element is sent. A long first period of a
dormant company files as two such returns. Companies House still needs
accounts; the co-pilot names the dormant-accounts route (dormant company
accounts where the company has never traded, micro-entity accounts otherwise).

**Why it was refused before, and why that was wrong.** The situations list
carried "It was dormant — it did not trade". The reason on record was thin:
the engine and the accounts emitter assume a trade, and dormant-company
accounts were a document CTY had not built. Neither is a tax limit. HMRC does
not want accounts or a computation from a dormant company at all, so the
missing document was never needed; the engine computes zero from zero
already. The refusal protected a model assumption ("every return has a
trade"), and the plan's list of open decisions said so.

**What "dormant" means here.** Dormant for Corporation Tax, not the register's
status: the company must have had no income whatsoever (bank interest ends
dormancy) and no trade. Most such companies never reach CTY — once HMRC
accepts the company is dormant it stops issuing notices to deliver — so this
serves the company that is served a notice anyway (it traded earlier, or HMRC
was not told).

**How it is asked (the cost model, D14).** Dormant is a path with two live
answers, not a refusal, so it cannot be a line on a "CTY can't prepare the
return if…" list: the list only ever says "no". The model gained that rule
(`candidates()` offers the list only to a fact that refuses something). Its
subject is the *absence* of every figure — income, expenses, equipment,
losses, donations, property, loans, schemes — so it is revealed by absence
(`revealedBy.absent`) and asked only then: on the review step, once nothing
is entered, "The company was dormant — it did not trade and had no income of
any kind in this period". Cost to the baseline owner: 0.03 (the share with
nothing entered × one prompt) against 1.5 up front. The number of prompts
before the first figure stays at one. The dormant owner walks the figure
steps and leaves them at zero; the help says so.

**Confirmed, never derived; a contradiction is refused.** An all-zero return
is not necessarily dormant: a trading company with nothing to report attaches
zero accounts, and that is what the unticked answer files. A tick stays on
screen once made — like an existing loss claim — so it can always be cleared;
a figure entered alongside it is a contradiction, refused beside the box
(`input.dormant-with-figures`), never quietly reread. *Amended 2026-09-15:*
as first built the tick counted only while nothing was entered, and a figure
entered afterwards took the question off screen and made the flag inert, so
the company filed as trading with accounts attached. That was rule 3 (no
hidden effect) misapplied: the rule protects the owner from a hidden answer
doing something, it does not license the file to mean something other than
what it says. The valued layer (plan 2.6) found the case — a penny of
turnover on a dormant structure — and the question grid gained the
contradiction as a result-factor value so rule 2 judges the refusal.

**Mechanics.** `company.dormant?: true`; `src/engine/dormant.ts` names the
figure paths and decides dormancy; `src/docs/filingPlan.ts` is now the one
description of what each return attaches and which reason it gives, used by
`prepare`, the filing-universe observer and the question checks' document
fingerprint (three places that previously each described the filing). The
filing universe gains a `trade` factor — a CT600 factor, since the attachment
declaration is in the IRenvelope — legal only on the nil, zero-turnover,
no-claims, no-loans structure: 14 more assignments (one per period topology
and associated-company state), with existing case ids unchanged. The
principal-activity requirement is lifted for a dormant company, since nothing
carries it. The question grid's result factor gains "dormant" (and, since
the amendment, "dormant-with-figure": 2,304 contexts). The audit certificate gains one obligation.

**Deliberately not done.** No dormant-accounts document for HMRC (not
wanted); no derivation of dormancy from the register's last-accounts type (it
describes last year, and Companies House dormancy is not Corporation Tax
dormancy); no skipping of the figure steps for a dormant owner (the cost
model prices the up-front question every owner would pay for that at 1.5
against 0.03).

*Amended 2026-12-08 (journey review of 2026-12-07): the dormant owner's
walk.* On Income & expenses, "Dormant all year? Leave
everything at zero and go to Review." shows where CTY has a reason to think
it: the register's nature of business is "Dormant Company", or the tick is
already made. That is a hint, not a derivation: dormancy is still confirmed
only by the tick. Ticking the box takes average employees from a new
return's default of 1 to 0, since a dormant company employs no one; a
number other than 1 stays. The contradiction with figures shows
once, beside the box, not again in the list on Review. The register's
nature of business is read in lower case ("dormant company", not "dormant
Company").

---

## D16 (2026-10-12) — CTY prepares a UK-resident company's return

**Decision.** CTY computes the return of a UK-resident company: all its
profits, wherever earned, chargeable in the UK. A company that is
tax-resident elsewhere under a treaty is chargeable in the UK only on what
it earns through a UK base and on UK property, which is a different
return, so it is refused. The refusal is one line on the scope list —
*has been told by HMRC or another country's tax authority that it is
tax-resident outside the UK* — and replaces the property list's
"non-UK-resident landlord" line, which was the same condition seen from
one corner.

**Why worded as something the owner was told.** A UK-incorporated company
is UK-resident unless a treaty says otherwise, and that can turn on where
it is managed — a question an owner, or CTY, cannot settle from a form.
Overseas owners and directors do not by themselves change it, and almost
every company with them files an ordinary UK return. Asking "is the
company UK-resident?" would be a verdict (D14); naming the case the owner
would know about is a line on the list.

---

## D17 (2026-10-14) — CTY takes tips: £20 suggested, asked twice, after it has helped

**Decision.** CTY asks an owner it has helped to leave a tip, £20 suggested
and the amount theirs to choose, and asks in two places only: a *Leave a
tip* section on the About, and a card under HMRC's acceptance once every
return in a real filing has been accepted. A tip is optional and changes
nothing: no feature, check or reminder depends on it, nothing is unlocked,
and CTY records nothing about whether anyone tipped.

**A tip, not a donation.** A tip is given for what CTY has already done; a
donation is given towards a purpose. Stripe accepts a business's tips, given
"for a good or service that has been provided", but a donation only when it
is tied to a charitable purpose the business commits to (Stripe support,
"Requirements for accepting tips or donations"), and Datamediate Oy commits
to none. So the copy names no purpose (not "towards keeping it up to date")
and the code, build variable and Stripe account all say *tip*.

**Where, and why there.** After acceptance is the one moment the owner has
had everything CTY is for and has nothing left to do, so the ask competes
with no task. It never appears before filing, in Test in Live, after a
rejection or a half-filed long period, on the form or the first-run notice:
an ask before the return is filed reads as a toll on a legal duty, the
optics D1 exists to avoid. About is where anyone who wants to tip looks.
A filing happens once a year, so the ask is seen about once a year.

**What the ask says (revised 2026-12-04).** Why CTY is free: nobody
should have to pay to file their own company's taxes, so CTY charges
nothing. Then a thank-you, if it helped. It names no price to compare
with. The first version named an accountant's "few hundred pounds", but an
owner filing their own return is choosing between CTY and other software,
and the cheapest of that is about £40–60 a micro-company return, the
middle £60–120 (vendor pages via wefile.co.uk and taxley.co.uk
comparisons, read 2026-12-04); an accountant's fee overstates what CTY
saves. The ask stays a thank-you for what CTY did, never "support this
work", for the Stripe reason above.

**How it works.** The payment page is a merchant's; CTY runs no server and
holds no payment details. The page's address is fixed at compile time by
`CTY_TIP_URL`, read by the Rust core, which opens it in the user's browser
on request — the webview names no URL, so it cannot use this to open
anything else, and no shell or opener capability is granted. A build with
no address (developer builds, forks that set none) shows no ask at all. If
the browser cannot be opened, the address is shown to copy.

**The payment page (settled 2026-10-15).** A Stripe Payment Link on
Datamediate Oy's account, priced *customers choose what to pay* in GBP with
£20 preset. Merchant-of-record platforms are out: Lemon Squeezy prohibits
payments with no product behind them. The amount is the tipper's, not
fixed, because a payment whose amount the payer sets, for something already
free whatever they do, is no consideration for a supply (HMRC VATSC06110,
following CJEU C-16/93 *Tolsma*): it is outside VAT, so no VAT is charged
or invoiced, and it is ordinary taxable income of Datamediate Oy. A fixed
price would look like a sale. The VAT at stake is the UK's: were the tip
consideration, it would pay for a digital service to a UK consumer, taxed
where the consumer is, and a non-UK business has no UK registration
threshold. Finnish VAT never reaches it (a B2C digital service to a non-EU
customer is outside Finland's scope either way), so HMRC's view, not a
Finnish accountant's, is the one to confirm. On Stripe's Finland pricing a
£20 tip from a UK card costs about £1.10 (2.5% + €0.25, plus 2% currency
conversion).

**Relation to D1/D4.** This is D1's "donation link alongside", taken as
tips: goodwill, not a revenue plan, and not the paid tier, which stays
open. The README's "free" stays true without qualification.

## D18 (2026-12-04) — Owners file; they are not offered a Test in Live rehearsal

**Decision.** The filing screen has one action, *File the return*. Test in
Live (`HMRC-CT-CT600-TIL`) is not offered to owners; developer builds keep
it, for the pilot's dress rehearsal (plan 1.3).

**Why.** A rehearsal protects against nothing a live submission doesn't
already handle: HMRC rejects a return that breaks its rules without filing
it, and CTY shows each error against the box and the step to fix, so the
owner fixes it and files again. What a rehearsal cannot catch is the thing
an owner would hope it does — wrong figures, which HMRC accepts as readily
as right ones — so a pass read as "this is correct" is false comfort. The
switch it needed (a tick box that turned the same button from rehearsal to
filing, filing by unticking) asked the owner a question they cannot judge
and put the one irreversible act behind removing a tick. The protection
that is real sits before filing: the review of every figure and box, and
the validator. This reverses the Test in Live line of D1's parity list as a
user feature; the endpoint and message class are unchanged.

## D19 (2026-12-04) — CTY keeps the return in progress

**Decision.** The return is kept in CTY's own storage on the computer as
it is typed, with the step the owner is on, and the app reopens on it. A
return going to HMRC keeps the exact submissions with the note that a
reply is outstanding, so a return cut off mid-filing can still be saved
with HMRC's reply. *New…* clears the kept return, after asking. The
Government Gateway password is never kept. The owner's chosen save is
unchanged: it is the record kept with the company's papers, and next
year's return starts from it.

**Why.** An owner copies a year's figures in over an evening or two; a
crash, a closed window or a flat battery lost all of it, and the only
protection was a Save button they had to remember. Keeping the return in
the app's own storage adds no new place the data goes: it stays on the
same computer, in the app's own data folder, read by no one else. It does
mean the figures sit on disk before the owner chooses a place for them,
which the README says.

## D20 (2026-12-05) — CTY checks for a newer version when it opens

**Decision.** When it opens, a release build of CTY reads a small update
manifest from datamediate.com. If a newer version exists it asks, in a
pop-up before the window opens, whether to update or skip, with what the
new version brings; nothing installs unless the owner chooses Update, and
the window then shows the download until CTY restarts in front of other
windows. Offline, or a check slower than six seconds, opens CTY as it is.
Amended 2026-12-07: the offer had been a card above the form, which an
owner looking in About never saw. The update
is downloaded from the GitHub release and installed only if it is signed
by CTY's release key, whose public half is compiled in. Developer, TPVS
and mock builds never check.

**Why.** A fix reached only owners who asked for it: 0.5.2's taxonomy move
was the difference between HMRC accepting and rejecting a return for every
period ending after March 2026, and CTY had no way to say so. The Windows
installer's own reinstall page also recommends an uninstall whose last
step offers to delete the app data, the return in progress with it (D19);
an installed update runs in update mode and skips that page. The check
sends nothing about the owner or the return: the request reveals the
computer's IP address to GitHub Pages, which hosts datamediate.com, and an
install fetches the update from GitHub. The privacy policy says so. It is
not telemetry: nothing is counted or reported back.

## D21 (2026-12-05) — CTY keeps the filing, and a readable copy of the return

**Decision.** The moment HMRC accepts every return, CTY keeps a record of
the filing with the return: the date, HMRC's reference, and the files as
filed (the readable CT600, accounts and computations, the exact
submissions and HMRC's replies). A filed return reopens as filed: its
figures are locked and there is no File button. A return filed before CTY
kept this record, or filed another way, can be recorded by the owner with
the date it was filed; that record says it is the company's own and
carries no acknowledgment, and it can be undone.

The model the owner sees: **CTY keeps the return; Export makes copies.**
There is no Save. The return is kept as it is typed (D19), and the sidebar
says so. *Export* is the one way out: a new folder, named in words for the
company and period, in Documents unless the owner picks elsewhere, with
the return itself (`return.cty`, which Open reads back, on this computer
or another), the readable CT600, accounts and computations once the
return is complete, and once filed the files as filed with HMRC's
acknowledgment. Every page carries the return's state: "Draft — not
filed" or "Filed with HMRC on …". Open and New replace the kept return, so
they ask first. The CT600 is a page a person can read: HMRC's boxes in the
paper form's sections, with box numbers and labels, the same page the
review screen shows. Keeping past returns inside CTY waits for year two
(plan §1a).

**Why.** User feedback asked whether the return could be saved. The
figures were kept (D19) but the filing was not: HMRC's acceptance lived in
memory until the owner pressed one save button, and HMRC's filing service
cannot give it back, because the protocol deletes each answer once
collected and HMRC offers software no way to ask whether a return was
filed. Closing CTY first lost the acknowledgment and left the return
looking unfiled, ready to be sent again. The only readable documents were
the accounts and computations; the CT600 was saved as XML. Owners expect
the company's copy of the return to look like the form. Four buttons
called "save" had grown up, each meaning something else; one word for
copies, and none for keeping, gives the owner nothing to remember.

## D22 (2026-12-06) — Error reports, sent only if the owner chose to send them

**Decision.** A release build asks once, in a pop-up over the form after
the notice, whether to send error reports, with an example report shown in
full: *Send error reports* or *Don't send*. Until the owner says yes,
nothing is sent. Once they have, a report goes to Sentry whenever
something goes wrong in CTY (an uncaught error, the documents failing to
build, an export failing), once per fault per session, without asking
again. About shows the choice and changes it. (Asking at every error was
built first and replaced the same day: Toby asked for one choice at the
start.)
The report is built from the error alone: its type, its message reduced to plain
lower-case words (every number, quoted text, path, link and capitalised
name removed, and the whole message dropped if it holds any word of the
company's name, number, UTR, director, loan participators, export folder
or the Gateway user ID and password), the code locations from the stack, the
screen, CTY's version and macOS or Windows. It never holds the return, a
figure, a name, a reference or the sign-in, and no identifier for the
computer or person. The webview cannot reach the network (CSP), so the
Rust core sends it, refusing any field beyond that set, to the PostHog
EU project fixed at build time (`CTY_POSTHOG_KEY`, set to discard IP
addresses), with the install's anonymous ID (D25). Developer builds and
forks without a key never ask. Amended 2026-12-07: reports went to Sentry
and carried no ID until D25 put statistics and reports in one service.

**Why.** A fault on an owner's computer was invisible unless they wrote
in, and most do not. Asking first, showing what a report holds, and
letting About change the answer keeps the promise D20 made: nothing is
reported back without the owner's say. Asking at every error interrupted
the owner at the worst moment for the same answer each time. The privacy policy names Sentry and what a report contains.

## D23 (2026-12-06) — A loan made from 6 April 2026 is refused

**Decision.** The loans section's confirmation becomes a list of two, with
one "None of these apply" tick (the D14 pattern of the property and
equipment lists): the Part 3 claim as before, and "A loan still owed at the
end of the period was made on or after 6 April 2026". The stored answer
keeps its key, `participatorLoans.confirmedNoPart3Claim`.

**Why.** Finance Act 2026 raised the dividend upper rate, and with it the
s455 rate, to 35.75% for loans made from 6 April 2026. CTY charges 33.75%
and does not record when a loan was made, and HMRC's rule 9466 accepts only
33.75% until CT600 V1.995 goes live on 6 April 2027. A loan-date input and
the second rate come with V1.995 (plan 1.7). Until then the case is a valid
return CTY does not prepare, named where the loans are entered; for a
period ending before 6 April 2026 the line cannot apply. No one is forced to
file such a return before then: a period ending on or after 6 April 2026
is due no earlier than 6 April 2027, which is when HMRC accepts the new
rate. Adopting V1.995 before that date replaces this refusal with support
(HMRC's advice to anyone filing earlier is to amend after it).

## D24 (2026-12-07) — An exempt CASC files its CT600E

**Decision.** A Community Amateur Sports Club registered with HMRC, incorporated
as a private company, whose income and gains are all exempt, is served
(`design/casc.md` milestone 1). It moves off the step-0 list of companies CTY
can't prepare for onto its own optional tick, "It's a Community Amateur Sports
Club (CASC) registered with HMRC"; the members'-club line now excludes CASCs.
Ticked, the return is:

- a nil CT600 (box 145 and every profit box nil; the CASC's turnover is
  exempt and goes on the CT600E), box 115 ticked;
- a CT600E claiming exemption on all income and gains (E15, E20), with the
  income (E50, E55, E60, E65, E85), expenditure (E95, E100, E105, E120) and
  tangible-asset (E130, E135) boxes the club enters, E90 and E125 their sums;
- the club's micro-entity accounts, as for any company;
- in place of a computation, HMRC's reason "Other - PDF attached with
  explanation" and a one-page PDF saying none is required: HMRC's manual
  says "no computation is required at all where the CT600E … confirms that
  all income and gains of the charity are exempt from tax and have been or
  will be applied for charitable purposes" (COM60040).

The tax-only figures (property, allowances, losses brought forward,
donations) are refused beside the tick when entered, and taken out by the
form when it is ticked; the tax-only sections (loss claims, repayment
details, loans to participators, avoidance schemes) are off screen and inert,
neither checked nor filed. Inside the CT600E figures a list of three, with
one "None of these apply" tick (D14), names what would make some income
taxable: non-member trading over £50,000, spending on something other than
the club, gains not kept for the club. Property income over £30,000 (pro
rata for a short period) is refused from the figure. A long period and a CIC
that is also a CASC are refused by name. The dormant box is off screen for a
CASC, and one kept from before is inert: a CASC files its accounts.

**Why.** CATO served CASCs (Q3); they were the one CATO group CTY did not, and
the all-exempt club is the common case: it files only when HMRC sends a
notice, with nothing to pay. E135 meant assets held at the end of the period
until HMRC changed it to assets added in the period for periods starting on
or after 1 April 2026; the box is the same element, so the form asks the
question that matches the period. An unincorporated club stays refused as an
unincorporated organisation: it has no Companies House number and would need
PDF accounts, which is a different route. A partly taxed CASC (E25) is
milestone 2.

**Proved.** HMRC's schema and published rules accept the return (the CT600E
has few rules: 9614 and 9615 on the totals, 9611 and 9612 on costs without
income, 9125 and 9309 tying box 115 to the page), and HMRC's test service
accepted it, PDF note and all, on 2026-12-07 (`testing.md` rung 7).

*Amended 2026-12-08 (journey review of 2026-12-07).* A club is not warned
that its other income is taxed as interest (D29's warning has gone for every
company), and its Review shows "All of the club's income is exempt. No
Corporation Tax to pay." in place of a trading computation. The balance
sheet does not ask a club for dividends or for share capital not paid; a
figure kept from before stays on screen until it is cleared. The CT600E
figures sit under "The club's exemption", and the lead says once why they
are asked again: HMRC wants them sorted into its own lines for the claim.
The form's name follows, in that explanation (D14).

## D25 (2026-12-07) — Anonymous product statistics, and error reports, in PostHog

**Decision.** A release build sends anonymous product statistics to
PostHog's EU cloud, on by default: the opening notice says so, and About
switches them off with one press. Each install makes a random ID on first
start (`src/ui/telemetry.ts`); it is the only thing that ties events
together and holds nothing about the company, the person or the computer.
The Rust core (`reports.rs`) refuses any event or property not on the list
below, turns PostHog's GeoIP off for each event, and sends only to
`eu.i.posthog.com` with the project key compiled in (`CTY_POSTHOG_KEY`);
the project is set to discard IP addresses. Nothing typed is ever sent: no
figure (turnover only as a band), name, reference, date or free text.
Developer, TPVS and mock builds, test-in-live filings, and builds without a
key send nothing.

The events, by the question each answers:

1. *Who comes that CTY cannot serve, and what it cost them.* `refused`: the
   refusal code, the step, minutes since the return was started. Where an
   owner gave up is read from their last `step_left` with no `submitted`
   after it.
2. *Where owners struggle.* `step_left` with the seconds spent on the step;
   `finding_shown`: the code of a check that came up (once per session);
   `help_opened`: the step it was opened from.
3. *How many reach an accepted filing, and how long it takes.*
   `return_started`, `review_clean`, `submitted`, `hmrc_outcome` (accepted,
   rejected with HMRC's error numbers, gateway error, or no reply), with the
   sessions and days since the return was started and the days left before
   the filing deadline.
4. *Who the users are.* On `submitted`: turnover band (nil, under £10k,
   £10k–£85k, £85k–£250k, £250k–£1m, over £1m); trading, dormant or club;
   first period or not; single, short or split period; whether it has
   losses, capital allowances or loans; and how many different companies
   have been filed from the install (several suggests a bookkeeper or
   accountant; only a digest of each company number is kept, on the
   computer). Also `app_opened`, `exported` and `tip_opened`. The same
   install filing the next year shows retention.
5. *Where they came from.* One optional question, asked once in the
   pop-up after the notice: "How did you file last year?" — CATO, an
   accountant, other software, first return. Sent as `came_from`.

Every event carries CTY's version and macOS or Windows. Error reports (D22)
go to the same PostHog project as `$exception` events and stay a separate
opt-in; they now carry the install ID, so a fault can be read beside the
steps that led to it.

**Why.** CTY's scope and plan were ranked by inference about CATO's
population; these events rank them by who actually arrives, what turns them
away and where they give up. Unlinked counts cannot show a path, so an
anonymous install ID is the minimum that makes the data mean anything. One
service, not two: PostHog does funnels, retention and paths, keeps a year
of events on its free plan and takes error reports too; Sentry's logs and
metrics can be queried only over 7 to 30 days and have no funnels or
retention. Since the Data (Use and Access) Act 2025, PECR lets a service
store such an ID without consent when its sole purpose is statistics to
improve the service, the owner is told, and objecting is simple and free
(ICO storage and access technologies guidance, 2026); PostHog acts as
processor and does not use the data for its own purposes. The privacy
policy says what is sent and how to switch it off.

## D26 (2026-12-07) — The main pool is written down at 14% from 1 April 2026

**Decision.** For chargeable periods beginning on or after 1 April 2026
the main-pool writing-down allowance is 14%, not 18% (s56(1) CAA 2001 as
amended by Finance Act 2026 s28, c. 11, Royal Assent 18 March 2026). A
period that begins before 1 April 2026 and ends on or after it takes one
hybrid rate for the whole period, by s28(3)–(6): 18% weighted by the days
before 1 April plus 14% weighted by the days from it, rounded up to two
decimal places. HMRC's worked example, 1 January–31 December 2026, gives
14.99%. The whole pool is written down at that rate and a short period's
reduction applies after it, as before.

**Why it needed an entry.** Until now CTY wrote the pool down at 18% in
every year, so every return for a period ending after 31 March 2026 that
had a main pool over-claimed allowances. The fix changes the figures on
those returns and the rate their computations show. It is a single
rate per period, not a split of the allowance between financial years:
the engine computes it in `mainPoolWdaRateFor` (`compute.ts`) from the
FY2026 row of `financialYears.ts`. A long period's two CT accounting
periods each take their own rate.

**Not changed.** The same Act's 40% first-year allowance for new main-rate
plant (s45U CAA 2001, inserted by s29, expenditure from 1 January 2026, not
cars) is not claimed: equipment goes to the AIA, which relieves 100% and
whose £1m cap a micro company does not reach. It stays with plan item 1.7.

**Later years.** Budget 2026 announced 12% from 1 April 2027 (GOV.UK
Budget 2026 OOTLAR, annex A), not yet enacted. The tables stop at FY2026,
so `validate()` refuses a period ending after 31 March 2027 and says a
newer CTY will file it, rather than the engine guessing a rate. Tabling
FY2027 is plan item 1.8; `mainPoolWdaRateFor` already weights a period
across any rate change on 1 April.

## D27 (2026-12-07) — A short period reduces every limit by days

**Decision.** Where a period shorter than 12 months reduces a yearly
figure, CTY reduces it by the period's days over the days in the 12
months from its start: 365, or 366 when those months include a 29
February. That covers the marginal-relief limits (CTA 2010 s18D(4)), the
AIA cap (CAA 2001 s51A(6)), the writing-down allowances (s56(3), s104D),
the grassroots sport cap on direct payments (CTA 2010 s217A(9)) and the
CASC trading and property limits (ss662(5), 663(5)). A period of 12
calendar months is a full year, whatever its days (`yearFraction`,
`dates.ts`).

**Why days.** Every one of those provisions says only "proportionately
reduced". CTA 2010 s1172 apportions "on a time basis according to the
respective lengths of the periods", and a period's length is exact in days
and only approximate in months. HMRC's examples are split: its WDA example
(GOV.UK, "accounting periods which are more or less than a year": 187/365)
and its marginal-relief examples (CTM03654: 273/365; CTM03955: 275/366)
count days, while its two AIA examples (9/12, 6/12) and the CASC
guidance's (10/12) count months for periods that are whole months. Days
give one rule for every limit and every period, whole months or not.

**Why a leap year counts 366 (plan 1.16).** CTM03955 reduces FY2023's
limits for the 275 days from 1 April 2023 by 275/366, the days in the 12
months from that date, which include 29 February 2024. CTY divided by 365
whatever the year, so a short period whose next 12 months include a 29
February — one beginning between 1 March 2023 and 29 February 2024 —
had its limits and allowances very slightly too high, and a 365-day
period ending on 28 February 2024 counted as a full year when it is a day
short of 12 months. Within the years CTY tables the limits do not change
between financial years, so a period straddling 1 April has one limit for
the whole period (s18D), split across the CT600's financial-year columns
by days.

**What it changes.** For a period of whole months the AIA cap is a
little higher than HMRC's month-based figure (1 April–31 December 2026:
£753,424.66 by days, £750,000 by months). A micro company cannot spend
enough on plant to reach either figure, so no claim changes. The same
holds for the CASC limits and the grassroots cap, where the difference is
a few pounds. The 366-day year moves the marginal-relief limits of a short
period beginning March 2023–February 2024 down by about 0.3%. HMRC's AIA
examples and CTM03955 are checked in `hmrcExamples.test.ts`, with the
reasons.

## D28 (2026-12-07, amended 2026-12-07) — The Equipment card says what is not equipment, and asks for what was owned before or brought in

**Decision.** Under "Equipment bought this period" the card says what to
leave out: buildings and land, and work on them such as a car park,
fencing or a road; and anything used only for entertaining clients.
Equipment the company already owned, or that a director brought in, has
its own figure: "Equipment the company already owned, or a director
brought in, at its value when the business started using it"
(`capitalAllowances.equipmentBroughtIn`, with a second-period part in a
long period). It joins the main pool with no AIA, and box 775. Beside it
the owner reads that its value is what it would have sold for then, or
what it first cost if that was less, or the price the company paid if
lower still; that a business taken over from a sole trader can keep its
tax value by a joint election; and that cars brought in go on the Cars
card.

**Why.** "Anything the company bought to keep and use" took all of these,
and box 690 relieved each in full. None takes the AIA: buildings and land
(CAA 2001 s21), structures such as car parks, roads and fences (s22, List
B), assets used for business entertainment (s269), and assets given to the
company or owned before it used them (s38B; GOV.UK "Annual investment
allowance"). An owner reads a workshop or a car park as something bought
to keep and use, and the line about things built into a building names
fixtures, which a buyer of the whole building does not read as theirs.

**The value.** Owned before for another purpose: market value, or cost if
less (CAA 2001 s13). Given: market value (s14). Bought from a director or
another connected person: no more than the smallest of market value and
the seller's cost (s218), and no AIA (s38B). Taken over with a sole trade:
market value (s265), or the trader's tax value if both elect (s266, s267).
The figure's words give the lowest of these, so a gift or a takeover worth
more than it cost is under-claimed by the difference, never over-claimed.

**Why a figure.** A sole trader who incorporates and brings their van,
laptop or tools into the company is an ordinary way for a micro-company to
start, and those assets earn writing-down allowances from the first
period. The first version of this decision left them out as "a little"
under-claimed, without evidence of how common they are (see the preamble);
leaving them out under-claims every year the assets are in use. Found by
the situation catalogue (plan 1.18; situations `bought-workshop`,
`bought-land`, `car-park`, `karaoke`, `director-laptop`, `sole-trade-van`).

*Amended 2026-12-07.* First decided with the card's leave-out line naming
"anything given to the company or owned before the business used it", and
no figure for it.

*Amended 2026-12-08 (journey review, plan 1.14).* The figure was labelled
"Equipment the company already owned, or a director brought in, at its
value when the business started using it". Every company past its first
year "already owned" equipment, so the label invited last year's equipment,
counted again beside the value carried forward. It now reads "Things a
director or the company owned before the business started using them, such
as a van or laptop brought in when it began", with "Leave out equipment
from earlier years: it is in the value carried forward below." The
sole-trader election shows once the figure is entered (D14 amended
2026-12-08). The sale box takes a car of 50g/km or less sold, which joins
the same pool: "Money received for equipment sold or scrapped this period,
including a car of 50g/km or less".

## D29 (2026-12-07) — A grant is turnover or comes off the equipment's cost; the interest line is interest

**Decision.** The income line beside turnover is "Bank and other interest
received", and under it the owner reads: "Interest only. Rent goes in the
property section below. A grant towards running the business goes in
turnover, and one towards buying equipment comes off what the equipment
cost."

*Amended 2026-12-08.* First decided with a validator warning on the
interest line saying the same and naming a capital gain or any other income
as a return CTY does not prepare. Every owner with bank interest met it on
the form, again at the top of Review and on a filed return, and a CASC met
it under a line that invites subscriptions and rent. The hint under the box
does its job where the figure is typed; a capital gain is already on the
company situations list at step 1. Found by the journey review of
2026-12-07.

**Why.** The engine files that line as a non-trading loan relationship
credit (box 170), so anything else typed there is misfiled. A revenue grant
to a trade is a trading receipt (BIM40451; CTA 2009 s102); expenditure met
by a public grant is not qualifying expenditure (CAA 2001 s532). Both are
served by figures the owner already has, so neither needs a new input or a
refusal. Found by the situation catalogue (`grant`, plan 1.19).

## D30 (2026-12-07, amended 2026-12-07) — A leased car over 50g/km is asked as a figure, and CTY adds back the 15%

**Decision.** Under the Motor and travel row, once it is non-zero, the
expenses card asks "Of that, lease or hire payments for a car emitting more
than 50g/km of CO2" (`expenses.motorAndTravel.highEmissionCarHire`). The
help line says the CO2 is on the car's V5C logbook, that the line is
110g/km for a lease begun before April 2021, and that a car hired for 45
days or less is left out. CTY adds back 15% of the figure in the motor and
travel adjustment (`CAR_HIRE_DISALLOWED_FRACTION`); the owner does no
arithmetic, and is told to leave the 15% out of the not-allowable column.
The validator refuses a figure above the row, and one that with the
owner's column would disallow more than the row. A long period splits it
with the row. An exempt CASC is not asked it, and one entered is refused
with its other tax-only figures (D24).

**Why.** CTA 2009 s56 disallows 15% of the hire of a car over 50g/km
(HMRC BIM47740, BIM47745); s58A excepts a hire of 45 consecutive days or
less (BIM47750). A company leasing a petrol, diesel or most hybrid cars is
common, not a rare case, so the figure is worth its question (D14's
price): an owner asked to work out 15% from a line in the not-allowable
list is the misrouting the situation catalogue exists to catch. Found by
the catalogue (`leased-petrol-car`, plan 1.21); the outside case is
`leased-electric-car`.

*Amended 2026-12-07.* First decided as the owner's figure: the
not-allowable list named "15% of the lease or hire payments for a car
emitting more than 50g/km of CO2" and the owner typed that 15% into the
row's not-allowable column, on the premise that a leased high-emission
car was rare. The premise did not hold, and that line has left the list.

**Migration.** None: the figure is an optional field that older saves
lack, which reads as none.

*Amended 2026-12-07: the expenses card's layout.* The grid asks each
category's total only. A card headed "Of those expenses" follows ("How much
of the expenses above went on each of these. Leave at zero if none."), with
one figure each for entertaining clients; fines and penalties; donations to
charity or sport ("Enter them in the donations section below too, where
they reduce the tax."); fees for buying a building or land; pay or bonuses
still unpaid nine months after the period end; lease or hire payments for a
car over 50g/km of CO2 ("The CO2 is on its V5C logbook."); and anything
else in the expenses that can't be claimed ("Such as a director's personal
costs, or improvements to a building."). These are CATO's adjustments in
the owner's terms (`cato-comparison.md`), with the car hire and the
catch-all that keeps what the per-row column could hold. This is a change
to how the form collects the figures, not to what CTY files or refuses:
box 155 is the same arithmetic, and the 15% is still CTY's working, shown
in the computations, never on the form. The validator holds each figure to
the expenses' total, and all of them with any per-row amount. It replaces
this decision's line under the motor and travel row and its help, and the
per-row hints the situation catalogue added (plan 1.17, 1.20, 1.22). The
computations list the add-backs by item, under HMRC's concept for each
(`AdjustmentsEntertaining`, `…PenaltiesAndFines`, `…CapitalExpenditure`,
`…StaffRemunerationIncludingWagesSalariesAndSocialSecurity`,
`…LeasedCars`, `…OtherAdditions`; donations share the donations line).
The new figures are optional fields (`expenses.notAllowable`); a save
holding a per-row amount keeps it, sees the old column while it is
non-zero, and has it added back under "other". What left the form with the
hints is plan 1.13.

*Amended 2026-12-08: what the list is for.* The card is headed "Costs that
can't be claimed against tax", led by "Some costs in the accounts can't
reduce the tax. Enter how much of the expenses above went on each. CTY does
the sums." The car line adds "Enter the whole year's payments." so the
owner never works out the 15%. The donations line and the donations card no
longer tell every owner to enter a donation in both places; instead, when
the donations in the list come to more than those in the donations section,
a check beside the figure says to enter them there too, since only that
section relieves them. A check, not a refusal: nothing computed or filed
changes. Found by the journey review of 2026-12-07.

*Amended 2026-12-08: the donations are asked once, in the list.* The list's
single donations line and the separate donations card become three lines
in the list, after fines and penalties: "Donations to charities and CASCs"
(with "Only where the company got nothing back. A logo, a mention or
tickets in return make it sponsorship, which can be claimed: leave that
out."), "Grassroots sport payments through a qualifying sport governing
body", and "Direct grassroots sport payments" ("Relief is capped at £2,500
a year."). In a long period each brings its second-period split under the
list. The card and the check between the two places are gone. The reason is
a fault, not taste: the list treated a donation as part of the expense
totals, as the owner's accounts hold it, while the engine added the card's
donations on top of them, so an owner who followed the check had the
donation counted twice in the accounts' expenses. The tax came out right,
since both were added back, but the profit and loss in the accounts and the
computation was short by the donation. Now the donations are within the
expense totals, like the rest of the list: the engine adds them back and
relieves what qualifies after losses (box 305), the validator holds them
with the list to the expenses' total, and the detailed profit and loss no
longer has a donations line of its own (`dpl:CharitableDonations` leaves the
computation; the donation sits in the owner's category). The figures stay
`DonationsInput`; `expenses.notAllowable.donations`, added on 2026-12-07 and
never released, is dropped. A return whose donations were entered only on
the card, outside the expenses, now reads them as inside: its accounts and
trading profit change unless the owner adds them to a category, so no
release before this one carries the card's meaning forward. Found by Toby
reading the income step.

## D31 (2026-12-07) — A loan is asked about by who the borrower is to a shareholder; s456's working-shareholder case is served by leaving it out

**Decision.** The loans section's opening line names the people s455
charges: "A shareholder, or a relative or business partner of one, owed
the company money at the end of the period". An overdrawn director's loan
account is named as included if the director owns shares. Beside it, the
owner reads: "Leave out a loan of £15,000 or less to someone who works
full-time for the company and owns 5% or less of it: no tax is due on it."
CTY serves that case; it is not refused.

**Why.** s455 charges a loan to a participator or an associate of one
(CTA 2010 s455, s448; CTM60107): a business partner is an associate, and a
director with no shares is not a participator. The old line ("a director,
shareholder or one of their family") left business partners out and took
every director in. s456(4)–(5) exempts a loan of £15,000 or less to a
full-time worker without a material interest (more than 5%); its effect is
that nothing is charged, so leaving the loan out of the section files the
right return without a new input, and the facts that decide it are ones
the owner knows. Two more kinds of borrower are named beside the line, as
"shareholders": the trustees of a trust a shareholder or a relative of one
set up (an associate, s448(1)(b)–(c)), and anyone other than a bank who
lent the company money (a loan creditor is a participator, ss453,
454(2)(b)). Found by the situation catalogue
(`loan-to-business-partner`, plan 1.25; `loan-to-family-trust`,
`loan-to-lender`).

*Amended 2026-12-07.* First decided leaving trustees and loan creditors to
the word "shareholder", because a micro-company "rarely has either": a
claim made without evidence (see the preamble), so both are now named.

*Amended 2026-12-08 (journey review, plan 1.12).* What decides the tick
stays before it: the overdrawn loan account, who counts as a shareholder,
and the loan to leave out. The tax that follows ("The company pays tax on
the loans at 33.75%, refunded when they are repaid") is read after it. The
rows are money lent during this period; the card says money lent in an
earlier period goes in its own box, not in them. Ticking that some loans
were repaid before the period ended (box A5, a yes or no) tells the owner
to leave a loan repaid in full out of the rows. The relief window names the
period's own last day.

*Amended 2026-12-08 by D34:* trustees and lenders counting as
shareholders, and the £15,000 loan to a working shareholder, moved from
the loans card to Help's tax gotchas, linked from the card as "Less
common cases". The 33.75% line left: the review shows the charge.

## D32 (2026-12-08) — The accounts' approval date is asked, never assumed

**Decision.** Company details asks "Date the directors approved the
accounts" (`company.accountsApprovedOn`). The accounts print it in the
approval statement (tagged `DateAuthorisationFinancialStatementsForIssue`,
in the ISO form its date type reads), and the Companies House guide gives
the same date for WebFiling's "Date of approval". The validator requires it
wherever accounts are attached, so not for a dormant company. It must fall
after the period ends and not in the future. CTY never fills it in: not
with the period end, not with today.

The field is optional in the save format, so no schema bump. A return saved
before it was asked opens with every figure intact and asks this one date
before it can be filed; `migrate.test.ts` lists the date as the only thing
such a save may be asked for.

**Why.** The accounts said the board approved them on the last day of the
period, which is never true: approval comes after the period ends, once the
accounts are drawn up. The Companies House guide meanwhile said to give
"the date you file", so the two filings disagreed. Directors approve the
accounts on one day, and both filings state that day. Only the owner knows
it, so it is asked; a default would put a guessed date in a filed document.
It is a text field on the form, not a question in the D13 sense (no finite
answer), so it has no question contract; it is declared in
`inputInventory.ts` as changing the accounts and never the CT600.

## D33 (2026-12-08) — A figure is put in a column only beside figures of its own kind

**Decision.** The form lays out a figure in one of two ways.

- **In a column:** label on the left, the box in a right-hand column, any
  hint under the label. Used when a card's figures are of one kind and read
  together down the column: they add up to a total (the expense
  categories), are parts of one whole (the costs that can't be claimed,
  what was spent on cars), or are compared across columns (the balance
  sheet's this year and prior year). The test is a column header or total,
  or three or more such figures.
- **Under its label:** the box beneath its label and description. Used for
  everything else: a single figure, a few figures of different kinds that
  each need their own explanation (turnover and interest; property income
  and its expenses; the equipment card's figures), and every date, text
  field, tick and choice. A follow-up that appears because of a figure,
  such as a long period's second-period split, goes after the column in
  this form, never as another row of it.

A card's main figures use one layout, never both. The column is built by
one helper (`columnRows` in `src/ui/main.ts`), so the layout is the same
wherever it appears.

**Why.** The two layouts had grown up card by card. A column says "these
belong together; read down"; a box under its label says "this one needs
reading". Using the column for unlike figures invites the owner to add
them up, and stacking like figures hides that they are parts of one sum.
Measured against this on 2026-12-08, every card complied except Cars,
whose three purchase figures (split by emissions) move into a column; the
CO2 note on the last of them becomes its hint. A layout change only:
nothing asked, computed or filed changes, so no question contract moves.

## D34 (2026-12-08) — The form's text gets a typical owner's figures into the right boxes; uncommon cases are in Help's tax gotchas

**What the form is for.** The owner sits down with the company's accounts
and needs a correct return with the least reading and the least doubt.
CTY applies the tax rules; the owner supplies figures. So the form's text
has three jobs and no others:

1. **Where a thing goes**, where the accounts and the return sort it
   differently ("Cars, and pick-ups with a back seat, go in the next
   section").
2. **Where to find a figure**, when the owner might not know ("The CO2
   is on its V5C logbook").
3. **Whether CTY can prepare the return** at all (scope, D5), because that
   decides whether to carry on.

**Decision.** A line of guidance is on the form only when it does one of
those jobs for owners CTY commonly serves. Every owner who reaches a line
reads it, so a line that helps few costs all of them, and makes the lines
that matter easier to miss. It follows that:

- **An uncommon case is not on the form,** however real: an exception to a
  line, an election, a transition for purchases before a date now past.
  It is a tax gotcha, in Help under "Less common cases", the words of
  the link that leads there: a card whose figures have gotchas ends with
  that link, which opens Help at the card's entries. The reader arrives
  mid-task, suspecting their case is unusual, so each entry is headed by
  the case as the owner would recognise it, as a question they answer yes
  to, then says what to do and which box it changes. The owner whose case
  it is is one click away, and no one else reads it.
- **Where the figures show a case may apply,** a check at the figure,
  shown only then, beats a standing line: it is a roadbump only for the
  owner it concerns (D14).
- **What CTY works out itself is not explained on the form.** A cap, a
  rate or a refund is applied by CTY and shown in the computation at
  review.
- **Scope is never a gotcha.** What CTY refuses stays on the form and in
  the validator.
- **A bright line** (`brightLines.ts`) is stated on the form for the side
  a typical owner meets; its uncommon edges are gotchas, and the
  catalogue's wording checks hold the on-form part only.

A line justified by one situation is priced against every owner who reads
it before it goes on the form. A new gotcha is added to Help, not to the
card.

**Why.** Lines gathered one finding at a time. Each was correct, and each
was justified by the situation that found it, but none was priced against
everyone who reads it. The situation catalogue will keep finding cases
like these, so without a rule the form keeps growing and the lines that
matter sink. A gotchas page keeps each case accurate and findable, and
keeps the form short enough to be read.

**Applied 2026-12-08.** Moved to the gotchas (`src/ui/gotchas.ts`): a double-cab pick-up ordered
before April 2025 (D6), a sole trader's tax value kept by election, cabling
not being part of a building's electrical system, equipment used only for
entertaining clients, the lowest value for something the company paid a
director for, sponsorship not being a donation (D30), and, from the loans
card, trustees and lenders counting as shareholders and the £15,000 loan
to a working shareholder (D31). Removed as CTY's own working: the £2,500
cap on direct grassroots payments and the 33.75% rate on loans (the
computation and the review show both). Nothing asked, computed or filed
changes.

---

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

**Costed (2026-08-24): `design/property-income.md`.** Two things came out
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
  `design/property-income.md`, with no claim that it restores anything.
- **Match CATO exactly** — gross rent to £5,200, expenses never exceeding
  income, alongside a trade — which is genuine parity, needs no loss
  stream and no loan-relationship work, and is a small fraction of the
  full cost. It closes the parity gap completely while leaving the
  landlord company refused by name.

This was subsequently resolved by D5: CTY built CATO's narrow incidental
property line and retained named refusals for everything beyond it.

---

### Q3 (2026-08-24) — Three parity items the CATO eligibility page surfaced

**Low emission cars — the first bullet — resolved by D6 (2026-08-24),
CT600J by D8 (2026-09-06), and CT600E for the incorporated, all-exempt CASC by
D24 (2026-12-07). Members' clubs, the partly taxed CASC and the unincorporated
organisation types remain open, so the original question is retained below:**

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

None of these is decided. The first is the one that matters, because it can
produce a wrong return today, not merely a refused one (it was TODO items 1
and 2 at the time; D6 closed them).

*Since written: low-emission cars were decided by D6 and CT600J by D8.
CT600E and the organisation types remain undecided.*
