#!/bin/sh
# One-off: create the key that signs CTY's updates. Every installed CTY
# from the first updater release trusts only this key's public half (in
# tauri.conf.json), so losing the private key means users must reinstall by
# hand once; keep the backup this prints somewhere safe.
#
# It writes the private key to ~/.tauri/cty-updater.key, keeps a copy and its
# password in the login keychain (cty-updater-key, cty-updater-key-password),
# gives both to the release workflow as GitHub secrets, and puts the public
# key into src-tauri/tauri.conf.json. Refuses to replace an existing key.
set -eu
cd "$(dirname "$0")/.."
KEY="$HOME/.tauri/cty-updater.key"
if [ -e "$KEY" ]; then echo "$KEY already exists; not replacing it." >&2; exit 1; fi
mkdir -p "$HOME/.tauri" && chmod 700 "$HOME/.tauri"
PW=$(python3 -c "import secrets; print(secrets.token_urlsafe(24))")
npx tauri signer generate --ci -p "$PW" -w "$KEY" >/dev/null
chmod 600 "$KEY"
security add-generic-password -U -a cty -s cty-updater-key-password -w "$PW"
security add-generic-password -U -a cty -s cty-updater-key -w "$(cat "$KEY")"
gh secret set TAURI_SIGNING_PRIVATE_KEY -R tow/cty < "$KEY"
printf '%s' "$PW" | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD -R tow/cty
PUB=$(cat "$KEY.pub")
python3 - "$PUB" <<'PY'
import json, sys
p = "src-tauri/tauri.conf.json"
c = json.load(open(p))
c["plugins"]["updater"]["pubkey"] = sys.argv[1]
open(p, "w").write(json.dumps(c, indent=2, ensure_ascii=False) + "\n")
PY
echo "Done. Back up $KEY and its password (keychain item cty-updater-key-password)."
