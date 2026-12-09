/**
 * The accounts' income statement in whole pounds: the neighbour of
 * `balanceSheet.ts`, with one rounding rule so the statement adds up on
 * the page and agrees with the return.
 *
 * Turnover and other income are rounded down, as the CT600 rounds its
 * boxes: for a period with one return, the accounts' turnover is box 145's
 * figure and its interest is box 170's. Each cost, and the tax, is rounded
 * to the nearest pound. The profit is worked out from the rounded lines.
 */

import type { Pence } from "../model/types.ts";

/** Every figure is a whole number of pounds, kept in pence. */
export interface WholePoundIncomeStatement {
  turnover: Pence;
  otherIncome: Pence;
  costOfSales: Pence;
  staffCosts: Pence;
  depreciation: Pence;
  otherCharges: Pence;
  tax: Pence;
  profit: Pence;
}

const down = (pence: Pence): Pence => Math.floor(pence / 100) * 100;
const nearest = (pence: Pence): Pence => Math.round(pence / 100) * 100;

export function wholePoundIncomeStatement(exact: {
  turnover: Pence;
  /** Bank and other interest. */
  interest: Pence;
  propertyReceipts: Pence;
  costOfSales: Pence;
  staffCosts: Pence;
  depreciation: Pence;
  otherCharges: Pence;
  tax: Pence;
}): WholePoundIncomeStatement {
  const turnover = down(exact.turnover);
  const otherIncome = down(exact.interest) + down(exact.propertyReceipts);
  const costOfSales = nearest(exact.costOfSales);
  const staffCosts = nearest(exact.staffCosts);
  const depreciation = nearest(exact.depreciation);
  const otherCharges = nearest(exact.otherCharges);
  const tax = nearest(exact.tax);
  return {
    turnover,
    otherIncome,
    costOfSales,
    staffCosts,
    depreciation,
    otherCharges,
    tax,
    profit: turnover + otherIncome - costOfSales - staffCosts - depreciation - otherCharges - tax,
  };
}
