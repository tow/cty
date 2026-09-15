import { describe, expect, it } from "vitest";
import { compute, GRASSROOTS_DIRECT_CAP } from "../engine/compute.ts";
import { computeLongPeriod } from "../engine/longPeriod.ts";
import { buildIRenvelope } from "../docs/ct600.ts";
import { buildAccounts } from "../docs/accounts.ts";
import { serializeDocument } from "../xml/builder.ts";
import { readFileSync } from "node:fs";
import {
  PENCE_PROFILES,
  certificateSources,
  filingAuditCertificate,
  enumerateFilingStructuralUniverse,
  filingUniverseCountProof,
  filingUniverseReport,
  materializeFilingCase,
  observeFiling,
  observeFilingStructure,
  observedStructureKey,
  seededStructuralPermutation,
  seededValueProfile,
  structuralCaseId,
} from "./filingUniverse.ts";

describe("filing structural universe", () => {
  const universe = enumerateFilingStructuralUniverse();
  const fullValueLayer = process.env.FILING_UNIVERSE_FULL === "1";
  const shardCount = Number(process.env.FILING_UNIVERSE_SHARD_COUNT ?? "1");
  const shardIndex = Number(process.env.FILING_UNIVERSE_SHARD_INDEX ?? "0");
  const valueCases = fullValueLayer
    ? universe.filter((_record, index) => index % shardCount === shardIndex)
    : universe.filter((_record, index) => index % Math.ceil(universe.length / 1_000) === 0);
  const windowUniverse = universe.filter(({ signature }) =>
    signature.loans === "repaid-within-window"
    || signature.loans === "mixed-relief"
    || signature.loans === "repaid-within-window-full"
    || signature.loans === "repaid-within-window-aggregated"
  );
  const windowCases = fullValueLayer
    ? windowUniverse.filter((_record, index) => index % shardCount === shardIndex)
    : windowUniverse.filter((_record, index) => index % Math.ceil(windowUniverse.length / 200) === 0);
  const materializationCases = fullValueLayer
    ? universe.filter((_record, index) => index % shardCount === shardIndex)
    : universe.filter((_record, index) => index % Math.ceil(universe.length / 1_000) === 0);

  // The universe is 1.9M records; recomputing the report and permuting it
  // take tens of seconds on an idle machine and minutes on a busy one.
  it("is finite, exactly counted and stably identified", { timeout: 120_000 }, () => {
    expect(universe.length).toBeGreaterThan(0);
    expect(new Set(universe.map((record) => record.id)).size).toBe(universe.length);
    for (const record of universe) expect(record.id).toBe(structuralCaseId(record.signature));
    expect(filingUniverseReport(universe).sourceStateAssignmentCount).toBe(universe.length);
  });

  it("agrees with an independent product/sum count of the declared model", () => {
    const proof = filingUniverseCountProof();
    const ordinary = universe.filter(({ signature }) => !signature.period.startsWith("long-"));
    const long = universe.filter(({ signature }) => signature.period.startsWith("long-"));

    expect(ordinary).toHaveLength(proof.ordinary.structuralCases);
    expect(long).toHaveLength(proof.long.structuralCases);
    expect(universe).toHaveLength(proof.structuralCases);
    expect(ordinary.length + (2 * long.length)).toBe(proof.documents);
  });

  it("has a unique, fully classified obligation for every audited gap", () => {
    const certificate = filingAuditCertificate(certificateSources((name) => readFileSync(`src/testing/${name}`, "utf8")));
    expect(new Set(certificate.entries.map(({ id }) => id)).size).toBe(certificate.entries.length);
    expect(certificate.derived.ruleContexts + certificate.derived.factorValues + certificate.reviewed).toBe(certificate.obligations);
    expect(certificate.unknown).toBe(0);
    expect(JSON.parse(readFileSync("src/testing/filing-audit-certificate.json", "utf8"))).toEqual(JSON.parse(JSON.stringify(certificate)));
    expect(Object.values(certificate.byLayer).reduce((sum, count) => sum + count, 0))
      .toBe(certificate.obligations);
    expect(Object.values(certificate.byDisposition).reduce((sum, count) => sum + count, 0))
      .toBe(certificate.obligations);
  });

  it("qualifies legal form as an accounts-only composition instead of multiplying CT600 states", () => {
    const record = universe.find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.loans === "absent"
      && signature.avoidanceSchemes === "absent"
    )!;
    const shares = materializeFilingCase(record);
    const guarantee = structuredClone(shares);
    guarantee.company.legalForm = "guarantee";
    guarantee.company.guaranteeAmountPerMember = 100;
    const capital = guarantee.balanceSheet.current.calledUpShareCapital;
    guarantee.balanceSheet.current.calledUpShareCapital = 0;
    guarantee.balanceSheet.current.calledUpShareCapitalNotPaid = 0;
    guarantee.balanceSheet.current.profitAndLossReserve += capital;

    const attachments = { computationsBase64: "eA==", accountsBase64: "eA==" };
    expect(serializeDocument(buildIRenvelope(guarantee, compute(guarantee), attachments)))
      .toBe(serializeDocument(buildIRenvelope(shares, compute(shares), attachments)));
    expect(buildAccounts(guarantee, compute(guarantee))).toContain("CompanyLimitedByGuarantee");
    expect(buildAccounts(shares, compute(shares))).not.toContain("CompanyLimitedByGuarantee");
  });

  it("qualifies CIC status as an accounts-only composition instead of multiplying CT600 states", () => {
    const record = universe.find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.loans === "absent"
      && signature.avoidanceSchemes === "absent"
    )!;
    const ordinary = materializeFilingCase(record);
    const cic = structuredClone(ordinary);
    cic.company.status = "cic";
    cic.company.cic = {};

    expect(compute(cic)).toEqual(compute(ordinary));
    const attachments = { computationsBase64: "eA==", accountsBase64: "eA==" };
    expect(serializeDocument(buildIRenvelope(cic, compute(cic), attachments)))
      .toBe(serializeDocument(buildIRenvelope(ordinary, compute(ordinary), attachments)));
    expect(buildAccounts(cic, compute(cic))).toContain("CommunityInterestCompanyCIC");
    expect(buildAccounts(ordinary, compute(ordinary))).not.toContain("CommunityInterestCompanyCIC");
  });

  it("materializes the dormant nil return with nothing attached (D15)", () => {
    const dormant = universe.filter(({ signature }) => signature.trade === "dormant");
    expect(dormant).toHaveLength(filingUniverseCountProof().ordinary.dormantCases + filingUniverseCountProof().long.dormantCases);
    for (const record of dormant) {
      const observation = observeFiling(materializeFilingCase(record));
      for (const submission of observation.submissions) {
        expect(submission.submissionStructureKey).toContain("NoAccountsReason");
        expect(submission.submissionStructureKey).toContain("NoComputationsReason");
        expect(submission.submissionStructureKey).not.toContain("AttachedFiles");
      }
    }
    // Trading is the historical default: existing case ids are unchanged.
    expect(universe.filter(({ signature }) => signature.trade === "trading").some(({ id }) => id.endsWith("__dormant"))).toBe(false);
    expect(dormant.every(({ id }) => id.endsWith("__dormant"))).toBe(true);
  });

  it("materializes every declared period topology", () => {
    const expected = new Map([
      ["short-one-fy", [1]],
      ["short-two-fy", [2]],
      ["ordinary-one-fy", [1]],
      ["ordinary-two-fy", [2]],
      ["long-one-one-fy", [1, 1]],
      ["long-two-one-fy", [2, 1]],
      ["long-two-two-fy", [2, 2]],
    ]);
    for (const [period, fyCounts] of expected) {
      const record = universe.find(({ signature }) => signature.period === period)!;
      expect(observeFilingStructure(materializeFilingCase(record)).parts.map((part) => part.rateBands.length))
        .toEqual(fyCounts);
    }
  });

  it("observes complete individual submission topology, not only mapped boxes", () => {
    const record = universe.find(({ signature }) =>
      signature.period === "long-one-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.associatedCompanies === "zero"
    );
    expect(record).toBeDefined();
    const observation = observeFiling(materializeFilingCase(record!));
    expect(observation.submissions.map(({ role }) => role)).toEqual(["long-first", "long-second"]);
    expect(observation.submissions[0]?.submissionStructureKey)
      .not.toBe(observation.submissions[1]?.submissionStructureKey);
    expect(observation.submissions[0]?.submissionStructureKey).toContain("DifferentPeriod");
    expect(observation.submissions[1]?.submissionStructureKey).toContain("NoAccountsReason");
  });

  it("materializes the newly audited relief, donation and CT600A outcomes", () => {
    const find = (matches: (record: (typeof universe)[number]) => boolean) => {
      const record = universe.find(matches);
      expect(record).toBeDefined();
      return record!;
    };

    const samePeriodPartial = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.turnover === "zero"
      && signature.profitPath === "loss-same-period-partial"
      && signature.rateBand === "small"
      && signature.donationRelief === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const sameComp = compute(materializeFilingCase(samePeriodPartial));
    expect(sameComp.lossSetAgainstSamePeriod).toBeGreaterThan(0);
    expect(sameComp.taxableTotalProfits).toBeGreaterThan(0);

    const carryBackNoCurrent = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "loss-carry-back-no-current-profits"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const carryComp = compute(materializeFilingCase(carryBackNoCurrent));
    expect(carryComp.lossSetAgainstSamePeriod).toBe(0);
    expect(carryComp.lossCarriedBack).toBeGreaterThan(0);

    const carryBackSmaller = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "loss-carry-back-prior-smaller"
      && signature.repaymentBank === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const smallerInput = materializeFilingCase(carryBackSmaller);
    const smallerComp = compute(smallerInput);
    expect(smallerComp.lossCarriedBack).toBe(smallerInput.losses.carryBack!.priorTaxableProfits);
    expect(smallerComp.lossesCarriedForward).toBeGreaterThan(0);
    expect(smallerInput.repayment).toBeUndefined();

    const carryBackEqual = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "loss-carry-back-prior-equal"
      && signature.repaymentBank === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const equalInput = materializeFilingCase(carryBackEqual);
    const equalComp = compute(equalInput);
    expect(equalComp.lossCarriedBack).toBe(equalInput.losses.carryBack!.priorTaxableProfits);
    expect(equalComp.lossesCarriedForward).toBe(0);
    // Bank details are a side section (plan 2.10): present in their own
    // cases against the baselines, never multiplied with the carry-back.
    expect(equalInput.repayment).toBeUndefined();

    const noCarryBackRelief = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "loss-carry-back-no-relief"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const noReliefComp = compute(materializeFilingCase(noCarryBackRelief));
    expect(noReliefComp.lossCarriedBack).toBe(0);
    expect(noReliefComp.lossesCarriedForward).toBeGreaterThan(0);

    const broughtForwardOther = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "profit-brought-forward-against-other-income"
      && signature.rateBand === "small"
      && signature.donationRelief === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const bfComp = compute(materializeFilingCase(broughtForwardOther));
    expect(bfComp.tradingProfit).toBe(0);
    expect(bfComp.lossesUsedAgainstTrading).toBe(0);
    expect(bfComp.lossesUsedAgainstOtherProfits).toBeGreaterThan(0);

    const exactDonation = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "profit-trade-only"
      && signature.donationRelief === "exact"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    const donationComp = compute(materializeFilingCase(exactDonation));
    expect(donationComp.qualifyingDonationsUsed).toBe(donationComp.profitsBeforeDonations);
    expect(donationComp.taxableTotalProfits).toBe(0);

    const fullLoanRelief = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "repaid-within-window-full"
      && signature.loansBeforeEnd === "yes"
      && signature.associatedCompanies === "zero"
    );
    const loanInput = materializeFilingCase(fullLoanRelief);
    const loanComp = compute(loanInput).participatorLoans!;
    expect(loanInput.participatorLoans?.repaidBeforePeriodEnd).toBe(true);
    expect(loanComp.taxChargeable).toBeGreaterThan(0);
    expect(loanComp.reliefDue).toBe(loanComp.taxChargeable);
    expect(loanComp.taxPayable).toBe(0);

    const aggregated = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "repaid-within-window-aggregated"
      && signature.loansBeforeEnd === "no"
      && signature.associatedCompanies === "zero"
    );
    const aggregateComp = compute(materializeFilingCase(aggregated)).participatorLoans!;
    expect(aggregateComp.repayments).toHaveLength(2);
    expect(aggregateComp.reliefRows).toHaveLength(1);
    expect(aggregateComp.reliefRows[0]?.repaid).toBe(3_000_00);

    const fullRelease = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "released-within-window-full"
      && signature.loansBeforeEnd === "no"
      && signature.associatedCompanies === "zero"
    );
    const fullReleaseComp = compute(materializeFilingCase(fullRelease)).participatorLoans!;
    expect(fullReleaseComp.totalReleased).toBe(10_000_00);
    expect(fullReleaseComp.reliefDue).toBe(fullReleaseComp.taxChargeable);
    expect(fullReleaseComp.taxPayable).toBe(0);

    const mixedFull = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "mixed-relief-full"
      && signature.loansBeforeEnd === "no"
      && signature.associatedCompanies === "zero"
    );
    const mixedFullComp = compute(materializeFilingCase(mixedFull)).participatorLoans!;
    expect(mixedFullComp.totalRepaid).toBe(10_000_00);
    expect(mixedFullComp.totalReleased).toBe(5_000_00);
    expect(mixedFullComp.taxPayable).toBe(0);

    const manyReleases = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "released-within-window-many"
      && signature.loansBeforeEnd === "no"
      && signature.associatedCompanies === "zero"
    );
    const manyReleaseComp = compute(materializeFilingCase(manyReleases)).participatorLoans!;
    expect(manyReleaseComp.repayments).toHaveLength(2);
    expect(manyReleaseComp.reliefRows).toHaveLength(2);
    expect(manyReleaseComp.totalReleased).toBe(3_000_00);

    const sameNameLoans = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "current-many-same-name"
      && signature.loansBeforeEnd === "no"
      && signature.associatedCompanies === "zero"
    );
    const sameNameInput = materializeFilingCase(sameNameLoans);
    expect(sameNameInput.participatorLoans?.loans).toHaveLength(2);
    expect(new Set(sameNameInput.participatorLoans?.loans.map(({ name }) => name))).toEqual(new Set(["Jane Doe"]));

    for (const [state, expectedRows] of [
      ["one", 1],
      ["many", 2],
      ["maximum", 10],
    ] as const) {
      const ct600j = find(({ signature }) =>
        signature.period === "ordinary-one-fy"
        && signature.profitPath === "nil"
        && signature.pool === "none"
        && signature.aia === "absent"
        && signature.zeroEmissionCar === "absent"
        && signature.loans === "absent"
        && signature.avoidanceSchemes === state
        && signature.associatedCompanies === "zero"
      );
      const ct600jInput = materializeFilingCase(ct600j);
      expect(ct600jInput.avoidanceSchemes).toHaveLength(expectedRows);
      const xml = serializeDocument(buildIRenvelope(
        ct600jInput,
        compute(ct600jInput),
        { computationsBase64: "eA==", accountsBase64: "eA==" },
      ));
      expect(xml.match(/<ct:AvoidanceSchemes>/g)).toHaveLength(expectedRows);
    }

    const bankWithoutCarryBack = find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.repaymentBank === "present"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.associatedCompanies === "zero"
    );
    expect(materializeFilingCase(bankWithoutCarryBack).repayment).toBeDefined();

    const longClaim = find(({ signature }) =>
      signature.period === "long-one-one-fy"
      && signature.profitPath === "loss-same-period-partial"
      && signature.rateBand === "small"
      && signature.donationRelief === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.associatedCompanies === "zero"
    );
    for (const part of computeLongPeriod(materializeFilingCase(longClaim)).parts) {
      expect(part.input.losses.claimAgainstSamePeriod).toBe(true);
      expect(part.computation.lossSetAgainstSamePeriod).toBeGreaterThan(0);
      expect(part.computation.taxableTotalProfits).toBeGreaterThan(0);
    }

    const secondPeriodPool = find(({ signature }) =>
      signature.period === "long-one-one-fy"
      && signature.profitPath === "profit-trade-only"
      && signature.rateBand === "small"
      && signature.donationRelief === "absent"
      && signature.pool === "wda-second"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.associatedCompanies === "zero"
    );
    const secondPoolParts = computeLongPeriod(materializeFilingCase(secondPeriodPool)).parts;
    expect(secondPoolParts[0]?.computation.wdaClaimed).toBe(0);
    expect(secondPoolParts[1]?.computation.wdaClaimed).toBeGreaterThan(0);
  });

  it("covers the audited capital and donation value branches", () => {
    const canonical = universe.find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.turnover === "positive"
      && signature.profitPath === "profit-trade-only"
      && signature.rateBand === "small"
      && signature.donationRelief === "absent"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "absent"
      && signature.repaymentBank === "absent"
      && signature.associatedCompanies === "zero"
    );
    expect(canonical).toBeDefined();
    const fresh = () => structuredClone(materializeFilingCase(canonical!));

    const car = fresh();
    car.capitalAllowances.carAdditionsToMainPool = 20_000_00;
    const carComp = compute(car);
    expect(carComp.aiaClaimed).toBe(0);
    expect(carComp.wdaClaimed).toBeGreaterThan(0);

    const belowAia = fresh();
    belowAia.capitalAllowances.additionsQualifyingForAIA = 999_999_00;
    expect(compute(belowAia).aiaClaimed).toBe(999_999_00);
    const atAia = fresh();
    atAia.capitalAllowances.additionsQualifyingForAIA = 1_000_000_00;
    expect(compute(atAia).aiaClaimed).toBe(1_000_000_00);
    const aboveAia = fresh();
    aboveAia.capitalAllowances.additionsQualifyingForAIA = 1_000_001_00;
    const aboveAiaComp = compute(aboveAia);
    expect(aboveAiaComp.aiaClaimed).toBe(1_000_000_00);
    expect(aboveAiaComp.mainPoolAfterAdditionsAndDisposals).toBe(1_00);

    const disposal = (proceeds: number) => {
      const input = fresh();
      input.capitalAllowances.mainPoolBroughtForward = 10_000_00;
      input.capitalAllowances.disposalProceeds = proceeds;
      return compute(input);
    };
    expect(disposal(5_000_00).mainPoolAfterAdditionsAndDisposals).toBe(5_000_00);
    expect(disposal(10_000_00).mainPoolAfterAdditionsAndDisposals).toBe(0);
    expect(disposal(10_001_00).balancingCharge).toBe(1_00);

    const donations = (values: { charitable: number; grassrootsBody: number; grassrootsDirect: number }) => {
      const input = fresh();
      input.donations = values;
      return compute(input);
    };
    expect(donations({ charitable: 100_00, grassrootsBody: 0, grassrootsDirect: 0 }).qualifyingDonationsEligible)
      .toBe(100_00);
    expect(donations({ charitable: 0, grassrootsBody: 100_00, grassrootsDirect: 0 }).qualifyingDonationsEligible)
      .toBe(100_00);
    expect(donations({ charitable: 0, grassrootsBody: 0, grassrootsDirect: GRASSROOTS_DIRECT_CAP - 100 }).grassrootsDirectAllowed)
      .toBe(GRASSROOTS_DIRECT_CAP - 100);
    expect(donations({ charitable: 0, grassrootsBody: 0, grassrootsDirect: GRASSROOTS_DIRECT_CAP }).grassrootsDirectAllowed)
      .toBe(GRASSROOTS_DIRECT_CAP);
    const aboveDirect = donations({ charitable: 0, grassrootsBody: 0, grassrootsDirect: GRASSROOTS_DIRECT_CAP + 100 });
    expect(aboveDirect.grassrootsDirectAllowed).toBe(GRASSROOTS_DIRECT_CAP);
    expect(aboveDirect.donationsUnrelieved).toBeGreaterThan(0);
  });

  it("proves the canonical many-row quotient continues through a third row", () => {
    const canonical = universe.find(({ signature }) =>
      signature.period === "ordinary-one-fy"
      && signature.profitPath === "nil"
      && signature.pool === "none"
      && signature.aia === "absent"
      && signature.zeroEmissionCar === "absent"
      && signature.loans === "current-many"
      && signature.loansBeforeEnd === "no"
      && signature.repaymentBank === "absent"
      && signature.associatedCompanies === "zero"
    );
    expect(canonical).toBeDefined();
    const input = materializeFilingCase(canonical!);
    input.participatorLoans!.loans.push({ name: "Alex Doe", amount: 2_000_00 });
    input.participatorLoans!.repayments.push(
      { name: "Jane Doe", amount: 1_000_00, date: "2025-08-01", releasedOrWrittenOff: true },
      { name: "John Doe", amount: 1_000_00, date: "2025-08-02", releasedOrWrittenOff: true },
      { name: "Alex Doe", amount: 1_000_00, date: "2025-08-03", releasedOrWrittenOff: true },
    );
    const comp = compute(input);
    expect(comp.participatorLoans?.totalLoans).toBe(17_000_00);
    expect(comp.participatorLoans?.reliefRows).toHaveLength(3);
    const xml = serializeDocument(buildIRenvelope(input, comp, {
      computationsBase64: "eA==",
      accountsBase64: "eA==",
    }));
    expect(xml.match(/<ct:Loan>/g)).toHaveLength(6);
  });

  it("materializes the selected canonical witnesses (every signature in full mode)", () => {
    for (const record of materializationCases) expect(() => materializeFilingCase(record)).not.toThrow();
  }, 120_000);

  it("keeps deterministic pence profiles valid and preserves non-boundary structures", () => {
    for (const record of valueCases) {
      const canonical = observedStructureKey(materializeFilingCase(record));
      for (const pence of PENCE_PROFILES) {
        const valued = observedStructureKey(materializeFilingCase(record, { pence }));
        // Exact donation relief is itself a rounding boundary. Independent
        // flooring of CT600 leaves can turn a sub-pound long-period movement
        // into a £1 box-315 residue; that transition belongs to the valued
        // layer rather than being forced back into the original cell.
        if (record.signature.donationRelief !== "exact") {
          expect(valued, `${record.id} at .${pence}`).toBe(canonical);
        }
      }
    }
  }, 120_000);

  it("keeps the exact s455 window boundary inside its relief structure", () => {
    for (const record of windowCases) {
      const canonical = observedStructureKey(materializeFilingCase(record));
      const boundary = observedStructureKey(materializeFilingCase(record, {
        pence: 0,
        repaymentWindow: "last-day",
      }));
      expect(boundary, record.id).toBe(canonical);
    }
  }, 120_000);

  it("makes seeded exploration reproducible and restricted to declared profiles", { timeout: 120_000 }, () => {
    const first = universe.slice(0, 100).map((_record, index) => seededValueProfile(1234, index));
    const again = universe.slice(0, 100).map((_record, index) => seededValueProfile(1234, index));
    expect(again).toEqual(first);
    expect(first.every((profile) => PENCE_PROFILES.includes(profile.pence))).toBe(true);
    expect(first.every((profile) => (profile.neutralDeltaPounds ?? -1) >= 0)).toBe(true);

    const order = seededStructuralPermutation(1234, universe);
    expect(seededStructuralPermutation(1234, universe).map(({ id }) => id)).toEqual(order.map(({ id }) => id));
    expect(new Set(order.map(({ id }) => id))).toEqual(new Set(universe.map(({ id }) => id)));
    expect(order.map(({ id }) => id)).not.toEqual(universe.map(({ id }) => id));
  });
});
