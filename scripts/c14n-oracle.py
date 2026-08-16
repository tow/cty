#!/usr/bin/env python3
"""C14N test oracle: reads XML on stdin, writes the Canonical XML (C14N 1.0)
form to stdout and the base64 SHA-1 of those canonical bytes to stderr.

Used by the IRmark tests to prove our TypeScript serializer's output is a
C14N fixed point (canonicalizing it changes nothing), which is what lets the
app hash its own serialized bytes. Requires lxml."""

import base64
import hashlib
import io
import sys

import lxml.etree as ET

xml = sys.stdin.buffer.read()
out = io.BytesIO()
ET.ElementTree(ET.fromstring(xml)).write_c14n(out)
canonical = out.getvalue()
sys.stdout.buffer.write(canonical)
sys.stderr.write(base64.b64encode(hashlib.sha1(canonical).digest()).decode())
