#!/usr/bin/env bash
# Downloads the export of the demo study (join code TRYME2, from `pnpm seed`) from a running
# Tunnelma, to try the notebook on.
#
#   DEMO_PASSWORD=… docs/guide/notebook/demo-export.sh [URL] > export.zip
#
# URL is the web app's or the API's address (default http://127.0.0.1:3000). The account is
# DEMO_EMAIL (default admin@example.org). Needs curl and jq.
set -euo pipefail

url="${1:-http://127.0.0.1:3000}"
email="${DEMO_EMAIL:-admin@example.org}"
: "${DEMO_PASSWORD:?Set DEMO_PASSWORD to the demo admin account’s password.}"

jar="$(mktemp)"
trap 'rm -f "$jar"' EXIT

jq -n --arg email "$email" --arg password "$DEMO_PASSWORD" '{$email, $password}' |
  curl -sSf -c "$jar" -H 'Content-Type: application/json' --data @- "$url/api/auth/login" >/dev/null
id="$(curl -sSf -b "$jar" "$url/api/studies" | jq -r '.studies[] | select(.joinCode == "TRYME2") | .id')"
if [ -z "$id" ]; then
  echo 'demo-export: no study with the join code TRYME2; run pnpm seed first.' >&2
  exit 1
fi
curl -sSf -b "$jar" "$url/api/studies/$id/export"
