#!/usr/bin/env bash
# Headless verification of reasoning-effort override when defaultOn is enabled.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"

printf -- '- id: supermax\n  config:\n    defaultOn: true\n' > supermax-on.yml

summ() {
  node "$HERE/session-dump.mjs" "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify({requestEfforts:j.requestEfforts,selections:j.selections}))})'
}

timeout 300 dsh headless --patch "$WORK/supermax-on.yml" --json 'Answer concisely: what is 17 * 23?' > run-on.jsonl 2> run-on.err
SID_ON=$(head -1 run-on.jsonl | sed -E 's/.*"sessionId":"([^"]+)".*/\1/')
echo "ON: $(summ "$SID_ON")"

timeout 300 dsh headless --json 'Answer concisely: what is 17 * 23?' > run-off.jsonl 2> run-off.err
SID_OFF=$(head -1 run-off.jsonl | sed -E 's/.*"sessionId":"([^"]+)".*/\1/')
echo "OFF: $(summ "$SID_OFF")"
