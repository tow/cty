#!/bin/sh
# Build the current checkout into a scratch folder and serve it for review,
# then prove the server is serving that build: a stale server (another
# folder, an earlier build) has cost three review rounds.
#   scripts/review/serve.sh <out-dir> [port]   (default port 5211)
set -e
out="${1:?usage: serve.sh <out-dir> [port]}"; port="${2:-5211}"
root=$(git rev-parse --show-toplevel)
cd "$root"
npx vite build --outDir "$out" --emptyOutDir >/dev/null
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  served=$(ps -o command= -p "$(lsof -tiTCP:"$port" -sTCP:LISTEN | head -1)")
  case "$served" in *"--outDir $out "*|*"--outDir $out") ;; *) echo "port $port is serving something else: $served" >&2; exit 1;; esac
else
  nohup npx vite preview --outDir "$out" --port "$port" --strictPort >"$out.preview.log" 2>&1 &
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://localhost:$port/" && break; sleep 1; done
fi
built=$(grep -o 'assets/index-[^"]*\.js' "$out/index.html")
served=$(curl -s "http://localhost:$port/" | grep -o 'assets/index-[^"]*\.js')
[ "$built" = "$served" ] || { echo "stale: built $built, served $served" >&2; exit 1; }
echo "serving $(git rev-parse --short HEAD)$(git diff --quiet || echo '+uncommitted') at http://localhost:$port/ ($built)"
