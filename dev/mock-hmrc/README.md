# Mock HMRC Transaction Engine

A local stand-in for HMRC's test service: strict IRmark verification, full
v1.994 schema validation, and HMRC's complete Schematron business-rule set.
Business-rule rejections carry the real HMRC error codes and messages (mined
from the Schematron's diagnostics), one `Error` element per failed rule —
the same shape the live gateway produces.

Run:

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python3 server.py     # serves http://localhost:8081/submission
```

The `ct600/` package is adapted from
[`cybermaggedon/ct600`](https://github.com/cybermaggedon/ct600) (GPL-3.0,
Copyright © 2020-2026 Cyberapocalypse Limited); local modifications are
marked in the source. `received/` collects the documents each submission
carried, for inspection.
