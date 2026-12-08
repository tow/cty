import { describe, expect, it } from "vitest";
import qualification from "../testing/ixbrl-qualification.json";
import coverageCertificate from "./ixbrl-coverage-certificate.json";
import {
  buildCoverageCertificate,
  buildQualificationDocuments,
  type IxbrlCoverageCertificate,
  type IxbrlQualificationCase,
} from "../testing/ixbrlQualification.ts";


const cases = qualification.cases as IxbrlQualificationCase[];


describe("iXBRL qualification corpus", () => {
  const documents = buildQualificationDocuments(cases);

  it("matches the reviewed zero-uncovered obligation certificate", () => {
    const actual = buildCoverageCertificate(cases, documents);
    expect(actual.uncovered).toEqual([]);
    expect(actual.unknown).toEqual([]);
    expect(actual.obligationCount).toBeGreaterThan(0);
    expect(actual).toEqual(coverageCertificate as IxbrlCoverageCertificate);
  });
});
