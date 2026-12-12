/**
 * The balance sheet in whole pounds, as the accounts print it and as the
 * Companies House guide gives it to type: one rounding rule for both, so
 * the two filings show the same figure on every line.
 *
 * Each line the owner entered is rounded on its own. Every subtotal is
 * worked out from the rounded lines, so the balance sheet adds up on the
 * page. Capital and reserves is the rounded net assets wherever the balance
 * sheet balances to the penny (the validator requires it), so the two
 * totals agree.
 */

import type { BalanceSheetColumn, Pence } from "../model/types.ts";

/** Every figure is a whole number of pounds, kept in pence. */
export interface WholePoundBalanceSheet {
  calledUpShareCapitalNotPaid: Pence;
  fixedAssets: Pence;
  stocks: Pence;
  debtors: Pence;
  cashAtBankAndInHand: Pence;
  currentAssets: Pence;
  creditorsDueWithinOneYear: Pence;
  netCurrentAssets: Pence;
  totalAssetsLessCurrentLiabilities: Pence;
  creditorsDueAfterOneYear: Pence;
  netAssets: Pence;
  /** Capital and reserves; members' funds for a company limited by guarantee. */
  equity: Pence;
}

const toPounds = (pence: Pence): Pence => Math.round(pence / 100) * 100;

export function wholePoundBalanceSheet(col: BalanceSheetColumn, isGuarantee: boolean): WholePoundBalanceSheet {
  const exactNetAssets =
    (col.calledUpShareCapitalNotPaid ?? 0) + col.fixedAssets + col.stocks + col.debtors + col.cashAtBankAndInHand -
    col.creditorsDueWithinOneYear - col.creditorsDueAfterOneYear;
  const exactEquity = (isGuarantee ? 0 : col.calledUpShareCapital) + col.profitAndLossReserve;
  const calledUpShareCapitalNotPaid = toPounds(col.calledUpShareCapitalNotPaid ?? 0);
  const fixedAssets = toPounds(col.fixedAssets);
  const stocks = toPounds(col.stocks);
  const debtors = toPounds(col.debtors);
  const cashAtBankAndInHand = toPounds(col.cashAtBankAndInHand);
  const currentAssets = stocks + debtors + cashAtBankAndInHand;
  const creditorsDueWithinOneYear = toPounds(col.creditorsDueWithinOneYear);
  const creditorsDueAfterOneYear = toPounds(col.creditorsDueAfterOneYear);
  const netCurrentAssets = currentAssets - creditorsDueWithinOneYear;
  const totalAssetsLessCurrentLiabilities = calledUpShareCapitalNotPaid + fixedAssets + netCurrentAssets;
  const netAssets = totalAssetsLessCurrentLiabilities - creditorsDueAfterOneYear;
  return {
    calledUpShareCapitalNotPaid,
    fixedAssets,
    stocks,
    debtors,
    cashAtBankAndInHand,
    currentAssets,
    creditorsDueWithinOneYear,
    netCurrentAssets,
    totalAssetsLessCurrentLiabilities,
    creditorsDueAfterOneYear,
    netAssets,
    equity: exactEquity === exactNetAssets ? netAssets : toPounds(exactEquity),
  };
}
