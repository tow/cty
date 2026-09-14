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
}

export const OTHER_SOFTWARE = "Use other Corporation Tax/accounts software or get professional advice.";

/** The company as a whole (the one scope screen). */
export const SITUATION_EXCLUSIONS: readonly Exclusion[] = [
  { id: "charity", text: "It is a registered charity" },
  { id: "casc", text: "It is a Community Amateur Sports Club (CASC) registered with HMRC" },
  { id: "otherSpecialTax", text: "It is taxed under special rules — a housing association, political party or similar body" },
  { id: "mutualIncome", text: "It is a members' club whose money comes from its own members — subscriptions, bar or catering" },
  { id: "audited", text: "Its accounts are audited" },
  { id: "group", text: "It owns more than half of another company, or is more than half owned by one (a parent or subsidiary)" },
  { id: "dormant", text: "It was dormant — it did not trade during the period" },
  { id: "frs102", text: "An accountant prepares fuller accounts for it (FRS 102, not micro-entity accounts)" },
  { id: "financialCompany", text: "It is an investment, insurance, financial or property-management company" },
  { id: "multipleTrades", text: "It runs more than one distinct business" },
  { id: "gains", text: "It sold property, shares or another investment for more than it paid" },
  { id: "rAndD", text: "It is claiming Research and Development tax relief" },
  { id: "extraPages", text: "HMRC or an accountant has said the return needs extra pages beyond the main form" },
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
