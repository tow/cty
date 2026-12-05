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

/** Numbers and quoted text go: they are where a figure, a name or a reference would be. */
export function scrubText(text: string): string {
  return text
    .replace(/'[^']*'|"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`/g, "'…'")
    .replace(/[^\s@]+@[^\s@]+/g, "…")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE);
}

/** The file's own name, without folders or query: the app's bundled code, nothing of the computer's. */
function fileOf(url: string): string {
  const path = url.split(/[?#]/)[0] ?? "";
  return path.split(/[\\/]/).pop() ?? "";
}

/** Chrome/Edge ("at fn (file:1:2)") and Safari ("fn@file:1:2") stacks, oldest call first as Sentry expects. */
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

/** A Sentry event holding only the scrubbed error and where it happened. */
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

/** A 32-hex-digit id, as Sentry requires. */
export function newEventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
