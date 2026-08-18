#!/usr/bin/env python3
"""Mine HMRC's CT Schematron into the rejection map (plan §3.8).

For every business-rule assert in vendor/hmrc/CT-2014-v1-994.sch, HMRC's own
diagnostics give the numeric error code returned in a live rejection, the
English message shown to filers, and the rule's XPath context. This script
flattens that into src/govtalk/rejection-map.json, keyed by error code:

    { "9319": { "text": "Box 475 must be completed if ...",
                "boxes": ["440", "475"],
                "contexts": ["CompanyTaxReturn/CalculationOfTaxOutstandingOrOverpaid"] } }

Codes reused by several asserts (same rule, several contexts) are merged.
Run after vendoring a new Schematron; the output is committed.
"""

import json
import re
import sys
from pathlib import Path

from lxml import etree

ROOT = Path(__file__).resolve().parent.parent
SCH = ROOT / "vendor/hmrc/CT-2014-v1-994.sch"
OUT = ROOT / "src/govtalk/rejection-map.json"
NS = {"sch": "http://purl.oclc.org/dsdl/schematron"}

BOX_RE = re.compile(r"[Bb]ox(?:es)?\s+((?:\d+[A-Z]?)(?:\s*(?:,|and|or|to|&)\s*\d+[A-Z]?)*)")
NUM_RE = re.compile(r"\d+[A-Z]?")
CTX_STRIP = re.compile(r"^/hd:GovTalkMessage/hd:Body/ct:IRenvelope/")


def boxes_in(text: str) -> list[str]:
    found: set[str] = set()
    for m in BOX_RE.finditer(text):
        found.update(NUM_RE.findall(m.group(1)))
    return sorted(found, key=lambda b: (int(re.sub(r"[A-Z]", "", b)), b))


def clean_context(ctx: str) -> str:
    ctx = " ".join(ctx.split())
    ctx = CTX_STRIP.sub("", ctx)
    return ctx.replace("ct:", "").replace("hd:", "")


def main() -> None:
    tree = etree.parse(str(SCH))
    diags = {
        d.get("id"): (d.text or "").strip()
        for d in tree.findall(".//sch:diagnostics/sch:diagnostic", NS)
        if d.get("{http://www.w3.org/XML/1998/namespace}lang") != "cy"
    }

    entries: dict[str, dict] = {}
    for rule in tree.findall(".//sch:pattern/sch:rule", NS):
        ctx = clean_context(rule.get("context", ""))
        for a in rule.findall("sch:assert", NS):
            refs = (a.get("diagnostics") or "").split()
            code = next((diags[r] for r in refs if r.startswith("errorCode.")), None)
            if not code:
                continue
            text = next(
                (diags[r] for r in refs if r.startswith("transactional.en.")),
                next((diags[r] for r in refs if r.startswith("transactional.") ), ""),
            ) or " ".join((a.text or "").split())
            e = entries.setdefault(code, {"text": text, "boxes": [], "contexts": []})
            e["boxes"] = sorted(
                set(e["boxes"]) | set(boxes_in(text)),
                key=lambda b: (int(re.sub(r"[A-Z]", "", b)), b),
            )
            if ctx and ctx not in e["contexts"]:
                e["contexts"].append(ctx)

    OUT.write_text(json.dumps(entries, indent=1, ensure_ascii=False, sort_keys=True) + "\n")
    with_boxes = sum(1 for e in entries.values() if e["boxes"])
    print(f"{len(entries)} codes ({with_boxes} referencing boxes) -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
