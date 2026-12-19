# Backups and upgrades

All commands run in the repository folder on the server.

## Backups

Every night at `BACKUP_TIME` (02:00 UTC by default) the backup service writes the whole database to `deploy/backups/tunnelma-<date>-<time>.archive.gz.age`, encrypted to the public key in `deploy/.env`, and deletes backups older than `BACKUP_KEEP_DAYS` (14).

- **The private key** that `setup.sh` showed once is the only way to read them. Keep it in a password manager or on another computer, never on the server, and make sure a second person on the team can reach it.
- **Copy backups off the server**, for example with your university's backup service or `rsync` to another machine. A backup on the same disk does not survive a lost server.
- **Take one now**, such as before an upgrade:

  ```sh
  sudo docker compose -f deploy/compose.yml exec backup backup.sh now
  ls -l deploy/backups/
  ```

- **Deleted data stays in backups** until they expire: a participant who withdrew today is in the last 14 days of backups. The privacy notice template says so.

## Restoring

```sh
sudo deploy/restore.sh deploy/backups/tunnelma-<date>-<time>.archive.gz.age /path/to/private-key.txt
```

It asks before it starts, decrypts the whole file first (so a wrong key or a damaged file changes nothing), stops the API and the web app, replaces the database, and starts them again.

- Everything stored after the backup is lost, **except** the audit log, which is kept whole, and withdrawals still recorded in the database, which are applied again to the restored data.
- If the database itself was lost (a new server), apply the withdrawals made after the backup again by hand, from your own notes or the participants' requests.
- **Practise a restore before the first study**, on a test machine (`deploy/setup.sh --host localhost --tls internal`) with a copy of a real backup. CI does the same on every change: it backs up, removes the database, restores and checks the data is back.

## Upgrading to a new release

Releases are git tags (`v1.0.0`, `v1.1.0`, …). [CHANGELOG.md](../../CHANGELOG.md) says what each changed and whether anything needs doing.

```sh
sudo docker compose -f deploy/compose.yml exec backup backup.sh now   # a backup first
git fetch --tags
git checkout v1.1.0
sudo docker compose -f deploy/compose.yml up -d --build
sudo docker compose -f deploy/compose.yml logs --since 10m api | grep -i migrat
```

- The API brings the database up to date when it starts; migrations only add or convert, and each runs once.
- **Upgrade between sessions**, not during one: the web app and the API restart for a few seconds, and open live connections reconnect.
- **Going back** to an older release after a migration is not supported: restore the backup you took before upgrading.
- Old images and build caches take disk space over time: `sudo docker image prune` and `sudo docker builder prune` free it.

## Moving to a new server

1. On the old server: stop the study's sessions, take a backup, and copy it off.
2. On the new server: install the same release ([deploy.md](deploy.md)), with the same backup public key, and start it.
3. Restore the backup there with `deploy/restore.sh`, then point the name to the new server.
4. Check a study and its export, then remove the old server's disks as your data management plan says.
