import { describe, expect, it } from "vitest";
import { daysInYearFrom, yearFraction } from "./dates.ts";

describe("yearFraction: a short period's share of a year (D27)", () => {
  it("is 1 for a full 12 months, leap or not", () => {
    expect(yearFraction("2026-04-01", "2027-03-31")).toBe(1);
    expect(yearFraction("2023-04-01", "2024-03-31")).toBe(1);
  });

  it("counts 366 when the 12 months from the start include a 29 February", () => {
    expect(daysInYearFrom("2023-04-01")).toBe(366);
    expect(daysInYearFrom("2024-03-01")).toBe(365);
    expect(daysInYearFrom("2024-02-29")).toBe(366);
    // HMRC's CTM03955: 275 days from 1 April 2023.
    expect(yearFraction("2023-04-01", "2023-12-31")).toBe(275 / 366);
    expect(yearFraction("2026-04-01", "2026-09-30")).toBe(183 / 365);
  });

  it("does not take 365 days for a full year when they are a day short of 12 months", () => {
    expect(yearFraction("2023-03-01", "2024-02-28")).toBe(365 / 366);
    expect(yearFraction("2023-03-01", "2024-02-29")).toBe(1);
  });
});
