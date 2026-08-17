#!/usr/bin/env python3
"""Run HMRC's published business rules (Schematron, from the CT technical
pack) against a generated GovTalk submission. Prints failed asserts; exit 0
when the document passes all rules. Requires lxml."""

import sys

from lxml import etree, isoschematron

SCH = "vendor/hmrc/CT-2014-v1-994.sch"

schematron = isoschematron.Schematron(etree.parse(SCH), store_report=True)
doc = etree.parse(sys.argv[1])
if schematron.validate(doc):
    sys.exit(0)

ns = {"svrl": "http://purl.oclc.org/dsdl/svrl"}
for f in schematron.validation_report.findall(".//svrl:failed-assert", ns):
    text = " ".join("".join(f.itertext()).split())
    print(f"{f.get('location', '')} :: {text}")
sys.exit(1)
