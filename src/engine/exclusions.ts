/**
 * The situations CTY cannot prepare a return for, as the owner reads them
 * (D14). Each list is a signpost on the form — "CTY can't prepare the return
 * if any of these apply" — followed by one stored confirmation that none
 * does. CTY never asks which applies: the signposting is the same for all
 * of them, so a stored answer per line would be an internal need leaking
 * into the owner's task. The refusal itself is the screen; the gate is the
 * confirmation the validator requires.
 */

export interface Exclusion {
  id: string;
  text: string;
  /**
   * What kind of fact the line states, which sets its place in the list:
   * what the company is, how its accounts are prepared, what happened this
   * period, then the catch-all. Within a kind the more common line comes
   * first; a test holds the order to the cost model's prevalences.
   */
  kind?: "company" | "accounts" | "period" | "other";
}

export const EXCLUSION_KIND_ORDER = ["company", "accounts", "period", "other"] as const;

export const OTHER_SOFTWARE = "Use other Corporation Tax/accounts software or get professional advice.";

/**
 * The company as a whole (the one scope screen), in the owner's reading
 * order. Each line is a description that completes "if any of these
 * describes the company", so no line needs a subject of its own.
 */
export const SITUATION_EXCLUSIONS: readonly Exclusion[] = [
  // What the company is
  { id: "group", kind: "company", text: "A parent or subsidiary — it owns more than half of another company, or is more than half owned by one" },
  { id: "charity", kind: "company", text: "A registered charity" },
  { id: "financialCompany", kind: "company", text: "An investment, insurance, financial or property-management company" },
  { id: "mutualIncome", kind: "company", text: "A members' club whose money comes from its own members — subscriptions, bar or catering" },
  { id: "casc", kind: "company", text: "A Community Amateur Sports Club (CASC) registered with HMRC" },
  { id: "otherSpecialTax", kind: "company", text: "Taxed under special rules — a housing association, political party or similar body" },
  // How its accounts are prepared
  { id: "frs102", kind: "accounts", text: "Fuller accounts prepared by an accountant (FRS 102, not micro-entity accounts)" },
  { id: "audited", kind: "accounts", text: "Audited accounts" },
  // What happened this period
  { id: "multipleTrades", kind: "period", text: "Two separate businesses, each with its own books — a café and a consultancy, say" },
  { id: "gains", kind: "period", text: "Sold property, shares or another investment this period for more than it paid" },
  { id: "rAndD", kind: "period", text: "Claiming Research and Development tax relief" },
  // The catch-all
  { id: "extraPages", kind: "other", text: "Told by HMRC or an accountant that the return needs extra pages beyond the main form" },
];

/** Beside the property income figures. */
export const PROPERTY_EXCLUSIONS: readonly Exclusion[] = [
  { id: "overseas", text: "Any of the property is outside the UK" },
  { id: "nonUKResidentLandlord", text: "The company is a non-UK-resident landlord" },
  { id: "furnishedHolidayLetting", text: "The figures include a furnished holiday letting from before its special treatment ended" },
  { id: "borrowingInterest", text: "There is interest on borrowing used to buy or improve the property" },
];

/** Beside the equipment and car figures. */
export const EQUIPMENT_EXCLUSIONS: readonly Exclusion[] = [
  { id: "carOverEmissions", text: "It bought a car emitting more than 50g/km of CO2" },
  { id: "carDisposal", text: "It sold or scrapped an electric car whose full cost was claimed in the year it was bought" },
  { id: "specialRatePool", text: "The equipment includes anything built into a building — lifts, air conditioning, wiring or plumbing" },
];

/**
 * Inside the loans-to-participators section. One item, so it is confirmed as
 * a single sentence rather than a list and a separate "none of these" tick.
 */
export const LOAN_EXCLUSIONS: readonly Exclusion[] = [
  { id: "part3", text: "It is claiming a tax refund now because a loan reported on an earlier return was later repaid (CT600A Part 3)" },
];
export const LOAN_CONFIRMATION =
  "The company is not claiming a refund now for a loan reported on an earlier return and since repaid (CT600A Part 3 — CTY can't prepare that claim)";

/** At the point of filing; one item, confirmed as a single sentence. */
export const RETURN_EXCLUSIONS: readonly Exclusion[] = [
  { id: "amended", text: "This return replaces one already filed for the period" },
];
export const RETURN_CONFIRMATION =
  "This is the first Corporation Tax return filed for this period (CTY can't file one that replaces a return already filed)";
