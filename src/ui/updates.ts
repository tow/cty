/**
 * The updates list (decisions.md D39). CTY never asks for an email address
 * and sends none: an owner who wants news signs up on CTY's website, which
 * the button opens in the browser. The address is fixed in the Rust core
 * (`UPDATES_URL` in lib.rs; this copy is only shown if the browser does not
 * open) and carries nothing about the install, and opening it is not
 * counted, so a signup can't be tied to this copy of CTY. Offered where the
 * tip is (D17): on the About and after a real filing HMRC has accepted.
 */

export const UPDATES_PAGE = "https://www.datamediate.com/cty/#updates";

export const UPDATES_COPY = {
  heading: "Updates by email",
  lead: "Get an email when there's a new version of CTY, or a change to Corporation Tax filing that affects it. You sign up on CTY's website.",
  button: "Sign up for updates…",
  small: "It opens CTY's website in your browser. CTY itself never asks for your email address.",
  fallback: "Your browser did not open. The page is:",
} as const;
