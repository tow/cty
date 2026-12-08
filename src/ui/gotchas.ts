/**
 * Less common cases (D34, "tax gotchas"): real but uncommon, kept off the
 * form so every owner does not read them, and listed in Help by the card
 * they concern. The reader has clicked "Less common cases" on a card,
 * mid-task, because their case might be unusual: each entry is headed by
 * the case as the owner would recognise it, then says what to do and which
 * box it changes.
 */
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
  costs: "Costs that can't be claimed against tax",
  equipment: "Equipment",
  cars: "Cars",
  loans: "Loans to directors and shareholders",
} as const;

export type GotchaCard = keyof typeof GOTCHA_CARDS;

export const GOTCHAS: Record<GotchaCard, readonly Gotcha[]> = {
  costs: [
    {
      title: "Did the company get something back for a payment to a club or charity?",
      text: "If the company got its logo on a shirt, a mention or tickets in return, that is sponsorship, not a donation. " +
        "Sponsorship can be claimed: include it in “Advertising and promotion”, and leave it out of the donation and grassroots sport lines.",
    },
  ],
  equipment: [
    {
      title: "Has the company had cabling put in?",
      text: "Cabling for computers, phones or alarms counts as equipment. " +
        "Include it in “Equipment bought this period”, and leave it out of “Of that, things built into a building”.",
    },
    {
      title: "Did the company buy something only for entertaining clients?",
      text: "Leave it out of “Equipment bought this period”: it gets no allowance. " +
        "If the accounts put its cost in the expenses, enter that cost in “Entertaining clients”.",
    },
    {
      title: "Did the company pay a director for something they already owned?",
      text: "Enter the lowest of three figures: what it would have sold for when the company took it on, what the director first paid for it, and what the company paid. " +
        "Enter it in “Things a director or the company owned before the business started using them”.",
    },
    {
      title: "Did the company take over your sole trade?",
      text: "The company can take on the sole trade's equipment at its tax value there, instead of what it would have sold for. " +
        "You and the company both need to elect to HMRC within two years. " +
        "Enter that value in “Things a director or the company owned before the business started using them”.",
    },
  ],
  cars: [
    {
      title: "Did the company buy a double-cab pick-up before April 2025?",
      text: "If it was ordered before 1 April 2025 and paid for by 30 September 2025, it is still a van: enter it in “Equipment bought this period”, not under “Cars”. " +
        "One bought later is a car.",
    },
  ],
  loans: [
    {
      title: "Did a family trust, or someone who lent the company money, borrow from it?",
      text: "Treat them as shareholders: the trustees of a trust that a shareholder or their relative set up, and anyone other than a bank who has lent the company money. " +
        "Tick “A shareholder, or a relative or business partner of one, owed the company money at the end of the period” and enter their loans.",
    },
    {
      title: "Has the company lent £15,000 or less to someone who works for it?",
      text: "If they work full-time for it and own 5% or less of it, leave the loan out: no tax is due on it.",
    },
  ],
};
