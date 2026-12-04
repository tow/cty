/**
 * The accounting periods HMRC accepts each taxonomy CTY tags its documents
 * with, from HMRC's "Taxonomies accepted by HMRC" (read 2026-12-05; that page
 * last updated 2026-04-17). HMRC applies these dates only in its live and
 * test services: no schema, business rule or Arelle check knows them, so a
 * period outside a window passes every other check and is then rejected by
 * HMRC (errors 3318, 3320). The validator refuses such a period first.
 *
 * `version` must appear in the document's schema reference: a test holds the
 * emitters to it, so moving to a new taxonomy means updating its window here.
 * A null end is HMRC's "To be advised".
 */
export type TaxonomyWindow = { name: string; version: string; firstPeriodStart: string; lastPeriodEnd: string | null };

export const TAXONOMY_WINDOWS: { accounts: TaxonomyWindow; computations: TaxonomyWindow } = {
  accounts: { name: "FRC 2025", version: "2025-01-01", firstPeriodStart: "2015-04-01", lastPeriodEnd: null },
  computations: { name: "Corporation Tax computational 2025", version: "comp/2025-01-01", firstPeriodStart: "2015-04-01", lastPeriodEnd: null },
};

/** The taxonomy whose window the period falls outside, if any. */
export function taxonomyOutsideWindow(
  periodStart: string,
  periodEnd: string,
  windows: { accounts: TaxonomyWindow; computations: TaxonomyWindow } = TAXONOMY_WINDOWS,
): TaxonomyWindow | undefined {
  return [windows.accounts, windows.computations].find(
    (w) => periodStart < w.firstPeriodStart || (w.lastPeriodEnd !== null && periodEnd > w.lastPeriodEnd),
  );
}
