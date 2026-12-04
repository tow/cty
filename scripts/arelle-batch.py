#!/usr/bin/env python3
"""Validate independent iXBRL documents concurrently with explicit UK type.

Arelle treats a pipe-separated --file list as one inline document set, so it
must not be used to batch unrelated qualification documents. This runner warms
the shared taxonomy cache with the first document, then validates the rest in
parallel processes. Any warning-or-higher message makes the batch fail.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
from pathlib import Path


def validate(path: str, document_type: str) -> dict[str, object]:
    command = [
        sys.executable,
        "-m",
        "arelle.CntlrCmdLine",
        "--file",
        path,
        "--validate",
        "--plugins=validate/UK",
        "--disclosureSystem=hmrc",
        f"--parameters=type={document_type}",
        "--validateDuplicateFacts=inconsistent",
        "--logLevel=warning",
        "--logFormat=%(levelname)s|%(messageCode)s|%(message)s",
        "--internetRecheck=never",
    ]
    # HMRC publishes the 2025 computations taxonomy only as a package (its
    # schema URL does not resolve); the vendored copy maps that URL locally.
    packages = sorted(str(p) for p in (Path(__file__).resolve().parent.parent / "vendor" / "taxonomies").glob("*.zip"))
    if packages:
        command.append("--packages=" + "|".join(packages))
    if os.environ.get("ARELLE_OFFLINE") == "1":
        command.append("--internetConnectivity=offline")
    if cache_directory := os.environ.get("ARELLE_CACHE_DIR"):
        command.append(f"--cacheDirectory={cache_directory}")
    completed = subprocess.run(command, capture_output=True, text=True, timeout=300)
    output = "\n".join(part.strip() for part in (completed.stdout, completed.stderr) if part.strip())
    return {
        "file": Path(path).name,
        "status": completed.returncode,
        "messages": output.splitlines() if output else [],
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--type", required=True, choices=("accounts", "computation"))
    parser.add_argument("files", nargs="+")
    args = parser.parse_args()

    # Populate the taxonomy cache before concurrent readers use it. This also
    # gives a one-document invocation exactly the same behaviour as a batch.
    results = [validate(args.files[0], args.type)]
    remaining = args.files[1:]
    if remaining:
        workers = min(len(remaining), max(1, os.cpu_count() or 1))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            results.extend(pool.map(lambda path: validate(path, args.type), remaining))

    failed = False
    for result in results:
        if result["status"] != 0 or result["messages"]:
            failed = True
            print(json.dumps(result, ensure_ascii=False))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
