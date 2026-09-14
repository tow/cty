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
 */

import type { ReturnInput } from "../model/types.ts";
import { compute, type Computation } from "../engine/compute.ts";
import { isDormant } from "../engine/dormant.ts";
import { computeLongPeriod, isLongPeriod } from "../engine/longPeriod.ts";
import type { ReturnOptions } from "./ct600.ts";

export type AttachmentSet = "accounts-and-computations" | "computations" | "none";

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
  const attachmentsFor = (withAccounts: boolean): AttachmentSet =>
    dormant ? "none" : withAccounts ? "accounts-and-computations" : "computations";
  const optionsFor = (accounts: ReturnOptions["accounts"], multipleReturns: boolean): ReturnOptions => ({
    ...(multipleReturns ? { multipleReturns: true } : {}),
    ...(dormant ? { accounts: "dormant", computations: "dormant" } : accounts ? { accounts } : {}),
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
