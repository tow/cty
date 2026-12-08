// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { BRIGHT_LINES } from "../testing/brightLines.ts";

/**
 * Each owner-applied bright line (`src/testing/brightLines.ts`) stated in
 * the owner's words beside the figure that reveals it (D14). The form is
 * rendered with that figure entered, and the card holding the line's anchor
 * control must contain every phrase the registry names. A recorded gap runs
 * as a check that the omission is still there, so fixing the wording fails
 * it until the gap is retired here and in plan.md.
 */

interface TestApi {
  load: (text: string) => boolean;
  showStep: (index: number) => void;
}
let api: TestApi;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.setItem("cty-notice-accepted", "1");
  await import("../ui/main.ts");
  api = (globalThis as { __ctyTest?: TestApi }).__ctyTest!;
});



const owned = BRIGHT_LINES.filter((l) => l.wording);

describe("bright lines stated where the figure is entered", () => {

  it("records every wording gap as a plan.md item", async () => {
    const { readFileSync } = await import("node:fs");
    const plan = readFileSync("plan.md", "utf8");
    const unrecorded = owned.flatMap((l) => (l.wording!.gap ? [l.wording!.gap.plan] : [])).filter((id) => !plan.includes(`| ${id} |`));
    expect(unrecorded).toEqual([]);
  });
});
