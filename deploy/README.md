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

| File | What it is |
| --- | --- |
| `compose.yml` | The services: the proxy, the web app, the API, the ML service and MongoDB, each on the networks it needs |
| `Caddyfile` | The proxy: HTTPS, compression, HSTS; no access log, since client addresses are personal data |
| `setup.sh` | Writes `.env` and creates `secrets/`; run it again any time, it keeps what exists |
| `env.example` | Every setting `.env` can hold |
| `mongo/create-app-user.js` | Creates the database user the API logs in as, on first start |
| `.env`, `secrets/`, `certs/` | This server's settings, passwords, keys and certificates. Never in git. |

**Updating:** check out the new release tag and run the same `up -d --build` command. The API brings the database up to date when it starts.

**Model keys:** put a Gemini key in `secrets/gemini_api_key` (or a key for an OpenAI-compatible server in `secrets/openai_compat_api_key`, with its address in `.env`), then run `up -d` again. An empty file means the provider is off.

**Logs:** `docker compose -f deploy/compose.yml logs api` shows the API's log, one JSON object per line. Docker keeps at most 100 MB per service.
