#!/usr/bin/env python3
"""Independently recompute IRmarks for many GovTalk submissions.

Reads newline-separated paths on stdin (or takes paths as arguments).  Each
submission's Body is canonicalised with lxml after removing ct:IRmark, then
SHA-1/base64 is compared with the submitted mark.  Prints one line per failure
and exits non-zero when any document fails.
"""

from __future__ import annotations

import base64
import hashlib
import sys

from lxml import etree

ENVELOPE_NS = "http://www.govtalk.gov.uk/CM/envelope"
CT_NS = "http://www.govtalk.gov.uk/taxation/CT/5"
NS = {"env": ENVELOPE_NS, "ct": CT_NS}


def check(path: str) -> str | None:
    try:
        tree = etree.parse(path)
    except (OSError, etree.XMLSyntaxError) as error:
        return f"{path} :: cannot parse submission: {error}"

    body = tree.find(".//env:Body", NS)
    mark = body.find(".//ct:IRmark", NS) if body is not None else None
    if body is None or mark is None or not mark.text:
        return f"{path} :: missing GovTalk Body or ct:IRmark"

    expected = mark.text
    mark.getparent().remove(mark)
    canonical = etree.tostring(body, method="c14n")
    actual = base64.b64encode(hashlib.sha1(canonical).digest()).decode()
    if actual != expected:
        return f"{path} :: IRmark mismatch: submitted {expected}, recomputed {actual}"
    return None


def main() -> int:
    paths = sys.argv[1:] or [line.strip() for line in sys.stdin if line.strip()]
    failures = [failure for path in paths if (failure := check(path)) is not None]
    for failure in failures:
        print(failure)
    if failures:
        print(f"{len(failures)} of {len(paths)} IRmarks failed", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
