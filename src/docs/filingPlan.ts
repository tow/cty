/**
 * The filing plan: which CT600 returns an input produces, with what each one
 * attaches and which of HMRC's reason codes it gives instead. One place, so
 * the prepared filing, the filing-universe observer and the question checks
 * cannot describe three different filings for the same input.
 *
 * - An ordinary period: one return, accounts and computations attached.
 * - A long first period of account: two returns, one set of accounts on the
 *   first ("different period"), the second citing "with accompanying return".
 * - A dormant company (D15): the return alone, "Company dormant" for both.
 * - An exempt CASC (D24): accounts, and a PDF note in place of computations.
 */

import type { ReturnInput } from "../model/types.ts";
import { compute, type Computation } from "../engine/compute.ts";
import { isDormant } from "../engine/dormant.ts";
import { isCasc } from "../engine/casc.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import type { Attachments, ReturnOptions } from "./ct600.ts";

export type AttachmentSet = "accounts-and-computations" | "computations" | "accounts-and-exemption-note" | "none";

export interface FilingPart {
  /** Empty for an ordinary single-period return. */
  label: string;
  input: ReturnInput;
  computation: Computation;
  attachments: AttachmentSet;
  options: ReturnOptions;
}

export interface FilingPlan {
  /** Whole-period computation (equals the single part's for a single period). */
  wholePeriod: Computation;
  parts: FilingPart[];
  /** Whether one set of accounts is produced for the period of account. */
  accounts: boolean;
}

export function filingPlan(input: ReturnInput): FilingPlan {
  const dormant = isDormant(input);
  // A CASC is never long (refused, D24), so its single return carries the accounts.
  const casc = isCasc(input);
  const attachmentsFor = (withAccounts: boolean): AttachmentSet =>
    dormant ? "none" : casc ? "accounts-and-exemption-note" : withAccounts ? "accounts-and-computations" : "computations";
  const optionsFor = (accounts: ReturnOptions["accounts"], multipleReturns: boolean): ReturnOptions => ({
    ...(multipleReturns ? { multipleReturns: true } : {}),
    ...(dormant ? { accounts: "dormant", computations: "dormant" } : accounts ? { accounts } : {}),
    ...(casc ? { computations: "exempt" } : {}),
  });
  if (isLongPeriod(input)) {
    const lp = computeLongPeriod(input);
    return {
      wholePeriod: lp.combined,
      accounts: !dormant,
      parts: [
        {
          label: lp.parts[0].label,
          input: lp.parts[0].input,
          computation: lp.parts[0].computation,
          attachments: attachmentsFor(true),
          options: optionsFor("different-period", true),
        },
        {
          label: lp.parts[1].label,
          input: lp.parts[1].input,
          computation: lp.parts[1].computation,
          attachments: attachmentsFor(false),
          options: optionsFor("with-accompanying-return", true),
        },
      ],
    };
  }
  const computation = compute(input);
  return {
    wholePeriod: computation,
    accounts: !dormant,
    parts: [{ label: "", input, computation, attachments: attachmentsFor(true), options: optionsFor(undefined, false) }],
  };
}

/**
 * Stand-in attachments of the right shape, for the checks that compare
 * structures rather than documents: every document present in the set
 * carries the same placeholder content.
 */
export function placeholderAttachments(set: AttachmentSet, content: string): Attachments {
  switch (set) {
    case "none": return {};
    case "computations": return { computationsBase64: content };
    case "accounts-and-computations": return { computationsBase64: content, accountsBase64: content };
    case "accounts-and-exemption-note": return { accountsBase64: content, explanationPdfBase64: content };
  }
}
