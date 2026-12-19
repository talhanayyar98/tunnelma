#!/usr/bin/env bash
# Replaces Tunnelma's database with a backup.
#
#   sudo deploy/restore.sh deploy/backups/tunnelma-20261218-020000.archive.gz.age backup.key
#
# backup.key is the age private key that belongs to BACKUP_AGE_RECIPIENT (kept off the server).
# The web app and the API are stopped while it runs. Everything stored since the backup is lost,
# except the audit log, which is kept whole, and withdrawals still recorded in the database,
# which are applied again to the restored data; the API deletes the data of withdrawn
# participants, and data past its retention date, again within 10 minutes. If the database
# itself was lost, withdrawals made after the backup cannot be known: apply them again by hand
# from your own records. Add --yes to skip the question.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
compose=(docker compose -f "$here/compose.yml")

yes=false
args=()
for arg in "$@"; do
  case "$arg" in
    --yes) yes=true ;;
    -h | --help)
      sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) args+=("$arg") ;;
  esac
done
[ "${#args[@]}" -eq 2 ] || {
  echo 'usage: deploy/restore.sh [--yes] BACKUP_FILE KEY_FILE' >&2
  exit 1
}

absolute() { echo "$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; }
backup="$(absolute "${args[0]}")"
key="$(absolute "${args[1]}")"
name="$(basename "$backup")"
[ -f "$backup" ] || { echo "restore: no backup at $backup" >&2; exit 1; }
[ -f "$key" ] || { echo "restore: no key at $key" >&2; exit 1; }

if ! $yes; then
  read -r -p "Replace the database with $(basename "$backup")? Everything since then is lost. [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ] || { echo 'Nothing changed.'; exit 1; }
fi

"${compose[@]}" stop web api
if "${compose[@]}" run --rm --no-deps -T \
  -v "$backup:/restore/$name:ro" -v "$key:/restore/key:ro" \
  backup restore "/restore/$name" /restore/key; then
  outcome='Restored.'
else
  outcome='The restore failed: see the messages above.'
fi
# Wait for their health checks, so the app is usable again when this returns.
if "${compose[@]}" start --wait --wait-timeout 300 api web; then
  echo "$outcome The API and web app are running again."
  [ "$outcome" = 'Restored.' ]
else
  echo "$outcome The API or the web app did not start: see docker compose -f deploy/compose.yml logs api web." >&2
  exit 1
fi
