#!/usr/bin/env bash
# Backups of the tunnelma database, inside the backup container.
#
#   backup.sh schedule          every day at BACKUP_TIME (UTC): a backup, then old ones removed
#   backup.sh now               one backup now
#
# A backup is `mongodump --archive --gzip` of the tunnelma database, encrypted to the age public
# key BACKUP_AGE_RECIPIENT, so only the holder of the private key (kept off the server) can read
# it. Files are named tunnelma-YYYYMMDD-HHMMSS.archive.gz.age and kept BACKUP_KEEP_DAYS days.
set -euo pipefail

BACKUP_DIR=/backups
BACKUP_TIME="${BACKUP_TIME:-02:00}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
URI='mongodb://admin@mongo:27017/?authSource=admin'

log() { # log <level> <message> [key value]...
  local level="$1" message="$2" extra=''
  shift 2
  while [ $# -ge 2 ]; do
    extra+=",\"$1\":\"$2\""
    shift 2
  done
  printf '{"time":"%s","level":"%s","msg":"%s"%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$level" "$message" "$extra"
}

# Working files, removed on exit. The admin password goes to the tools in a file, so it never
# shows in the process list.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
config="$work/config"
touch "$config"
chmod 600 "$config"
printf 'password: "%s"\n' "$(tr -d '\n' <"${MONGO_ROOT_PASSWORD_FILE:?}")" >"$config"

backup_once() {
  : "${BACKUP_AGE_RECIPIENT:?set BACKUP_AGE_RECIPIENT, an age public key (age1...)}"
  local file
  file="$BACKUP_DIR/tunnelma-$(date -u +%Y%m%d-%H%M%S).archive.gz.age"
  # Written under a temporary name first, so a half-written file is never taken for a backup.
  mongodump --quiet --config "$config" --uri "$URI" --db tunnelma --archive --gzip |
    age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$file.partial"
  mv "$file.partial" "$file"
  log info 'backup written' file "$(basename "$file")" bytes "$(stat -c %s "$file")"
  find "$BACKUP_DIR" -maxdepth 1 -name 'tunnelma-*.archive.gz.age' \
    -mmin "+$((BACKUP_KEEP_DAYS * 24 * 60))" -print -delete |
    while read -r old; do log info 'old backup removed' file "$(basename "$old")"; done
}

schedule() {
  log info 'backups scheduled' time "$BACKUP_TIME UTC" keepDays "$BACKUP_KEEP_DAYS"
  while true; do
    local now next
    now="$(date -u +%s)"
    next="$(date -u -d "today $BACKUP_TIME" +%s)"
    [ "$next" -gt "$now" ] || next="$(date -u -d "tomorrow $BACKUP_TIME" +%s)"
    sleep "$((next - now))"
    backup_once || log error 'backup failed'
  done
}

case "${1:-schedule}" in
  schedule) schedule ;;
  now) backup_once ;;
  *)
    echo 'usage: backup.sh schedule | now' >&2
    exit 1
    ;;
esac
