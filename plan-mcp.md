# CTY — MCP server and `.mcpb` bundle (work sketch)

The agent interface decided in `decisions.md` D2: an MCP server over the
preparation pipeline, distributed as a `.mcpb` bundle that a Claude Desktop
user installs by double-clicking. The agent interviews, transcribes and
proposes; the engine validates; the human reviews and files in the app.

**Status: sketch.** Nothing here is committed work; this records the shape
so the estimate survives.

## Why this is cheap

The layering rule already did the hard part. `src/prepare.ts` and
everything under it — engine, refusals, iXBRL generators, CT600, GovTalk
envelope, IRmark — imports zero Tauri, zero DOM, zero network: the whole
pipeline runs in plain Node today (it's how the tests run). Even the
Companies House lookup (`src/ch/lookup.ts`) is pure — it evaluates a page
someone else fetched. And `return.json` is already the app's save format,
which makes it the natural handoff artifact: the MCP server's output *is*
a file the app opens.

So the new work is a thin server over an existing pure core, plus
packaging, plus a small piece of app-side UX.

## Tool surface (sketch)

Stateless server over a draft file on disk; every mutating tool returns
the engine's current findings so the model can't outrun validation.

| Tool | Does | Returns |
|---|---|---|
| `start_return` | Creates a draft in the drafts directory | Draft path, input checklist |
| `describe_inputs` | Serves the input-model schema with the CATO category descriptions (including the per-category disallowable split), so the model interviews in the right vocabulary | Schema + guidance |
| `set_inputs` | Partial update of the draft, validated against the schema | Accepted values + validation findings |
| `check_company` | Runs the Companies House public-register cross-checks (server fetches the public page, `src/ch/lookup.ts` evaluates it) | Register findings |
| `run_checks` | Full refusals/plausibility pass over the draft | Errors and warnings, verbatim |
| `get_computation` | The tax computation with every intermediate figure | The working |
| `preview_return` | Human-readable rendering of boxes and accounts | Text summary for the user to eyeball in-chat |
| `save_for_filing` | Writes final `return.json`, instructs the human to open it in CTY, review, and file | Path + handoff instructions |

**Deliberately absent:** any submit tool, anything touching credentials,
anything that talks to HMRC. That boundary is D2's rule 1 and is not a
v-next candidate — it's permanent.

Tool descriptions carry the guardrails (D2 rule 3): never estimate or
invent figures — ask the user for the source number; report every check
finding; the user, not the model, decides disallowable splits.

## Work items

1. **Headless core entry point.** A `src/mcp/core.ts` that wraps the
   existing pipeline behind the draft-file lifecycle: load/validate/
   compute/render/save. Mostly re-exporting what tests already use.
   Smallest item.
2. **The server.** `src/mcp/server.ts` on `@modelcontextprotocol/sdk`,
   stdio transport, the tools above. The interesting work is ergonomics,
   not plumbing: findings phrased so a model relays them faithfully, the
   schema tool written as an interviewing guide. This is where the time
   goes.
3. **App-side handoff.** CTY opens a `return.json` the server saved (the
   format already exists; confirm the app has an open/import path and add
   one if it's save-only). Plus a provenance marker in the draft and a
   review-screen banner — "prepared with assistance; check every figure" —
   so an agent-prepared return gets, if anything, *more* scrutiny at
   review.
4. **Bundle.** esbuild the server to a single `dist/mcpb/server.js`
   (the core has zero runtime deps, so the bundle stays tiny; SDK gets
   bundled in). `mcpb/manifest.json` — name, version, `server.type: node`
   with the entry point (Claude Desktop supplies its own Node runtime),
   `user_config` for the drafts directory (defaulting sensibly). Pack via
   `npx @anthropic-ai/mcpb pack`; a `build:mcpb` npm script; ship the
   `.mcpb` from the same GitHub releases page as the app, with the same
   "download only from here" warning — the phishing-template concern
   applies to the bundle too.
5. **Test ladder.** Unit tests calling tools in-process against the
   existing engine fixtures; a golden path test — scripted tool sequence →
   `return.json` → byte-identical prepared output to the same figures
   entered directly; manual pass in MCP Inspector; then a live session in
   Claude Desktop against the TPVS fixture data.
6. **Docs.** A short user-facing page: what the assistant can and cannot
   do (it cannot file), install steps, and the handoff ("when it says
   open CTY, that's where you take over").

Sequencing: 1–2 stand alone and are testable without the app; 3 is
independent; 4–6 close it out. No Rust changes anywhere.

## Out of scope

- A hosted/remote MCP connector (the ChatGPT route) — separate decision,
  recorded in D2 as such.
- Document ingestion (bank exports, receipts) — the assistant the user
  already has does that part in-chat; CTY's surface stays figures-in,
  validation-out.
- Exposing submission in any form.
