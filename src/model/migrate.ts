import {
  READABLE_SCHEMA_VERSIONS,
  SCHEMA_VERSION,
  type AccountsExclusion,
  type EligibilityDeclaration,
  type ReturnInput,
  type TaxPathDeclaration,
} from "./types.ts";

interface Schema9Eligibility {
  legalEntity?: EligibilityDeclaration["legalEntity"];
  specialStatus?: string;
  cascIncorporated?: boolean;
  accountsStandard?: "frs-105" | "frs-102" | "charity-sorp" | "other";
  entitledToMicroEntityAccounts?: boolean;
  accountsPath?: "micro-entity" | "audited" | "group-or-consolidated" | "dormant" | "other";
  activityPath?: EligibilityDeclaration["activityPath"];
  returnType?: EligibilityDeclaration["returnType"];
}

/**
 * Upgrade the storage envelope without inventing eligibility answers. Schema
 * 1-8 returns deliberately emerge with eligibility/taxPath absent, so the
 * canonical validator blocks preparation until the user answers the new gate.
 * Schema 9 answers are translated only where they mean the same thing; an
 * answer with no faithful schema-10 meaning becomes unanswered, never supported.
 */
export function migrateReturnInput(raw: unknown): ReturnInput | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as { schemaVersion?: number };
  if (!READABLE_SCHEMA_VERSIONS.includes(source.schemaVersion ?? -1)) return null;

  const input = structuredClone(raw) as ReturnInput;
  if (source.schemaVersion === SCHEMA_VERSION) return input;
  if (source.schemaVersion === 9) {
    migrateSchema9(input);
  } else {
    input.donations ??= { charitable: 0, grassrootsBody: 0, grassrootsDirect: 0 };
    input.property ??= { grossReceipts: 0, expenses: 0 };
    input.company.status ??= "ordinary";
    input.company.legalForm ??= "shares";
  }
  dropSchema9CarFlags(input);
  input.schemaVersion = SCHEMA_VERSION;
  return input;
}

function migrateSchema9(input: ReturnInput): void {
  const old = input.eligibility as Schema9Eligibility | undefined;
  if (old) {
    const next: EligibilityDeclaration = {
      legalEntity: old.legalEntity,
      activityPath: old.activityPath,
      returnType: old.returnType,
    };
    // Schema 9's single status list was mutually exclusive, so "ordinary" and
    // "cic" each also answered "not a charity, CASC, mutual or other status".
    switch (old.specialStatus) {
      case "ordinary":
      case "cic":
        next.specialTaxStatus = "none";
        next.mutualTradingIncome = false;
        if (input.company.status !== old.specialStatus) {
          // The v9 validator refused this disagreement; neither side is safer.
          delete input.company.status;
        }
        break;
      case "registered-charity":
        next.specialTaxStatus = "charity";
        break;
      case "casc":
        next.specialTaxStatus = "casc";
        break;
      case "other-special-status":
        next.specialTaxStatus = "other";
        break;
      case "mutual-concern":
        next.mutualTradingIncome = true;
        break;
      // "members-club-or-voluntary-association" has no single schema-10
      // meaning: the club's incorporation and mutual income are asked again.
    }
    const exclusion = schema9AccountsExclusion(old);
    if (exclusion) {
      next.microEntityAccounts = false;
      next.accountsExclusion = exclusion;
    } else if (
      old.accountsStandard === "frs-105"
      && old.entitledToMicroEntityAccounts === true
      && old.accountsPath === "micro-entity"
    ) {
      next.microEntityAccounts = true;
    }
    input.eligibility = stripUndefined(next);
  }

  const oldTax = input.taxPath as (TaxPathDeclaration & {
    requiresCT600E?: boolean;
    requiresOtherSupplementaryPages?: boolean;
  }) | undefined;
  if (oldTax) {
    const { requiresCT600E, requiresOtherSupplementaryPages, ...rest } = oldTax;
    // A CT600E the status answer did not explain is still an extra page.
    const extra = requiresCT600E === true || requiresOtherSupplementaryPages === true
      ? true
      : requiresCT600E === false && requiresOtherSupplementaryPages === false
        ? false
        : undefined;
    input.taxPath = stripUndefined({ ...rest, extraReturnPages: extra });
  }
}

function schema9AccountsExclusion(old: Schema9Eligibility): AccountsExclusion | undefined {
  if (old.entitledToMicroEntityAccounts === false) return "not-entitled";
  if (old.accountsStandard === "frs-102") return "frs-102";
  if (old.accountsStandard === "charity-sorp") return "charity-sorp";
  if (old.accountsStandard === "other") return "other";
  if (old.accountsPath && old.accountsPath !== "micro-entity") return old.accountsPath;
  return undefined;
}

/**
 * The capital-allowance car flags duplicated the tax-path answers. A `true`
 * on either side is kept (it is a refusal); a lone `false` from a pre-v9
 * checkbox is not evidence of an answer and is dropped.
 */
function dropSchema9CarFlags(input: ReturnInput): void {
  const ca = input.capitalAllowances as ReturnInput["capitalAllowances"] & {
    boughtCarOverFiftyGrams?: boolean;
    disposedOfRelievedZeroEmissionCar?: boolean;
  };
  const pairs = [
    ["boughtCarOverFiftyGrams", "carOverEmissionsBoundary"],
    ["disposedOfRelievedZeroEmissionCar", "disposedCarRequiringBalancingTreatment"],
  ] as const;
  for (const [legacy, answer] of pairs) {
    if (ca[legacy] === true) (input.taxPath ??= {})[answer] = true;
    delete ca[legacy];
  }
}

function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
