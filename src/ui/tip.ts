/**
 * The tip ask (decisions.md D17). CTY is free and stays free; an owner it
 * helped is invited, twice and nowhere else, to leave a tip for what CTY has
 * done, £20 suggested and the amount theirs to choose: once on the About, and
 * once after a real filing HMRC has accepted. A tip pays for nothing to come,
 * so the copy says why CTY is free and asks a thank-you, never support for
 * work to come. Never before the return is filed,
 * never in Test in Live, never gating anything, and nothing is recorded about
 * whether anyone tipped.
 */

export const SUGGESTED_TIP = "£20";

export const TIP_COPY = {
  heading: "Leave a tip",
  afterFiling:
    "Your return is filed, and it cost you nothing. We don't think anyone should have to pay to file their own company's taxes, so CTY is free and will stay free. " +
    `If it helped and you would like to say thank you, you can leave a tip. ${SUGGESTED_TIP} is suggested, but you choose the amount.`,
  about:
    "We don't think anyone should have to pay to file their own company's taxes, so CTY is free and will stay free. " +
    `If it has helped you and you would like to say thank you, you can leave a tip. ${SUGGESTED_TIP} is suggested, but you choose the amount.`,
  button: "Leave a tip…",
  small: "It opens a payment page in your browser. A tip is optional and changes nothing in CTY.",
  fallback: "Your browser did not open. The payment page is:",
} as const;

/** The outcome shape renderSubmission keeps, as far as the ask needs it. */
export interface FiledOutcome {
  outcome: { state: string };
}

/**
 * Ask after filing only when every part of a real (not Test in Live) filing
 * was accepted: the owner has had what CTY is for, and nothing is left to do.
 */
export function askAfterFiling(testInLive: boolean, outcomes: readonly FiledOutcome[], partCount: number): boolean {
  return !testInLive && partCount > 0 && outcomes.length === partCount &&
    outcomes.every((o) => o.outcome.state === "accepted");
}
