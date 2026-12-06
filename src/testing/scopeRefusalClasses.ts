/**
 * The reviewed valid-but-out-of-product scope classes CTY can *detect* — from
 * the register or from the entered figures. This list is the refusal-
 * certificate contract: the data-driven witnesses must match it exactly, so a
 * class cannot disappear from either side unnoticed. The situations CTY
 * cannot detect are signposted on the form and gated by a confirmation
 * (src/engine/exclusions.ts, D14); they are completeness classes below, not
 * refusal codes.
 */
export const SCOPE_REFUSAL_CLASS_IDS = [
  "scope.entity.public-limited-company",
  "scope.entity.unlimited-company",
  "scope.entity.overseas-company",
  "scope.entity.registered-society",
  "scope.entity.partnership",
  "scope.entity.llp",
  "scope.entity.sole-trader",
  "scope.entity.unincorporated-organisation",
  "scope.entity.other",
  "scope.accounts.micro-size-limits",
  "scope.property.beyond-incidental",
  "scope.property.loss",
  "scope.property.sole-activity",
  "scope.property.borrowing-interest-ambiguous",
  "scope.long-period.ct600a",
  "scope.long-period.carry-back",
  "scope.long-period.ct600j",
  "scope.cic.guarantee-owner-distribution",
  "scope.status.casc-cic",
  "scope.period.casc-long",
  "scope.tax.casc-property-limit",
] as const;

/** Required classifications and confirmations are input completeness failures, not valid cases. */
export const SCOPE_COMPLETENESS_CLASS_IDS = [
  "scope.unanswered.eligibility",
  "scope.unanswered.eligibility.legalEntity",
  "scope.unanswered.eligibility.confirmedNoSituations",
  "scope.unanswered.eligibility.returnType",
  "scope.unanswered.company.legalForm",
  "scope.unanswered.company.status",
  "scope.unanswered.taxPath.confirmedNoExclusions",
  "scope.unanswered.property.confirmedIncidental",
  "scope.unanswered.participatorLoans.confirmedNoPart3Claim",
  "scope.unanswered.cic-dividend-classification",
  "scope.unanswered.casc.confirmedAllExempt",
] as const;
