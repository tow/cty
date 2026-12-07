/**
 * Anonymous product statistics (decisions.md D25). Each install has a random
 * ID made here; events carry only codes, counts, flags and bands from the
 * lists the Rust core enforces (`src-tauri/src/reports.rs`), never a figure,
 * name, reference, date or anything typed. On unless the owner switches
 * them off in About; a build without a PostHog key sends nothing.
 */

import { invoke } from "@tauri-apps/api/core";
import type { ReturnInput } from "../model/types.ts";

const ID_KEY = "cty-install-id";
const OFF_KEY = "cty-statistics";
const STARTED_KEY = "cty-return-started";
const SESSIONS_KEY = "cty-return-sessions";
const FILED_KEY = "cty-companies-filed";

/** Set once the Rust core says this build can send. */
let available = false;
/** Events sent this session, for the tests. */
export const sentEvents: { event: string; properties: Record<string, unknown> }[] = [];
const sentOnce = new Set<string>();

function stored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string | null): void {
  try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* refused: nothing kept */ }
}

/** The install's random ID: 32 lower-case hex digits, holding nothing about anyone. */
export function installId(): string {
  const kept = stored(ID_KEY);
  if (kept && /^[0-9a-f]{32}$/.test(kept)) return kept;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const id = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  store(ID_KEY, id);
  return id;
}

export function setStatisticsAvailable(on: boolean): void { available = on; }
export function statisticsAvailable(): boolean { return available; }
export function statisticsOn(): boolean { return available && stored(OFF_KEY) !== "off"; }
export function setStatisticsOn(on: boolean): void { store(OFF_KEY, on ? null : "off"); }

/** Send one event, at most once per session when `once` names it. */
export function track(event: string, properties: Record<string, unknown> = {}, once?: string): void {
  if (!statisticsOn()) return;
  if (once !== undefined) {
    if (sentOnce.has(once)) return;
    sentOnce.add(once);
  }
  sentEvents.push({ event, properties });
  Promise.resolve().then(() => invoke("track", { event, properties, installId: installId() })).catch(() => {});
}

/** A step's name as a code: "Income & expenses" → "income-expenses". */
export function stepCode(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// ---------- the return in progress ----------

/** Called as the return is kept: the first time it holds anything, it has started. */
export function noteReturnKept(hasContent: boolean, now = Date.now()): void {
  if (!hasContent || stored(STARTED_KEY)) return;
  store(STARTED_KEY, String(now));
  store(SESSIONS_KEY, "1");
  track("return_started");
}

/** Called when CTY opens: one more session on a return already started. */
export function noteSession(): void {
  const n = Number(stored(SESSIONS_KEY));
  if (stored(STARTED_KEY) && Number.isFinite(n)) store(SESSIONS_KEY, String(n + 1));
}

/** A new return starts the count again. */
export function forgetReturn(): void {
  store(STARTED_KEY, null);
  store(SESSIONS_KEY, null);
}

export function minutesSinceStart(now = Date.now()): number {
  const started = Number(stored(STARTED_KEY));
  return started > 0 ? Math.min(100_000, Math.max(0, Math.round((now - started) / 60_000))) : 0;
}

function daysSinceStart(now: number): number {
  return Math.min(100_000, Math.floor(minutesSinceStart(now) / 1440));
}

// ---------- the shape of a filed return, in bands ----------

export function turnoverBand(pence: number): string {
  if (pence <= 0) return "nil";
  if (pence < 10_000_00) return "under_10k";
  if (pence < 85_000_00) return "10k_85k";
  if (pence < 250_000_00) return "85k_250k";
  if (pence <= 1_000_000_00) return "250k_1m";
  return "over_1m";
}

/** Days from `today` to the filing deadline, twelve months after the period ends; 0 once past. */
export function daysToDeadline(periodEnd: string, today: Date): number {
  const [y, m, d] = periodEnd.split("-").map(Number) as [number, number, number];
  const deadline = Date.UTC(y + 1, m - 1, d);
  const days = Math.ceil((deadline - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86_400_000);
  return Math.max(0, Math.min(100_000, days));
}

/** The company counted once among those filed from this install; only a digest is kept, here. */
async function companiesFiledHere(registrationNumber: string): Promise<number> {
  let list: string[] = [];
  try { list = JSON.parse(stored(FILED_KEY) ?? "[]"); } catch { list = []; }
  const crn = registrationNumber.trim().toUpperCase();
  if (crn && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cty:${crn}`));
    const hex = [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!list.includes(hex)) list.push(hex);
    store(FILED_KEY, JSON.stringify(list));
  }
  return list.length;
}

export interface ShapeFacts {
  kind: "trading" | "dormant" | "club";
  parts: number;
  periodDays: number;
  turnover: number;
}

/** The submitted event: the return's shape in bands, and how long it took. */
export async function trackSubmitted(input: ReturnInput, facts: ShapeFacts, today = new Date()): Promise<void> {
  if (!statisticsOn()) return;
  const ca = input.capitalAllowances;
  track("submitted", {
    kind: facts.kind,
    period: facts.parts > 1 ? "split" : facts.periodDays < 365 ? "short" : "single",
    turnover_band: turnoverBand(facts.turnover),
    first_period: !input.balanceSheet.prior,
    losses: (input.losses.broughtForward ?? 0) > 0 || input.losses.claimAgainstSamePeriod === true,
    capital_allowances: (ca.additionsQualifyingForAIA ?? 0) > 0 || (ca.mainPoolBroughtForward ?? 0) > 0 || (ca.zeroEmissionCarAdditions ?? 0) > 0,
    loans: (input.participatorLoans?.loans?.length ?? 0) > 0,
    sessions: Math.min(100_000, Math.max(1, Number(stored(SESSIONS_KEY)) || 1)),
    days_since_start: daysSinceStart(today.getTime()),
    days_to_deadline: daysToDeadline(input.company.periodEnd, today),
    companies_filed_here: await companiesFiledHere(input.company.registrationNumber ?? ""),
  });
}

/** HMRC's answer to one part, with its error numbers only. */
export function trackOutcome(outcome: { state?: string; errors?: { number?: string }[] } | undefined): void {
  const state = outcome?.state;
  const name = state === "accepted" ? "accepted" : state === "rejected" ? "rejected" : state === "gateway-error" ? "gateway_error" : "no_reply";
  const numbers = (outcome?.errors ?? []).map((e) => String(e.number ?? "")).filter((n) => /^\d{1,8}$/.test(n)).slice(0, 10);
  track("hmrc_outcome", numbers.length ? { outcome: name, errors: numbers.join(",") } : { outcome: name });
}
