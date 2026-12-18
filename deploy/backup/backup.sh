#!/usr/bin/env bash
# Backups of the tunnelma database, inside the backup container.
#
#   backup.sh schedule          every day at BACKUP_TIME (UTC): a backup, then old ones removed
#   backup.sh now               one backup now
#   backup.sh restore FILE KEY  replaces the tunnelma database with the backup in FILE,
#                               decrypted with the age private key in KEY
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

# Runs a mongosh script against the tunnelma database as admin. The password reaches it through
# the environment, not the command line.
mongo_script() {
  MONGO_PASSWORD="$(tr -d '\n' <"$MONGO_ROOT_PASSWORD_FILE")" mongosh --nodb --quiet --eval "
    const db = connect('mongodb://admin:' + encodeURIComponent(process.env.MONGO_PASSWORD)
      + '@mongo:27017/tunnelma?authSource=admin');
    $1"
}

restore() {
  local file="${1:?usage: backup.sh restore FILE KEY}" key="${2:?usage: backup.sh restore FILE KEY}"
  local archive="$work/archive" withdrawn="$work/withdrawn.json" audit="$work/audit.json"
  # Decrypted in full first: age checks every byte, so a wrong key or a damaged file stops here,
  # before the database is touched.
  if ! age --decrypt --identity "$key" --output "$archive" "$file"; then
    log error 'backup not restored: it could not be decrypted with this key' file "$(basename "$file")"
    exit 1
  fi
  # What the database has now and an older backup may not, kept through the restore: the
  # withdrawals, applied again afterwards so the API's next sweep deletes that data again; and
  # the audit log, which only ever grows.
  mongo_script 'print(EJSON.stringify(db.participants.find(
      { withdrawnAt: { $ne: null } }, { withdrawnAt: 1 }).toArray()));' >"$withdrawn"
  mongo_script 'print(EJSON.stringify(db.audit.find().toArray()));' >"$audit"
  mongorestore --quiet --config "$config" --uri "$URI" --archive="$archive" --gzip --drop \
    --nsInclude 'tunnelma.*'
  local counts
  counts="$(mongo_script "
    const fs = require('fs');
    let withdrawals = 0;
    for (const p of EJSON.parse(fs.readFileSync('$withdrawn', 'utf8'))) {
      const at = p.withdrawnAt;
      const changed = db.participants.updateOne(
        { _id: p._id, withdrawnAt: null }, { \$set: { withdrawnAt: at } });
      if (changed.modifiedCount === 0) continue;
      withdrawals += 1;
      db.consents.updateMany(
        { participantId: p._id, withdrawnAt: null }, { \$set: { withdrawnAt: at } });
      db.sessions.updateMany({ participantId: p._id, status: 'active' }, { \$set: {
        status: 'ended', endedAt: at, endReason: 'withdrawn', lastSeenAt: at } });
    }
    const entries = EJSON.parse(fs.readFileSync('$audit', 'utf8'));
    const kept = entries.length === 0 ? 0 : db.audit.bulkWrite(entries.map((entry) => ({
      updateOne: { filter: { _id: entry._id }, update: { \$setOnInsert: entry }, upsert: true },
    }))).upsertedCount;
    print(withdrawals + ' ' + kept);")"
  log info 'backup restored' file "$(basename "$file")" \
    withdrawalsAppliedAgain "${counts% *}" auditEntriesKept "${counts#* }"
}

case "${1:-schedule}" in
  schedule) schedule ;;
  now) backup_once ;;
  restore) restore "${2:-}" "${3:-}" ;;
  *)
    echo 'usage: backup.sh schedule | now | restore FILE KEY' >&2
    exit 1
    ;;
esac
