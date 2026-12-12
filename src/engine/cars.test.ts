/**
 * Cars and capital allowances (TODO items 1, 2 and 4). Cars sit outside the
 * Annual Investment Allowance entirely (s38B CAA 2001), so the interesting
 * cases are all about which relief a car actually gets and what the tool
 * refuses when it cannot say.
 */

import { describe, expect, it } from "vitest";
import { compute } from "./compute.ts";
import { computeLongPeriod } from "./longPeriod.ts";
import { fySlices } from "./dates.ts";
import { fyParams, ZERO_EMISSION_CAR_FYA_LAST_DAY } from "./financialYears.ts";
import { validate } from "./refusals.ts";
import { buildIRenvelope } from "../docs/ct600.ts";
import { extractBoxes, unmappedLeafPaths } from "../docs/boxes.ts";
import { buildComputations } from "../docs/computations.ts";
import type { ReturnInput } from "../model/types.ts";
import { answeredSupportedScope } from "../testing/eligibility.ts";

function base(): ReturnInput {
  const zero = { total: 0, disallowable: 0 };
  return {
    schemaVersion: 2,
    ...answeredSupportedScope(),
    company: {
      status: "ordinary",
      legalForm: "shares",
      name: "Motor Trading Ltd",
      registrationNumber: "12345678",
      utr: "1234567890",
      periodStart: "2024-04-01",
      periodEnd: "2025-03-31",
      associatedCompanies: 0,
      directorName: "Jane Doe", accountsApprovedOn: "2026-01-15",
      principalActivity: "Software development",
      averageEmployees: 1,
    },
    income: { turnover: 100_000_00, otherIncome: 0 },
    expenses: {
      costOfSales: { ...zero },
      staffCosts: { ...zero },
      premisesCosts: { ...zero },
      repairsAndMaintenance: { ...zero },
      generalAdmin: { total: 10_000_00, disallowable: 0 },
      motorAndTravel: { ...zero },
      advertising: { ...zero },
      legalAndProfessional: { ...zero },
      bankChargesAndInterest: { ...zero },
      depreciationAndDisposalLosses: 0,
      otherExpenses: { ...zero },
    },
    capitalAllowances: {
      mainPoolBroughtForward: 0,
      additionsQualifyingForAIA: 0,
      disposalProceeds: 0,
    },
    losses: { broughtForward: 0 },
    balanceSheet: {
      current: {
        fixedAssets: 10_000_00,
        stocks: 0,
        debtors: 10_000_00,
        cashAtBankAndInHand: 80_000_00,
        creditorsDueWithinOneYear: 30_000_00,
        creditorsDueAfterOneYear: 0,
        calledUpShareCapital: 100_00,
        profitAndLossReserve: 69_900_00,
      },
    },
  };
}

const errors = (i: ReturnInput) => validate(i).filter((f) => f.severity === "error");
const warnings = (i: ReturnInput) => validate(i).filter((f) => f.severity === "warning");

describe("zero-emission cars: 100% first-year allowance", () => {
  it("relieves the whole cost in the year and leaves the pool alone", () => {
    const i = base();
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const c = compute(i);
    expect(c.zeroEmissionCarFyaClaimed).toBe(30_000_00);
    expect(c.totalCapitalAllowances).toBe(30_000_00);
    expect(c.mainPoolCarriedForward).toBe(0);
    expect(c.aiaClaimed).toBe(0);
    expect(c.wdaClaimed).toBe(0);
  });

  it("is not capped by the annual investment allowance, which cars never get", () => {
    const i = base();
    const cap = fyParams(2024).aiaCap;
    i.capitalAllowances.zeroEmissionCarAdditions = cap + 50_000_00;
    expect(compute(i).zeroEmissionCarFyaClaimed).toBe(cap + 50_000_00);
  });

  it("is not reduced for a short period — a first-year allowance is not prorated", () => {
    const i = base();
    i.company.periodStart = "2024-04-01";
    i.company.periodEnd = "2024-09-30";
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    expect(compute(i).zeroEmissionCarFyaClaimed).toBe(30_000_00);
  });

  it("warns that the car has to have been new and unused", () => {
    const i = base();
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const w = warnings(i).filter((f) => f.field === "capitalAllowances.zeroEmissionCarAdditions");
    expect(w).toHaveLength(1);
    expect(w[0]!.message).toContain("new and unused");
    expect(errors(i)).toEqual([]);
  });

  it("refuses the claim once the extended allowance has ended", () => {
    const i = base();
    i.company.periodStart = "2027-04-01";
    i.company.periodEnd = "2028-03-31";
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    expect(
      errors(i).some((f) => f.field === "capitalAllowances.zeroEmissionCarAdditions"),
    ).toBe(true);
  });

  it("allows the claim for a period starting on the last qualifying day", () => {
    const i = base();
    i.company.periodStart = ZERO_EMISSION_CAR_FYA_LAST_DAY;
    i.company.periodEnd = "2027-03-30";
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    expect(
      errors(i).some((f) => f.field === "capitalAllowances.zeroEmissionCarAdditions"),
    ).toBe(false);
  });
});

describe("cars that belong in the main pool", () => {
  it("get the writing-down allowance and no annual investment allowance", () => {
    const i = base();
    i.capitalAllowances.carAdditionsToMainPool = 20_000_00;
    const c = compute(i);
    expect(c.aiaClaimed).toBe(0);
    expect(c.mainPoolAfterAdditionsAndDisposals).toBe(20_000_00);
    expect(c.wdaClaimed).toBe(Math.round(20_000_00 * c.mainPoolWdaRate));
    expect(c.mainPoolCarriedForward).toBe(20_000_00 - c.wdaClaimed);
  });

  it("are relieved far more slowly than the same spend in the AIA box", () => {
    // This is the wrong return item 1 describes: a car in the AIA box gets
    // 100% in year one instead of the pool rate.
    const asCar = base();
    asCar.capitalAllowances.carAdditionsToMainPool = 20_000_00;
    const asEquipment = base();
    asEquipment.capitalAllowances.additionsQualifyingForAIA = 20_000_00;
    expect(compute(asEquipment).totalCapitalAllowances).toBe(20_000_00);
    expect(compute(asCar).totalCapitalAllowances).toBeLessThan(20_000_00 / 2);
  });

  it("stack with equipment in the same pool", () => {
    const i = base();
    i.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    i.capitalAllowances.carAdditionsToMainPool = 20_000_00;
    expect(compute(i).mainPoolAfterAdditionsAndDisposals).toBe(30_000_00);
  });
});

describe("cars this tool cannot handle", () => {
  // The disposal of a relieved zero-emission car and other special-rate
  // expenditure are signposted beside the car figures and gated by one
  // confirmation (D14).
  it("requires the car confirmation once a disposal figure is entered", () => {
    for (const reveal of [
      (i: ReturnInput) => { i.capitalAllowances.disposalProceeds = 100_00; },
      (i: ReturnInput) => { i.capitalAllowances.specialPoolDisposalProceeds = 100_00; },
    ]) {
      const i = base();
      i.balanceSheet.current.cashAtBankAndInHand += i.balanceSheet.current.fixedAssets;
      i.balanceSheet.current.fixedAssets = 0;
      delete i.taxPath!.confirmedNoExclusions;
      expect(errors(i).some((f) => f.field === "taxPath.confirmedNoExclusions")).toBe(false);
      reveal(i);
      const e = errors(i).filter((f) => f.field === "taxPath.confirmedNoExclusions");
      expect(e).toHaveLength(1);
      expect(e[0]!.code).toBe("scope.unanswered.taxPath.confirmedNoExclusions");
    }
    // A car bought reveals nothing: only money received for something sold does.
    for (const field of ["carAdditionsToMainPool", "carAdditionsToSpecialPool", "zeroEmissionCarAdditions"] as const) {
      const i = base();
      delete i.taxPath!.confirmedNoExclusions;
      i.capitalAllowances[field] = 10_000_00;
      expect(errors(i).some((f) => f.field === "taxPath.confirmedNoExclusions")).toBe(false);
    }
  });

  it("says nothing when no such car was bought", () => {
    expect(errors(base())).toEqual([]);
    expect(warnings(base()).some((f) => f.field.startsWith("capitalAllowances"))).toBe(false);
  });

  it("rejects negative car figures and over-allocation to the second period", () => {
    const neg = base();
    neg.capitalAllowances.zeroEmissionCarAdditions = -1_00;
    expect(errors(neg).some((f) => f.field === "capitalAllowances.zeroEmissionCarAdditions")).toBe(true);

    // The second-period figure is only asked for a long period, so the
    // finding sits on that figure; in a 12-month period it is a stray value.
    const over = base();
    over.company.periodEnd = "2025-09-30";
    over.capitalAllowances.carAdditionsToMainPool = 10_000_00;
    over.capitalAllowances.carAdditionsToMainPoolInSecondPeriod = 11_000_00;
    expect(
      errors(over).some((f) => f.field === "capitalAllowances.carAdditionsToMainPoolInSecondPeriod"),
    ).toBe(true);

    const stray = base();
    stray.capitalAllowances.carAdditionsToMainPoolInSecondPeriod = 1_00;
    expect(errors(stray).some((f) => f.field === "capitalAllowances" && f.message.includes("12 months"))).toBe(true);
  });
});

describe("cars across a long period of account", () => {
  it("follow the date of purchase into the accounting period they fall in", () => {
    const i = base();
    i.company.periodStart = "2024-04-01";
    i.company.periodEnd = "2025-09-30";
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    i.capitalAllowances.zeroEmissionCarsInSecondPeriod = 30_000_00;
    i.capitalAllowances.carAdditionsToMainPool = 20_000_00;
    i.capitalAllowances.carAdditionsToMainPoolInSecondPeriod = 0;
    const { parts, combined } = computeLongPeriod(i);
    expect(parts[0].computation.zeroEmissionCarFyaClaimed).toBe(0);
    expect(parts[1].computation.zeroEmissionCarFyaClaimed).toBe(30_000_00);
    expect(parts[0].computation.mainPoolAfterAdditionsAndDisposals).toBe(20_000_00);
    expect(combined.zeroEmissionCarFyaClaimed).toBe(30_000_00);
  });
});

describe("the main-pool writing-down rate follows the whole period", () => {
  it("is one hybrid rate for a period straddling 1 April 2026", () => {
    // Finance Act 2026 s28(3)-(6); the cases are in compute.test.ts.
    const i = base();
    i.company.periodStart = "2026-01-01";
    i.company.periodEnd = "2026-12-31";
    expect(fySlices(i.company.periodStart, i.company.periodEnd).length).toBe(2);
    expect(compute(i).mainPoolWdaRate).toBe(0.1499);
  });

  it("is reported in the computations document rather than hard-coded", () => {
    const i = base();
    i.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    const c = compute(i);
    expect(buildComputations(i, c)).toContain(
      `Main pool writing down allowance (${Number((c.mainPoolWdaRate * 100).toFixed(2))}%)`,
    );
  });
});

describe("the CT600 carries the first-year allowance", () => {
  const ATTACHMENTS = {
    computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
    accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
  };

  it("puts the allowance in box 726 and its qualifying expenditure in box 760", () => {
    const i = base();
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const c = compute(i);
    const envelope = buildIRenvelope(i, c, ATTACHMENTS);
    const byBox = Object.fromEntries(extractBoxes(envelope).map((b) => [b.box, b.value]));
    expect(byBox["726"]).toBe("30000.00");
    expect(byBox["760"]).toBe("30000.00");
    expect(unmappedLeafPaths(envelope)).toEqual([]);
  });

  it("uses box 725 during HMRC's extended-relief transition", () => {
    const i = base();
    i.company.periodStart = "2026-04-01";
    i.company.periodEnd = "2027-03-31";
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const envelope = buildIRenvelope(i, compute(i), ATTACHMENTS);
    const byBox = Object.fromEntries(extractBoxes(envelope).map((b) => [b.box, b.value]));
    expect(byBox["725"]).toBe("30000.00");
    expect(byBox["726"]).toBeUndefined();
    expect(byBox["760"]).toBe("30000.00");
    expect(unmappedLeafPaths(envelope)).toEqual([]);
  });

  it("does not put Annual Investment Allowance expenditure in the FYA-only box 760", () => {
    const i = base();
    i.capitalAllowances.additionsQualifyingForAIA = 5_000_00;
    const envelope = buildIRenvelope(i, compute(i), ATTACHMENTS);
    expect(extractBoxes(envelope).some((b) => b.box === "760")).toBe(false);
  });

  it("omits the element entirely when no such car was bought", () => {
    const i = base();
    i.capitalAllowances.additionsQualifyingForAIA = 5_000_00;
    const envelope = buildIRenvelope(i, compute(i), ATTACHMENTS);
    expect(extractBoxes(envelope).some((b) => b.box === "726")).toBe(false);
  });
});

describe("the computations carry the first-year allowance", () => {
  it("tags it with the exact low-CO2-car taxonomy concept", () => {
    const i = base();
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const html = buildComputations(i, compute(i));
    expect(html).toContain('name="ct-comp:MainPoolFYAForCarsWithLowCO2Emissions"');
  });
});

describe("cars over 50g/km: the special rate pool (D6)", () => {
  const ATTACHMENTS = {
    computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
    accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
  };
  const boxes = (i: ReturnInput) =>
    Object.fromEntries(extractBoxes(buildIRenvelope(i, compute(i), ATTACHMENTS)).map((b) => [b.box, b.value]));

  it("writes the pool down at 6%, outside the AIA and the main pool", () => {
    const i = base();
    i.capitalAllowances.carAdditionsToSpecialPool = 30_000_00;
    i.capitalAllowances.specialPoolBroughtForward = 5_000_00;
    const c = compute(i);
    expect(c.aiaClaimed).toBe(0);
    expect(c.wdaClaimed).toBe(0);
    expect(c.specialPoolWdaRate).toBe(0.06);
    expect(c.specialPoolWdaClaimed).toBe(2_100_00);
    expect(c.specialPoolCarriedForward).toBe(32_900_00);
    expect(c.totalCapitalAllowances).toBe(2_100_00);
    expect(errors(i)).toEqual([]);
  });

  it("stays at 6% when the main rate falls in 2026", () => {
    const i = base();
    i.company.periodStart = "2026-01-01";
    i.company.periodEnd = "2026-12-31";
    i.capitalAllowances.specialPoolBroughtForward = 10_000_00;
    expect(compute(i).specialPoolWdaClaimed).toBe(600_00);
  });

  it("is reduced for a short period like the main pool", () => {
    const i = base();
    i.company.periodEnd = "2024-09-30";
    i.capitalAllowances.specialPoolBroughtForward = 10_000_00;
    expect(compute(i).specialPoolWdaClaimed).toBe(Math.round(10_000_00 * 0.06 * (183 / 365)));
  });

  it("takes the proceeds of a car over 50g/km, with a balancing charge past nil", () => {
    const i = base();
    i.capitalAllowances.specialPoolBroughtForward = 4_000_00;
    i.capitalAllowances.specialPoolDisposalProceeds = 5_000_00;
    i.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    const c = compute(i);
    expect(c.specialPoolBalancingCharge).toBe(1_000_00);
    expect(c.specialPoolWdaClaimed).toBe(0);
    expect(c.specialPoolCarriedForward).toBe(0);
    // The main pool is untouched by the special pool's disposal.
    expect(c.wdaClaimed).toBe(1_800_00);
    expect(c.totalCapitalAllowances).toBe(1_800_00 - 1_000_00);
  });

  it("fills boxes 695 and 700 beside the main pool's 705 and 710", () => {
    const i = base();
    i.capitalAllowances.specialPoolBroughtForward = 10_000_00;
    i.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    let b = boxes(i);
    expect(b["695"]).toBe("600.00");
    expect(b["705"]).toBe("1800.00");
    expect(b["700"]).toBeUndefined();
    i.capitalAllowances.specialPoolDisposalProceeds = 12_000_00;
    b = boxes(i);
    expect(b["700"]).toBe("2000.00");
    expect(b["695"]).toBeUndefined();
    expect(unmappedLeafPaths(buildIRenvelope(i, compute(i), ATTACHMENTS))).toEqual([]);
  });

  it("files equipment and cars without a first-year allowance in box 775", () => {
    const i = base();
    i.capitalAllowances.additionsQualifyingForAIA = 3_000_00;
    i.capitalAllowances.carAdditionsToMainPool = 12_000_00;
    i.capitalAllowances.carAdditionsToSpecialPool = 20_000_00;
    i.capitalAllowances.zeroEmissionCarAdditions = 30_000_00;
    const b = boxes(i);
    expect(b["775"]).toBe("35000.00");
    expect(b["760"]).toBe("30000.00");
  });

  it("puts the main pool's AIA in box 705 as well as 690, as the CT600 guide says", () => {
    const i = base();
    i.capitalAllowances.mainPoolBroughtForward = 10_000_00;
    i.capitalAllowances.additionsQualifyingForAIA = 3_000_00;
    const b = boxes(i);
    expect(b["690"]).toBe("3000.00");
    expect(b["705"]).toBe("4800.00");
    // An AIA claim alone still fills 705.
    i.capitalAllowances.mainPoolBroughtForward = 0;
    expect(boxes(i)["705"]).toBe("3000.00");
  });

  it("chains the pool across a long period, with cars and proceeds where they fell", () => {
    const i = base();
    i.company.periodStart = "2024-04-01";
    i.company.periodEnd = "2025-09-30";
    i.capitalAllowances.specialPoolBroughtForward = 10_000_00;
    i.capitalAllowances.carAdditionsToSpecialPool = 20_000_00;
    i.capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod = 20_000_00;
    const { parts, specialPoolCarriedForward } = computeLongPeriod(i);
    expect(parts[0].computation.specialPoolWdaClaimed).toBe(600_00);
    const ap2Pool = 10_000_00 - 600_00 + 20_000_00;
    expect(parts[1].input.capitalAllowances.specialPoolBroughtForward).toBe(9_400_00);
    expect(parts[1].computation.specialPoolAfterAdditionsAndDisposals).toBe(ap2Pool);
    expect(specialPoolCarriedForward).toBe(parts[1].computation.specialPoolCarriedForward);
  });

  it("shows the pool's allowance and carried-forward value in the computations", () => {
    const i = base();
    i.capitalAllowances.specialPoolBroughtForward = 10_000_00;
    const html = buildComputations(i, compute(i));
    expect(html).toContain("Special rate pool writing down allowance (6%)");
    expect(html).toContain('name="ct-comp:SpecialRatePoolWritingDownAllowance"');
    expect(html).toContain('name="ct-comp:SpecialRatePoolWrittenDownValue"');
  });

  it("asks the car confirmation for money received, not for a car bought, equipment or a pool's value", () => {
    for (const quiet of [
      (i: ReturnInput) => { i.capitalAllowances.zeroEmissionCarAdditions = 5_000_00; },
      (i: ReturnInput) => { i.capitalAllowances.carAdditionsToMainPool = 5_000_00; },
      (i: ReturnInput) => { i.capitalAllowances.carAdditionsToSpecialPool = 5_000_00; },
      (i: ReturnInput) => { i.capitalAllowances.specialPoolBroughtForward = 5_000_00; },
      (i: ReturnInput) => { i.capitalAllowances.additionsQualifyingForAIA = 5_000_00; i.capitalAllowances.fixturesInAdditions = 1_000_00; },
      (i: ReturnInput) => { i.capitalAllowances.mainPoolBroughtForward = 5_000_00; },
    ]) {
      const i = base();
      delete i.taxPath!.confirmedNoExclusions;
      quiet(i);
      expect(errors(i).some((f) => f.field === "taxPath.confirmedNoExclusions")).toBe(false);
    }
    for (const reveal of [
      (i: ReturnInput) => { i.capitalAllowances.specialPoolDisposalProceeds = 100_00; },
    ]) {
      const i = base();
      i.balanceSheet.current.cashAtBankAndInHand += i.balanceSheet.current.fixedAssets;
      i.balanceSheet.current.fixedAssets = 0;
      delete i.taxPath!.confirmedNoExclusions;
      expect(errors(i).some((f) => f.field === "taxPath.confirmedNoExclusions")).toBe(false);
      reveal(i);
      expect(errors(i).some((f) => f.field === "taxPath.confirmedNoExclusions")).toBe(true);
    }
  });

  it("refuses second-period figures above their totals, and outside a long period", () => {
    const i = base();
    i.capitalAllowances.carAdditionsToSpecialPool = 1_000_00;
    i.capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod = 1_000_00;
    expect(errors(i).some((f) => f.field === "capitalAllowances")).toBe(true);
    i.company.periodEnd = "2025-09-30";
    i.capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod = 2_000_00;
    expect(errors(i).some((f) => f.field === "capitalAllowances.carAdditionsToSpecialPoolInSecondPeriod")).toBe(true);
  });
});

describe("things built into a building: special-rate expenditure inside the equipment (D6)", () => {
  const ATTACHMENTS = {
    computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
    accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
  };
  const boxes = (i: ReturnInput) =>
    Object.fromEntries(extractBoxes(buildIRenvelope(i, compute(i), ATTACHMENTS)).map((b) => [b.box, b.value]));

  it("relieves fixtures in full under the AIA and reports that AIA in boxes 695 and 770", () => {
    const i = base();
    i.capitalAllowances.additionsQualifyingForAIA = 10_000_00;
    i.capitalAllowances.fixturesInAdditions = 4_000_00;
    const c = compute(i);
    expect(c.aiaClaimed).toBe(10_000_00);
    expect(c.aiaOnFixtures).toBe(4_000_00);
    expect(c.specialPoolCarriedForward).toBe(0);
    expect(c.totalCapitalAllowances).toBe(10_000_00);
    const b = boxes(i);
    expect(b["690"]).toBe("10000.00");
    expect(b["695"]).toBe("4000.00");
    expect(b["705"]).toBe("6000.00");
    expect(b["770"]).toBe("4000.00");
    expect(b["775"]).toBe("6000.00");
    expect(unmappedLeafPaths(buildIRenvelope(i, c, ATTACHMENTS))).toEqual([]);
  });

  it("gives the AIA to fixtures first, so an excess over the cap stays in the faster main pool", () => {
    const i = base();
    i.company.periodStart = "2026-04-01";
    i.company.periodEnd = "2026-09-30"; // cap £501,369.86
    i.capitalAllowances.additionsQualifyingForAIA = 600_000_00;
    i.capitalAllowances.fixturesInAdditions = 100_000_00;
    const c = compute(i);
    expect(c.aiaOnFixtures).toBe(100_000_00);
    expect(c.aiaClaimed).toBe(50_136_986);
    expect(c.mainPoolAfterAdditionsAndDisposals).toBe(600_000_00 - 50_136_986);
    expect(c.specialPoolAfterAdditionsAndDisposals).toBe(0);
    // Fixtures past the whole cap join the special rate pool.
    i.capitalAllowances.fixturesInAdditions = 600_000_00;
    const all = compute(i);
    expect(all.aiaOnFixtures).toBe(50_136_986);
    expect(all.specialPoolAfterAdditionsAndDisposals).toBe(600_000_00 - 50_136_986);
    expect(all.mainPoolAfterAdditionsAndDisposals).toBe(0);
  });

  it("takes a fixture sold out of the special rate pool", () => {
    const i = base();
    i.capitalAllowances.specialPoolBroughtForward = 5_000_00;
    i.capitalAllowances.specialPoolDisposalProceeds = 1_000_00;
    expect(compute(i).specialPoolAfterAdditionsAndDisposals).toBe(4_000_00);
  });

  it("refuses fixtures above the equipment, and splits them across a long period", () => {
    const i = base();
    i.capitalAllowances.additionsQualifyingForAIA = 1_000_00;
    i.capitalAllowances.fixturesInAdditions = 2_000_00;
    expect(errors(i).some((f) => f.field === "capitalAllowances.fixturesInAdditions")).toBe(true);

    const long = base();
    long.company.periodStart = "2024-04-01";
    long.company.periodEnd = "2025-09-30";
    long.capitalAllowances.additionsQualifyingForAIA = 10_000_00;
    long.capitalAllowances.additionsInSecondPeriod = 4_000_00;
    long.capitalAllowances.fixturesInAdditions = 3_000_00;
    long.capitalAllowances.fixturesInSecondPeriod = 1_000_00;
    const parts = computeLongPeriod(long).parts.map((p) => p.computation);
    expect(parts.map((p) => p.aiaOnFixtures)).toEqual([2_000_00, 1_000_00]);
    long.capitalAllowances.fixturesInSecondPeriod = 5_000_00;
    expect(errors(long).some((f) => f.field === "capitalAllowances.fixturesInSecondPeriod")).toBe(true);
    i.company.periodEnd = "2025-03-31";
    i.capitalAllowances.fixturesInSecondPeriod = 1;
    expect(errors(i).some((f) => f.field === "capitalAllowances")).toBe(true);
  });
});

describe("a leased or hired car over 50g/km: 15% added back (CTA 2009 s56, D30)", () => {
  it("adds back 15% of the payments, as the leased-cars adjustment of the computations", () => {
    const i = base();
    i.expenses.motorAndTravel = { total: 4_000_00, disallowable: 0, highEmissionCarHire: 4_000_00 };
    const plain = base();
    plain.expenses.motorAndTravel = { total: 4_000_00, disallowable: 0 };
    expect(compute(i).tradingProfitBeforeCapitalAllowances - compute(plain).tradingProfitBeforeCapitalAllowances).toBe(600_00);
    expect(buildComputations(i, compute(i))).toContain("AdjustmentsLeasedCars");
    expect(buildComputations(plain, compute(plain))).not.toContain("AdjustmentsLeasedCars");
    expect(errors(i)).toEqual([]);
  });

  it("refuses payments above the expenses, or a list that comes to more than them", () => {
    const i = base();
    i.expenses.motorAndTravel = { total: 0, disallowable: 0, highEmissionCarHire: 20_000_00 };
    expect(errors(i).some((f) => f.field === "expenses.motorAndTravel.highEmissionCarHire")).toBe(true);
    i.expenses.motorAndTravel = { total: 0, disallowable: 0, highEmissionCarHire: 6_000_00 };
    i.expenses.notAllowable = { other: 6_000_00 };
    expect(errors(i).some((f) => f.field === "expenses.notAllowable")).toBe(true);
  });

  it("splits the payments across a long period with the row", () => {
    const long = base();
    long.company.periodEnd = "2025-09-30";
    long.expenses.motorAndTravel = { total: 6_000_00, disallowable: 0, highEmissionCarHire: 6_000_00 };
    const parts = computeLongPeriod(long).parts.map((p) => p.input.expenses.motorAndTravel.highEmissionCarHire ?? 0);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(6_000_00);
    expect(parts.every((p) => p > 0)).toBe(true);
  });
});

describe("equipment owned before or brought in: the main pool, no AIA (CAA 2001 ss13, 14, 265; D28)", () => {
  it("joins the main pool with no AIA, and box 775", () => {
    const i = base();
    i.capitalAllowances.equipmentBroughtIn = 12_000_00;
    const c = compute(i);
    expect(c.aiaClaimed).toBe(0);
    expect(c.wdaClaimed).toBe(2_160_00);
    expect(errors(i)).toEqual([]);
    const boxes = Object.fromEntries(extractBoxes(buildIRenvelope(i, c, {
      computationsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
      accountsBase64: Buffer.from("<html>placeholder</html>").toString("base64"),
    })).map((b) => [b.box, b.value]));
    expect(boxes["775"]).toBe("12000.00");
    expect(boxes["690"]).toBeUndefined();
  });

  it("splits across a long period, and refuses a second part above the whole or outside a long period", () => {
    const long = base();
    long.company.periodEnd = "2025-09-30";
    long.capitalAllowances.equipmentBroughtIn = 10_000_00;
    long.capitalAllowances.equipmentBroughtInSecondPeriod = 4_000_00;
    expect(computeLongPeriod(long).parts.map((p) => p.input.capitalAllowances.equipmentBroughtIn)).toEqual([6_000_00, 4_000_00]);
    long.capitalAllowances.equipmentBroughtInSecondPeriod = 11_000_00;
    expect(errors(long).some((f) => f.field === "capitalAllowances.equipmentBroughtInSecondPeriod")).toBe(true);
    const short = base();
    short.capitalAllowances.equipmentBroughtIn = 1_000_00;
    short.capitalAllowances.equipmentBroughtInSecondPeriod = 1;
    expect(errors(short).some((f) => f.field === "capitalAllowances")).toBe(true);
    short.capitalAllowances.equipmentBroughtInSecondPeriod = 0;
    short.capitalAllowances.equipmentBroughtIn = -1;
    expect(errors(short).some((f) => f.field === "capitalAllowances.equipmentBroughtIn")).toBe(true);
  });
});
