import { describe, expect, it } from "vitest";
import { accountsDueDate, paymentDueDate, taxToPayLine } from "./payment.ts";

describe("when Corporation Tax is due (plan 1.8)", () => {
  it("is nine months and a day after the period ends, month ends to the first of the tenth month", () => {
    expect(paymentDueDate("2026-03-31")).toBe("2027-01-01"); // HMRC's own example
    expect(paymentDueDate("2026-06-30")).toBe("2027-04-01");
    expect(paymentDueDate("2025-05-31")).toBe("2026-03-01");
    expect(paymentDueDate("2024-02-29")).toBe("2024-12-01");
    expect(paymentDueDate("2026-06-15")).toBe("2027-03-16");
    expect(paymentDueDate("2026-04-30")).toBe("2027-02-01");
  });

  it("takes February's last day when nine months on has no such day, never rolling into March", () => {
    expect(paymentDueDate("2026-05-29")).toBe("2027-03-01");
    expect(paymentDueDate("2026-05-30")).toBe("2027-03-01");
    expect(paymentDueDate("2027-05-30")).toBe("2028-03-01"); // leap year: 29 February, then 1 March
  });

  it("says the amount and date, or plainly that nothing is due", () => {
    expect(taxToPayLine(418_012, "2026-03-31")).toContain("£4,180.12");
    expect(taxToPayLine(418_012, "2026-03-31")).toContain("1 January 2027");
    expect(taxToPayLine(0, "2026-03-31")).not.toMatch(/£|\d/);
  });
});

describe("when the accounts are due at Companies House (s442)", () => {
  it("is nine months after the period ends, month ends to month ends", () => {
    expect(accountsDueDate("2025-04-01", "2026-03-31")).toBe("2026-12-31");
    expect(accountsDueDate("2025-07-01", "2026-06-30")).toBe("2027-03-31");
    expect(accountsDueDate("2025-06-16", "2026-06-15")).toBe("2027-03-15");
    expect(accountsDueDate("2025-03-01", "2026-02-28")).toBe("2026-11-30");
  });

  it("for a long first period, is 21 months from incorporation or three after the end, whichever is later", () => {
    // Incorporated 10 June 2025, first accounts to 30 June 2026: the register says 10 March 2027.
    expect(accountsDueDate("2025-06-10", "2026-06-30", "2025-06-10")).toBe("2027-03-10");
    expect(accountsDueDate("2025-06-10", "2026-06-30")).toBe("2027-03-10");
    expect(accountsDueDate("2025-01-01", "2026-06-30", "2025-01-01")).toBe("2026-10-01");
    // Incorporated a month before the period starts: three months after the end is later.
    expect(accountsDueDate("2025-01-01", "2026-06-30", "2024-12-01")).toBe("2026-09-30");
  });
});
