import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compute } from "../engine/compute.ts";
import { validate } from "../engine/refusals.ts";
import { observeFacts } from "../testing/ixbrlQualification.ts";
import { oraclePython } from "../testing/oracles.ts";
import { supportedReturnInput } from "../testing/return.ts";
import { buildAccounts } from "./accounts.ts";

/**
 * Accounts of a company that owes more than it owns. Arelle's UK plug-in
 * reports any negative figure whose tag's English label has no term in
 * brackets (HMRC.5.3), whether or not the figure is right. Two lines of these
 * accounts have such tags, the ones the FRC taxonomy gives for them, and the
 * figures are right, so the accounts stay as they are. Exactly those two
 * findings are allowed. Any other fails.
 */
const KNOWN = ["uk-core:Equity", "uk-core:TotalAssetsLessCurrentLiabilities"];

function owesMoreThanItOwns() {
  const input = supportedReturnInput();
  input.income.turnover = 0;
  input.expenses.generalAdmin.total = 5_000_00;
  Object.assign(input.balanceSheet.current, {
    fixedAssets: 0, debtors: 0, cashAtBankAndInHand: 0, creditorsDueWithinOneYear: 4_900_00, calledUpShareCapital: 100_00, profitAndLossReserve: -5_000_00,
  });
  return input;
}

const ARELLE = oraclePython("ARELLE_PYTHON");
const arelle = (() => {
  try { execFileSync(ARELLE, ["-c", "import arelle"], { stdio: "ignore" }); return true; } catch { return false; }
})();

describe("accounts with negative net assets", () => {
  const input = owesMoreThanItOwns();
  const html = buildAccounts(input, compute(input));

  it("are ones an owner can file, and give the figures as they are", () => {
    expect(validate(input).filter((f) => f.severity === "error")).toEqual([]);
    for (const concept of KNOWN) {
      expect(observeFacts(html).filter((f) => f.concept === concept).map((f) => f.value), concept).toEqual([-4_900]);
    }
  });

  // CI's job for the other tests installs no Arelle. Anywhere else a missing one fails here.
  it.skipIf(!arelle && !!process.env.CI)("draw the two known findings from the UK check, and no other", { timeout: 300_000 }, () => {
    const file = join(mkdtempSync(join(tmpdir(), "negative-net-assets-")), "accounts.html");
    writeFileSync(file, html);
    const run = spawnSync(ARELLE, [join(process.cwd(), "scripts/arelle-batch.py"), "--type", "accounts", file], { timeout: 300_000, encoding: "utf8" });
    expect(run.stderr).toBe("");
    const { status, messages } = JSON.parse(run.stdout) as { status: number; messages: string[] };
    expect(status).toBe(0);
    const found = messages.map((m) => /^ERROR\|HMRC\.5\.3\|Numeric fact (\S+) of context end has a negative value '-4900'/.exec(m)?.[1] ?? m);
    expect(found.sort()).toEqual(KNOWN);
  });
});
