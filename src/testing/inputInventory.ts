/**
 * Plan 2.7(b): every leaf of ReturnInput is accounted for. Either the filing
 * universe varies it (some factor moves it — the report's `inputCoverage`
 * says which), or it is declared here with what keeps it out of the CT600
 * structure:
 *
 * - `value-only`: it moves figures, never which elements appear or their
 *   classes; the valued layer, the engine's property tests and the corpus
 *   vary it, and `inputInventory.test.ts` checks the corpus does.
 * - `attachment-only`: it changes the accounts or the Companies House
 *   route, never the CT600 (the composition equivalences in
 *   `filing-universe-methodology.md`); the iXBRL universe covers it.
 * - `constant`: identity, provenance or a post-filing record; the CT600 is
 *   invariant to it, and the corpus need not vary it.
 *
 * A leaf that is neither varied by the universe nor declared fails the
 * test, which is what "we did not forget a factor" means here.
 */

export type LeafDisposition = "value-only" | "attachment-only" | "constant";

export interface DeclaredLeaf {
  /** A leaf path, or a prefix ending in "." covering every leaf beneath it. */
  path: string;
  disposition: LeafDisposition;
  reason: string;
  /**
   * A constant set from another leaf wherever a return is built, so the two
   * agree (the register's reading of the company, plan 2.12). The corpus
   * varies it exactly as it varies that leaf; the CT600 is still invariant
   * to it.
   */
  tracks?: string;
}

export const DECLARED_INPUT_LEAVES: readonly DeclaredLeaf[] = [
  { path: "avoidanceSchemes[].accountingPeriodEnd", disposition: "value-only", reason: "A date in a CT600J row; HMRC checks its format, never its relation to another box." },
  { path: "balanceSheet.current.calledUpShareCapital", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.current.calledUpShareCapitalNotPaid", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.current.cashAtBankAndInHand", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.current.creditorsDueAfterOneYear", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.current.fixedAssets", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.ownsResidentialProperty", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.calledUpShareCapital", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.calledUpShareCapitalNotPaid", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.cashAtBankAndInHand", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.creditorsDueAfterOneYear", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.creditorsDueWithinOneYear", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.debtors", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.fixedAssets", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "balanceSheet.prior.profitAndLossReserve", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "companiesHouse.accountsFiledOn", disposition: "constant", reason: "A post-filing record of the Companies House filing; not part of the return." },
  { path: "companiesHouse.method", disposition: "constant", reason: "A post-filing record of the Companies House filing; not part of the return." },
  { path: "hmrcFiling.", disposition: "constant", reason: "A post-filing record of the HMRC filing (D21); not part of the return." },
  { path: "company.accountsApprovedOn", disposition: "attachment-only", reason: "The accounts' approval date (D32): changes the accounts and the Companies House guide, never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.averageEmployees", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.cic.dividendsSubjectToCap", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.directorName", disposition: "value-only", reason: "Text the CT600 carries in boxes 1–3 and the declaration; HMRC checks its format and the UTR's check digit, never its relation to another box." },
  { path: "company.guaranteeAmountPerMember", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.legalForm", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.name", disposition: "value-only", reason: "Text the CT600 carries in boxes 1–3 and the declaration; HMRC checks its format and the UTR's check digit, never its relation to another box." },
  { path: "company.principalActivity", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.registrationNumber", disposition: "value-only", reason: "Text the CT600 carries in boxes 1–3 and the declaration; HMRC checks its format and the UTR's check digit, never its relation to another box." },
  { path: "company.status", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "company.utr", disposition: "value-only", reason: "Text the CT600 carries in boxes 1–3 and the declaration; HMRC checks its format and the UTR's check digit, never its relation to another box." },
  { path: "dividendsPaid", disposition: "attachment-only", reason: "Changes the accounts (and the Companies House route), never the CT600: an attachment composition; the iXBRL universe covers it." },
  { path: "donations.grassrootsBodyInSecondPeriod", disposition: "value-only", reason: "Every donation category feeds the same box (the donation-category observational equivalence); the universe uses the charitable one." },
  { path: "donations.grassrootsDirectInSecondPeriod", disposition: "value-only", reason: "Every donation category feeds the same box (the donation-category observational equivalence); the universe uses the charitable one." },
  { path: "eligibility.confirmedNoSituations", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "eligibility.identity.registerIncorporated", disposition: "constant", reason: "Register evidence for whether the accounts carry a prior-year column; the CT600 never carries it, and the validator holds the column to it (D14)." },
  { path: "eligibility.identity.registerLastAccountsMadeUpTo", disposition: "constant", reason: "Register evidence for whether the accounts carry a prior-year column; the CT600 never carries it, and the validator holds the column to it (D14)." },
  { path: "eligibility.identity.registerNumber", disposition: "constant", tracks: "company.registrationNumber", reason: "The number the register was read for; the validator holds it to the company's own (2.12), and the CT600 never carries it." },
  { path: "eligibility.identity.registerSubtype", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "eligibility.identity.registerType", disposition: "constant", tracks: "company.legalForm", reason: "The register's type string; the validator holds the legal form to it (2.12), and the CT600 never carries it." },
  { path: "eligibility.identity.source", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "eligibility.legalEntity", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "eligibility.returnType", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "expenses.advertising.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.advertising.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.bankChargesAndInterest.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.bankChargesAndInterest.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.costOfSales.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.depreciationAndDisposalLosses", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.generalAdmin.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.generalAdmin.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.legalAndProfessional.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.legalAndProfessional.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.motorAndTravel.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.motorAndTravel.highEmissionCarHire", disposition: "value-only", reason: "Moves the trading result and the motor and travel add-back (15% of it, D30), never which elements appear: the adjustment is the one motorAndTravel.disallowable already places." },
  { path: "expenses.motorAndTravel.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.notAllowable.buildingOrLandFees", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.notAllowable.donations", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.notAllowable.entertaining", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.notAllowable.finesAndPenalties", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.notAllowable.other", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.notAllowable.unpaidPay", disposition: "value-only", reason: "Moves box 155 and adds its own line to the computations, never which CT600 elements appear: the corpus and the engine's tests vary it, and the iXBRL qualification carries each line." },
  { path: "expenses.otherExpenses.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.otherExpenses.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.premisesCosts.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.premisesCosts.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.repairsAndMaintenance.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.repairsAndMaintenance.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.staffCosts.disallowable", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "expenses.staffCosts.total", disposition: "value-only", reason: "Moves the trading result and the add-backs, never which elements appear: the universe places the result through costOfSales; the corpus and the engine's property tests vary this one." },
  { path: "schemaVersion", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
  { path: "taxPath.confirmedNoExclusions", disposition: "constant", reason: "Identity or provenance the CT600 carries as text or not at all; the supported declaration is byte-invariant (schema-v9 equivalence test)." },
];
