/**
 * Less common cases (D34, "tax gotchas"): real but uncommon, kept off the
 * form so every owner does not read them, and listed in Help by the card
 * they concern. The reader has clicked "Less common cases in Help" on a card,
 * mid-task, because their case might be unusual: each entry is headed by
 * the case as the owner would recognise it, then says what to do and which
 * box it changes.
 */
import type { GuidancePage } from "./guidance.ts";

export interface Gotcha {
  /** The case, as a question the owner answers yes to */
  title: string;
  /** What to do. A box or card is named by its label as the form shows it,
   *  in curly quotes (the form's own convention for a name the owner looks
   *  for elsewhere); main.test.ts checks every quoted name is on the form. */
  text: string;
}

/** Each card's own heading on the form, so the reader finds their place. */
export const GOTCHA_CARDS = {
  scope: "Can CTY prepare this return?",
  costs: "Costs HMRC doesn't allow against tax",
  equipment: "Equipment",
  cars: "Cars",
  loans: "Loans to directors and shareholders",
  balanceSheet: "Balance sheet",
} as const;

export type GotchaCard = keyof typeof GOTCHA_CARDS;

/**
 * The HMRC guidance each card's entries summarise (D36): how a doubtful
 * item is classified is HMRC's rule, said as HMRC's, with one link to the
 * source closing the card's entries.
 */
export const GOTCHA_GUIDANCE: Partial<Record<GotchaCard, GuidancePage>> = {
  costs: "costs",
  equipment: "equipment",
  cars: "cars",
  loans: "loans",
};

export const GOTCHAS: Record<GotchaCard, readonly Gotcha[]> = {
  scope: [
    {
      // A previous year is tested at its own turnover limit for its own length (s384A(5), D35).
      title: "Was last year longer or shorter than 12 months?",
      text: "The turnover limit in the list is for a 12-month year. " +
        "For a longer or shorter year it is more or less in proportion: half as much again for 18 months, half for 6 months. " +
        "The other two limits stay the same.",
    },
  ],
  costs: [
    {
      title: "Did the company get something back for a payment to a club or charity?",
      text: "If the company got its logo on a shirt, a mention or tickets in return, HMRC treats that as sponsorship, not a donation, and allows it to be claimed. " +
        "Include it in “Advertising and promotion”, and leave it out of the donation and grassroots sport lines.",
    },
  ],
  equipment: [
    {
      title: "Has the company had cabling put in?",
      text: "HMRC counts cabling for computers, phones or alarms as equipment. " +
        "Include it in “Equipment bought this period”, and leave it out of “Of that, things built into a building”.",
    },
    {
      title: "Did the company buy something only for entertaining clients?",
      text: "Leave it out of “Equipment bought this period”: HMRC gives no allowance for it. " +
        "If the accounts put its cost in the expenses, enter that cost in “Entertaining clients”.",
    },
    {
      title: "Did the company pay a director for something they already owned?",
      text: "HMRC's rules take the lowest of three figures: what it would have sold for when the company took it on, what the director first paid for it, and what the company paid. " +
        "Enter it in “Things a director or the company owned before the business started using them”.",
    },
    {
      title: "Did the company take over your sole trade?",
      text: "HMRC lets the company take on the sole trade's equipment at its tax value there, instead of what it would have sold for. " +
        "You and the company both need to elect to HMRC within two years. " +
        "Enter that value in “Things a director or the company owned before the business started using them”.",
    },
  ],
  cars: [
    {
      title: "Did the company buy a double-cab pick-up before April 2025?",
      text: "If it was ordered before 1 April 2025 and paid for by 30 September 2025, HMRC still treats it as a van: enter it in “Equipment bought this period”, not under “Cars”. " +
        "One bought later is a car.",
    },
  ],
  loans: [
    {
      title: "Did a family trust, or someone who lent the company money, borrow from it?",
      text: "HMRC counts them as shareholders: the trustees of a trust that a shareholder or their relative set up, and anyone other than a bank who has lent the company money. " +
        "Tick “A shareholder, or a relative or business partner of one, owed the company money at the end of the period” and enter their loans.",
    },
    {
      title: "Has the company lent £15,000 or less to someone who works for it?",
      text: "If they work full-time for it and own 5% or less of it, leave the loan out: HMRC charges no tax on it.",
    },
  ],
  balanceSheet: [
    {
      // An unpaid liability only is owed (FRS 105 Section 24); no box for the payment until owners show they need one.
      title: "Has the company already paid some of this period's Corporation Tax?",
      text: "CTY shows all of this period's tax as owed at the end of the period. " +
        "If the company had paid any of it by then, CTY can't prepare its accounts. " +
        "Use other Corporation Tax software or an accountant. " +
        "A payment made after the period ended changes nothing here.",
    },
  ],
};
