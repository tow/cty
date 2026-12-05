#!/usr/bin/env python3
"""Check a release's update signatures against the key compiled into CTY.

Run in a directory holding the release's downloaded files:
    python3 -E path/to/scripts/verify-update-signatures.py path/to/src-tauri/tauri.conf.json
Needs the `cryptography` package. Exits non-zero unless every update file in
latest.json carries a valid minisign signature from that key.
"""
import base64, hashlib, json, sys
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

conf = json.load(open(sys.argv[1]))
pub = base64.b64decode(conf["plugins"]["updater"]["pubkey"]).decode().splitlines()
pk = base64.b64decode(pub[1]); key_id, key = pk[2:10], Ed25519PublicKey.from_public_bytes(pk[10:])
for platform, entry in json.load(open("latest.json"))["platforms"].items():
    name = entry["url"].rsplit("/", 1)[1]
    lines = base64.b64decode(entry["signature"]).decode().splitlines()
    sig = base64.b64decode(lines[1]); alg, sid, s = sig[:2], sig[2:10], sig[10:]
    if sid != key_id: sys.exit(f"{name}: signed by another key")
    data = open(name, "rb").read()
    key.verify(s, hashlib.blake2b(data).digest() if alg == b"ED" else data)
    key.verify(base64.b64decode(lines[3]), s + lines[2].split("trusted comment: ", 1)[1].encode())
    print(f"valid {platform} {name}")
