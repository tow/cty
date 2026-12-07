import { describe, expect, it } from "vitest";
import { paymentDueDate, taxToPayLine } from "./payment.ts";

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
    expect(taxToPayLine(418_012, "2026-03-31")).toBe("Corporation Tax to pay: £4,180.12 by 1 January 2027.");
    expect(taxToPayLine(0, "2026-03-31")).toBe("No Corporation Tax to pay for this period.");
  });
});
