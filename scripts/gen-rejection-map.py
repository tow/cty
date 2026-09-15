#!/usr/bin/env python3
"""Build src/govtalk/rejection-map.json from the Schematron index.

For every business-rule assert HMRC can raise, the index
(src/testing/schematron-rules.json, built by scripts/index-schematron.py from
the vendored Schematron with lxml and an XPath parser) carries the numeric
error code a live rejection returns, the English message shown to filers, the
boxes that message names and the rule's context. This flattens that by error
code for the app's rejection screen:

    { "9319": { "text": "Box 475 must be completed if ...",
                "boxes": ["440", "475"],
                "contexts": ["CompanyTaxReturn/CalculationOfTaxOutstandingOrOverpaid"] } }

Codes reused by several asserts (same rule, several contexts) are merged.
Run after `npm run schematron:index`; the output is committed.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "src/testing/schematron-rules.json"
OUT = ROOT / "src/govtalk/rejection-map.json"


def box_order(box: str):
    """Numeric order first, then the full label, as the app's rejection screen expects."""
    return (int("".join(c for c in box if c.isdigit()) or 0), box)


# The one place prose is read: HMRC's English message is the only source that
# names the context's own box ("Box 727 must not be completed if …"); the
# assert text's bracket notation names only the boxes it compares against.
BOX_RE = re.compile(r"[Bb]ox(?:es)?\s+((?:[A-Z]?\d+[A-Z]?)(?:\s*(?:,|and|or|to|&)\s*[A-Z]?\d+[A-Z]?)*)")
NUM_RE = re.compile(r"[A-Z]?\d+[A-Z]?")


def boxes_in_prose(text: str) -> set:
    found = set()
    for m in BOX_RE.finditer(text):
        found.update(NUM_RE.findall(m.group(1)))
    return found


def main() -> None:
    index = json.loads(INDEX.read_text())
    entries: dict[str, dict] = {}
    for rule in index["rules"]:
        for a in rule["asserts"]:
            code = a["code"]
            if not code:
                continue
            e = entries.setdefault(code, {"text": a["message"], "boxes": [], "contexts": []})
            e["boxes"] = sorted(set(e["boxes"]) | set(a["boxes"]) | boxes_in_prose(a["message"]), key=box_order)
            if rule["context"] not in e["contexts"]:
                e["contexts"].append(rule["context"])
    OUT.write_text(json.dumps(entries, indent=1, ensure_ascii=False, sort_keys=True) + "\n")
    with_boxes = sum(1 for e in entries.values() if e["boxes"])
    print(f"{len(entries)} codes ({with_boxes} referencing boxes) -> {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    sys.exit(main())
