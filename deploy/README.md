# deploy/

Tunnelma on a Linux server with Docker: HTTPS through Caddy, MongoDB with passwords, and only ports 80 and 443 open. The full guide is in [docs/guide/deploy.md](../docs/guide/deploy.md).

```sh
git clone https://github.com/talhanayyar98/tunnelma.git && cd tunnelma
git checkout v1.0.0                                  # a release tag
sudo deploy/setup.sh                                 # settings and secrets, once
sudo docker compose -f deploy/compose.yml up -d --build
sudo docker compose -f deploy/compose.yml exec api node dist/create-researcher.cjs \
  --email you@uni.fi --name "Your name" --role admin
```

`create-researcher` prints a one-time password; Tunnelma asks you to choose your own when you first log in. Everyone after that gets an account from an admin on the dashboard's Accounts page.

| File | What it is |
| --- | --- |
| `compose.yml` | The services: the proxy, the web app, the API, the ML service and MongoDB, each on the networks it needs |
| `Caddyfile` | The proxy: HTTPS, compression, HSTS; no access log, since client addresses are personal data |
| `setup.sh` | Writes `.env` and creates `secrets/`; run it again any time, it keeps what exists |
| `env.example` | Every setting `.env` can hold |
| `mongo/create-app-user.js` | Creates the database user the API logs in as, on first start |
| `backup/` | The backup service: a nightly `mongodump`, encrypted with [age](https://age-encryption.org) |
| `restore.sh` | Replaces the database with a backup |
| `.env`, `secrets/`, `certs/`, `backups/` | This server's settings, passwords, certificates and backups. Never in git. |

**Updating:** check out the new release tag and run the same `up -d --build` command. The API brings the database up to date when it starts.

**Model keys:** put a Gemini key in `secrets/gemini_api_key` (or a key for an OpenAI-compatible server in `secrets/openai_compat_api_key`, with its address in `.env`), then run `up -d` again. An empty file means the provider is off.

**Backups:** every night at `BACKUP_TIME` (UTC) the database is written to `backups/` as `tunnelma-<date>-<time>.archive.gz.age`, and files older than `BACKUP_KEEP_DAYS` (14) are deleted. Each file is encrypted to the public key in `.env`; the private key that `setup.sh` showed once is the only way to read them, so keep it off the server. Copy `backups/` to other storage as well, for example with your university's backup service. To take one now: `docker compose -f deploy/compose.yml exec backup backup.sh now`.

**Restoring:** `sudo deploy/restore.sh backups/<file> <private key file>` stops the API and the web app, replaces the database, starts them again and waits until they pass their health checks. Everything stored after the backup is lost, except the audit log, which is kept whole, and withdrawals still recorded in the database, which are applied again to the restored data; if the database itself was lost, apply the withdrawals made after the backup again by hand. Practise a restore before the first study.

**Logs:** `docker compose -f deploy/compose.yml logs api` shows the API's log, one JSON object per line. Docker keeps at most 100 MB per service.
