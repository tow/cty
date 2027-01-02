/**
 * The balance sheet's rows by short name: the words of each row's own label,
 * for a note that lists several of them. A box named singly, to send the
 * owner to it, is named by its full label in quotes (D34).
 */
export const SHEET_NAMES = {
  calledUpShareCapitalNotPaid: "unpaid share capital",
  fixedAssets: "fixed assets",
  stocks: "stock",
  debtors: "debtors",
  cashAtBankAndInHand: "cash",
  // One name for the two rows, always shown together.
  creditorsDueWithinOneYear: "creditors (within and after one year)",
  creditorsDueAfterOneYear: "creditors (within and after one year)",
  calledUpShareCapital: "called-up share capital",
  profitAndLossReserve: "profit and loss reserve",
} as const;

/** The assets the balance sheet limit is tested on, in a sentence (s384A): not net of what is owed. */
export function limitAssets(unpaidShares = false): string {
  const n = SHEET_NAMES;
  return `${unpaidShares ? `${n.calledUpShareCapitalNotPaid}, ` : ""}${n.fixedAssets}, ${n.stocks}, ${n.debtors} and ${n.cashAtBankAndInHand}`;
}
