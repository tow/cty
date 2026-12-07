/**
 * The error report the owner is asked to send (decisions.md D22). Built from
 * the error alone, never from the return: the message is scrubbed of every
 * number and quoted text, the stack keeps only code locations, and nothing
 * names the person, the computer or the company. The owner sees this exact
 * object before choosing to send it.
 */

export interface ReportContext {
  version: string;
  os: string;
  /** The screen the owner was on, by its step name. */
  screen: string;
}

export interface Frame {
  function: string;
  filename: string;
  lineno?: number;
  colno?: number;
}

const MAX_MESSAGE = 300;
const MAX_FRAMES = 30;

/** Capitalised words kept mid-message: names of things in CTY's code and the services it talks to. */
const KNOWN_WORDS = new Set(["HMRC", "JSON", "XML", "HTML", "URL", "HTTP", "HTTPS", "API", "CTY", "IRmark", "GovTalk", "iXBRL", "Tauri", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "NaN"]);

/**
 * What survives of an error message: the plain lower-case words of the
 * fault. Gone are quoted text, any word holding a digit (a figure, a
 * reference, a company number, a user ID), anything like a path, link or
 * email address, and capitalised words after the first (a name, a
 * company), bar the few in KNOWN_WORDS.
 */
export function scrubText(text: string): string {
  const unquoted = text.replace(/'[^']*'|"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`|«[^»]*»/g, " '…' ");
  const words = unquoted.split(/\s+/).filter(Boolean).map((word, i) => {
    if (word === "'…'") return word;
    if (/[\/\\@]/.test(word)) return "…";
    if (/\d/.test(word)) return "#";
    const bare = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (i > 0 && /^\p{Lu}/u.test(bare) && !KNOWN_WORDS.has(bare)) return "…";
    if (/[^\x20-\x7e]/.test(word)) return "…";
    return word;
  });
  return words.join(" ").slice(0, MAX_MESSAGE);
}

/** Common words a company or personal name may hold; matching them would blank every message. */
const COMMON = new Set(["the", "and", "ltd", "limited", "plc", "llp", "company", "services", "for", "of", "uk", "group", "holdings", "trading", "cic"]);

/**
 * The last check before a report is shown or sent: if its message or type
 * holds any word of the return's names or the sign-in (passed in by the
 * caller), the message goes entirely. Code locations stay; they are CTY's.
 */
export function withoutKnown(event: Record<string, unknown>, known: readonly string[]): Record<string, unknown> {
  const words = new Set(known.flatMap((k) => k.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter((w) => w.length >= 3 && !COMMON.has(w)));
  const exception = event.exception as { values: { type: string; value: string; stacktrace: unknown }[] };
  const values = exception.values.map((v) => {
    const said = `${v.type} ${v.value}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return said.some((w) => words.has(w)) ? { ...v, type: "Error", value: "(removed)" } : v;
  });
  return { ...event, exception: { values } };
}

/** The file's own name, without folders or query: the app's bundled code, nothing of the computer's. */
function fileOf(url: string): string {
  const path = url.split(/[?#]/)[0] ?? "";
  return path.split(/[\\/]/).pop() ?? "";
}

/** Chrome/Edge ("at fn (file:1:2)") and Safari ("fn@file:1:2") stacks, oldest call first. */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n")) {
    const chrome = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    const safari = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/.exec(line);
    const m = chrome ?? safari;
    if (!m) continue;
    frames.push({
      function: (m[1] || "?").replace(/[^\w$.<>]/g, "").slice(0, 80) || "?",
      filename: fileOf(m[2]!),
      lineno: Number(m[3]),
      colno: Number(m[4]),
    });
  }
  return frames.slice(0, MAX_FRAMES).reverse();
}

export function osName(userAgent: string): string {
  if (/Windows/i.test(userAgent)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(userAgent)) return "macOS";
  return "other";
}

/** The report holding only the scrubbed error and where it happened; the Rust core turns it into a PostHog exception. */
export function buildEvent(error: unknown, context: ReportContext, eventId: string, now: Date = new Date()): Record<string, unknown> {
  const e = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unknown error");
  return {
    event_id: eventId,
    timestamp: Math.floor(now.getTime() / 1000),
    platform: "javascript",
    level: "error",
    release: `cty@${context.version}`,
    environment: "production",
    tags: { os: context.os, screen: context.screen },
    exception: {
      values: [{
        type: scrubText(e.name || "Error").slice(0, 60),
        value: scrubText(e.message),
        stacktrace: { frames: parseStack(e.stack) },
      }],
    },
  };
}

/** A 32-hex-digit id for the report. */
export function newEventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
