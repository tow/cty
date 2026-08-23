#!/usr/bin/env python3
"""Run HMRC's business rules (Schematron, from the CT technical pack) over
MANY generated submissions in one process.

`schematron-check.py` compiles the rule set on every invocation, which costs
seconds and puts a hard ceiling on how many documents the corpus test can
check. Compiling once and validating in a loop makes the per-document cost
milliseconds, which is what lets the corpus be thousands of documents rather
than a handful of hand-written fixtures.

Reads newline-separated paths on stdin (or takes them as arguments). Prints
one line per failed assert, `path :: message`, and exits non-zero if any
document failed. Requires lxml.

Compiling costs several seconds and validating costs a fraction of one, so
large batches are spread across processes: each worker compiles once and
then validates its share.
"""

import multiprocessing
import os
import sys

from lxml import etree, isoschematron

SCH = "vendor/hmrc/CT-2014-v1-994.sch"
NS = {"svrl": "http://purl.oclc.org/dsdl/svrl"}

# Below this, one process is quicker than paying to compile in several.
PARALLEL_THRESHOLD = 40

_schematron = None


def _compile() -> None:
    global _schematron
    _schematron = isoschematron.Schematron(etree.parse(SCH), store_report=True)


def _check(path: str) -> list[str]:
    """Validate one document; return its failure lines (empty when it passes)."""
    try:
        doc = etree.parse(path)
    except etree.XMLSyntaxError as e:
        return [f"{path} :: not well-formed XML: {e}"]
    if _schematron.validate(doc):
        return []
    return [
        f"{path} :: " + " ".join("".join(f.itertext()).split())
        for f in _schematron.validation_report.findall(".//svrl:failed-assert", NS)
    ]


def main() -> int:
    paths = sys.argv[1:] or [line.strip() for line in sys.stdin if line.strip()]

    workers = min(len(paths) // PARALLEL_THRESHOLD, (os.cpu_count() or 2) - 1)
    if workers > 1:
        chunk = max(1, len(paths) // (workers * 4))
        with multiprocessing.Pool(workers, initializer=_compile) as pool:
            results = pool.map(_check, paths, chunksize=chunk)
    else:
        _compile()
        results = [_check(p) for p in paths]

    failed = 0
    for lines in results:
        if lines:
            failed += 1
            for line in lines:
                print(line)

    if failed:
        print(f"{failed} of {len(paths)} documents failed", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
